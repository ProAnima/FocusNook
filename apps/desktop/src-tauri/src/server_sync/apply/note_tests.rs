use super::super::*;
use crate::notes;
use crate::server_sync::journal::ready_unsynced_operations;
use crate::server_sync::payload::client_operation;
use crate::server_sync::test_support::sync_test_conn;
use crate::sync_log::{Hlc, HlcClock};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use serde_json::json;

type TestResult<T = ()> = Result<T, Box<dyn std::error::Error>>;

const PROFILE: &str = "local-profile";
const REMOTE_PROFILE: &str = "account-profile";
const DESKTOP: &str = "desktop-device";
const PHONE: &str = "phone-device";
const MEDIA_KEY: &str = "note-sync-test-key";

fn clock(conn: &Connection, device: &str) -> TestResult<HlcClock> {
    Ok(HlcClock::load(conn, device.to_string())?)
}

fn outgoing(conn: &Connection) -> TestResult<Vec<RemoteOperation>> {
    ready_unsynced_operations(conn, PROFILE, REMOTE_PROFILE)?
        .iter()
        .map(|operation| {
            let wire = client_operation(operation, Some(MEDIA_KEY))?;
            Ok(RemoteOperation {
                created_at: None,
                payload_key_id: None,
                payload_nonce: None,
                device_id: wire.device_id,
                entity_id: wire.entity_id,
                entity_type: wire.entity_type,
                hlc: wire.hlc,
                op: wire.op,
                operation_id: wire.operation_id,
                payload_ciphertext: wire.payload_ciphertext,
                schema_version: wire.schema_version,
            })
        })
        .collect()
}

// Exercise the DB portion of receiving an exchange without a Tauri app or HTTP relay.
fn receive(conn: &Connection, device: &str, operations: &[RemoteOperation]) -> TestResult {
    let mut clock = clock(conn, device)?;
    for operation in operations {
        apply_remote_operation(conn, PROFILE, device, operation, Some(MEDIA_KEY))?;
        mark_delivered(
            conn,
            REMOTE_PROFILE,
            std::slice::from_ref(&operation.operation_id),
        )?;
        let hlc = Hlc::parse(&operation.hlc).ok_or("invalid test operation HLC")?;
        clock.observe(conn, &hlc)?;
    }
    Ok(())
}

fn acknowledge(conn: &Connection, operations: &[RemoteOperation]) -> TestResult {
    let ids: Vec<_> = operations
        .iter()
        .map(|op| op.operation_id.clone())
        .collect();
    mark_synced(conn, &ids)?;
    mark_delivered(conn, REMOTE_PROFILE, &ids)?;
    Ok(())
}

fn deliver(
    source: &Connection,
    destination: &Connection,
    device: &str,
) -> TestResult<Vec<RemoteOperation>> {
    let operations = outgoing(source)?;
    receive(destination, device, &operations)?;
    acknowledge(source, &operations)?;
    Ok(operations)
}

fn assert_note(conn: &Connection, id: &str, body: &str, group: Option<&str>) -> TestResult {
    let notes = notes::list(conn)?;
    let note = notes.iter().find(|note| note.id == id);
    assert_eq!(
        serde_json::to_value(note)?,
        json!({
            "id": id, "title": null, "body": body, "kind": "text",
            "audioPath": null, "groupId": group,
        })
    );
    Ok(())
}

fn assert_journal(conn: &Connection, expected: usize) -> TestResult {
    let (total, synced): (usize, usize) = conn.query_row(
        "SELECT COUNT(*), COUNT(synced_at) FROM sync_operations WHERE profile_id = ?1",
        params![PROFILE],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;
    assert_eq!((total, synced), (expected, expected));
    assert!(outgoing(conn)?.is_empty());
    Ok(())
}

#[test]
fn note_lifecycle_between_two_databases_survives_full_replay() -> TestResult {
    let mut desktop = sync_test_conn();
    let mut phone = sync_test_conn();
    let mut desktop_clock = clock(&desktop, DESKTOP)?;
    let group = notes::create_group(&mut desktop, &mut desktop_clock, PROFILE, "Идеи")?;
    let note = notes::create(
        &mut desktop,
        &mut desktop_clock,
        PROFILE,
        "Черновик\n第二行",
        Some(&group.id),
    )?;
    let mut history = deliver(&desktop, &phone, PHONE)?;
    assert_note(&phone, &note.id, &note.body, Some(&group.id))?;
    let groups = notes::list_groups(&phone)?;
    assert_eq!(groups.len(), 1);
    assert_eq!((&groups[0].id, &groups[0].name), (&group.id, &group.name));

    let mut phone_clock = clock(&phone, PHONE)?;
    notes::update_body(&mut phone, &mut phone_clock, PROFILE, &note.id, "Готово ✅")?;
    notes::move_to_group(&mut phone, &mut phone_clock, PROFILE, &note.id, None)?;
    history.extend(deliver(&phone, &desktop, DESKTOP)?);
    assert_note(&desktop, &note.id, "Готово ✅", None)?;

    desktop_clock = clock(&desktop, DESKTOP)?;
    notes::delete(
        &mut desktop,
        &mut desktop_clock,
        PROFILE,
        &std::env::temp_dir(),
        &note.id,
    )?;
    history.extend(deliver(&desktop, &phone, PHONE)?);
    for (conn, device) in [(&desktop, DESKTOP), (&phone, PHONE)] {
        receive(conn, device, &history)?;
        assert!(notes::list(conn)?.is_empty());
        assert_journal(conn, 5)?;
    }
    Ok(())
}

#[test]
fn note_reconnect_retries_unacknowledged_create_and_receives_offline_changes() -> TestResult {
    let mut desktop = sync_test_conn();
    let mut phone = sync_test_conn();
    let mut desktop_clock = clock(&desktop, DESKTOP)?;
    let note = notes::create(&mut desktop, &mut desktop_clock, PROFILE, "draft", None)?;
    let unacknowledged = outgoing(&desktop)?;
    receive(&phone, PHONE, &unacknowledged)?;

    let mut phone_clock = clock(&phone, PHONE)?;
    notes::update_body(
        &mut phone,
        &mut phone_clock,
        PROFILE,
        &note.id,
        "offline edit",
    )?;
    // A lost response leaves the sender's operation pending; reconnect sends it again.
    let retried = deliver(&desktop, &phone, PHONE)?;
    assert_eq!(retried.len(), 1);
    assert_eq!(retried[0].operation_id, unacknowledged[0].operation_id);
    assert_note(&phone, &note.id, "offline edit", None)?;
    let updates = deliver(&phone, &desktop, DESKTOP)?;
    assert_eq!(updates.len(), 1);
    assert_note(&desktop, &note.id, "offline edit", None)?;

    notes::update_body(&mut phone, &mut phone_clock, PROFILE, &note.id, "last edit")?;
    notes::delete(
        &mut phone,
        &mut phone_clock,
        PROFILE,
        &std::env::temp_dir(),
        &note.id,
    )?;
    let queued = deliver(&phone, &desktop, DESKTOP)?;
    assert_eq!(queued.len(), 2);
    receive(&desktop, DESKTOP, &queued)?;
    assert!(notes::list(&desktop)?.is_empty());
    assert_journal(&desktop, 4)?;
    assert_journal(&phone, 4)?;
    Ok(())
}

#[test]
fn note_restore_with_same_device_id_replays_full_history_into_empty_database() -> TestResult {
    let mut original = sync_test_conn();
    let restored = sync_test_conn();
    let mut clock = clock(&original, DESKTOP)?;
    let group = notes::create_group(&mut original, &mut clock, PROFILE, "Restored group")?;
    let note = notes::create(
        &mut original,
        &mut clock,
        PROFILE,
        "restore me",
        Some(&group.id),
    )?;
    notes::update_body(
        &mut original,
        &mut clock,
        PROFILE,
        &note.id,
        "restored edit",
    )?;
    let deleted = notes::create(&mut original, &mut clock, PROFILE, "deleted", None)?;
    notes::delete(
        &mut original,
        &mut clock,
        PROFILE,
        &std::env::temp_dir(),
        &deleted.id,
    )?;

    let history = deliver(&original, &restored, DESKTOP)?;
    receive(&restored, DESKTOP, &history)?;
    assert_note(&restored, &note.id, "restored edit", Some(&group.id))?;
    assert_eq!(notes::list(&restored)?.len(), 1);
    assert_eq!(notes::list_groups(&restored)?.len(), 1);
    assert_journal(&restored, 5)?;
    Ok(())
}

#[test]
fn note_restore_with_same_device_id_applies_missing_update() -> TestResult {
    let mut original = sync_test_conn();
    let restored = sync_test_conn();
    let mut source_clock = clock(&original, PHONE)?;
    let note = notes::create(&mut original, &mut source_clock, PROFILE, "old", None)?;
    deliver(&original, &restored, DESKTOP)?;
    source_clock = clock(&original, DESKTOP)?;
    notes::update_body(
        &mut original,
        &mut source_clock,
        PROFILE,
        &note.id,
        "restored edit",
    )?;

    let history = deliver(&original, &restored, DESKTOP)?;
    receive(&restored, DESKTOP, &history)?;
    assert_note(&restored, &note.id, "restored edit", None)?;
    assert_journal(&restored, 2)?;
    Ok(())
}

#[test]
fn note_restore_with_same_device_id_applies_missing_delete() -> TestResult {
    let mut original = sync_test_conn();
    let restored = sync_test_conn();
    let mut source_clock = clock(&original, PHONE)?;
    let note = notes::create(&mut original, &mut source_clock, PROFILE, "delete me", None)?;
    deliver(&original, &restored, DESKTOP)?;
    source_clock = clock(&original, DESKTOP)?;
    notes::delete(
        &mut original,
        &mut source_clock,
        PROFILE,
        &std::env::temp_dir(),
        &note.id,
    )?;

    let history = deliver(&original, &restored, DESKTOP)?;
    receive(&restored, DESKTOP, &history)?;
    assert!(notes::list(&restored)?.is_empty());
    assert_journal(&restored, 2)?;
    Ok(())
}

#[test]
fn note_same_device_echo_preserves_newer_unsent_edit() -> TestResult {
    let mut conn = sync_test_conn();
    let mut clock = clock(&conn, DESKTOP)?;
    let note = notes::create(&mut conn, &mut clock, PROFILE, "old", None)?;
    let echo = outgoing(&conn)?;
    notes::update_body(&mut conn, &mut clock, PROFILE, &note.id, "unsent edit")?;

    receive(&conn, DESKTOP, &echo)?;
    assert_note(&conn, &note.id, "unsent edit", None)?;
    let pending = outgoing(&conn)?;
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].op, "update");
    Ok(())
}

#[test]
fn note_stale_create_cannot_resurrect_a_deleted_note() -> TestResult {
    let mut conn = sync_test_conn();
    let mut clock = clock(&conn, DESKTOP)?;
    let note = notes::create(&mut conn, &mut clock, PROFILE, "old", None)?;
    let mut old_create = outgoing(&conn)?.remove(0);
    notes::delete(
        &mut conn,
        &mut clock,
        PROFILE,
        &std::env::temp_dir(),
        &note.id,
    )?;

    // An unseen older operation still needs the HLC guard, even from our device.
    for device in [DESKTOP, PHONE] {
        old_create.operation_id = uuid::Uuid::now_v7().to_string();
        receive(&conn, device, std::slice::from_ref(&old_create))?;
        assert!(notes::list(&conn)?.is_empty());
        assert!(operation_exists(&conn, PROFILE, &old_create.operation_id)?);
    }
    Ok(())
}

struct TestAudioDir(std::path::PathBuf);

impl Drop for TestAudioDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn own_audio_note_replay_registers_inbox_and_materializes_readable_audio() -> TestResult {
    let conn = sync_test_conn();
    let directory = TestAudioDir(
        std::env::temp_dir().join(format!("focusnook-own-audio-{}", uuid::Uuid::now_v7())),
    );
    let patch = json!({ "kind": "audio", "audioPath": "own-voice.webm", "groupId": null });
    let operation = RemoteOperation {
        created_at: None,
        payload_key_id: None,
        payload_nonce: None,
        device_id: DESKTOP.to_string(),
        entity_id: "own-audio-note".to_string(),
        entity_type: "note".to_string(),
        hlc: "2026-07-07T10:00:00.000Z-0000-desktop-device".to_string(),
        op: "create".to_string(),
        operation_id: "own-audio-create".to_string(),
        payload_ciphertext: STANDARD.encode(crate::blob_crypto::encrypt(
            MEDIA_KEY,
            patch.to_string().as_bytes(),
        )?),
        schema_version: 1,
    };
    receive(&conn, DESKTOP, std::slice::from_ref(&operation))?;
    // This is the inbox consumed by engine::download_pending_blobs, independent of
    // apply_exchange_response's returned attachment list.
    assert_eq!(
        sync_blobs::pending_downloads(&conn, PROFILE)?,
        ["own-voice.webm"]
    );
    let encrypted = crate::blob_crypto::encrypt(MEDIA_KEY, b"synthetic audio bytes")?;
    let response = sync_blobs::DownloadBlobResponse {
        blob_id: String::new(),
        bytes_base64: STANDARD.encode(&encrypted),
        content_type: "audio/webm".to_string(),
        sha256: crate::blob_crypto::sha256_hex(&encrypted),
        size_bytes: encrypted.len() as i64,
    };
    sync_blobs::materialize_download(
        &conn,
        PROFILE,
        &directory.0,
        Some("restored-vault-test-key"),
        MEDIA_KEY,
        "own-voice.webm",
        &response,
    )?;
    assert_eq!(
        notes::read_audio(
            &conn,
            &directory.0,
            Some("restored-vault-test-key"),
            &operation.entity_id
        )?,
        STANDARD.encode(b"synthetic audio bytes")
    );
    receive(&conn, DESKTOP, &[operation])?;
    assert!(sync_blobs::pending_downloads(&conn, PROFILE)?.is_empty());
    Ok(())
}

fn alarm_update(
    conn: &Connection,
    device: &str,
    operation: &RemoteOperation,
) -> TestResult<Option<Option<crate::reminders::ReminderDto>>> {
    let mut update = None;
    reconcile_reminder_alarm_with(conn, device, operation, |reminder| update = Some(reminder))?;
    Ok(update)
}

#[test]
fn own_reminder_replay_restores_scheduled_alarm_and_reschedule() -> TestResult {
    let mut original = sync_test_conn();
    let restored = sync_test_conn();
    let mut clock = clock(&original, DESKTOP)?;
    let reminder = crate::reminders::create(
        &mut original,
        &mut clock,
        PROFILE,
        "Reminder",
        "2030-01-01T10:00:00.000Z",
    )?;
    let create = deliver(&original, &restored, DESKTOP)?.remove(0);
    assert!(matches!(
        alarm_update(&restored, DESKTOP, &create)?,
        Some(Some(alarm)) if alarm.id == reminder.id && alarm.trigger_at_utc == reminder.trigger_at_utc
    ));
    crate::reminders::reschedule(
        &mut original,
        &mut clock,
        PROFILE,
        &reminder.id,
        "2030-01-02T10:00:00.000Z",
    )?;
    let update = deliver(&original, &restored, DESKTOP)?.remove(0);
    assert!(matches!(
        alarm_update(&restored, DESKTOP, &update)?,
        Some(Some(alarm)) if alarm.trigger_at_utc == "2030-01-02T10:00:00.000Z"
    ));
    receive(&restored, DESKTOP, std::slice::from_ref(&create))?;
    assert!(matches!(
        alarm_update(&restored, DESKTOP, &create)?,
        Some(Some(alarm)) if alarm.trigger_at_utc == "2030-01-02T10:00:00.000Z"
    ));
    Ok(())
}

#[test]
fn own_reminder_replay_cancels_acknowledged_and_deleted_alarms() -> TestResult {
    let mut original = sync_test_conn();
    let restored = sync_test_conn();
    let mut clock = clock(&original, DESKTOP)?;
    let reminder = crate::reminders::create(
        &mut original,
        &mut clock,
        PROFILE,
        "Reminder",
        "2030-01-01T10:00:00.000Z",
    )?;
    deliver(&original, &restored, DESKTOP)?;
    crate::reminders::acknowledge(&mut original, &mut clock, PROFILE, &reminder.id)?;
    let acknowledged = deliver(&original, &restored, DESKTOP)?.remove(0);
    assert!(matches!(
        alarm_update(&restored, DESKTOP, &acknowledged)?,
        Some(None)
    ));
    crate::reminders::delete(
        &mut original,
        &mut clock,
        PROFILE,
        &std::env::temp_dir(),
        &reminder.id,
    )?;
    let deleted = deliver(&original, &restored, DESKTOP)?.remove(0);
    assert!(matches!(
        alarm_update(&restored, DESKTOP, &deleted)?,
        Some(None)
    ));
    Ok(())
}

#[test]
fn replayed_stale_reminder_delete_preserves_newer_scheduled_alarm() -> TestResult {
    let mut conn = sync_test_conn();
    let mut clock = clock(&conn, PHONE)?;
    let reminder = crate::reminders::create(
        &mut conn,
        &mut clock,
        PROFILE,
        "Reminder",
        "2030-01-01T10:00:00.000Z",
    )?;
    let mut stale_delete = outgoing(&conn)?.remove(0);
    stale_delete.op = "delete".to_string();
    stale_delete.operation_id = "stale-delete".to_string();
    stale_delete.payload_ciphertext = "{}".to_string();
    crate::reminders::reschedule(
        &mut conn,
        &mut clock,
        PROFILE,
        &reminder.id,
        "2030-01-02T10:00:00.000Z",
    )?;
    receive(&conn, DESKTOP, std::slice::from_ref(&stale_delete))?;
    for local_device in [DESKTOP, PHONE] {
        assert!(matches!(
            alarm_update(&conn, local_device, &stale_delete)?,
            Some(Some(alarm)) if alarm.trigger_at_utc == "2030-01-02T10:00:00.000Z"
        ));
    }
    Ok(())
}
