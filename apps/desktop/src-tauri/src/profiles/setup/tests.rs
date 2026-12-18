#![allow(clippy::unwrap_used)]
use super::*;
use crate::profiles;
use std::fs;

fn state() -> profiles::ProfilesState {
    let dir = std::env::temp_dir().join(format!("focusnook-setup-test-{}", uuid::Uuid::now_v7()));
    fs::create_dir_all(&dir).unwrap();
    profiles::init(&dir).unwrap()
}

#[test]
fn preparing_setup_does_not_unlock_or_persist_an_account() {
    let state = state();
    profiles::lock_session(&state).unwrap();
    let pending = prepare_account_setup(
        &state,
        "Existing",
        " Existing@Example.Test ",
        "ExistingPass123",
    )
    .unwrap();
    let before = profiles::list(&state).unwrap();
    assert!(!before.profiles[0].account_configured);
    assert!(before.session_locked);
    let after = commit_account_setup(&state, pending).unwrap();
    assert_eq!(
        after.profiles[0].email.as_deref(),
        Some("existing@example.test")
    );
    assert!(!after.session_locked);
    assert!(profiles::active_password_matches(&state, "ExistingPass123").unwrap());
    fs::remove_dir_all(&state.data_dir).unwrap();
}

#[test]
fn failed_profile_save_preserves_unconfigured_state_and_can_retry() {
    let state = state();
    let path = state.data_dir.join("profiles.json");
    let saved = fs::read(&path).unwrap();
    fs::remove_file(&path).unwrap();
    fs::create_dir(&path).unwrap();
    let pending = prepare_account_setup(
        &state,
        "Existing",
        "existing@example.test",
        "ExistingPass123",
    )
    .unwrap();
    assert!(commit_account_setup(&state, pending).is_err());
    assert!(!profiles::list(&state).unwrap().profiles[0].account_configured);
    fs::remove_dir(&path).unwrap();
    fs::write(&path, saved).unwrap();
    profiles::configure_active_account(
        &state,
        "Existing",
        "existing@example.test",
        "ExistingPass123",
    )
    .unwrap();
    assert!(profiles::list(&state).unwrap().profiles[0].account_configured);
    fs::remove_dir_all(&state.data_dir).unwrap();
}

#[test]
fn pending_setup_cannot_replace_an_account_configured_while_waiting() {
    let state = state();
    let pending = prepare_account_setup(
        &state,
        "Existing",
        "existing@example.test",
        "ExistingPass123",
    )
    .unwrap();
    profiles::configure_active_account(&state, "Other", "other@example.test", "OtherPassword123")
        .unwrap();
    assert!(commit_account_setup(&state, pending).is_err());
    assert_eq!(
        profiles::list(&state).unwrap().profiles[0].email.as_deref(),
        Some("other@example.test")
    );
    fs::remove_dir_all(&state.data_dir).unwrap();
}
