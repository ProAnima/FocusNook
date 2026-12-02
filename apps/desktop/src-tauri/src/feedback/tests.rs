use super::*;

#[test]
fn validates_and_trims_only_the_explicit_fields() -> Result<(), FeedbackError> {
    let input = Submission::new(
        "  Suggestion\nSecond line  ".into(),
        Some(" a@example.com ".into()),
    )?;
    assert_eq!(input.message, "Suggestion\nSecond line");
    assert_eq!(input.reply_to.as_deref(), Some("a@example.com"));
    assert!(Submission::new("Suggestion".into(), Some("  ".into()))?
        .reply_to
        .is_none());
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
            Submission::new(message, None),
            Err(FeedbackError::InvalidMessage)
        ));
    }
    assert!(Submission::new("🙂".repeat(4000), None).is_ok());
    assert!(Submission::new("Line\r\nwith\ttab".into(), None).is_ok());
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
        assert!(!valid_email(email));
    }
    assert!(valid_email("a+b@example.co.uk"));
    assert!(!valid_email(&format!("{}@example.com", "a".repeat(65))));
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
fn multipart_is_text_only_and_contains_no_automatic_metadata() -> Result<(), FeedbackError> {
    let input = Submission::new(
        "Suggestion\nこんにちは".into(),
        Some("a@example.com".into()),
    )?;
    let (content_type, body) = transport::encoded_for_test(&input)?;
    assert!(content_type.starts_with("multipart/form-data; boundary=focusnook-"));
    assert_eq!(body.matches("Content-Disposition:").count(), 2);
    assert!(body.contains("name=\"message\"\r\n\r\nSuggestion\nこんにちは\r\n"));
    assert!(body.contains("name=\"email\"\r\n\r\na@example.com\r\n"));
    assert!(!body.contains("filename="));
    let (_, anonymous) = transport::encoded_for_test(&Submission::new("Suggestion".into(), None)?)?;
    assert_eq!(anonymous.matches("Content-Disposition:").count(), 1);
    Ok(())
}

#[tokio::test]
async fn relay_statuses_are_typed_and_error_bodies_are_ignored(
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    for (status, expected) in [
        (202, Ok(())),
        (200, Err(FeedbackError::Failed)),
        (403, Err(FeedbackError::Unavailable)),
        (404, Err(FeedbackError::Unavailable)),
        (429, Err(FeedbackError::RateLimited)),
        (503, Err(FeedbackError::Unavailable)),
        (502, Err(FeedbackError::Failed)),
        (302, Err(FeedbackError::Failed)),
    ] {
        let server = tiny_http::Server::http("127.0.0.1:0")?;
        let url = format!("http://{}/v1/focusnook/feedback", server.server_addr());
        let worker = std::thread::spawn(
            move || -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
                let mut request = server
                    .recv_timeout(Duration::from_secs(5))?
                    .ok_or("no request")?;
                assert_eq!(request.method(), &tiny_http::Method::Post);
                let mut body = String::new();
                request.as_reader().read_to_string(&mut body)?;
                assert!(body.contains("name=\"message\""));
                assert!(!body.contains("name=\"email\""));
                assert!(request
                    .headers()
                    .iter()
                    .all(|h| !h.field.equiv("authorization")));
                request.respond(
                    tiny_http::Response::from_string("Untrusted relay error text")
                        .with_status_code(status),
                )?;
                Ok(())
            },
        );
        let input = Submission::new("Suggestion".into(), None).map_err(|_| "validation failed")?;
        assert_eq!(transport::send(&url, input).await, expected);
        worker.join().map_err(|_| "mock worker failed")??;
    }
    Ok(())
}
