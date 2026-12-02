use super::account::ensure_local_device_id;
use super::authentication::{authenticate_account, AccountAction, AuthenticationError};
use super::credentials::{
    delete_credentials, endpoint_from_config, store_credentials_record, ServerSyncCredentials,
};
use super::protocol::ServerAccountSession;
use super::{begin_active_account_change, SYNC_RUN_GATE};
use crate::{config, db, profiles, sync_log, AudioKeyState};
use serde::Serialize;
mod isolation;
mod staging;
mod vault_owner;
use vault_owner::has_local_data;

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "code", rename_all = "camelCase")]
pub enum AccountSignInError {
    InvalidCredentials,
    /// The account was created before client-side keys (ADR 0012) and must be re-created.
    AccountResetRequired,
    RateLimited,
    Unavailable,
    LocalSetupFailed,
}

impl From<AuthenticationError> for AccountSignInError {
    fn from(error: AuthenticationError) -> Self {
        match error {
            AuthenticationError::Unauthorized => Self::InvalidCredentials,
            AuthenticationError::AccountResetRequired => Self::AccountResetRequired,
            AuthenticationError::HttpStatus(429) => Self::RateLimited,
            _ => Self::Unavailable,
        }
    }
}

fn setup_profile_id(state: &profiles::ProfilesState) -> Result<String, AccountSignInError> {
    let response = profiles::list(state).map_err(|_| AccountSignInError::LocalSetupFailed)?;
    response
        .profiles
        .iter()
        .find(|profile| profile.id == response.active_profile_id && !profile.account_configured)
        .map(|profile| profile.id.clone())
        .ok_or(AccountSignInError::LocalSetupFailed)
}

fn complete_sign_in(
    state: &profiles::ProfilesState,
    expected_profile_id: &str,
    account: &ServerAccountSession,
    password: &str,
    store: impl FnOnce(&str, &str) -> Result<(), String>,
    remove: impl FnOnce(&str) -> Result<(), String>,
) -> Result<profiles::ProfilesResponse, AccountSignInError> {
    let binding = uuid::Uuid::now_v7().to_string();
    let pending = profiles::prepare_imported_account_setup(
        state,
        &account.display_name,
        &account.email,
        password,
        &binding,
    )
    .map_err(|_| AccountSignInError::LocalSetupFailed)?;
    if pending.profile_id() != expected_profile_id {
        return Err(AccountSignInError::LocalSetupFailed);
    }
    store(expected_profile_id, &binding).map_err(|_| AccountSignInError::LocalSetupFailed)?;
    match profiles::commit_account_setup(state, pending) {
        Ok(response) => Ok(response),
        Err(_) => {
            if remove(expected_profile_id).is_err() {
                log::warn!("account setup: credential rollback failed");
            }
            Err(AccountSignInError::LocalSetupFailed)
        }
    }
}

pub struct SignInContext<'a> {
    pub app: &'a tauri::AppHandle,
    pub db: &'a db::Db,
    pub config: &'a config::SyncProvidersConfig,
    pub profiles: &'a profiles::ProfilesState,
    pub hlc: &'a sync_log::HlcClockState,
    pub audio: &'a AudioKeyState,
}

pub async fn sign_in_existing_account(
    context: SignInContext<'_>,
    email: &str,
    password: &str,
) -> Result<profiles::ProfilesResponse, AccountSignInError> {
    let _sync_gate = SYNC_RUN_GATE.lock().await;
    staging::recover(context.profiles);
    let profile_id = setup_profile_id(context.profiles)?;
    let endpoint =
        endpoint_from_config(context.config).map_err(|_| AccountSignInError::Unavailable)?;
    let (isolate, device_id) = {
        let conn = context
            .db
            .0
            .lock()
            .map_err(|_| AccountSignInError::LocalSetupFailed)?;
        let isolate = has_local_data(&conn)?;
        let id = if isolate {
            uuid::Uuid::now_v7().to_string()
        } else {
            ensure_local_device_id(&conn).map_err(|_| AccountSignInError::LocalSetupFailed)?
        };
        (isolate, id)
    };
    let authenticated = authenticate_account(
        &endpoint,
        AccountAction::Login,
        email.trim(),
        password,
        &device_id,
    )
    .await?;
    let account = authenticated.session;
    if setup_profile_id(context.profiles)? != profile_id {
        return Err(AccountSignInError::LocalSetupFailed);
    }
    let _change = begin_active_account_change();
    let credentials = ServerSyncCredentials {
        local_account_binding: None,
        account_email: Some(account.email.clone()),
        account_user_id: Some(account.user_id.clone()),
        display_name: Some(account.display_name.clone()),
        endpoint,
        token: authenticated.token,
        device_id,
        data_key: Some(authenticated.data_key),
    };
    if isolate {
        finish_isolated(context, &profile_id, &account, password, credentials)
    } else {
        finish_in_place(context, &profile_id, &account, password, credentials)
    }
}

fn finish_in_place(
    context: SignInContext<'_>,
    profile_id: &str,
    account: &ServerAccountSession,
    password: &str,
    credentials: ServerSyncCredentials,
) -> Result<profiles::ProfilesResponse, AccountSignInError> {
    let conn = context
        .db
        .0
        .lock()
        .map_err(|_| AccountSignInError::LocalSetupFailed)?;
    // A concurrent write during authentication must never silently attach local data.
    if has_local_data(&conn)? {
        return Err(AccountSignInError::LocalSetupFailed);
    }
    complete_sign_in(
        context.profiles,
        profile_id,
        account,
        password,
        |id, binding| {
            let mut credentials = credentials;
            credentials.local_account_binding = Some(binding.to_string());
            store_credentials_record(Some(&conn), id, &credentials)
        },
        |id| delete_credentials(Some(&conn), id),
    )
}

fn finish_isolated(
    context: SignInContext<'_>,
    profile_id: &str,
    account: &ServerAccountSession,
    password: &str,
    mut credentials: ServerSyncCredentials,
) -> Result<profiles::ProfilesResponse, AccountSignInError> {
    let failed = |_| AccountSignInError::LocalSetupFailed;
    let pending = profiles::prepare_import(
        context.profiles,
        profile_id,
        &account.display_name,
        &account.email,
        password,
    )
    .map_err(failed)?;
    let mut stage = staging::ImportStage::begin(context.profiles, &pending).map_err(failed)?;
    let fresh = isolation::FreshVault::open(
        context.app,
        context.profiles,
        &pending,
        &credentials.device_id,
    )
    .map_err(|_| AccountSignInError::LocalSetupFailed)?;
    credentials.local_account_binding = pending.binding().map(str::to_string);
    store_credentials_record(Some(&fresh.conn), pending.profile_id(), &credentials)
        .map_err(|_| AccountSignInError::LocalSetupFailed)?;
    stage.about_to_commit().map_err(failed)?;
    let result = fresh.commit(
        context.db,
        context.hlc,
        context.audio,
        context.profiles,
        pending,
    );
    stage.finish(result.is_ok());
    result
}

#[cfg(test)]
mod tests;
