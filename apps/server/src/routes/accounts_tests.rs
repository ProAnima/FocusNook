//! X1 / ADR 0012: accounts are created and opened with an auth key, never a password;
//! the server keeps and returns the wrapped data key and cannot open it.
use crate::error::{AppError, AppResult};
use crate::legal::{LegalIdentity, PRIVACY_POLICY_VERSION};
use crate::routes::router;
use crate::state::AppState;
use crate::test_support::TestDatabase;
use axum::body::Body;
use axum::http::{Request, StatusCode};
use http_body_util::BodyExt;
use planner_sync::crypto::{DataKey, PasswordKeys, KDF_VERSION};
use serde_json::{json, Value};
use std::sync::Arc;
use tower::ServiceExt;

const EMAIL: &str = "owner@example.test";
const PASSWORD: &str = "correct horse battery";

/// Registration needs a legal identity configured (the privacy policy names it).
fn with_legal_identity(state: &AppState) -> AppState {
    let mut config = (*state.config).clone();
    config.legal_identity = Some(LegalIdentity {
        address: None,
        name: "Test Operator".into(),
        support_email: "support@example.test".into(),
        tax_id: None,
    });
    AppState {
        config: Arc::new(config),
        ..state.clone()
    }
}

async fn send(
    state: &AppState,
    method: &str,
    path: &str,
    bearer: Option<&str>,
    body: &Value,
) -> AppResult<(StatusCode, Value)> {
    let mut request = Request::builder()
        .method(method)
        .uri(path)
        .header("content-type", "application/json")
        .header("x-real-ip", "203.0.113.7");
    if let Some(bearer) = bearer {
        request = request.header("authorization", format!("Bearer {bearer}"));
    }
    let bytes = serde_json::to_vec(body).map_err(|err| AppError::Internal(err.to_string()))?;
    let request = request
        .body(Body::from(bytes))
        .map_err(|err| AppError::Internal(err.to_string()))?;
    let response = router(state.clone())
        .oneshot(request)
        .await
        .unwrap_or_else(|never| match never {});
    let status = response.status();
    let bytes = response.into_body().collect().await?.to_bytes();
    Ok((
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    ))
}

fn register_body(keys: &PasswordKeys, wrapped: &str) -> Value {
    json!({
        "email": EMAIL, "authKey": keys.auth_key(), "wrappedDataKey": wrapped,
        "kdfVersion": KDF_VERSION, "displayName": "Owner", "deviceId": "device-a",
        "deviceName": "FocusNook desktop", "platform": "windows",
        "privacyAccepted": true, "privacyPolicyVersion": PRIVACY_POLICY_VERSION
    })
}

fn login_body(auth_key: &str) -> Value {
    json!({
        "email": EMAIL, "authKey": auth_key, "displayName": null, "deviceId": "device-b",
        "deviceName": "FocusNook Android", "platform": "android"
    })
}

fn derive() -> AppResult<PasswordKeys> {
    PasswordKeys::derive(EMAIL, PASSWORD).map_err(|err| AppError::Internal(err.to_string()))
}

#[tokio::test]
async fn register_then_login_returns_the_wrapped_key_and_never_stores_the_password() -> AppResult<()>
{
    let Some(db) = TestDatabase::create(None).await? else {
        return Ok(());
    };
    let state = with_legal_identity(&db.state);
    let keys = derive()?;
    let data_key = DataKey::generate();
    let wrapped = keys
        .wrap(&data_key)
        .map_err(|err| AppError::Internal(err.to_string()))?;

    let (status, _) = send(
        &state,
        "POST",
        "/v1/accounts/register",
        None,
        &register_body(&keys, &wrapped),
    )
    .await?;
    assert_eq!(status, StatusCode::OK);

    let (status, body) = send(
        &state,
        "POST",
        "/v1/accounts/login",
        None,
        &login_body(&keys.auth_key()),
    )
    .await?;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["wrappedDataKey"], json!(wrapped));
    assert_eq!(body["kdfVersion"], json!(KDF_VERSION));
    let unwrapped = keys
        .unwrap(body["wrappedDataKey"].as_str().unwrap_or_default())
        .map_err(|err| AppError::Internal(err.to_string()))?;
    assert_eq!(unwrapped, data_key);

    let stored: (String, Option<String>, i16) = sqlx::query_as(
        "SELECT password_hash, wrapped_data_key, kdf_version FROM user_accounts WHERE email = $1",
    )
    .bind(EMAIL)
    .fetch_one(&state.pool)
    .await?;
    assert!(!stored.0.contains(PASSWORD) && !stored.0.contains(&keys.auth_key()));
    assert_eq!(stored.1.as_deref(), Some(wrapped.as_str()));
    assert_eq!(stored.2, i16::from(KDF_VERSION));

    let wrong = PasswordKeys::derive(EMAIL, "wrong password")
        .map_err(|err| AppError::Internal(err.to_string()))?;
    let (status, _) = send(
        &state,
        "POST",
        "/v1/accounts/login",
        None,
        &login_body(&wrong.auth_key()),
    )
    .await?;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    db.drop_database().await
}

#[tokio::test]
async fn a_password_or_a_missing_wrapped_key_is_refused() -> AppResult<()> {
    let Some(db) = TestDatabase::create(None).await? else {
        return Ok(());
    };
    let state = with_legal_identity(&db.state);
    let keys = derive()?;
    let mut with_password = register_body(&keys, "unused");
    with_password["authKey"] = json!(PASSWORD);
    let mut without_key = register_body(&keys, "unused");
    without_key["wrappedDataKey"] = Value::Null;
    let mut old_version = register_body(
        &keys,
        &keys
            .wrap(&DataKey::generate())
            .map_err(|err| AppError::Internal(err.to_string()))?,
    );
    old_version["kdfVersion"] = json!(1);
    for body in [with_password, without_key, old_version] {
        let (status, _) = send(&state, "POST", "/v1/accounts/register", None, &body).await?;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{body}");
    }
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM user_accounts")
        .fetch_one(&state.pool)
        .await?;
    assert_eq!(count, 0);
    db.drop_database().await
}

#[tokio::test]
async fn an_account_from_before_the_key_hierarchy_must_be_recreated() -> AppResult<()> {
    let Some(db) = TestDatabase::create(None).await? else {
        return Ok(());
    };
    let state = db.state.clone();
    let user_id: uuid::Uuid =
        sqlx::query_scalar("INSERT INTO users (display_name) VALUES ('Old') RETURNING id")
            .fetch_one(&state.pool)
            .await?;
    // What a format-1 row looks like after the migration: a password hash, no wrapped key.
    sqlx::query("INSERT INTO user_accounts (user_id, email, password_hash) VALUES ($1, $2, $3)")
        .bind(user_id)
        .bind(EMAIL)
        .bind("$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHQ$aGFzaA")
        .execute(&state.pool)
        .await?;
    let keys = derive()?;
    let (status, body) = send(
        &state,
        "POST",
        "/v1/accounts/login",
        None,
        &login_body(&keys.auth_key()),
    )
    .await?;
    assert_eq!(status, StatusCode::CONFLICT);
    assert_eq!(
        body["error"],
        json!(planner_sync::protocol::ACCOUNT_RESET_REQUIRED)
    );
    db.drop_database().await
}

#[tokio::test]
async fn deleting_the_account_needs_the_auth_key() -> AppResult<()> {
    let Some(db) = TestDatabase::create(None).await? else {
        return Ok(());
    };
    let state = with_legal_identity(&db.state);
    let keys = derive()?;
    let wrapped = keys
        .wrap(&DataKey::generate())
        .map_err(|err| AppError::Internal(err.to_string()))?;
    let (_, body) = send(
        &state,
        "POST",
        "/v1/accounts/register",
        None,
        &register_body(&keys, &wrapped),
    )
    .await?;
    let token = body["deviceToken"].as_str().unwrap_or_default().to_string();

    let (status, _) = send(
        &state,
        "DELETE",
        "/v1/accounts",
        Some(&token),
        &json!({ "authKey": PASSWORD }),
    )
    .await?;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, _) = send(
        &state,
        "DELETE",
        "/v1/accounts",
        Some(&token),
        &json!({ "authKey": keys.auth_key() }),
    )
    .await?;
    assert_eq!(status, StatusCode::OK);
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM user_accounts")
        .fetch_one(&state.pool)
        .await?;
    assert_eq!(count, 0);
    db.drop_database().await
}
