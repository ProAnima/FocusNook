//! Chat and approval cards of the assistant (AS-C6). `assistant_status` exists in every
//! build so the frontend needs no build flag: without the `assistant` feature it answers
//! "not available" and the app shows no assistant tab. The other commands are registered
//! only with the feature. Errors reach the webview as codes (`AssistantError`).

use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct AssistantStatusDto {
    available: bool,
    /// `ready`, `not_configured` or `signed_out`; absent without the feature.
    #[cfg(feature = "assistant")]
    readiness: Option<crate::assistant_client::Readiness>,
}

#[cfg(not(feature = "assistant"))]
#[tauri::command]
pub(crate) fn assistant_status() -> AssistantStatusDto {
    AssistantStatusDto { available: false }
}

#[cfg(feature = "assistant")]
pub(crate) use enabled::*;

#[cfg(feature = "assistant")]
mod enabled {
    use super::AssistantStatusDto;
    use crate::assistant_client::{
        self as client, AssistantError, Connection, EventSink, TurnUpdate,
    };
    use focusnook_assistant_contracts::api::{
        Approval, ConversationMessage, ConversationSummary, DeviceEvent,
    };
    use tauri::{AppHandle, Emitter};

    #[tauri::command]
    pub(crate) fn assistant_status(app: AppHandle) -> Result<AssistantStatusDto, AssistantError> {
        Ok(AssistantStatusDto {
            available: true,
            readiness: Some(client::readiness(&app)?),
        })
    }

    /// Opens a turn; its events follow as `assistant-turn` with the same `clientTurnId`.
    #[tauri::command]
    pub(crate) async fn assistant_send(
        app: AppHandle,
        client_turn_id: String,
        conversation_id: Option<String>,
        text: String,
        local_time: String,
        utc_offset: String,
    ) -> Result<(), AssistantError> {
        let request = client::turn_request(
            &client_turn_id,
            conversation_id.as_deref(),
            &text,
            &local_time,
            &utc_offset,
        )?;
        let response = client::open_turn(&client::connection(&app)?, &request).await?;
        tauri::async_runtime::spawn(async move {
            client::forward_turn(response, client_turn_id, |update: TurnUpdate| {
                if app.emit(client::TURN_EVENT, update).is_err() {
                    log::warn!("assistant: could not pass a turn event to the window");
                }
            })
            .await;
        });
        Ok(())
    }

    #[tauri::command]
    pub(crate) async fn assistant_cancel_turn(
        app: AppHandle,
        turn_id: String,
    ) -> Result<(), AssistantError> {
        client::cancel_turn(&client::connection(&app)?, &turn_id).await
    }

    #[tauri::command]
    pub(crate) async fn assistant_conversations(
        app: AppHandle,
    ) -> Result<Vec<ConversationSummary>, AssistantError> {
        client::conversations(&client::connection(&app)?).await
    }

    #[tauri::command]
    pub(crate) async fn assistant_messages(
        app: AppHandle,
        conversation_id: String,
    ) -> Result<Vec<ConversationMessage>, AssistantError> {
        client::messages(&client::connection(&app)?, &conversation_id).await
    }

    #[tauri::command]
    pub(crate) async fn assistant_approvals(
        app: AppHandle,
    ) -> Result<Vec<Approval>, AssistantError> {
        client::approvals(&client::connection(&app)?).await
    }

    #[tauri::command]
    pub(crate) async fn assistant_decide(
        app: AppHandle,
        approval_id: String,
        decision: String,
        payload_hash: String,
    ) -> Result<Approval, AssistantError> {
        let decision = client::decision(&decision, &payload_hash)?;
        client::decide(&client::connection(&app)?, &approval_id, &decision).await
    }

    #[tauri::command]
    pub(crate) async fn assistant_cancel_approval(
        app: AppHandle,
        approval_id: String,
    ) -> Result<Approval, AssistantError> {
        client::cancel_approval(&client::connection(&app)?, &approval_id).await
    }

    /// Starts listening to card events of the account (once per process).
    #[tauri::command]
    pub(crate) fn assistant_watch(app: AppHandle) {
        client::watch(AppSink(app));
    }

    struct AppSink(AppHandle);

    impl EventSink for AppSink {
        fn connection(&self) -> Result<Connection, AssistantError> {
            client::connection(&self.0)
        }

        fn connected(&self) {
            if self.0.emit(client::CONNECTED_EVENT, ()).is_err() {
                log::warn!("assistant: could not tell the window the events reconnected");
            }
        }

        fn event(&self, event: DeviceEvent) {
            if self.0.emit(client::DEVICE_EVENT, event).is_err() {
                log::warn!("assistant: could not pass a card event to the window");
            }
        }
    }
}
