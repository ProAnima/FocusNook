#![allow(clippy::unwrap_used)]
use super::*;
use crate::profiles;
use std::fs;

fn fixture() -> (profiles::ProfilesState, std::path::PathBuf, String) {
    let dir = std::env::temp_dir().join(format!("focusnook-import-{}", uuid::Uuid::now_v7()));
    fs::create_dir_all(&dir).unwrap();
    let state = profiles::init(&dir).unwrap();
    let old = profiles::active_profile_id(&state).unwrap();
    (state, dir, old)
}

fn pending(state: &profiles::ProfilesState, old: &str) -> PendingImport {
    prepare_import(state, old, "Remote", "remote@example.test", "Pass123").unwrap()
}

#[test]
fn import_preserves_original_vault_and_password_protects_both_profiles_after_restart() {
    let (state, dir, old) = fixture();
    let (old_path, old_key) = profiles::vault_location(&state, &old).unwrap();
    fs::write(&old_path, b"synthetic-preserved-vault").unwrap();
    let pending = pending(&state, &old);
    let new_id = pending.profile_id().to_string();
    let binding = pending.binding().unwrap().to_string();
    assert_ne!(pending.keyring_user(), old_key);
    assert!(!pending.vault_path(&state).exists());
    assert_eq!(profiles::list(&state).unwrap().profiles.len(), 1);
    commit_import(&state, pending).unwrap();
    let restarted = profiles::init(&dir).unwrap();
    let response = profiles::list(&restarted).unwrap();
    assert_eq!(response.active_profile_id, new_id);
    assert!(response.profiles[0].local_only);
    assert!(!response.profiles[0].account_configured);
    assert!(response.profiles[0].email.is_none());
    assert_eq!(fs::read(&old_path).unwrap(), b"synthetic-preserved-vault");
    profiles::verify_server_sync_binding(&restarted, &new_id, &binding).unwrap();
    assert!(profiles::verify_server_sync_binding(&restarted, &old, &binding).is_err());
    profiles::verify_account_password(&restarted, &old, "Pass123").unwrap();
    assert!(profiles::verify_account_password(&restarted, &old, "incorrect").is_err());
    profiles::unlock_account(&restarted, &old, "Pass123").unwrap();
    assert!(profiles::active_account_identity(&restarted).is_err());
    assert_eq!(
        profiles::vault_location(&restarted, &old).unwrap().1,
        old_key
    );
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn failed_commit_keeps_original_registry_and_allows_retry() {
    let (state, dir, old) = fixture();
    let path = dir.join("profiles.json");
    let original = fs::read(&path).unwrap();
    fs::remove_file(&path).unwrap();
    fs::create_dir(&path).unwrap();
    assert!(commit_import(&state, pending(&state, &old)).is_err());
    let response = profiles::list(&state).unwrap();
    assert_eq!(response.active_profile_id, old);
    assert!(!response.profiles[0].local_only);
    assert_eq!(response.profiles.len(), 1);
    fs::remove_dir(&path).unwrap();
    fs::write(&path, original).unwrap();
    commit_import(&state, pending(&state, &old)).unwrap();
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn changed_or_configured_source_cannot_be_archived() {
    let (state, dir, old) = fixture();
    let candidate = pending(&state, &old);
    profiles::configure_active_account(&state, "Local", "local@example.test", "LongPassword123")
        .unwrap();
    assert!(commit_import(&state, candidate).is_err());
    assert!(!profiles::is_local_only(&state, &old).unwrap());
    assert!(prepare_import(&state, &old, "Remote", "remote@example.test", "Pass123").is_err());
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn importing_remote_account_never_copies_legacy_audio_to_it() {
    let (state, dir, old) = fixture();
    fs::create_dir(dir.join("audio")).unwrap();
    fs::write(dir.join("audio/synthetic.enc"), b"synthetic-audio").unwrap();
    commit_import(&state, pending(&state, &old)).unwrap();
    let remote_audio = profiles::audio_dir(&state).unwrap();
    assert!(!remote_audio.join("synthetic.enc").exists());
    profiles::set_active(&state, &old).unwrap();
    let local_audio = profiles::audio_dir(&state).unwrap();
    assert_eq!(
        fs::read(local_audio.join("synthetic.enc")).unwrap(),
        b"synthetic-audio"
    );
    fs::remove_dir_all(dir).unwrap();
}
