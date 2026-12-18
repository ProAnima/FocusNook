//! One turn of the chat: `POST /v1/turns` and its event stream, passed to the webview as
//! `assistant-turn` events tagged with the client's turn id. A stream that ends without
//! `turn_completed` or `turn_failed` is reported as lost: the turn may still finish on the
//! server, so the webview reloads the conversation instead of guessing.

use super::error::AssistantError;
use super::http::Connection;
use super::stream::{read_events, Typed};
use focusnook_assistant_contracts::api::{TurnEvent, UserTurnRequest};
use serde::Serialize;

pub(crate) const TURN_EVENT: &str = "assistant-turn";

#[derive(Serialize, Clone, Debug)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum TurnUpdate {
    Event {
        client_turn_id: String,
        event: TurnEvent,
    },
    Lost {
        client_turn_id: String,
    },
}

/// Opens the turn; refusals (a repeat, the daily budget, a busy conversation) come back
/// here, before any event.
pub(crate) async fn open(
    connection: &Connection,
    request: &UserTurnRequest,
) -> Result<reqwest::Response, AssistantError> {
    connection.post_stream("/v1/turns", request).await
}

/// Passes the events of an opened turn on, then `Lost` if it never ended.
pub(crate) async fn forward(
    response: reqwest::Response,
    client_turn_id: String,
    mut emit: impl FnMut(TurnUpdate),
) {
    let mut ended = false;
    read_events::<TurnEvent>(response, |Typed { kind, event }| {
        ended |= kind == "turn_completed" || kind == "turn_failed";
        emit(TurnUpdate::Event {
            client_turn_id: client_turn_id.clone(),
            event,
        });
    })
    .await;
    if !ended {
        log::warn!("assistant: a turn stream ended before the turn did");
        emit(TurnUpdate::Lost { client_turn_id });
    }
}
