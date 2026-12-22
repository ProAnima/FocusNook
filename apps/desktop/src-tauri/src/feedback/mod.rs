//! Voluntary, text-only feedback. This module has no access to profiles, sync,
//! notes, tasks, account email, diagnostics or attachments. Never log its input
//! or transport errors (SMTP/HTTP errors may contain private content).
//!
//! The form itself (hub limits, multipart, the hub's task, refusal codes) is the
//! studio's client core in `client/`, a copy that is never edited here.
#[cfg(test)]
mod tests;
mod transport;

use proanima_client::feedback::{self, Form, Refused};
use proanima_client::Hub;
use serde::Serialize;
use std::sync::Mutex;
use std::time::{Duration, Instant};

const MAX_MESSAGE_CHARS: usize = 4000;
const COOLDOWN: Duration = Duration::from_secs(60);
static LAST_ATTEMPT: Mutex<Option<Instant>> = Mutex::new(None);

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum FeedbackError {
    InvalidMessage,
    InvalidEmail,
    RateLimited,
    Unavailable,
    Failed,
}

impl From<Refused> for FeedbackError {
    fn from(refused: Refused) -> Self {
        match refused {
            Refused::MessageRequired | Refused::MessageTooLong => Self::InvalidMessage,
            Refused::EmailInvalid => Self::InvalidEmail,
            Refused::RateLimited(_) => Self::RateLimited,
            Refused::Unavailable => Self::Unavailable,
            _ => Self::Failed,
        }
    }
}

/// Only what the person typed: `about` stays empty, because the form does not
/// tell them about a version or a system going with the text.
fn form(message: String, reply_to: Option<String>) -> Result<Form, FeedbackError> {
    let form = Form {
        message: message.trim().to_string(),
        email: reply_to.unwrap_or_default().trim().to_string(),
        ..Form::default()
    };
    if form.message.chars().count() > MAX_MESSAGE_CHARS
        || form
            .message
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t'))
    {
        return Err(FeedbackError::InvalidMessage);
    }
    feedback::check(&form)?;
    Ok(form)
}

fn reserve_attempt(limiter: &Mutex<Option<Instant>>, now: Instant) -> Result<(), FeedbackError> {
    let mut last = limiter.lock().map_err(|_| FeedbackError::Unavailable)?;
    if last.is_some_and(|last| now.duration_since(last) < COOLDOWN) {
        return Err(FeedbackError::RateLimited);
    }
    *last = Some(now);
    Ok(())
}

/// The message did not get through: the person may try again at once.
fn release_attempt(limiter: &Mutex<Option<Instant>>, result: Result<(), FeedbackError>) {
    if matches!(
        result,
        Err(FeedbackError::Failed | FeedbackError::Unavailable)
    ) {
        if let Ok(mut last) = limiter.lock() {
            *last = None;
        }
    }
}

/// The number of the message (`fb-result`), when the hub's answer carried one.
async fn send(hub: &Hub, form: &Form) -> Result<Option<String>, FeedbackError> {
    let http = transport::Http::new()?;
    Ok(feedback::send(hub, form, &http).await?.id)
}

pub(crate) async fn submit(
    message: String,
    reply_to: Option<String>,
) -> Result<Option<String>, FeedbackError> {
    let form = form(message, reply_to)?;
    reserve_attempt(&LAST_ATTEMPT, Instant::now())?;
    let sent = send(&Hub::new("focusnook", env!("CARGO_PKG_VERSION")), &form).await;
    release_attempt(&LAST_ATTEMPT, sent.as_ref().map(|_| ()).map_err(|e| *e));
    sent
}
