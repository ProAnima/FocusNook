use super::account::{ensure_local_device_id, server_sync_status};
use super::active_account::{active_sync_account, ensure_active_account};
use super::authentication::{authenticate_account, AuthenticationError};
use super::credentials::{
    delete_credentials, endpoint_from_config, status_for_sync_profile, store_credentials,
    ServerSyncStatus,
};
use super::engine::spawn_best_effort;
use super::protocol::ServerAccountRegistration;
use crate::{blob_crypto, config, profiles};

#[tauri::command]
pub async fn set_account_sync_enabled(
    app: tauri::AppHandle,
    db: tauri::State<'_, crate::db::Db>,
    config_state: tauri::State<'_, config::SyncProvidersConfig>,
    profiles_state: tauri::State<'_, profiles::ProfilesState>,
    enabled: bool,
    password: String,
    privacy_accepted: bool,
) -> Result<ServerSyncStatus, String> {
    let profile_id = profiles::active_profile_id(&profiles_state)?;
    if !enabled {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        delete_credentials(Some(&conn), &profile_id)?;
        drop(conn);
        return server_sync_status(db, config_state, profiles_state);
    }

    let (_, generation) = active_sync_account(&profiles_state)?;
    ensure_active_account(&profiles_state, &profile_id, generation)?;
    profiles::verify_active_password(&profiles_state, &password)?;
    let (display_name, email) = profiles::active_account_identity(&profiles_state)?;
    let endpoint = endpoint_from_config(&config_state)?;
    let device_id = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        ensure_active_account(&profiles_state, &profile_id, generation)?;
        ensure_local_device_id(&conn)?
    };
    ensure_active_account(&profiles_state, &profile_id, generation)?;
    let login = authenticate_account(
        &endpoint,
        "/v1/accounts/login",
        &email,
        &password,
        None,
        &device_id,
        false,
    )
    .await;
    let (token, account) = match login {
        Ok(session) => session,
        Err(AuthenticationError::Unauthorized) if privacy_accepted => {
            ensure_active_account(&profiles_state, &profile_id, generation)?;
            authenticate_account(
                &endpoint,
                "/v1/accounts/register",
                &email,
                &password,
                Some(&display_name),
                &device_id,
                true,
            )
            .await
            .map_err(|error| error.to_string())?
        }
        Err(error) => return Err(error.to_string()),
    };
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    ensure_active_account(&profiles_state, &profile_id, generation)?;
    store_credentials(
        Some(&conn),
        &profile_id,
        &endpoint,
        &token,
        &device_id,
        Some(&account),
        Some(blob_crypto::derive_media_key(&account.email, &password)),
    )?;
    drop(conn);
    spawn_best_effort(app);
    server_sync_status(db, config_state, profiles_state)
}

#[tauri::command]
pub async fn register_server_account(
    app: tauri::AppHandle,
    db: tauri::State<'_, crate::db::Db>,
    config_state: tauri::State<'_, config::SyncProvidersConfig>,
    profiles_state: tauri::State<'_, profiles::ProfilesState>,
    request: ServerAccountRegistration,
) -> Result<ServerSyncStatus, String> {
    let (profile_id, generation) = active_sync_account(&profiles_state)?;
    if !request.privacy_accepted {
        return Err("privacy policy consent is required".to_string());
    }
    let endpoint = endpoint_from_config(&config_state)?;
    let device_id = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        ensure_active_account(&profiles_state, &profile_id, generation)?;
        ensure_local_device_id(&conn)?
    };
    let display_name = request.display_name.trim().to_string();
    let display_name_ref = (!display_name.is_empty()).then_some(display_name.as_str());
    ensure_active_account(&profiles_state, &profile_id, generation)?;
    let (token, account) = authenticate_account(
        &endpoint,
        "/v1/accounts/register",
        &request.email,
        &request.password,
        display_name_ref,
        &device_id,
        true,
    )
    .await
    .map_err(|error| error.to_string())?;
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    ensure_active_account(&profiles_state, &profile_id, generation)?;
    store_credentials(
        Some(&conn),
        &profile_id,
        &endpoint,
        &token,
        &device_id,
        Some(&account),
        Some(blob_crypto::derive_media_key(
            &account.email,
            &request.password,
        )),
    )?;
    let status = status_for_sync_profile(&profiles_state, Some(&conn), &profile_id, true, None)?;
    drop(conn);
    spawn_best_effort(app);
    Ok(status)
}

#[tauri::command]
pub async fn login_server_account(
    app: tauri::AppHandle,
    db: tauri::State<'_, crate::db::Db>,
    config_state: tauri::State<'_, config::SyncProvidersConfig>,
    profiles_state: tauri::State<'_, profiles::ProfilesState>,
    email: String,
    password: String,
) -> Result<ServerSyncStatus, String> {
    let (profile_id, generation) = active_sync_account(&profiles_state)?;
    let endpoint = endpoint_from_config(&config_state)?;
    let device_id = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        ensure_active_account(&profiles_state, &profile_id, generation)?;
        ensure_local_device_id(&conn)?
    };
    ensure_active_account(&profiles_state, &profile_id, generation)?;
    let (token, account) = authenticate_account(
        &endpoint,
        "/v1/accounts/login",
        &email,
        &password,
        None,
        &device_id,
        false,
    )
    .await
    .map_err(|error| error.to_string())?;
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    ensure_active_account(&profiles_state, &profile_id, generation)?;
    store_credentials(
        Some(&conn),
        &profile_id,
        &endpoint,
        &token,
        &device_id,
        Some(&account),
        Some(blob_crypto::derive_media_key(&account.email, &password)),
    )?;
    let status = status_for_sync_profile(&profiles_state, Some(&conn), &profile_id, true, None)?;
    drop(conn);
    spawn_best_effort(app);
    Ok(status)
}
