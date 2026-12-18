//! The client against a real HTTP server on 127.0.0.1 (tiny_http) with canned answers:
//! the token goes in the header, turn events come through in order, a cut stream is
//! "lost", refusals become codes and off-contract answers are refused.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use super::*;
use focusnook_assistant_contracts::api::DeviceEvent;
use std::sync::{Arc, Mutex};

const TURN: &str = "0193a7c2-5b1e-7c3d-9f00-0000000000aa";
const CONVERSATION: &str = "0193a7c2-5b1e-7c3d-9f00-1234567890ab";

type Seen = Arc<Mutex<Vec<(String, Option<String>, String)>>>;

/// Answers requests in order with (status, content type, body); records method+path,
/// the Authorization header and the body of each.
fn server(answers: Vec<(u16, &'static str, String)>) -> (String, Seen) {
    let http = tiny_http::Server::http("127.0.0.1:0").unwrap();
    let base = format!("http://{}", http.server_addr().to_ip().unwrap());
    let seen: Seen = Arc::default();
    let log = seen.clone();
    std::thread::spawn(move || {
        for (status, content_type, body) in answers {
            let Ok(mut request) = http.recv() else { return };
            let auth = request
                .headers()
                .iter()
                .find(|h| h.field.equiv("authorization"))
                .map(|h| h.value.to_string());
            let mut sent = String::new();
            let _ = std::io::Read::read_to_string(request.as_reader(), &mut sent);
            log.lock().unwrap().push((
                format!("{} {}", request.method(), request.url()),
                auth,
                sent,
            ));
            let header = tiny_http::Header::from_bytes("content-type", content_type).unwrap();
            let response = tiny_http::Response::from_string(body)
                .with_status_code(status)
                .with_header(header);
            let _ = request.respond(response);
        }
    });
    (base, seen)
}

fn sse(events: &[&str]) -> String {
    events
        .iter()
        .map(|e| format!(": ping\n\ndata: {e}\n\n"))
        .collect()
}

fn started() -> String {
    format!(r#"{{"type":"turn_started","turnId":"{TURN}","conversationId":"{CONVERSATION}"}}"#)
}
fn delta(text: &str) -> String {
    format!(r#"{{"type":"text_delta","turnId":"{TURN}","text":"{text}"}}"#)
}
fn completed() -> String {
    format!(r#"{{"type":"turn_completed","turnId":"{TURN}","stopReason":"end_turn"}}"#)
}

async fn run_turn(base: String) -> Vec<serde_json::Value> {
    let connection = Connection::new(base, "device-token".into());
    let request = turn_request(TURN, None, "Привет", "2026-12-17T10:00", "+03:00").unwrap();
    let response = open_turn(&connection, &request).await.unwrap();
    let mut updates = Vec::new();
    forward_turn(response, TURN.into(), |u| {
        updates.push(serde_json::to_value(u).unwrap())
    })
    .await;
    updates
}

#[tokio::test]
async fn a_turn_streams_in_order_with_the_device_token() {
    let body = sse(&[&started(), &delta("При"), &delta("вет"), &completed()]);
    let (base, seen) = server(vec![(200, "text/event-stream", body)]);
    let updates = run_turn(base).await;
    let kinds: Vec<_> = updates.iter().map(|u| u["event"]["type"].clone()).collect();
    assert_eq!(
        kinds,
        ["turn_started", "text_delta", "text_delta", "turn_completed"]
    );
    assert_eq!(updates[0]["kind"], "event");
    assert_eq!(updates[0]["clientTurnId"], TURN);
    let (route, auth, sent) = seen.lock().unwrap()[0].clone();
    assert_eq!(route, "POST /v1/turns");
    assert_eq!(auth.as_deref(), Some("Bearer device-token"));
    let sent: serde_json::Value = serde_json::from_str(&sent).unwrap();
    assert_eq!(sent["clientTurnId"], TURN);
    assert_eq!(sent["utcOffset"], "+03:00");
}

#[tokio::test]
async fn a_stream_cut_before_the_end_is_lost() {
    let (base, _) = server(vec![(
        200,
        "text/event-stream",
        sse(&[&started(), &delta("При")]),
    )]);
    let updates = run_turn(base).await;
    assert_eq!(updates.last().unwrap()["kind"], "lost");
    assert_eq!(updates.len(), 3);
}

#[tokio::test]
async fn refusals_are_codes() {
    let (base, _) = server(vec![
        (
            429,
            "application/json",
            r#"{"error":"quota_exceeded"}"#.into(),
        ),
        (409, "application/json", r#"{"error":"conflict"}"#.into()),
        (
            401,
            "application/json",
            r#"{"error":"unauthenticated"}"#.into(),
        ),
    ]);
    let connection = Connection::new(base, "t".into());
    let request = turn_request(TURN, None, "Привет", "2026-12-17T10:00", "+03:00").unwrap();
    for expected in [
        AssistantError::QuotaExceeded,
        AssistantError::Conflict,
        AssistantError::Unauthenticated,
    ] {
        assert_eq!(open_turn(&connection, &request).await.err(), Some(expected));
    }
}

#[tokio::test]
async fn answers_must_match_the_contract() {
    let good = format!(
        r#"[{{"id":"{CONVERSATION}","title":"Отчёт","createdAt":"2026-12-17T07:00:00.000Z","updatedAt":"2026-12-17T07:01:00.000Z"}}]"#
    );
    let (base, _) = server(vec![
        (200, "application/json", good),
        (200, "application/json", r#"[{"id":"not-an-id"}]"#.into()),
    ]);
    let connection = Connection::new(base.clone(), "t".into());
    let list = conversations(&connection).await.unwrap();
    assert_eq!(list.len(), 1);
    assert_eq!(
        conversations(&connection).await.err(),
        Some(AssistantError::BadResponse)
    );
    let offline = Connection::new("http://127.0.0.1:9".into(), "t".into());
    assert_eq!(
        approvals(&offline).await.err(),
        Some(AssistantError::Unavailable)
    );
}

struct TestSink {
    connection: Connection,
    log: Arc<Mutex<Vec<String>>>,
}

impl EventSink for TestSink {
    fn connection(&self) -> Result<Connection, AssistantError> {
        Ok(self.connection.clone())
    }
    fn connected(&self) {
        self.log.lock().unwrap().push("connected".into());
    }
    fn event(&self, event: DeviceEvent) {
        let value = serde_json::to_value(event).unwrap();
        let state = value["approval"]["state"]
            .as_str()
            .unwrap_or("?")
            .to_string();
        self.log.lock().unwrap().push(state);
    }
}

#[tokio::test]
async fn device_events_reach_the_sink_and_a_closed_stream_reports_closed() {
    let approval = |state: &str| {
        format!(
            r#"{{"type":"approval_updated","approval":{{"id":"{TURN}","tool":"email_send","riskClass":"outbound","origin":"user","preview":"to: a@b.c","payloadHash":"{}","state":"{state}","createdAt":"2026-12-17T07:00:00.000Z","expiresAt":"2026-12-18T07:00:00.000Z"}}}}"#,
            "a".repeat(64)
        )
    };
    let body = sse(&[
        &approval("approved"),
        r#"{"type":"text_delta"}"#,
        &approval("done"),
    ]);
    let (base, seen) = server(vec![(200, "text/event-stream", body)]);
    let log = Arc::default();
    let sink = TestSink {
        connection: Connection::new(base, "device-token".into()),
        log: Arc::clone(&log),
    };
    let end = events::watch_once_for_test(&sink).await;
    assert_eq!(end, Ok(stream::StreamEnd::Closed));
    assert_eq!(*log.lock().unwrap(), ["connected", "approved", "done"]);
    assert_eq!(seen.lock().unwrap()[0].0, "GET /v1/events");
}
