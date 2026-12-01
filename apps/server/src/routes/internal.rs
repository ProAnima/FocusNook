//! Endpoints for FocusNook services on the operator's own network (AS-F4: the assistant).
//!
//! Not routed by the public proxies (`Caddyfile`, `nginx/focusnook.conf`) and guarded by
//! `FOCUSNOOK_INTERNAL_SECRET`; without the secret configured they answer 404.
use crate::auth::{hash_token, require_internal};
use crate::error::AppResult;
use crate::state::AppState;
use axum::extract::State;
use axum::http::HeaderMap;
use axum::Json;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Device tokens are `fnk_device_` + 43 characters; anything far longer is not one.
const MAX_TOKEN_CHARS: usize = 256;

#[derive(Deserialize)]
pub(super) struct IntrospectRequest {
    token: String,
}

/// RFC 7662 style: an unknown, revoked or disabled token is `{"active": false}` with 200,
/// so the answer says nothing about why. Only identifiers: no names, e-mail or content.
#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct IntrospectResponse {
    active: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    user_id: Option<Uuid>,
    #[serde(skip_serializing_if = "Option::is_none")]
    device_id: Option<String>,
}

impl IntrospectResponse {
    fn inactive() -> Self {
        Self {
            active: false,
            user_id: None,
            device_id: None,
        }
    }
}

/// `POST /internal/v1/devices/introspect` — is this device token valid right now, and whose?
/// Read-only: it does not touch `last_seen_at`, so the assistant's checks are not activity.
pub(super) async fn introspect_device(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(request): Json<IntrospectRequest>,
) -> AppResult<Json<IntrospectResponse>> {
    require_internal(&headers, &state)?;
    if request.token.is_empty() || request.token.len() > MAX_TOKEN_CHARS {
        return Ok(Json(IntrospectResponse::inactive()));
    }
    let token_hash = hash_token(&request.token, &state.config.token_pepper)?;
    let row = sqlx::query_as::<_, (Uuid, String)>(
        "SELECT d.user_id, d.device_id
         FROM devices d
         JOIN users u ON u.id = d.user_id
         WHERE d.token_hash = $1
           AND d.revoked_at IS NULL
           AND u.disabled_at IS NULL",
    )
    .bind(token_hash)
    .fetch_optional(&state.pool)
    .await?;
    Ok(Json(match row {
        Some((user_id, device_id)) => IntrospectResponse {
            active: true,
            user_id: Some(user_id),
            device_id: Some(device_id),
        },
        None => IntrospectResponse::inactive(),
    }))
}

#[cfg(test)]
#[path = "internal_tests.rs"]
mod tests;
