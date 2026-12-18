#![allow(clippy::unwrap_used)]
use super::*;
use std::io::{Read, Write};
use std::net::TcpListener;

const EMAIL: &str = "existing@example.test";
const PASSWORD: &str = "SyntheticPass123";

fn response_server(status: &str, body: &str) -> (String, std::thread::JoinHandle<String>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let endpoint = format!("http://{}", listener.local_addr().unwrap());
    let response = format!("HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
    let worker = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        stream
            .set_read_timeout(Some(std::time::Duration::from_secs(5)))
            .unwrap();
        let mut bytes = Vec::new();
        let mut buffer = [0; 4096];
        loop {
            let count = stream.read(&mut buffer).unwrap();
            bytes.extend_from_slice(&buffer[..count]);
            if let Some(end) = bytes.windows(4).position(|chunk| chunk == b"\r\n\r\n") {
                let headers = String::from_utf8_lossy(&bytes[..end]).to_ascii_lowercase();
                let length: usize = headers
                    .lines()
                    .find_map(|line| line.strip_prefix("content-length: "))
                    .unwrap()
                    .parse()
                    .unwrap();
                if bytes.len() >= end + 4 + length {
                    break;
                }
            }
            assert!(count > 0);
        }
        stream.write_all(response.as_bytes()).unwrap();
        String::from_utf8(bytes).unwrap()
    });
    (endpoint, worker)
}

fn account_body(wrapped: &str) -> String {
    serde_json::json!({
        "deviceToken": "synthetic-token", "email": EMAIL, "displayName": "Existing",
        "userId": "synthetic-user", "wrappedDataKey": wrapped, "kdfVersion": KDF_VERSION
    })
    .to_string()
}

fn sent_json(request: &str) -> serde_json::Value {
    serde_json::from_str(request.split("\r\n\r\n").nth(1).unwrap()).unwrap()
}

#[tokio::test]
async fn login_sends_the_auth_key_not_the_password_and_unwraps_the_data_key() {
    let keys = PasswordKeys::derive(EMAIL, PASSWORD).unwrap();
    let data_key = DataKey::generate();
    let (endpoint, worker) =
        response_server("200 OK", &account_body(&keys.wrap(&data_key).unwrap()));
    let account = authenticate_account(
        &endpoint,
        AccountAction::Login,
        EMAIL,
        PASSWORD,
        "synthetic-device",
    )
    .await
    .unwrap();
    assert_eq!(account.token, "synthetic-token");
    assert_eq!(account.session.display_name, "Existing");
    assert_eq!(account.data_key, data_key.to_hex());
    let request = worker.join().unwrap();
    assert!(request.starts_with("POST /v1/accounts/login HTTP/1.1"));
    assert!(!request.contains(PASSWORD));
    let payload = sent_json(&request);
    assert_eq!(payload["authKey"], keys.auth_key());
    assert!(payload.get("password").is_none());
    assert_eq!(payload["wrappedDataKey"], serde_json::Value::Null);
    assert_eq!(payload["privacyAccepted"], false);
    assert_eq!(payload["deviceId"], "synthetic-device");
}

#[tokio::test]
async fn register_creates_a_data_key_and_sends_it_only_wrapped() {
    let (endpoint, worker) = response_server("200 OK", &account_body("ignored-by-register"));
    let register = AccountAction::Register {
        display_name: Some("Existing"),
    };
    let account = authenticate_account(&endpoint, register, EMAIL, PASSWORD, "synthetic-device")
        .await
        .unwrap();
    let request = worker.join().unwrap();
    assert!(request.starts_with("POST /v1/accounts/register HTTP/1.1"));
    assert!(!request.contains(PASSWORD) && !request.contains(&account.data_key));
    let payload = sent_json(&request);
    assert_eq!(payload["kdfVersion"], KDF_VERSION);
    assert_eq!(payload["privacyAccepted"], true);
    let keys = PasswordKeys::derive(EMAIL, PASSWORD).unwrap();
    let unwrapped = keys
        .unwrap(payload["wrappedDataKey"].as_str().unwrap())
        .unwrap();
    assert_eq!(unwrapped.to_hex(), account.data_key);
}

#[tokio::test]
async fn a_short_new_password_is_refused_before_any_request() {
    let register = AccountAction::Register { display_name: None };
    let error = authenticate_account("http://127.0.0.1:1", register, EMAIL, "abcde", "device")
        .await
        .err()
        .unwrap();
    assert_eq!(error, AuthenticationError::PasswordRejected);
}

#[tokio::test]
async fn auth_decisions_use_status_and_error_code_instead_of_response_text() {
    for (status, body, expected) in [
        (
            "401 Unauthorized",
            "{\"error\":\"HTTP 500\"}",
            AuthenticationError::Unauthorized,
        ),
        (
            "503 Service Unavailable",
            "{\"error\":\"HTTP 401\"}",
            AuthenticationError::HttpStatus(503),
        ),
        (
            "200 OK",
            "sensitive response omitted",
            AuthenticationError::InvalidResponse,
        ),
        (
            "409 Conflict",
            "{\"error\":\"account_reset_required\",\"message\":\"anything\"}",
            AuthenticationError::AccountResetRequired,
        ),
        (
            "409 Conflict",
            "{\"error\":\"conflict\",\"message\":\"account_reset_required\"}",
            AuthenticationError::HttpStatus(409),
        ),
    ] {
        let (endpoint, worker) = response_server(status, body);
        let error =
            authenticate_account(&endpoint, AccountAction::Login, EMAIL, PASSWORD, "device")
                .await
                .err()
                .unwrap();
        assert_eq!(error, expected);
        assert!(!error.to_string().contains(body));
        worker.join().unwrap();
    }
}

#[tokio::test]
async fn a_wrapped_key_the_password_cannot_open_is_an_invalid_response() {
    let other = PasswordKeys::derive(EMAIL, "another password").unwrap();
    let wrapped = other.wrap(&DataKey::generate()).unwrap();
    let (endpoint, worker) = response_server("200 OK", &account_body(&wrapped));
    let error = authenticate_account(&endpoint, AccountAction::Login, EMAIL, PASSWORD, "device")
        .await
        .err()
        .unwrap();
    assert_eq!(error, AuthenticationError::InvalidResponse);
    worker.join().unwrap();
}

#[test]
fn login_is_resent_after_any_transport_failure_registration_only_before_connecting() {
    let register = AccountAction::Register { display_name: None };
    assert!(should_retry(AccountAction::Login, false, 1));
    assert!(should_retry(AccountAction::Login, true, 2));
    assert!(should_retry(register, true, 1));
    assert!(!should_retry(register, false, 1));
    assert!(!should_retry(AccountAction::Login, true, 3));
}
