use super::account::{ensure_local_device_id, server_sync_status};
use super::active_account::{active_sync_account, ensure_active_account};
use super::authentication::{authenticate_account, AccountAction, AuthenticationError};
use super::credentials::{
    delete_credentials, endpoint_from_config, status_for_sync_profile, store_credentials,
    ServerSyncStatus,
};
use super::engine::spawn_best_effort;
use super::protocol::ServerAccountRegistration;
use crate::{config, profiles};
use serde::Serialize;

/// Why turning on sync failed, as a code the settings screen maps to a message.
/// Carries no password, e-mail or server text.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "code", rename_all = "camelCase")]
pub enum AccountSyncError {
    /// The typed password does not unlock this profile.
    WrongPassword,
    /// The server knows this e-mail with another password.
    InvalidCredentials,
    AccountResetRequired,
    RateLimited,
    Unavailable,
    Failed,
}

impl AccountSyncError {
    fn code(&self) -> &'static str {
        match self {
            Self::WrongPassword => "wrongPassword",
            Self::InvalidCredentials => "invalidCredentials",
            Self::AccountResetRequired => "accountResetRequired",
            Self::RateLimited => "rateLimited",
            Self::Unavailable => "unavailable",
            Self::Failed => "failed",
        }
    }
}

impl From<AuthenticationError> for AccountSyncError {
    fn from(error: AuthenticationError) -> Self {
        match error {
            // Login said "unknown", registration said "taken": a different password.
            AuthenticationError::Unauthorized | AuthenticationError::HttpStatus(409) => {
                Self::InvalidCredentials
            }
            AuthenticationError::AccountResetRequired => Self::AccountResetRequired,
            AuthenticationError::HttpStatus(429) => Self::RateLimited,
            AuthenticationError::Unavailable => Self::Unavailable,
            _ => Self::Failed,
        }
    }
}

// Profile, database and credential-store errors stay strings (agent-roadmap C1); here they
// all mean "could not turn sync on".
impl From<String> for AccountSyncError {
    fn from(_: String) -> Self {
        Self::Failed
    }
}

#[tauri::command]
pub async fn set_account_sync_enabled(
    app: tauri::AppHandle,
    db: tauri::State<'_, crate::db::Db>,
    config_state: tauri::State<'_, config::SyncProvidersConfig>,
    profiles_state: tauri::State<'_, profiles::ProfilesState>,
    enabled: bool,
    password: String,
    privacy_accepted: bool,
) -> Result<ServerSyncStatus, AccountSyncError> {
    let profile_id = profiles::active_profile_id(&profiles_state)?;
    if !enabled {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        delete_credentials(Some(&conn), &profile_id)?;
        drop(conn);
        return Ok(server_sync_status(db, config_state, profiles_state)?);
    }
    let result = enable_account_sync(
        &db,
        &config_state,
        &profiles_state,
        &profile_id,
        &password,
        privacy_accepted,
    )
    .await;
    if let Err(error) = result {
        log::warn!("turning on account sync failed: {}", error.code());
        return Err(error);
    }
    spawn_best_effort(app);
    Ok(server_sync_status(db, config_state, profiles_state)?)
}

async fn enable_account_sync(
    db: &crate::db::Db,
    config_state: &config::SyncProvidersConfig,
    profiles_state: &profiles::ProfilesState,
    profile_id: &str,
    password: &str,
    privacy_accepted: bool,
) -> Result<(), AccountSyncError> {
    let (_, generation) = active_sync_account(profiles_state)?;
    ensure_active_account(profiles_state, profile_id, generation)?;
    if !profiles::active_password_matches(profiles_state, password)? {
        return Err(AccountSyncError::WrongPassword);
    }
    let (display_name, email) = profiles::active_account_identity(profiles_state)?;
    let endpoint = endpoint_from_config(config_state)?;
    let device_id = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        ensure_active_account(profiles_state, profile_id, generation)?;
        ensure_local_device_id(&conn)?
    };
    let login = AccountAction::Login;
    let authenticated = match authenticate_account(&endpoint, login, &email, password, &device_id)
        .await
    {
        Ok(authenticated) => authenticated,
        Err(AuthenticationError::Unauthorized) if privacy_accepted => {
            ensure_active_account(profiles_state, profile_id, generation)?;
            let register = AccountAction::Register {
                display_name: Some(&display_name),
            };
            match authenticate_account(&endpoint, register, &email, password, &device_id).await {
                // The answer may be lost after the server created the account.
                Err(AuthenticationError::Unavailable) => {
                    authenticate_account(&endpoint, login, &email, password, &device_id)
                        .await
                        .map_err(|_| AccountSyncError::Unavailable)?
                }
                other => other?,
            }
        }
        Err(error) => return Err(error.into()),
    };
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    ensure_active_account(profiles_state, profile_id, generation)?;
    store_credentials(
        Some(&conn),
        profile_id,
        &endpoint,
        &authenticated.token,
        &device_id,
        Some(&authenticated.session),
        Some(authenticated.data_key),
    )?;
    Ok(())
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
    let register = AccountAction::Register {
        display_name: display_name_ref,
    };
    let authenticated = authenticate_account(
        &endpoint,
        register,
        &request.email,
        &request.password,
        &device_id,
    )
    .await
    .map_err(|error| error.to_string())?;
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    ensure_active_account(&profiles_state, &profile_id, generation)?;
    store_credentials(
        Some(&conn),
        &profile_id,
        &endpoint,
        &authenticated.token,
        &device_id,
        Some(&authenticated.session),
        Some(authenticated.data_key),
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
    let authenticated = authenticate_account(
        &endpoint,
        AccountAction::Login,
        &email,
        &password,
        &device_id,
    )
    .await
    .map_err(|error| error.to_string())?;
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    ensure_active_account(&profiles_state, &profile_id, generation)?;
    store_credentials(
        Some(&conn),
        &profile_id,
        &endpoint,
        &authenticated.token,
        &device_id,
        Some(&authenticated.session),
        Some(authenticated.data_key),
    )?;
    let status = status_for_sync_profile(&profiles_state, Some(&conn), &profile_id, true, None)?;
    drop(conn);
    spawn_best_effort(app);
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sync_errors_map_to_codes_the_settings_screen_knows() {
        let cases = [
            (AuthenticationError::Unauthorized, "invalidCredentials"),
            (AuthenticationError::HttpStatus(409), "invalidCredentials"),
            (
                AuthenticationError::AccountResetRequired,
                "accountResetRequired",
            ),
            (AuthenticationError::HttpStatus(429), "rateLimited"),
            (AuthenticationError::Unavailable, "unavailable"),
            (AuthenticationError::KeyDerivation, "failed"),
        ];
        for (error, code) in cases {
            assert_eq!(AccountSyncError::from(error).code(), code);
        }
        assert_eq!(
            AccountSyncError::from("profile store is broken".to_string()),
            AccountSyncError::Failed
        );
    }

    #[test]
    fn sync_error_serializes_as_a_code_only() {
        let json = serde_json::to_value(AccountSyncError::WrongPassword).ok();
        assert_eq!(json, Some(serde_json::json!({ "code": "wrongPassword" })));
    }
}
