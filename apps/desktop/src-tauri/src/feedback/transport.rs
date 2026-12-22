use super::FeedbackError;
use proanima_client::{Reply, Request, Transport, Unreachable, MAX_REPLY_BYTES};
use std::time::Duration;

/// The studio core's requests over the app's own reqwest. Errors carry no
/// details on purpose: they may contain private content.
pub(super) struct Http(reqwest::Client);

impl Http {
    pub(super) fn new() -> Result<Self, FeedbackError> {
        reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(5))
            .build()
            .map(Self)
            .map_err(|_| FeedbackError::Unavailable)
    }
}

impl Transport for Http {
    async fn send(&self, request: Request) -> Result<Reply, Unreachable> {
        let method = request.method.parse().map_err(|_| Unreachable)?;
        let mut call = self
            .0
            .request(method, &request.url)
            .timeout(request.timeout)
            .body(request.body);
        for (name, value) in request.headers {
            call = call.header(name, value);
        }
        let mut reply = call.send().await.map_err(|_| Unreachable)?;
        let retry_after = reply
            .headers()
            .get(reqwest::header::RETRY_AFTER)
            .and_then(|value| value.to_str().ok()?.parse().ok());
        let mut body = Vec::new();
        while let Some(part) = reply.chunk().await.map_err(|_| Unreachable)? {
            body.extend_from_slice(&part);
            if body.len() > MAX_REPLY_BYTES {
                return Err(Unreachable);
            }
        }
        Ok(Reply {
            status: reply.status().as_u16(),
            retry_after,
            body,
        })
    }
}
