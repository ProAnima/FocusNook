// Вход и регистрация на sync-сервере (ADR 0012, X1). Пароль не покидает устройство:
// из него выводятся ключ входа (уходит на сервер) и ключ-обёртка (остаётся здесь).
// Ключ данных аккаунта случайный: при регистрации создаётся и уходит на сервер только
// обёрнутым, при входе приходит обёрнутым и разворачивается здесь же.
use super::credentials::normalize_token;
use super::protocol::{AccountAuthRequest, AccountAuthResponse, ServerAccountSession};
use super::transport::http_client;
use super::{HTTP_REQUEST_TIMEOUT, PRIVACY_POLICY_VERSION};
use planner_sync::crypto::{is_acceptable_new_password, DataKey, PasswordKeys, KDF_VERSION};
use planner_sync::protocol::{ErrorBody, ACCOUNT_RESET_REQUIRED};

#[derive(Debug, PartialEq, Eq)]
pub(super) enum AuthenticationError {
    Unauthorized,
    /// The account predates ADR 0012; the operator must delete it before it can be
    /// registered again.
    AccountResetRequired,
    /// A new password breaks the length rule (the server can no longer check it).
    PasswordRejected,
    /// Key derivation or wrapping failed locally.
    KeyDerivation,
    HttpStatus(u16),
    Unavailable,
    InvalidResponse,
}

impl std::fmt::Display for AuthenticationError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Unauthorized => formatter.write_str("invalid account credentials"),
            Self::AccountResetRequired => {
                formatter.write_str("this sync account must be re-created")
            }
            Self::PasswordRejected => {
                formatter.write_str("password must contain 6 to 256 characters")
            }
            Self::KeyDerivation => formatter.write_str("account keys could not be derived"),
            Self::HttpStatus(status) => write!(formatter, "sync server returned HTTP {status}"),
            Self::Unavailable => formatter.write_str("sync server is unavailable"),
            Self::InvalidResponse => formatter.write_str("invalid sync server response"),
        }
    }
}

// Commands report errors as strings (agent-roadmap C1); one conversion instead of a
// map_err at every call site.
impl From<AuthenticationError> for String {
    fn from(err: AuthenticationError) -> Self {
        err.to_string()
    }
}

/// Which endpoint to call. Registration also creates the account's data key.
#[derive(Clone, Copy)]
pub(super) enum AccountAction<'a> {
    Login,
    Register { display_name: Option<&'a str> },
}

pub(super) struct AuthenticatedAccount {
    pub(super) token: String,
    pub(super) session: ServerAccountSession,
    /// Hex of the account's data key, for the device's credential storage.
    pub(super) data_key: String,
}

pub(super) async fn authenticate_account(
    endpoint: &str,
    action: AccountAction<'_>,
    email: &str,
    password: &str,
    device_id: &str,
) -> Result<AuthenticatedAccount, AuthenticationError> {
    let registering = matches!(action, AccountAction::Register { .. });
    if registering && !is_acceptable_new_password(password) {
        return Err(AuthenticationError::PasswordRejected);
    }
    let keys = derive_keys(email, password).await?;
    let new_key = registering.then(DataKey::generate);
    let wrapped = match &new_key {
        Some(key) => Some(
            keys.wrap(key)
                .map_err(|_| AuthenticationError::KeyDerivation)?,
        ),
        None => None,
    };
    let request = account_request(email, &keys, wrapped, device_id, action);
    let body = send(endpoint, action, &request).await?;
    let data_key = match new_key {
        Some(key) => key,
        None => keys
            .unwrap(&body.wrapped_data_key)
            .map_err(|_| AuthenticationError::InvalidResponse)?,
    };
    let token =
        normalize_token(&body.device_token).map_err(|_| AuthenticationError::InvalidResponse)?;
    Ok(AuthenticatedAccount {
        token,
        session: ServerAccountSession {
            email: body.email,
            display_name: body.display_name,
            user_id: body.user_id,
        },
        data_key: data_key.to_hex(),
    })
}

/// The auth key alone, for requests that re-prove the password (`DELETE /v1/accounts`).
pub(super) async fn derive_auth_key(
    email: &str,
    password: &str,
) -> Result<String, AuthenticationError> {
    Ok(derive_keys(email, password).await?.auth_key())
}

/// Argon2id takes hundreds of milliseconds: off the async worker threads.
async fn derive_keys(email: &str, password: &str) -> Result<PasswordKeys, AuthenticationError> {
    let (email, password) = (email.to_string(), password.to_string());
    tauri::async_runtime::spawn_blocking(move || PasswordKeys::derive(&email, &password))
        .await
        .map_err(|_| AuthenticationError::KeyDerivation)?
        .map_err(|_| AuthenticationError::KeyDerivation)
}

fn account_request(
    email: &str,
    keys: &PasswordKeys,
    wrapped_data_key: Option<String>,
    device_id: &str,
    action: AccountAction<'_>,
) -> AccountAuthRequest {
    let (display_name, register) = match action {
        AccountAction::Login => (None, false),
        AccountAction::Register { display_name } => (display_name, true),
    };
    AccountAuthRequest {
        email: email.to_string(),
        auth_key: keys.auth_key(),
        kdf_version: wrapped_data_key.is_some().then_some(KDF_VERSION),
        wrapped_data_key,
        display_name: display_name.map(str::to_string),
        device_id: device_id.to_string(),
        device_name: if cfg!(target_os = "android") {
            "FocusNook Android"
        } else {
            "FocusNook desktop"
        }
        .to_string(),
        platform: std::env::consts::OS.to_string(),
        privacy_accepted: register,
        privacy_policy_version: register.then(|| PRIVACY_POLICY_VERSION.to_string()),
    }
}

const SEND_ATTEMPTS: u32 = 3;
const RETRY_BACKOFF: std::time::Duration = std::time::Duration::from_millis(500);

/// Unstable links drop TLS handshakes now and then. Login is safe to resend after any
/// transport failure. Registration is resent only when the connection never opened:
/// a request that may have reached the server is not repeated (the caller falls back
/// to logging in instead).
pub(super) fn should_retry(action: AccountAction<'_>, connect_failed: bool, attempt: u32) -> bool {
    attempt < SEND_ATTEMPTS && (connect_failed || matches!(action, AccountAction::Login))
}

async fn send(
    endpoint: &str,
    action: AccountAction<'_>,
    request: &AccountAuthRequest,
) -> Result<AccountAuthResponse, AuthenticationError> {
    let path = match action {
        AccountAction::Login => "/v1/accounts/login",
        AccountAction::Register { .. } => "/v1/accounts/register",
    };
    let client = http_client(HTTP_REQUEST_TIMEOUT).map_err(|_| AuthenticationError::Unavailable)?;
    let url = format!("{endpoint}{path}");
    let mut attempt = 1;
    let response = loop {
        match client.post(&url).json(request).send().await {
            Ok(response) => break response,
            Err(err) if should_retry(action, err.is_connect(), attempt) => {
                log::debug!("account request attempt {attempt} failed to connect; retrying");
                tokio::time::sleep(RETRY_BACKOFF * attempt).await;
                attempt += 1;
            }
            Err(_) => return Err(AuthenticationError::Unavailable),
        }
    };
    let status = response.status();
    if status == reqwest::StatusCode::UNAUTHORIZED {
        return Err(AuthenticationError::Unauthorized);
    }
    if status == reqwest::StatusCode::CONFLICT {
        // Decided by the error code, never by the message text.
        let code = response
            .json::<ErrorBody>()
            .await
            .ok()
            .map(|body| body.error);
        return Err(match code.as_deref() {
            Some(ACCOUNT_RESET_REQUIRED) => AuthenticationError::AccountResetRequired,
            _ => AuthenticationError::HttpStatus(status.as_u16()),
        });
    }
    if !status.is_success() {
        return Err(AuthenticationError::HttpStatus(status.as_u16()));
    }
    response
        .json::<AccountAuthResponse>()
        .await
        .map_err(|_| AuthenticationError::InvalidResponse)
}

#[cfg(test)]
mod tests;
