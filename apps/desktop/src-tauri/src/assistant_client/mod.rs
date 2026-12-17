//! Client of the assistant core API (AS-C5) behind the `assistant` feature (AS-C6): the
//! chat and the approval cards. The assistant accepts the device token of the sync account
//! (AS-F4); it is read here and never handed to the webview. Requests and answers are the
//! generated contract types (ADR 0010), so nothing off-contract crosses in either direction.

mod error;
mod events;
mod http;
#[cfg(test)]
mod http_tests;
#[cfg(test)]
mod live_tests;
mod requests;
mod sse;
mod stream;
mod turns;

pub(crate) use error::AssistantError;
pub(crate) use events::{watch, EventSink, CONNECTED_EVENT, DEVICE_EVENT};
pub(crate) use http::Connection;
pub(crate) use requests::*;
pub(crate) use turns::{forward as forward_turn, open as open_turn, TurnUpdate, TURN_EVENT};

use crate::{config, db, profiles, server_sync};
use serde::Serialize;
use tauri::Manager;

/// Where the person stands, shown before any request.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Readiness {
    Ready,
    /// No assistant address in this installation.
    NotConfigured,
    /// The active profile has no sync account: the assistant needs one.
    SignedOut,
}

pub(crate) fn readiness(app: &tauri::AppHandle) -> Result<Readiness, AssistantError> {
    match connection(app) {
        Ok(_) => Ok(Readiness::Ready),
        Err(AssistantError::NotConfigured) => Ok(Readiness::NotConfigured),
        Err(AssistantError::SignedOut) => Ok(Readiness::SignedOut),
        Err(other) => Err(other),
    }
}

/// The address from `sync_providers.json` and the token of the active profile.
pub(crate) fn connection(app: &tauri::AppHandle) -> Result<Connection, AssistantError> {
    let endpoint = endpoint_of(
        app.state::<config::SyncProvidersConfig>()
            .assistant_endpoint
            .as_deref(),
    )?;
    let profiles_state = app.state::<profiles::ProfilesState>();
    let profile_id =
        profiles::active_profile_id(&profiles_state).map_err(|_| AssistantError::Unavailable)?;
    if profiles::is_local_only(&profiles_state, &profile_id)
        .map_err(|_| AssistantError::Unavailable)?
    {
        return Err(AssistantError::SignedOut);
    }
    let db = app.state::<db::Db>();
    let token = {
        let conn = db.0.lock().map_err(|_| AssistantError::Unavailable)?;
        server_sync::device_token(Some(&conn), &profile_id)
            .map_err(|_| AssistantError::Unavailable)?
    };
    let token = token.ok_or(AssistantError::SignedOut)?;
    Ok(Connection::new(endpoint, token))
}

/// Same rules as the sync address: https, or http only to this machine.
fn endpoint_of(raw: Option<&str>) -> Result<String, AssistantError> {
    let raw = raw.ok_or(AssistantError::NotConfigured)?;
    server_sync::normalize_endpoint(raw).map_err(|_| AssistantError::NotConfigured)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_address_must_be_https_or_local() {
        assert_eq!(endpoint_of(None), Err(AssistantError::NotConfigured));
        assert_eq!(
            endpoint_of(Some("http://assistant.example")),
            Err(AssistantError::NotConfigured)
        );
        assert_eq!(
            endpoint_of(Some("https://assistant.example/")),
            Ok("https://assistant.example".to_string())
        );
        assert_eq!(
            endpoint_of(Some("http://127.0.0.1:8787")),
            Ok("http://127.0.0.1:8787".to_string())
        );
    }
}
