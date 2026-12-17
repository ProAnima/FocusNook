//! The assistant's routes, one function each. Input from the webview is turned into a
//! contract type first: an id that is not a canonical UUID, empty text or a malformed clock
//! is refused here and never reaches the network.

use super::error::AssistantError;
use super::http::Connection;
use focusnook_assistant_contracts::api::{
    Approval, ApprovalDecision, ConversationMessage, ConversationSummary, UserTurnRequest,
};
use serde::de::DeserializeOwned;
use serde_json::json;

fn contract<T: DeserializeOwned>(value: serde_json::Value) -> Result<T, AssistantError> {
    serde_json::from_value(value).map_err(|_| AssistantError::InvalidRequest)
}

/// An id for a path: the contract's `Id` (lower-case UUID), so it cannot alter the path.
pub(crate) fn checked_id(id: &str) -> Result<String, AssistantError> {
    let valid = id.len() == 36
        && id.chars().enumerate().all(|(at, c)| match at {
            8 | 13 | 18 | 23 => c == '-',
            _ => c.is_ascii_digit() || ('a'..='f').contains(&c),
        });
    valid
        .then(|| id.to_string())
        .ok_or(AssistantError::InvalidRequest)
}

pub(crate) fn turn_request(
    client_turn_id: &str,
    conversation_id: Option<&str>,
    text: &str,
    local_time: &str,
    utc_offset: &str,
) -> Result<UserTurnRequest, AssistantError> {
    let mut value = json!({
        "clientTurnId": client_turn_id,
        "text": text,
        "localTime": local_time,
        "utcOffset": utc_offset,
    });
    if let Some(id) = conversation_id {
        value["conversationId"] = json!(id);
    }
    contract(value)
}

pub(crate) fn decision(
    choice: &str,
    payload_hash: &str,
) -> Result<ApprovalDecision, AssistantError> {
    contract(json!({ "decision": choice, "payloadHash": payload_hash }))
}

pub(crate) async fn conversations(
    connection: &Connection,
) -> Result<Vec<ConversationSummary>, AssistantError> {
    connection.get("/v1/conversations").await
}

pub(crate) async fn messages(
    connection: &Connection,
    conversation_id: &str,
) -> Result<Vec<ConversationMessage>, AssistantError> {
    let id = checked_id(conversation_id)?;
    connection
        .get(&format!("/v1/conversations/{id}/messages"))
        .await
}

pub(crate) async fn cancel_turn(
    connection: &Connection,
    turn_id: &str,
) -> Result<(), AssistantError> {
    let id = checked_id(turn_id)?;
    connection
        .post_empty(&format!("/v1/turns/{id}/cancel"))
        .await
}

pub(crate) async fn approvals(connection: &Connection) -> Result<Vec<Approval>, AssistantError> {
    connection.get("/v1/approvals").await
}

pub(crate) async fn decide(
    connection: &Connection,
    approval_id: &str,
    decision: &ApprovalDecision,
) -> Result<Approval, AssistantError> {
    let id = checked_id(approval_id)?;
    connection
        .post(&format!("/v1/approvals/{id}/decision"), Some(decision))
        .await
}

pub(crate) async fn cancel_approval(
    connection: &Connection,
    approval_id: &str,
) -> Result<Approval, AssistantError> {
    let id = checked_id(approval_id)?;
    connection
        .post::<(), _>(&format!("/v1/approvals/{id}/cancel"), None)
        .await
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "0193a7c2-5b1e-7c3d-9f00-0000000000aa";

    #[test]
    fn ids_are_canonical_or_refused() {
        assert_eq!(checked_id(ID), Ok(ID.to_string()));
        for bad in [
            "../approvals",
            "0193A7C2-5B1E-7C3D-9F00-0000000000AA",
            "urn:uuid:0193a7c2-5b1e-7c3d-9f00-0000000000aa",
            "",
        ] {
            assert_eq!(
                checked_id(bad),
                Err(AssistantError::InvalidRequest),
                "{bad}"
            );
        }
    }

    #[test]
    fn requests_follow_the_contract() {
        assert!(turn_request(ID, None, "Привет", "2026-12-17T10:00", "+03:00").is_ok());
        assert!(turn_request(ID, Some(ID), "Привет", "2026-12-17T10:00", "-05:30").is_ok());
        let refused = [
            turn_request(ID, None, "", "2026-12-17T10:00", "+03:00"),
            turn_request(ID, None, "Привет", "17.12.2026 10:00", "+03:00"),
            turn_request(ID, None, "Привет", "2026-12-17T10:00", "+15:00"),
            turn_request("x", None, "Привет", "2026-12-17T10:00", "+03:00"),
            turn_request(ID, Some("X"), "Привет", "2026-12-17T10:00", "+03:00"),
        ];
        assert!(refused
            .iter()
            .all(|result| result.as_ref().err() == Some(&AssistantError::InvalidRequest)));
        assert!(decision("approve", &"a".repeat(64)).is_ok());
        assert!(decision("maybe", &"a".repeat(64)).is_err());
        assert!(decision("reject", "short").is_err());
    }
}
