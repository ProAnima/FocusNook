#![allow(clippy::unwrap_used)]
use super::*;
use std::{fs, sync::Mutex};

fn connection() -> rusqlite::Connection {
    let conn = rusqlite::Connection::open_in_memory().unwrap();
    for migration in crate::db::MIGRATIONS {
        conn.execute(migration, []).unwrap();
    }
    conn
}

fn runtime() -> (db::Db, sync_log::HlcClockState, AudioKeyState) {
    let conn = connection();
    conn.execute("INSERT INTO notes (id, body, kind, created_at) VALUES ('synthetic', 'preserved', 'text', '2026-01-01')", []).unwrap();
    let id = sync_log::ensure_device_identity(&conn).unwrap();
    let clock = sync_log::HlcClock::load(&conn, id).unwrap();
    (
        db::Db(Mutex::new(conn)),
        sync_log::HlcClockState(Mutex::new(clock)),
        AudioKeyState(Mutex::new(Some("old-synthetic-key".to_string()))),
    )
}

#[test]
fn isolated_commit_installs_empty_vault_and_matching_device_clock_and_audio_key() {
    let dir = std::env::temp_dir().join(format!("focusnook-vault-test-{}", uuid::Uuid::now_v7()));
    fs::create_dir_all(&dir).unwrap();
    let state = profiles::init(&dir).unwrap();
    let old = profiles::active_profile_id(&state).unwrap();
    let pending =
        profiles::prepare_import(&state, &old, "Remote", "remote@example.test", "Pass123").unwrap();
    let fresh = FreshVault::with_connection(
        connection(),
        "new-synthetic-device",
        Some("new-synthetic-key".to_string()),
    )
    .unwrap();
    let (db, clock, audio) = runtime();
    fresh.commit(&db, &clock, &audio, &state, pending).unwrap();
    let mut conn = db.0.lock().unwrap();
    assert_eq!(
        conn.query_row("SELECT COUNT(*) FROM notes", [], |row| row.get::<_, i64>(0))
            .unwrap(),
        0
    );
    assert_eq!(
        sync_log::ensure_device_identity(&conn).unwrap(),
        "new-synthetic-device"
    );
    let tx = conn.transaction().unwrap();
    assert_eq!(
        clock.0.lock().unwrap().next(&tx).unwrap().device_id(),
        "new-synthetic-device"
    );
    assert_eq!(
        audio.0.lock().unwrap().as_deref(),
        Some("new-synthetic-key")
    );
    drop(tx);
    drop(conn);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn failed_registry_commit_leaves_runtime_and_old_database_untouched() {
    let dir = std::env::temp_dir().join(format!("focusnook-vault-test-{}", uuid::Uuid::now_v7()));
    fs::create_dir_all(&dir).unwrap();
    let state = profiles::init(&dir).unwrap();
    let old = profiles::active_profile_id(&state).unwrap();
    let pending =
        profiles::prepare_import(&state, &old, "Remote", "remote@example.test", "Pass123").unwrap();
    fs::remove_file(dir.join("profiles.json")).unwrap();
    fs::create_dir(dir.join("profiles.json")).unwrap();
    let fresh =
        FreshVault::with_connection(connection(), "new-device", Some("new-key".to_string()))
            .unwrap();
    let (db, clock, audio) = runtime();
    let previous_device = sync_log::ensure_device_identity(&db.0.lock().unwrap()).unwrap();
    assert!(fresh.commit(&db, &clock, &audio, &state, pending).is_err());
    let conn = db.0.lock().unwrap();
    assert_eq!(
        conn.query_row("SELECT body FROM notes", [], |row| row.get::<_, String>(0))
            .unwrap(),
        "preserved"
    );
    assert_eq!(
        sync_log::ensure_device_identity(&conn).unwrap(),
        previous_device
    );
    assert_eq!(
        audio.0.lock().unwrap().as_deref(),
        Some("old-synthetic-key")
    );
    assert_eq!(profiles::active_profile_id(&state).unwrap(), old);
    fs::remove_dir_all(dir).unwrap();
}
