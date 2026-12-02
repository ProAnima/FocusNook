use super::{FeedbackError, Submission};
use std::time::Duration;

/// A tiny bounded text-only multipart encoder avoids enabling reqwest's file/
/// streaming multipart dependencies for two string fields. The random boundary
/// is checked against both validated fields before use.
fn encode(submission: &Submission) -> Result<(String, String), FeedbackError> {
    let boundary = format!("focusnook-{}", uuid::Uuid::new_v4());
    if submission.message.contains(&boundary)
        || submission
            .reply_to
            .as_deref()
            .is_some_and(|s| s.contains(&boundary))
    {
        return Err(FeedbackError::Failed);
    }
    let mut body = format!(
        "--{boundary}\r\nContent-Disposition: form-data; name=\"message\"\r\n\r\n{}\r\n",
        submission.message
    );
    if let Some(email) = &submission.reply_to {
        body.push_str(&format!(
            "--{boundary}\r\nContent-Disposition: form-data; name=\"email\"\r\n\r\n{email}\r\n"
        ));
    }
    body.push_str(&format!("--{boundary}--\r\n"));
    Ok((format!("multipart/form-data; boundary={boundary}"), body))
}

pub(super) async fn send(url: &str, submission: Submission) -> Result<(), FeedbackError> {
    let (content_type, body) = encode(&submission)?;
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(40))
        .build()
        .map_err(|_| FeedbackError::Unavailable)?;
    let response = client
        .post(url)
        .header(reqwest::header::CONTENT_TYPE, content_type)
        .body(body)
        .send()
        .await
        .map_err(|_| FeedbackError::Failed)?;
    // Hub returns 202 only after SMTP acceptance. Never read/echo its error body;
    // never retry automatically: an uncertain response could duplicate a mail.
    match response.status() {
        reqwest::StatusCode::ACCEPTED => Ok(()),
        reqwest::StatusCode::TOO_MANY_REQUESTS => Err(FeedbackError::RateLimited),
        reqwest::StatusCode::FORBIDDEN
        | reqwest::StatusCode::NOT_FOUND
        | reqwest::StatusCode::SERVICE_UNAVAILABLE => Err(FeedbackError::Unavailable),
        _ => Err(FeedbackError::Failed),
    }
}

#[cfg(test)]
pub(super) fn encoded_for_test(submission: &Submission) -> Result<(String, String), FeedbackError> {
    encode(submission)
}
