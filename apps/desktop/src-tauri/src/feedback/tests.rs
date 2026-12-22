use super::*;

#[test]
fn validates_and_trims_only_the_explicit_fields() -> Result<(), FeedbackError> {
    let input = form(
        "  Suggestion\nSecond line  ".into(),
        Some(" a@example.com ".into()),
    )?;
    assert_eq!(input.message, "Suggestion\nSecond line");
    assert_eq!(input.email, "a@example.com");
    assert!(input.about.is_none(), "no version, system or language");
    assert!(input.pictures.is_empty() && input.logs.is_empty());
    assert_eq!(form("Suggestion".into(), Some("  ".into()))?.email, "");
    Ok(())
}

#[test]
fn validates_unicode_message_limits_and_control_characters() {
    for message in [
        "".to_string(),
        " \n\t ".to_string(),
        "🙂".repeat(4001),
        "a\0b".into(),
    ] {
        assert!(matches!(
            form(message, None),
            Err(FeedbackError::InvalidMessage)
        ));
    }
    assert!(form("🙂".repeat(4000), None).is_ok());
    assert!(form("Line\r\nwith\ttab".into(), None).is_ok());
}

#[test]
fn rejects_email_header_injection_and_invalid_addresses() {
    for email in [
        "a@example.com\r\nBcc: b@example.com",
        "a@@example.com",
        "a@localhost",
        "A <a@example.com>",
        ".a@example.com",
        "a..b@example.com",
        "a@-example.com",
        "a@ex ample.com",
    ] {
        assert!(matches!(
            form("Suggestion".into(), Some(email.into())),
            Err(FeedbackError::InvalidEmail)
        ));
    }
    assert!(form("Suggestion".into(), Some("a+b@example.co.uk".into())).is_ok());
}

#[test]
fn limiter_is_atomic_and_reopens_at_the_boundary() -> Result<(), FeedbackError> {
    let limiter = Mutex::new(None);
    let now = Instant::now();
    reserve_attempt(&limiter, now)?;
    assert_eq!(
        reserve_attempt(&limiter, now),
        Err(FeedbackError::RateLimited)
    );
    assert_eq!(
        reserve_attempt(&limiter, now + COOLDOWN - Duration::from_millis(1)),
        Err(FeedbackError::RateLimited)
    );
    reserve_attempt(&limiter, now + COOLDOWN)
}

#[test]
fn a_message_that_did_not_get_through_may_be_sent_again_at_once() -> Result<(), FeedbackError> {
    let now = Instant::now();
    for (result, again) in [
        (Err(FeedbackError::Failed), true),
        (Err(FeedbackError::Unavailable), true),
        (Err(FeedbackError::RateLimited), false),
        (Ok(()), false),
    ] {
        let limiter = Mutex::new(None);
        reserve_attempt(&limiter, now)?;
        release_attempt(&limiter, result);
        assert_eq!(reserve_attempt(&limiter, now).is_ok(), again, "{result:?}");
    }
    Ok(())
}

type TestResult<T = ()> = Result<T, Box<dyn std::error::Error + Send + Sync>>;
type FormBody = std::thread::JoinHandle<Option<String>>;

/// Answers the task request with 404 and the form with `status`; returns the form's body.
fn stand(status: u16, answer: &'static str) -> TestResult<(String, FormBody)> {
    let server = tiny_http::Server::http("127.0.0.1:0")?;
    let base = format!("http://{}", server.server_addr());
    let worker = std::thread::spawn(move || {
        let task = server.recv_timeout(Duration::from_secs(5)).ok()??;
        assert_eq!(task.url(), "/v1/focusnook/challenge");
        task.respond(tiny_http::Response::empty(404)).ok()?;
        let mut request = server.recv_timeout(Duration::from_secs(5)).ok()??;
        assert_eq!(request.method(), &tiny_http::Method::Post);
        assert_eq!(request.url(), "/v1/focusnook/feedback");
        assert!(request
            .headers()
            .iter()
            .all(|h| !h.field.equiv("authorization") && !h.field.equiv("user-agent")));
        let mut body = String::new();
        request.as_reader().read_to_string(&mut body).ok()?;
        request
            .respond(tiny_http::Response::from_string(answer).with_status_code(status))
            .ok()?;
        Some(body)
    });
    Ok((base, worker))
}

type Sent = Result<Option<String>, FeedbackError>;

async fn sent(status: u16, form: &Form) -> TestResult<(Sent, String)> {
    sent_with(status, "Untrusted relay error text", form).await
}

async fn sent_with(status: u16, answer: &'static str, form: &Form) -> TestResult<(Sent, String)> {
    let (base, worker) = stand(status, answer)?;
    let hub = Hub::new("focusnook", "0").local(&base).ok_or("not local")?;
    let result = send(&hub, form).await;
    let body = worker.join().map_err(|_| "mock worker failed")?;
    Ok((result, body.ok_or("no form")?))
}

#[tokio::test]
async fn the_body_is_text_only_and_contains_no_automatic_metadata() -> TestResult {
    let full = form(
        "Suggestion\nこんにちは".into(),
        Some("a@example.com".into()),
    )
    .map_err(|_| "validation failed")?;
    let (_, body) = sent(202, &full).await?;
    assert_eq!(body.matches("Content-Disposition:").count(), 2);
    assert!(body.contains("name=\"message\"\r\n\r\nSuggestion\nこんにちは\r\n"));
    assert!(body.contains("name=\"email\"\r\n\r\na@example.com\r\n"));
    assert!(!body.contains("filename=") && !body.contains("name=\"meta\""));
    let anonymous = form("Suggestion".into(), None).map_err(|_| "validation failed")?;
    let (_, body) = sent(202, &anonymous).await?;
    assert_eq!(body.matches("Content-Disposition:").count(), 1);
    Ok(())
}

#[tokio::test]
async fn relay_statuses_are_typed_and_error_bodies_are_ignored() -> TestResult {
    let input = form("Suggestion".into(), None).map_err(|_| "validation failed")?;
    for (status, expected) in [
        (202, Ok(None)),
        (200, Err(FeedbackError::Failed)),
        (403, Err(FeedbackError::Unavailable)),
        (404, Err(FeedbackError::Unavailable)),
        (429, Err(FeedbackError::RateLimited)),
        (503, Err(FeedbackError::Unavailable)),
        (502, Err(FeedbackError::Failed)),
        (302, Err(FeedbackError::Failed)),
    ] {
        assert_eq!(sent(status, &input).await?.0, expected, "{status}");
    }
    let (result, _) = sent_with(202, r#"{"id":"f-12"}"#, &input).await?;
    assert_eq!(result, Ok(Some("f-12".into())), "the number to show");
    Ok(())
}
