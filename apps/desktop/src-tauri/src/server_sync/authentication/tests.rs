#![allow(clippy::unwrap_used)]
use super::*;
use std::io::{Read, Write};
use std::net::TcpListener;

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

#[tokio::test]
async fn login_uses_only_the_existing_account_endpoint() {
    let body = r#"{"deviceToken":"synthetic-token","email":"existing@example.test","displayName":"Existing","userId":"synthetic-user"}"#;
    let (endpoint, worker) = response_server("200 OK", body);
    let (token, session) = authenticate_account(
        &endpoint,
        "/v1/accounts/login",
        "existing@example.test",
        "SyntheticPass123",
        None,
        "synthetic-device",
        false,
    )
    .await
    .unwrap();
    assert_eq!(token, "synthetic-token");
    assert_eq!(session.display_name, "Existing");
    let request = worker.join().unwrap();
    assert!(request.starts_with("POST /v1/accounts/login HTTP/1.1"));
    let payload: serde_json::Value =
        serde_json::from_str(request.split("\r\n\r\n").nth(1).unwrap()).unwrap();
    assert_eq!(payload["privacyAccepted"], false);
    assert_eq!(payload["deviceId"], "synthetic-device");
}

#[tokio::test]
async fn auth_decisions_use_http_status_instead_of_response_text() {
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
    ] {
        let (endpoint, worker) = response_server(status, body);
        let error = authenticate_account(
            &endpoint,
            "/v1/accounts/login",
            "existing@example.test",
            "SyntheticPass123",
            None,
            "synthetic-device",
            false,
        )
        .await
        .err()
        .unwrap();
        assert_eq!(error, expected);
        assert!(!error.to_string().contains(body));
        worker.join().unwrap();
    }
}
