use super::active_account::{active_sync_account, ensure_active_account};
use super::authentication::derive_auth_key;
use super::credentials::{
    delete_credentials, endpoint_from_config, load_credentials, normalize_endpoint,
    normalize_token, status_for_sync_profile, store_credentials, ServerSyncStatus,
};
use super::protocol::{DeleteAccountRequest, RegisterDeviceRequest, RegisterDeviceResponse};
use super::transport::http_client;
use super::HTTP_REQUEST_TIMEOUT;
use crate::{config, profiles, sync_log};
use rusqlite::Connection;

pub(super) async fn register_device(
    endpoint: &str,
    user_token: &str,
    device_id: &str,
) -> Result<String, String> {
    let response = http_client(HTTP_REQUEST_TIMEOUT)?
        .post(format!("{endpoint}/v1/devices"))
        .bearer_auth(user_token)
        .json(&RegisterDeviceRequest {
            device_id: device_id.to_string(),
            display_name: "FocusNook desktop".to_string(),
            platform: std::env::consts::OS.to_string(),
        })
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("sync server returned {}", response.status()));
    }
    let body = response
        .json::<RegisterDeviceResponse>()
        .await
        .map_err(|e| e.to_string())?;
    normalize_token(&body.device_token)
}

pub(crate) fn ensure_local_device_id(conn: &Connection) -> Result<String, String> {
    sync_log::ensure_device_identity(conn)
}

#[tauri::command]
pub fn server_sync_status(
    db: tauri::State<crate::db::Db>,
    config_state: tauri::State<config::SyncProvidersConfig>,
    profiles_state: tauri::State<profiles::ProfilesState>,
) -> Result<ServerSyncStatus, String> {
    let profile_id = profiles::active_profile_id(&profiles_state)?;
    if profiles::is_local_only(&profiles_state, &profile_id)? {
        return status_for_sync_profile(&profiles_state, None, &profile_id, false, None);
    }
    let configured = endpoint_from_config(&config_state).is_ok();
    let message = (!configured).then(|| "server sync endpoint is not configured".to_string());
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    status_for_sync_profile(
        &profiles_state,
        Some(&conn),
        &profile_id,
        configured,
        message,
    )
}

#[tauri::command]
pub fn connect_server_sync(
    db: tauri::State<crate::db::Db>,
    profiles_state: tauri::State<profiles::ProfilesState>,
    endpoint: String,
    token: String,
) -> Result<ServerSyncStatus, String> {
    let (profile_id, generation) = active_sync_account(&profiles_state)?;
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    ensure_active_account(&profiles_state, &profile_id, generation)?;
    store_credentials(
        Some(&conn),
        &profile_id,
        &endpoint,
        &token,
        "manual-device",
        None,
        None,
    )?;
    status_for_sync_profile(&profiles_state, Some(&conn), &profile_id, true, None)
}

#[tauri::command]
pub async fn connect_default_server_sync(
    db: tauri::State<'_, crate::db::Db>,
    config_state: tauri::State<'_, config::SyncProvidersConfig>,
    profiles_state: tauri::State<'_, profiles::ProfilesState>,
) -> Result<ServerSyncStatus, String> {
    let (profile_id, generation) = active_sync_account(&profiles_state)?;
    let bootstrap = config_state
        .server
        .clone()
        .ok_or_else(|| "server sync bootstrap is not configured".to_string())?;
    let endpoint = normalize_endpoint(&bootstrap.endpoint)?;
    let user_token = bootstrap
        .user_token
        .as_deref()
        .ok_or_else(|| "legacy server sync bootstrap token is not configured".to_string())?;
    let device_id = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        ensure_active_account(&profiles_state, &profile_id, generation)?;
        ensure_local_device_id(&conn)?
    };
    ensure_active_account(&profiles_state, &profile_id, generation)?;
    let token = register_device(&endpoint, user_token, &device_id).await?;
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    ensure_active_account(&profiles_state, &profile_id, generation)?;
    store_credentials(
        Some(&conn),
        &profile_id,
        &endpoint,
        &token,
        &device_id,
        None,
        None,
    )?;
    status_for_sync_profile(&profiles_state, Some(&conn), &profile_id, true, None)
}

#[tauri::command]
pub fn disconnect_server_sync(
    db: tauri::State<crate::db::Db>,
    profiles_state: tauri::State<profiles::ProfilesState>,
) -> Result<(), String> {
    let profile_id = profiles::active_profile_id(&profiles_state)?;
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    delete_credentials(Some(&conn), &profile_id)?;
    Ok(())
}

#[tauri::command]
pub async fn delete_server_account(
    db: tauri::State<'_, crate::db::Db>,
    profiles_state: tauri::State<'_, profiles::ProfilesState>,
    password: String,
) -> Result<(), String> {
    let (profile_id, generation) = active_sync_account(&profiles_state)?;
    if password.is_empty() {
        return Err("account password is required".to_string());
    }
    let credentials = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        ensure_active_account(&profiles_state, &profile_id, generation)?;
        load_credentials(Some(&conn), &profile_id)?
            .ok_or_else(|| "server account is not connected".to_string())?
    };
    let Some(email) = credentials
        .account_email
        .as_deref()
        .filter(|_| credentials.account_user_id.is_some())
    else {
        return Err("connected credentials do not belong to an account".to_string());
    };
    let auth_key = derive_auth_key(email, &password).await?;
    ensure_active_account(&profiles_state, &profile_id, generation)?;
    let response = http_client(HTTP_REQUEST_TIMEOUT)?
        .delete(format!("{}/v1/accounts", credentials.endpoint))
        .bearer_auth(&credentials.token)
        .json(&DeleteAccountRequest { auth_key })
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("sync server returned {}", response.status()));
    }
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    ensure_active_account(&profiles_state, &profile_id, generation)?;
    delete_credentials(Some(&conn), &profile_id)?;
    Ok(())
}
