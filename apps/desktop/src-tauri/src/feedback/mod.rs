//! Voluntary, text-only feedback. This module has no access to profiles, sync,
//! notes, tasks, account email, diagnostics or attachments. Never log its input
//! or transport errors (SMTP/HTTP errors may contain private content).
#[cfg(test)]
mod tests;
mod transport;

use serde::Serialize;
use std::sync::Mutex;
use std::time::{Duration, Instant};

const FEEDBACK_URL: &str = "https://hub.proanima.net/v1/focusnook/feedback";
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

pub(crate) struct Submission {
    message: String,
    reply_to: Option<String>,
}

impl Submission {
    fn new(message: String, reply_to: Option<String>) -> Result<Self, FeedbackError> {
        let message = message.trim().to_string();
        if message.is_empty()
            || message.chars().count() > MAX_MESSAGE_CHARS
            || message
                .chars()
                .any(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t'))
        {
            return Err(FeedbackError::InvalidMessage);
        }
        let reply_to = reply_to
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        if reply_to.as_deref().is_some_and(|s| !valid_email(s)) {
            return Err(FeedbackError::InvalidEmail);
        }
        Ok(Self { message, reply_to })
    }
}

fn valid_email(value: &str) -> bool {
    let Some((local, domain)) = value.split_once('@') else {
        return false;
    };
    value.len() <= 254
        && !local.is_empty()
        && local.len() <= 64
        && !local.starts_with('.')
        && !local.ends_with('.')
        && !local.contains("..")
        && local
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b".!#$%&'*+-/=?^_`{|}~".contains(&c))
        && domain.contains('.')
        && domain.split('.').all(|label| {
            !label.is_empty()
                && label.len() <= 63
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'-')
        })
}

fn reserve_attempt(limiter: &Mutex<Option<Instant>>, now: Instant) -> Result<(), FeedbackError> {
    let mut last = limiter.lock().map_err(|_| FeedbackError::Unavailable)?;
    if last.is_some_and(|last| now.duration_since(last) < COOLDOWN) {
        return Err(FeedbackError::RateLimited);
    }
    *last = Some(now);
    Ok(())
}

pub(crate) async fn submit(message: String, reply_to: Option<String>) -> Result<(), FeedbackError> {
    let submission = Submission::new(message, reply_to)?;
    reserve_attempt(&LAST_ATTEMPT, Instant::now())?;
    transport::send(FEEDBACK_URL, submission).await
}
