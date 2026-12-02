#![allow(clippy::unwrap_used)]
use super::*;
use crate::{server_sync::onboarding::isolation::FreshVault, sync_log, AudioKeyState};
use std::{path::PathBuf, sync::Mutex};

static REMOVED: Mutex<Vec<String>> = Mutex::new(Vec::new());

fn remove_fake(profile_id: &str, keyring_user: &str) -> Result<(), String> {
    assert_eq!(keyring_user, format!("vault-key-{profile_id}"));
    REMOVED.lock().unwrap().push(profile_id.to_string());
    Ok(())
}

fn fixture() -> (
    profiles::ProfilesState,
    PathBuf,
    String,
    profiles::PendingImport,
) {
    let dir = std::env::temp_dir().join(format!("focusnook-stage-{}", uuid::Uuid::now_v7()));
    fs::create_dir_all(&dir).unwrap();
    let state = profiles::init(&dir).unwrap();
    let old = profiles::active_profile_id(&state).unwrap();
    fs::write(
        profiles::vault_location(&state, &old).unwrap().0,
        b"preserved-original",
    )
    .unwrap();
    let pending =
        profiles::prepare_import(&state, &old, "Remote", "remote@example.test", "Pass123").unwrap();
    (state, dir, old, pending)
}

fn staged<'a>(
    state: &'a profiles::ProfilesState,
    pending: &profiles::PendingImport,
) -> ImportStage<'a> {
    let mut stage = ImportStage::begin(state, pending).unwrap();
    stage.remove_secrets = remove_fake;
    for name in stage.entry.resource_names() {
        fs::write(
            profiles::data_dir(state).join(name),
            b"synthetic-staged-resource",
        )
        .unwrap();
    }
    stage
}

fn connection() -> rusqlite::Connection {
    let conn = rusqlite::Connection::open_in_memory().unwrap();
    for migration in crate::db::MIGRATIONS {
        conn.execute(migration, []).unwrap();
    }
    conn
}

fn assert_removed(id: &str, expected: bool) {
    assert_eq!(
        REMOVED.lock().unwrap().iter().any(|value| value == id),
        expected
    );
}

#[test]
fn explicit_failed_commit_cleans_new_files_and_secrets_and_preserves_old_vault() {
    let (state, dir, old, pending) = fixture();
    let id = pending.profile_id().to_string();
    let path = pending.vault_path(&state);
    let mut stage = staged(&state, &pending);
    // Another setup wins after authentication, so the import cannot commit.
    profiles::configure_active_account(&state, "Local", "local@example.test", "LocalPassword123")
        .unwrap();
    let conn = connection();
    conn.execute("INSERT INTO notes (id, body, kind, created_at) VALUES ('old', 'preserved', 'text', '2026-01-01')", []).unwrap();
    let clock =
        sync_log::HlcClock::load(&conn, sync_log::ensure_device_identity(&conn).unwrap()).unwrap();
    let db = crate::db::Db(Mutex::new(conn));
    let hlc = sync_log::HlcClockState(Mutex::new(clock));
    let audio = AudioKeyState(Mutex::new(None));
    let fresh = FreshVault::with_connection(connection(), "fresh-device", None).unwrap();
    stage.about_to_commit().unwrap();
    let result = fresh.commit(&db, &hlc, &audio, &state, pending);
    stage.finish(result.is_ok());
    assert!(result.is_err());
    drop(stage);
    assert!(!path.exists());
    assert_removed(&id, true);
    assert_eq!(
        fs::read(profiles::vault_location(&state, &old).unwrap().0).unwrap(),
        b"preserved-original"
    );
    assert_eq!(
        db.0.lock()
            .unwrap()
            .query_row("SELECT body FROM notes", [], |r| r.get::<_, String>(0))
            .unwrap(),
        "preserved"
    );
    assert_eq!(fs::read_dir(&dir).unwrap().count(), 2);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn interrupted_precommit_import_is_reclaimed_after_restart_without_touching_unknown_files() {
    let (state, dir, old, pending) = fixture();
    let id = pending.profile_id().to_string();
    let path = pending.vault_path(&state);
    let stage = staged(&state, &pending);
    fs::write(dir.join("unregistered-vault.db"), b"unknown-owner").unwrap();
    std::mem::forget(stage);
    drop(state);
    let restarted = profiles::init(&dir).unwrap();
    recover_with(&restarted, remove_fake).unwrap();
    assert!(!path.exists());
    assert_removed(&id, true);
    assert_eq!(
        fs::read(dir.join("unregistered-vault.db")).unwrap(),
        b"unknown-owner"
    );
    assert_eq!(
        fs::read(profiles::vault_location(&restarted, &old).unwrap().0).unwrap(),
        b"preserved-original"
    );
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn committed_disk_registry_protects_import_even_before_in_memory_swap() {
    let (state, dir, _, pending) = fixture();
    let stale = profiles::init(&dir).unwrap();
    let id = pending.profile_id().to_string();
    let path = pending.vault_path(&state);
    let mut stage = staged(&stale, &pending);
    let journal = dir.join(stage.entry.journal_name());
    stage.about_to_commit().unwrap();
    profiles::commit_import(&state, pending).unwrap();
    std::mem::forget(stage);
    recover_with(&stale, remove_fake).unwrap();
    assert_eq!(fs::read(path).unwrap(), b"synthetic-staged-resource");
    assert_removed(&id, false);
    assert!(!journal.exists());
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn ambiguous_commit_with_rolled_back_registry_never_deletes_new_user_data() {
    let (state, dir, _, pending) = fixture();
    let id = pending.profile_id().to_string();
    let path = pending.vault_path(&state);
    let registry = fs::read(dir.join("profiles.json")).unwrap();
    let mut stage = staged(&state, &pending);
    let journal = dir.join(stage.entry.journal_name());
    stage.about_to_commit().unwrap();
    profiles::commit_import(&state, pending).unwrap();
    fs::write(&path, b"new-unsynced-user-data").unwrap();
    std::mem::forget(stage);
    fs::write(dir.join("profiles.json"), registry).unwrap();
    let restarted = profiles::init(&dir).unwrap();
    assert!(recover_with(&restarted, remove_fake).is_err());
    assert_eq!(fs::read(path).unwrap(), b"new-unsynced-user-data");
    assert!(journal.exists());
    assert_removed(&id, false);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn corrupt_registry_defers_cleanup_and_retry_removes_files_after_registry_recovers() {
    let (state, dir, _, pending) = fixture();
    let id = pending.profile_id().to_string();
    let path = pending.vault_path(&state);
    let registry = fs::read(dir.join("profiles.json")).unwrap();
    let stage = staged(&state, &pending);
    let journal = dir.join(stage.entry.journal_name());
    fs::write(dir.join("profiles.json"), b"invalid-registry").unwrap();
    drop(stage);
    assert!(path.exists());
    assert!(journal.exists());
    assert_removed(&id, false);
    fs::write(dir.join("profiles.json"), registry).unwrap();
    recover_with(&state, remove_fake).unwrap();
    assert!(!path.exists());
    assert_removed(&id, true);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn malformed_uuid_or_keyring_name_and_mismatched_journal_names_cannot_select_paths() {
    let (state, dir, old, pending) = fixture();
    let cases = [
        serde_json::json!({"profileId":"../outside", "keyringUser":"vault-key-../outside", "phase":"preparing"}),
        serde_json::json!({"profileId":pending.profile_id(), "keyringUser":"vault-key", "phase":"preparing"}),
        serde_json::json!({"profileId":pending.profile_id(), "keyringUser":pending.keyring_user(), "phase":"preparing"}),
    ];
    for (index, raw) in cases.iter().enumerate() {
        fs::write(
            dir.join(format!("{PREFIX}invalid-{index}.json")),
            serde_json::to_vec(raw).unwrap(),
        )
        .unwrap();
    }
    assert!(recover_with(&state, remove_fake).is_err());
    assert_removed(pending.profile_id(), false);
    assert_eq!(
        fs::read(profiles::vault_location(&state, &old).unwrap().0).unwrap(),
        b"preserved-original"
    );
    fs::remove_dir_all(dir).unwrap();
}
