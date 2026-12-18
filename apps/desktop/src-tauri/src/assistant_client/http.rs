//! HTTP to the assistant core: JSON requests and the two event streams. Every request
//! carries the device token; responses are read into the contract types, so an answer
//! that does not match the contract never reaches the webview.

use super::error::AssistantError;
use serde::de::DeserializeOwned;
use serde::Serialize;
use std::time::Duration;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(30);
/// The server sends a heartbeat every 25 s; a longer silence is a dead connection.
const STREAM_READ_TIMEOUT: Duration = Duration::from_secs(60);
/// A JSON answer larger than this is not one the assistant gives (lists are capped at 100).
const MAX_JSON_BYTES: usize = 4 * 1024 * 1024;

/// Where the assistant is and the token it accepts. The token is not printed by `Debug`.
#[derive(Clone)]
pub(crate) struct Connection {
    endpoint: String,
    token: String,
}

impl std::fmt::Debug for Connection {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Connection")
            .field("endpoint", &self.endpoint)
            .finish_non_exhaustive()
    }
}

impl Connection {
    pub(crate) fn new(endpoint: String, token: String) -> Self {
        Self { endpoint, token }
    }

    fn url(&self, path: &str) -> String {
        format!("{}{path}", self.endpoint)
    }

    pub(crate) async fn get<T: DeserializeOwned>(&self, path: &str) -> Result<T, AssistantError> {
        let request = client(Some(REQUEST_TIMEOUT))?
            .get(self.url(path))
            .bearer_auth(&self.token);
        read_json(send(request).await?).await
    }

    pub(crate) async fn post<B: Serialize, T: DeserializeOwned>(
        &self,
        path: &str,
        body: Option<&B>,
    ) -> Result<T, AssistantError> {
        read_json(self.post_raw(path, body, Some(REQUEST_TIMEOUT)).await?).await
    }

    /// A POST whose answer has no body (`204`).
    pub(crate) async fn post_empty(&self, path: &str) -> Result<(), AssistantError> {
        self.post_raw::<()>(path, None, Some(REQUEST_TIMEOUT))
            .await
            .map(drop)
    }

    /// A POST answered by an event stream (`POST /v1/turns`): no total time limit.
    pub(crate) async fn post_stream<B: Serialize>(
        &self,
        path: &str,
        body: &B,
    ) -> Result<reqwest::Response, AssistantError> {
        self.post_raw(path, Some(body), None).await
    }

    /// A GET answered by an event stream (`GET /v1/events`).
    pub(crate) async fn get_stream(&self, path: &str) -> Result<reqwest::Response, AssistantError> {
        send(client(None)?.get(self.url(path)).bearer_auth(&self.token)).await
    }

    async fn post_raw<B: Serialize>(
        &self,
        path: &str,
        body: Option<&B>,
        timeout: Option<Duration>,
    ) -> Result<reqwest::Response, AssistantError> {
        let mut request = client(timeout)?
            .post(self.url(path))
            .bearer_auth(&self.token);
        if let Some(body) = body {
            request = request.json(body);
        }
        send(request).await
    }
}

/// `timeout` bounds the whole request; streams instead have a read timeout between chunks.
fn client(timeout: Option<Duration>) -> Result<reqwest::Client, AssistantError> {
    let builder = reqwest::Client::builder().connect_timeout(CONNECT_TIMEOUT);
    let builder = match timeout {
        Some(timeout) => builder.timeout(timeout),
        None => builder.read_timeout(STREAM_READ_TIMEOUT),
    };
    builder.build().map_err(|_| AssistantError::Unavailable)
}

async fn send(request: reqwest::RequestBuilder) -> Result<reqwest::Response, AssistantError> {
    let response = request
        .send()
        .await
        .map_err(|_| AssistantError::Unavailable)?;
    if response.status().is_success() {
        return Ok(response);
    }
    let status = response.status().as_u16();
    let body = response.bytes().await.unwrap_or_default();
    Err(AssistantError::from_response(status, &body))
}

async fn read_json<T: DeserializeOwned>(response: reqwest::Response) -> Result<T, AssistantError> {
    if response
        .content_length()
        .is_some_and(|length| length > MAX_JSON_BYTES as u64)
    {
        return Err(AssistantError::BadResponse);
    }
    let body = response
        .bytes()
        .await
        .map_err(|_| AssistantError::Unavailable)?;
    if body.len() > MAX_JSON_BYTES {
        return Err(AssistantError::BadResponse);
    }
    serde_json::from_slice(&body).map_err(|_| AssistantError::BadResponse)
}
