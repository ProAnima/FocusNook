//! What can go wrong between the app and the assistant, as codes the frontend maps to
//! localized text. Decided by HTTP status and the `ApiError` code of the contract, never
//! by a message text.

use focusnook_assistant_contracts::api::{ApiError, ApiErrorCode};
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum AssistantError {
    /// No assistant address in `sync_providers.json`.
    NotConfigured,
    /// The active profile has no sync account, so there is no device token.
    SignedOut,
    /// The assistant did not accept the device token (signed in again elsewhere, revoked).
    Unauthenticated,
    RateLimited,
    QuotaExceeded,
    /// A repeated request or a card that is no longer in that state.
    Conflict,
    NotFound,
    InvalidRequest,
    /// Network, timeout or a server fault: worth trying again later.
    Unavailable,
    /// The answer does not match the contract.
    BadResponse,
}

impl AssistantError {
    /// Maps a refused response by status and, where the status is shared, by the code.
    pub(crate) fn from_response(status: u16, body: &[u8]) -> Self {
        let code = serde_json::from_slice::<ApiError>(body)
            .ok()
            .map(|error| error.error);
        match (status, code) {
            (_, Some(ApiErrorCode::QuotaExceeded)) => Self::QuotaExceeded,
            (_, Some(ApiErrorCode::RateLimited)) => Self::RateLimited,
            (_, Some(ApiErrorCode::AuthUnavailable)) => Self::Unavailable,
            (401, _) => Self::Unauthenticated,
            (429, _) => Self::RateLimited,
            (409, _) => Self::Conflict,
            (404, _) => Self::NotFound,
            (400, _) => Self::InvalidRequest,
            _ => Self::Unavailable,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_status_and_contract_code() {
        let quota = br#"{"error":"quota_exceeded"}"#;
        let limited = br#"{"error":"rate_limited"}"#;
        let auth_down = br#"{"error":"auth_unavailable"}"#;
        assert_eq!(
            AssistantError::from_response(429, quota),
            AssistantError::QuotaExceeded
        );
        assert_eq!(
            AssistantError::from_response(429, limited),
            AssistantError::RateLimited
        );
        assert_eq!(
            AssistantError::from_response(503, auth_down),
            AssistantError::Unavailable
        );
        assert_eq!(
            AssistantError::from_response(401, b""),
            AssistantError::Unauthenticated
        );
        assert_eq!(
            AssistantError::from_response(409, br#"{"error":"conflict"}"#),
            AssistantError::Conflict
        );
        assert_eq!(
            AssistantError::from_response(502, b"<html>"),
            AssistantError::Unavailable
        );
    }

    #[test]
    fn serializes_as_a_code() {
        assert_eq!(
            serde_json::to_string(&AssistantError::QuotaExceeded).ok(),
            Some("\"quota_exceeded\"".to_string())
        );
    }
}
