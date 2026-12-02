#![allow(clippy::unwrap_used)]
use super::*;
use std::{cell::Cell, fs};

fn fixture() -> (
    profiles::ProfilesState,
    std::path::PathBuf,
    ServerAccountSession,
) {
    let dir = std::env::temp_dir().join(format!(
        "focusnook-onboarding-test-{}",
        uuid::Uuid::now_v7()
    ));
    fs::create_dir_all(&dir).unwrap();
    let state = profiles::init(&dir).unwrap();
    (
        state,
        dir,
        ServerAccountSession {
            email: "existing@example.test".to_string(),
            display_name: "Existing".to_string(),
            user_id: "synthetic-account".to_string(),
        },
    )
}

#[test]
fn existing_login_connects_before_unlocking_the_local_account() {
    let (state, dir, account) = fixture();
    let id = setup_profile_id(&state).unwrap();
    let connected = Cell::new(false);
    let result = complete_sign_in(
        &state,
        &id,
        &account,
        "ExistingPass123",
        |stored_id, binding| {
            assert!(profiles::verify_server_sync_binding(&state, stored_id, binding).is_err());
            assert_eq!(stored_id, id);
            assert!(!profiles::list(&state).unwrap().profiles[0].account_configured);
            connected.set(true);
            Ok(())
        },
        |_| Ok(()),
    )
    .unwrap();
    assert!(connected.get());
    assert!(result.profiles[0].account_configured);
    assert_eq!(result.profiles[0].display_name, "Existing");
    assert_eq!(
        result.profiles[0].email.as_deref(),
        Some("existing@example.test")
    );
    assert!(profiles::active_password_matches(&state, "ExistingPass123").unwrap());
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn credential_failure_does_not_configure_or_unlock_the_profile() {
    let (state, dir, account) = fixture();
    profiles::lock_session(&state).unwrap();
    let id = setup_profile_id(&state).unwrap();
    assert_eq!(
        complete_sign_in(
            &state,
            &id,
            &account,
            "ExistingPass123",
            |_, _| Err("synthetic storage failure".to_string()),
            |_| Ok(())
        )
        .err(),
        Some(AccountSignInError::LocalSetupFailed)
    );
    let response = profiles::list(&state).unwrap();
    assert!(!response.profiles[0].account_configured);
    assert!(response.session_locked);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn profile_save_failure_removes_new_credentials_and_allows_retry() {
    let (state, dir, account) = fixture();
    let id = setup_profile_id(&state).unwrap();
    let path = dir.join("profiles.json");
    fs::remove_file(&path).unwrap();
    fs::create_dir(&path).unwrap();
    let removed = Cell::new(false);
    assert!(complete_sign_in(
        &state,
        &id,
        &account,
        "ExistingPass123",
        |_, _| Ok(()),
        |_| {
            removed.set(true);
            Ok(())
        }
    )
    .is_err());
    assert!(removed.get());
    assert!(!profiles::list(&state).unwrap().profiles[0].account_configured);
    fs::remove_dir(&path).unwrap();
    assert!(complete_sign_in(
        &state,
        &id,
        &account,
        "ExistingPass123",
        |_, _| Ok(()),
        |_| Ok(())
    )
    .is_ok());
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn configured_accounts_cannot_be_replaced_through_first_launch_login() {
    let (state, dir, _) = fixture();
    profiles::configure_active_account(&state, "Local", "local@example.test", "LocalPassword123")
        .unwrap();
    assert_eq!(
        setup_profile_id(&state),
        Err(AccountSignInError::LocalSetupFailed)
    );
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn errors_expose_codes_without_server_response_or_personal_data() {
    assert_eq!(
        AccountSignInError::from(AuthenticationError::HttpStatus(429)),
        AccountSignInError::RateLimited
    );
    assert_eq!(
        AccountSignInError::from(AuthenticationError::Unauthorized),
        AccountSignInError::InvalidCredentials
    );
    assert_eq!(
        AccountSignInError::from(AuthenticationError::HttpStatus(503)),
        AccountSignInError::Unavailable
    );
    assert_eq!(
        serde_json::to_value(AccountSignInError::InvalidCredentials).unwrap(),
        serde_json::json!({"code":"invalidCredentials"})
    );
}

#[test]
fn failed_cleanup_and_restart_cannot_activate_uncommitted_credentials() {
    let (state, dir, account) = fixture();
    let id = setup_profile_id(&state).unwrap();
    let path = dir.join("profiles.json");
    let original = fs::read(&path).unwrap();
    fs::remove_file(&path).unwrap();
    fs::create_dir(&path).unwrap();
    let binding = std::cell::RefCell::new(String::new());
    assert!(complete_sign_in(
        &state,
        &id,
        &account,
        "ExistingPass123",
        |_, value| {
            *binding.borrow_mut() = value.to_string();
            Ok(())
        },
        |_| Err("synthetic cleanup failure".to_string())
    )
    .is_err());
    fs::remove_dir(&path).unwrap();
    fs::write(&path, original).unwrap();
    let restarted = profiles::init(&dir).unwrap();
    assert!(profiles::verify_server_sync_binding(&restarted, &id, &binding.borrow()).is_err());
    profiles::configure_active_account(&restarted, "Local", &account.email, "LocalPassword123")
        .unwrap();
    assert!(profiles::verify_server_sync_binding(&restarted, &id, &binding.borrow()).is_err());
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn authenticated_short_passwords_import_and_unlock_without_weakening_creation() {
    for password in ["Pass1", "abc"] {
        let (state, dir, account) = fixture();
        let id = setup_profile_id(&state).unwrap();
        assert!(profiles::prepare_account_setup(&state, "New", &account.email, password).is_err());
        let binding = std::cell::RefCell::new(String::new());
        complete_sign_in(
            &state,
            &id,
            &account,
            password,
            |_, value| {
                *binding.borrow_mut() = value.to_string();
                Ok(())
            },
            |_| Ok(()),
        )
        .unwrap();
        profiles::verify_server_sync_binding(&state, &id, &binding.borrow()).unwrap();
        profiles::lock_session(&state).unwrap();
        profiles::unlock_account(&state, &id, password).unwrap();
        fs::remove_dir_all(dir).unwrap();
    }
}
