//! The subset of MCP a tools-only server needs: `initialize`, `ping`, `tools/list`,
//! `tools/call`. The server keeps no state between calls, so a client that skips the
//! handshake still works.

use crate::link::{AppLink, LinkError};
use focusnook_mcp::pipe::{self, ErrorCode, PipeOp, PipeRequest, PipeResponse};
use focusnook_mcp::tools;
use serde_json::{json, Value};

/// Revisions this server answers with. A newer request gets the newest we know; the
/// client decides whether to go on.
const SUPPORTED_VERSIONS: [&str; 5] = [
    "2026-07-28",
    "2025-11-25",
    "2025-06-18",
    "2025-03-26",
    "2024-11-05",
];

const INSTRUCTIONS: &str = "FocusNook is the person's day planner. Use these tools to read their plan and, if they allowed it in FocusNook settings, to add tasks, notes and reminders. Dates are local to the person. FocusNook must be running and unlocked.";

const NOT_RUNNING: &str =
    "FocusNook is not running. Ask the person to open FocusNook and unlock it, then try again.";
const BROKEN: &str =
    "FocusNook did not answer. Ask the person to check that FocusNook is open, then try again.";

#[derive(Default)]
pub struct Session {
    client: Option<String>,
}

pub fn handle_line(session: &mut Session, link: &dyn AppLink, line: &str) -> Option<String> {
    let message: Value = match serde_json::from_str(line) {
        Ok(value) => value,
        Err(_) => return Some(error(Value::Null, -32700, "Parse error").to_string()),
    };
    // Notifications (no id) need no answer; responses from the client are not expected.
    let id = message.get("id").cloned()?;
    let method = message.get("method").and_then(Value::as_str).unwrap_or("");
    let params = message.get("params").cloned().unwrap_or(Value::Null);
    let reply = match method {
        "initialize" => initialize(session, id, &params),
        "ping" => result(id, json!({})),
        "tools/list" => list_tools(link, id),
        "tools/call" => call_tool(session, link, id, &params),
        _ => error(id, -32601, "Method not found"),
    };
    Some(reply.to_string())
}

fn initialize(session: &mut Session, id: Value, params: &Value) -> Value {
    let requested = params.get("protocolVersion").and_then(Value::as_str);
    let version = requested
        .filter(|v| SUPPORTED_VERSIONS.contains(v))
        .unwrap_or(SUPPORTED_VERSIONS[0]);
    session.client = params
        .pointer("/clientInfo/name")
        .and_then(Value::as_str)
        .map(pipe::sanitize_client_name);
    result(
        id,
        json!({
            "protocolVersion": version,
            "capabilities": { "tools": { "listChanged": false } },
            "serverInfo": {
                "name": "focusnook",
                "title": "FocusNook",
                "version": env!("CARGO_PKG_VERSION")
            },
            "instructions": INSTRUCTIONS
        }),
    )
}

fn list_tools(link: &dyn AppLink, id: Value) -> Value {
    let request = PipeRequest {
        v: pipe::PROTOCOL_VERSION,
        op: PipeOp::ListTools,
    };
    match link.send(&request) {
        Ok(PipeResponse::Ok { result: tools }) => result(id, json!({ "tools": tools })),
        // Closed or locked app: still show the read tools so the agent knows they exist;
        // calling one explains what to do.
        _ => match tools::list(|_| false, None) {
            Ok(tools) => result(id, json!({ "tools": tools })),
            Err(_) => error(id, -32603, "Internal error"),
        },
    }
}

fn call_tool(session: &Session, link: &dyn AppLink, id: Value, params: &Value) -> Value {
    let Some(name) = params.get("name").and_then(Value::as_str) else {
        return error(id, -32602, "Invalid params: name is required");
    };
    let arguments = params
        .get("arguments")
        .cloned()
        .unwrap_or_else(|| json!({}));
    let request = PipeRequest {
        v: pipe::PROTOCOL_VERSION,
        op: PipeOp::CallTool {
            client: session
                .client
                .clone()
                .unwrap_or_else(|| "unknown".to_string()),
            name: name.to_string(),
            arguments,
        },
    };
    match link.send(&request) {
        Ok(PipeResponse::Ok { result: value }) => result(id, tool_ok(value)),
        Ok(PipeResponse::Error {
            code: ErrorCode::UnknownTool,
            ..
        }) => error(id, -32602, "Unknown tool"),
        Ok(PipeResponse::Error { message, .. }) => result(id, tool_error(&message)),
        Err(LinkError::NotRunning) => result(id, tool_error(NOT_RUNNING)),
        Err(LinkError::Broken) => result(id, tool_error(BROKEN)),
    }
}

fn tool_ok(value: Value) -> Value {
    let text = value.to_string();
    json!({
        "content": [{ "type": "text", "text": text }],
        "structuredContent": value,
        "isError": false
    })
}

fn tool_error(message: &str) -> Value {
    json!({ "content": [{ "type": "text", "text": message }], "isError": true })
}

fn result(id: Value, value: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": value })
}

fn error(id: Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;
    use std::cell::RefCell;

    struct FakeLink {
        answer: Result<PipeResponse, LinkError>,
        seen: RefCell<Vec<PipeRequest>>,
    }

    impl AppLink for FakeLink {
        fn send(&self, request: &PipeRequest) -> Result<PipeResponse, LinkError> {
            self.seen.borrow_mut().push(request.clone());
            self.answer.clone()
        }
    }

    fn link(answer: Result<PipeResponse, LinkError>) -> FakeLink {
        FakeLink {
            answer,
            seen: RefCell::new(Vec::new()),
        }
    }

    fn run(session: &mut Session, link: &FakeLink, message: Value) -> Value {
        serde_json::from_str(&handle_line(session, link, &message.to_string()).unwrap()).unwrap()
    }

    #[test]
    fn initialize_echoes_a_known_version_and_keeps_the_client_name() {
        let mut session = Session::default();
        let app = link(Err(LinkError::NotRunning));
        let reply = run(
            &mut session,
            &app,
            json!({"jsonrpc":"2.0","id":1,"method":"initialize",
            "params":{"protocolVersion":"2025-06-18","clientInfo":{"name":"claude-code\n","version":"2"}}}),
        );
        assert_eq!(reply["result"]["protocolVersion"], "2025-06-18");
        assert_eq!(
            reply["result"]["capabilities"]["tools"]["listChanged"],
            false
        );
        assert_eq!(session.client.as_deref(), Some("claude-code"));
        let newer = run(
            &mut session,
            &app,
            json!({"jsonrpc":"2.0","id":2,"method":"initialize",
            "params":{"protocolVersion":"2099-01-01"}}),
        );
        assert_eq!(newer["result"]["protocolVersion"], SUPPORTED_VERSIONS[0]);
    }

    #[test]
    fn notifications_get_no_answer_and_bad_json_gets_parse_error() {
        let mut session = Session::default();
        let app = link(Err(LinkError::NotRunning));
        let line = json!({"jsonrpc":"2.0","method":"notifications/initialized"}).to_string();
        assert!(handle_line(&mut session, &app, &line).is_none());
        let reply: Value =
            serde_json::from_str(&handle_line(&mut session, &app, "{oops").unwrap()).unwrap();
        assert_eq!(reply["error"]["code"], -32700);
    }

    #[test]
    fn closed_app_still_lists_read_tools_and_explains_on_call() {
        let mut session = Session::default();
        let app = link(Err(LinkError::NotRunning));
        let list = run(
            &mut session,
            &app,
            json!({"jsonrpc":"2.0","id":1,"method":"tools/list"}),
        );
        assert_eq!(list["result"]["tools"].as_array().unwrap().len(), 3);
        let call = run(
            &mut session,
            &app,
            json!({"jsonrpc":"2.0","id":2,"method":"tools/call",
            "params":{"name":"plan_items_list","arguments":{"from":"2026-12-15","to":"2026-12-15"}}}),
        );
        assert_eq!(call["result"]["isError"], true);
        assert_eq!(call["result"]["content"][0]["text"], NOT_RUNNING);
    }

    #[test]
    fn call_forwards_name_arguments_and_client_and_wraps_the_result() {
        let mut session = Session {
            client: Some("codex".into()),
        };
        let app = link(Ok(PipeResponse::Ok {
            result: json!({"item": {"id": "1"}}),
        }));
        let call = run(
            &mut session,
            &app,
            json!({"jsonrpc":"2.0","id":7,"method":"tools/call",
            "params":{"name":"plan_items_create","arguments":{"title":"t","planDate":"2026-12-16"}}}),
        );
        assert_eq!(call["id"], 7);
        assert_eq!(call["result"]["isError"], false);
        assert_eq!(call["result"]["structuredContent"]["item"]["id"], "1");
        let seen = app.seen.borrow();
        assert_eq!(
            seen[0].op,
            PipeOp::CallTool {
                client: "codex".into(),
                name: "plan_items_create".into(),
                arguments: json!({"title":"t","planDate":"2026-12-16"}),
            }
        );
    }

    #[test]
    fn app_errors_become_tool_errors_except_unknown_tool() {
        let mut session = Session::default();
        let denied = link(Ok(PipeResponse::Error {
            code: ErrorCode::NotPermitted,
            message: "not allowed".into(),
        }));
        let call = run(
            &mut session,
            &denied,
            json!({"jsonrpc":"2.0","id":1,"method":"tools/call",
            "params":{"name":"notes_create","arguments":{"body":"b"}}}),
        );
        assert_eq!(call["result"]["isError"], true);
        assert_eq!(call["result"]["content"][0]["text"], "not allowed");
        let unknown = link(Ok(PipeResponse::Error {
            code: ErrorCode::UnknownTool,
            message: "x".into(),
        }));
        let call = run(
            &mut session,
            &unknown,
            json!({"jsonrpc":"2.0","id":2,"method":"tools/call",
            "params":{"name":"plan_items_delete"}}),
        );
        assert_eq!(call["error"]["code"], -32602);
    }
}
