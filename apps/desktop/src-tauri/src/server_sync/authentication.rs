use super::credentials::normalize_token;
use super::protocol::{AccountAuthRequest, AccountAuthResponse, ServerAccountSession};
use super::transport::http_client;
use super::{HTTP_REQUEST_TIMEOUT, PRIVACY_POLICY_VERSION};

#[derive(Debug, PartialEq, Eq)]
pub(super) enum AuthenticationError {
    Unauthorized,
    HttpStatus(u16),
    Unavailable,
    InvalidResponse,
}

impl std::fmt::Display for AuthenticationError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Unauthorized => formatter.write_str("invalid account credentials"),
            Self::HttpStatus(status) => write!(formatter, "sync server returned HTTP {status}"),
            Self::Unavailable => formatter.write_str("sync server is unavailable"),
            Self::InvalidResponse => formatter.write_str("invalid sync server response"),
        }
    }
}

pub(super) async fn authenticate_account(
    endpoint: &str,
    path: &str,
    email: &str,
    password: &str,
    display_name: Option<&str>,
    device_id: &str,
    privacy_accepted: bool,
) -> Result<(String, ServerAccountSession), AuthenticationError> {
    let response = http_client(HTTP_REQUEST_TIMEOUT)
        .map_err(|_| AuthenticationError::Unavailable)?
        .post(format!("{endpoint}{path}"))
        .json(&AccountAuthRequest {
            email: email.to_string(),
            password: password.to_string(),
            display_name: display_name.map(str::to_string),
            device_id: device_id.to_string(),
            device_name: if cfg!(target_os = "android") {
                "FocusNook Android"
            } else {
                "FocusNook desktop"
            }
            .to_string(),
            platform: std::env::consts::OS.to_string(),
            privacy_accepted,
            privacy_policy_version: privacy_accepted.then(|| PRIVACY_POLICY_VERSION.to_string()),
        })
        .send()
        .await
        .map_err(|_| AuthenticationError::Unavailable)?;
    if response.status() == reqwest::StatusCode::UNAUTHORIZED {
        return Err(AuthenticationError::Unauthorized);
    }
    if !response.status().is_success() {
        return Err(AuthenticationError::HttpStatus(response.status().as_u16()));
    }
    let body = response
        .json::<AccountAuthResponse>()
        .await
        .map_err(|_| AuthenticationError::InvalidResponse)?;
    let token =
        normalize_token(&body.device_token).map_err(|_| AuthenticationError::InvalidResponse)?;
    Ok((
        token,
        ServerAccountSession {
            email: body.email,
            display_name: body.display_name,
            user_id: body.user_id,
        },
    ))
}

#[cfg(test)]
mod tests;
