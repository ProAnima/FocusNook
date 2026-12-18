//! By hand only (never in CI): the client against a running assistant core and sync
//! server, e.g. the local stand of `docs/assistant-roadmap.md` (AS-C6). Spends the model
//! tokens of the account behind the token.
//!   FOCUSNOOK_ASSISTANT_LIVE_ENDPOINT=http://127.0.0.1:8787 FOCUSNOOK_ASSISTANT_LIVE_TOKEN=... \
//!     cargo test --features assistant live_ -- --ignored --nocapture
//! Prints event kinds and counts only, never the text.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use super::*;

fn live_connection() -> Connection {
    let endpoint = std::env::var("FOCUSNOOK_ASSISTANT_LIVE_ENDPOINT").expect("endpoint");
    let token = std::env::var("FOCUSNOOK_ASSISTANT_LIVE_TOKEN").expect("token");
    Connection::new(endpoint, token)
}

#[tokio::test]
#[ignore = "needs a running assistant; by hand"]
async fn live_turn_then_history() {
    let connection = live_connection();
    let client_turn_id = uuid::Uuid::now_v7().to_string();
    let request = turn_request(
        &client_turn_id,
        None,
        "Ответь одним словом: какой сегодня день недели?",
        "2026-12-17T19:30",
        "+03:00",
    )
    .unwrap();
    let response = open_turn(&connection, &request).await.unwrap();
    let mut kinds = Vec::new();
    let mut conversation = None;
    forward_turn(response, client_turn_id.clone(), |update| {
        let value = serde_json::to_value(update).unwrap();
        let kind = value["event"]["type"]
            .as_str()
            .unwrap_or("lost")
            .to_string();
        if let Some(id) = value["event"]["conversationId"].as_str() {
            conversation = Some(id.to_string());
        }
        kinds.push(kind);
    })
    .await;
    println!("events: {kinds:?}");
    assert_eq!(kinds.first().map(String::as_str), Some("turn_started"));
    assert_eq!(kinds.last().map(String::as_str), Some("turn_completed"));

    let conversation = conversation.expect("turn_started names the conversation");
    let listed = conversations(&connection).await.unwrap();
    assert!(listed.iter().any(|c| c.id.to_string() == conversation));
    let history = messages(&connection, &conversation).await.unwrap();
    println!("history: {} messages", history.len());
    assert_eq!(history.len(), 2);

    // A repeat of the same turn is refused with a code, not replayed.
    let again = open_turn(&connection, &request).await;
    println!("repeat: {:?}", again.as_ref().err());
    assert!(matches!(again, Err(AssistantError::Conflict)));
    println!(
        "open approvals: {}",
        approvals(&connection).await.unwrap().len()
    );
}
