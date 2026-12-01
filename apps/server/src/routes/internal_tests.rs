//! AS-F4: the introspection endpoint answers only identifiers, only for a live device,
//! and only to a caller with the internal secret.
use super::IntrospectResponse;
use crate::auth::issue_token;
use crate::error::{AppError, AppResult};
use crate::routes::router;
use crate::state::AppState;
use crate::test_support::{state_without_database, TestDatabase, TEST_INTERNAL_SECRET};
use axum::body::Body;
use axum::http::{Request, StatusCode};
use http_body_util::BodyExt;
use tower::ServiceExt;
use uuid::Uuid;

const PATH: &str = "/internal/v1/devices/introspect";

async fn post(
    state: &AppState,
    bearer: Option<&str>,
    token: &str,
) -> AppResult<(StatusCode, serde_json::Value)> {
    let mut request = Request::post(PATH).header("content-type", "application/json");
    if let Some(bearer) = bearer {
        request = request.header("authorization", format!("Bearer {bearer}"));
    }
    let body = serde_json::to_vec(&serde_json::json!({ "token": token }))
        .map_err(|err| AppError::Internal(err.to_string()))?;
    let request = request
        .body(Body::from(body))
        .map_err(|err| AppError::Internal(err.to_string()))?;
    // The router never fails (its error type is Infallible): the response is the result.
    let response = router(state.clone())
        .oneshot(request)
        .await
        .unwrap_or_else(|never| match never {});
    let status = response.status();
    let bytes = response.into_body().collect().await?.to_bytes();
    let json = serde_json::from_slice(&bytes).unwrap_or(serde_json::Value::Null);
    Ok((status, json))
}

#[tokio::test]
async fn disabled_without_a_configured_secret() -> AppResult<()> {
    let state = state_without_database(None)?;
    let (status, _) = post(&state, Some(TEST_INTERNAL_SECRET), "fnk_device_x").await?;
    assert_eq!(status, StatusCode::NOT_FOUND);
    Ok(())
}

#[tokio::test]
async fn refuses_a_missing_or_wrong_secret() -> AppResult<()> {
    let state = state_without_database(Some(TEST_INTERNAL_SECRET))?;
    assert_eq!(
        post(&state, None, "fnk_device_x").await?.0,
        StatusCode::UNAUTHORIZED
    );
    let wrong = format!("{TEST_INTERNAL_SECRET}-wrong");
    assert_eq!(
        post(&state, Some(&wrong), "fnk_device_x").await?.0,
        StatusCode::UNAUTHORIZED
    );
    // The admin token is not an internal secret.
    assert_eq!(
        post(&state, Some("admin-token-for-tests"), "x").await?.0,
        StatusCode::UNAUTHORIZED
    );
    Ok(())
}

#[tokio::test]
async fn an_empty_or_oversized_token_is_inactive_without_a_query() -> AppResult<()> {
    let state = state_without_database(Some(TEST_INTERNAL_SECRET))?;
    for token in [String::new(), "x".repeat(257)] {
        let (status, json) = post(&state, Some(TEST_INTERNAL_SECRET), &token).await?;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(json, serde_json::json!({ "active": false }));
    }
    Ok(())
}

struct Device {
    user_id: Uuid,
    device_id: String,
    token: String,
}

async fn create_device(state: &AppState, name: &str) -> AppResult<Device> {
    let user_id =
        sqlx::query_scalar::<_, Uuid>("INSERT INTO users (display_name) VALUES ($1) RETURNING id")
            .bind(format!("Secret Name {name}"))
            .fetch_one(&state.pool)
            .await?;
    let issued = issue_token("fnk_device", &state.config.token_pepper)?;
    let device_id = format!("device-{name}");
    sqlx::query(
        "INSERT INTO devices (user_id, device_id, display_name, platform, token_hash)
         VALUES ($1, $2, 'Личный ноутбук', 'windows', $3)",
    )
    .bind(user_id)
    .bind(&device_id)
    .bind(&issued.token_hash)
    .execute(&state.pool)
    .await?;
    Ok(Device {
        user_id,
        device_id,
        token: issued.token,
    })
}

async fn introspect(state: &AppState, token: &str) -> AppResult<IntrospectResponse> {
    let (status, json) = post(state, Some(TEST_INTERNAL_SECRET), token).await?;
    assert_eq!(status, StatusCode::OK);
    serde_json::from_value(json).map_err(|err| AppError::Internal(err.to_string()))
}

fn active(device: &Device) -> IntrospectResponse {
    IntrospectResponse {
        active: true,
        user_id: Some(device.user_id),
        device_id: Some(device.device_id.clone()),
    }
}

#[tokio::test]
async fn answers_identifiers_of_a_live_device_only() -> AppResult<()> {
    let Some(db) = TestDatabase::create(Some(TEST_INTERNAL_SECRET)).await? else {
        return Ok(());
    };
    let state = db.state.clone();
    let a = create_device(&state, "a").await?;
    let b = create_device(&state, "b").await?;

    let (_, json) = post(&state, Some(TEST_INTERNAL_SECRET), &a.token).await?;
    // Exactly these keys: no display names, platform or anything of user b.
    let expected =
        serde_json::json!({ "active": true, "userId": a.user_id, "deviceId": a.device_id });
    assert_eq!(json, expected);
    assert_eq!(introspect(&state, &b.token).await?, active(&b));
    assert_eq!(
        introspect(&state, "fnk_device_unknown").await?,
        IntrospectResponse::inactive()
    );

    // Introspection is not device activity.
    let seen = sqlx::query_scalar::<_, Option<chrono::DateTime<chrono::Utc>>>(
        "SELECT last_seen_at FROM devices WHERE user_id = $1",
    )
    .bind(a.user_id)
    .fetch_one(&state.pool)
    .await?;
    assert!(seen.is_none());
    db.drop_database().await
}

#[tokio::test]
async fn revoked_rotated_disabled_and_deleted_devices_are_inactive() -> AppResult<()> {
    let Some(db) = TestDatabase::create(Some(TEST_INTERNAL_SECRET)).await? else {
        return Ok(());
    };
    let state = db.state.clone();
    let revoked = create_device(&state, "revoked").await?;
    let rotated = create_device(&state, "rotated").await?;
    let disabled = create_device(&state, "disabled").await?;
    let deleted = create_device(&state, "deleted").await?;
    for device in [&revoked, &rotated, &disabled, &deleted] {
        assert_eq!(introspect(&state, &device.token).await?, active(device));
    }

    sqlx::query("UPDATE devices SET revoked_at = now() WHERE user_id = $1")
        .bind(revoked.user_id)
        .execute(&state.pool)
        .await?;
    // A new sign-in on the same device replaces its token hash.
    let fresh = issue_token("fnk_device", &state.config.token_pepper)?;
    sqlx::query("UPDATE devices SET token_hash = $2 WHERE user_id = $1")
        .bind(rotated.user_id)
        .bind(&fresh.token_hash)
        .execute(&state.pool)
        .await?;
    sqlx::query("UPDATE users SET disabled_at = now() WHERE id = $1")
        .bind(disabled.user_id)
        .execute(&state.pool)
        .await?;
    sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(deleted.user_id)
        .execute(&state.pool)
        .await?;

    for device in [&revoked, &rotated, &disabled, &deleted] {
        assert_eq!(
            introspect(&state, &device.token).await?,
            IntrospectResponse::inactive()
        );
    }
    let rotated_now = Device {
        token: fresh.token,
        ..rotated
    };
    assert_eq!(
        introspect(&state, &rotated_now.token).await?,
        active(&rotated_now)
    );
    db.drop_database().await
}
