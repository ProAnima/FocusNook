//! One request per connection: the bridge writes one JSON line, the app answers with one
//! JSON line and closes. Requests are small; anything longer than `MAX_LINE_BYTES` is
//! refused by both sides.

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Bumped on any incompatible change; the app refuses other versions with `bad_request`.
pub const PROTOCOL_VERSION: u32 = 1;
pub const MAX_LINE_BYTES: usize = 256 * 1024;
/// `clientInfo.name` is untrusted text, shown to the person only as a label.
pub const MAX_CLIENT_NAME_CHARS: usize = 64;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PipeRequest {
    pub v: u32,
    #[serde(flatten)]
    pub op: PipeOp,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum PipeOp {
    ListTools,
    CallTool {
        client: String,
        name: String,
        arguments: Value,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum PipeResponse {
    Ok { result: Value },
    Error { code: ErrorCode, message: String },
}

/// Decisions are made on the code; `message` is English text meant for the agent.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorCode {
    /// The app is open but no profile is unlocked.
    Locked,
    /// The person has not allowed agents to add this kind of record.
    NotPermitted,
    InvalidArguments,
    RateLimited,
    UnknownTool,
    BadRequest,
    Internal,
}

/// Pipe name for the current OS user. The name is hashed so it does not show the user
/// name in the machine-wide pipe namespace; the pipe ACL, not the name, keeps other
/// users out.
pub fn pipe_name(user_key: &str) -> String {
    format!(
        r"\\.\pipe\focusnook-mcp-{:016x}",
        fnv1a64(user_key.as_bytes())
    )
}

/// `DOMAIN\user` from the environment Windows sets for every process of a session.
pub fn current_user_key() -> String {
    let domain = std::env::var("USERDOMAIN").unwrap_or_default();
    let user = std::env::var("USERNAME").unwrap_or_default();
    format!("{domain}\\{user}")
}

/// Keeps printable characters only and caps the length.
pub fn sanitize_client_name(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .filter(|c| !c.is_control())
        .take(MAX_CLIENT_NAME_CHARS)
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        "unknown".to_string()
    } else {
        trimmed.to_string()
    }
}

fn fnv1a64(bytes: &[u8]) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in bytes {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;
    use serde_json::json;

    #[test]
    fn request_wire_format_is_stable() {
        let request = PipeRequest {
            v: PROTOCOL_VERSION,
            op: PipeOp::CallTool {
                client: "claude-code".into(),
                name: "plan_items_create".into(),
                arguments: json!({"title": "t", "planDate": "2026-12-16"}),
            },
        };
        let wire = serde_json::to_value(&request).unwrap();
        assert_eq!(
            wire,
            json!({"v": 1, "op": "call_tool", "client": "claude-code",
                   "name": "plan_items_create",
                   "arguments": {"title": "t", "planDate": "2026-12-16"}})
        );
        assert_eq!(
            serde_json::from_value::<PipeRequest>(wire).unwrap(),
            request
        );
        let list = serde_json::to_value(PipeRequest {
            v: 1,
            op: PipeOp::ListTools,
        })
        .unwrap();
        assert_eq!(list, json!({"v": 1, "op": "list_tools"}));
    }

    #[test]
    fn response_wire_format_is_stable() {
        let error = PipeResponse::Error {
            code: ErrorCode::NotPermitted,
            message: "m".into(),
        };
        assert_eq!(
            serde_json::to_value(&error).unwrap(),
            json!({"status": "error", "code": "not_permitted", "message": "m"})
        );
    }

    #[test]
    fn pipe_name_hides_the_user_and_is_per_user() {
        let a = pipe_name("PC\\Ян");
        assert!(a.starts_with(r"\\.\pipe\focusnook-mcp-"));
        assert!(!a.contains("Ян"));
        assert_ne!(a, pipe_name("PC\\other"));
        assert_eq!(a, pipe_name("PC\\Ян"));
    }

    #[test]
    fn client_name_is_sanitized() {
        assert_eq!(sanitize_client_name("claude-code"), "claude-code");
        assert_eq!(sanitize_client_name("a\u{1b}[31mb\n"), "a[31mb");
        assert_eq!(sanitize_client_name("   "), "unknown");
        assert_eq!(sanitize_client_name(&"x".repeat(200)).chars().count(), 64);
    }
}
