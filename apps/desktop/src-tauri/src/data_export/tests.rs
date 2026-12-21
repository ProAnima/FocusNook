// unwrap/expect в тестах — норма: паника и есть сигнал «тест упал».
#![allow(clippy::unwrap_used, clippy::expect_used)]

use super::*;
use serde_json::Value;

struct TempDir(PathBuf);

impl TempDir {
    fn new(label: &str) -> Self {
        let path = std::env::temp_dir().join(format!(
            "focusnook-export-test-{label}-{}",
            uuid::Uuid::new_v4()
        ));
        fs::create_dir_all(&path).unwrap();
        Self(path)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn setup_conn() -> Connection {
    let conn = Connection::open_in_memory().unwrap();
    for sql in crate::db::MIGRATIONS {
        conn.execute(sql, []).unwrap();
    }
    conn.execute_batch(
        "INSERT INTO plan_items (id, title, status, progress_percent, plan_date, is_long_running, created_at)
           VALUES ('t1', 'Написать отчёт', 'done', 100, '2026-12-18', 0, '2026-12-18 08:00:00'),
                  ('t2', 'Long task', 'pending', NULL, '2026-12-17', 1, '2026-12-17 08:00:00');
         INSERT INTO note_groups (id, name, created_at) VALUES ('g1', 'Идеи', '2026-12-01 10:00:00');
         INSERT INTO notes (id, title, body, kind, audio_path, group_id, created_at)
           VALUES ('n1', NULL, 'Текст заметки', 'text', NULL, 'g1', '2026-12-02 10:00:00'),
                  ('n2', NULL, '', 'audio', 'n2.webm', NULL, '2026-12-03 10:00:00'),
                  ('n3', NULL, '', 'audio', 'gone.webm', NULL, '2026-12-04 10:00:00');
         INSERT INTO reminders (id, title, audio_path, trigger_at_utc, status, created_at)
           VALUES ('r1', 'Позвонить', NULL, '2026-12-19T09:00:00Z', 'scheduled', '2026-12-18 09:00:00'),
                  ('r2', 'Voice', '../escape.webm', '2026-12-20T09:00:00Z', 'scheduled', '2026-12-18 09:00:00');",
    )
    .unwrap();
    conn
}

fn read_document(summary: &ExportSummary) -> Value {
    let text = fs::read_to_string(Path::new(&summary.path).join(DATA_FILE)).unwrap();
    serde_json::from_str(&text).unwrap()
}

#[test]
fn writes_every_record_of_the_profile_in_the_documented_shape() {
    let audio = TempDir::new("audio");
    let target = TempDir::new("target");
    fs::write(audio.0.join("n2.webm"), b"voice bytes").unwrap();
    let conn = setup_conn();
    let request = ExportRequest {
        app_version: "0.1.22",
        audio_dir: &audio.0,
        audio_key: None,
        target_root: &target.0,
    };

    let summary = export(&conn, &request).unwrap();

    assert_eq!(
        (
            summary.tasks,
            summary.note_folders,
            summary.notes,
            summary.reminders
        ),
        (2, 1, 3, 2)
    );
    let doc = read_document(&summary);
    assert_eq!(doc["format"], FORMAT);
    assert_eq!(doc["schema"], SCHEMA);
    assert_eq!(doc["appVersion"], "0.1.22");
    assert!(doc["exportedAt"].as_str().unwrap().ends_with('Z'));
    assert_eq!(doc["tasks"][0]["id"], "t2");
    assert_eq!(doc["tasks"][1]["title"], "Написать отчёт");
    assert_eq!(doc["tasks"][1]["progressPercent"], 100);
    assert_eq!(doc["tasks"][0]["isLongRunning"], true);
    assert_eq!(doc["noteFolders"][0]["name"], "Идеи");
    assert_eq!(doc["notes"][0]["folderId"], "g1");
    assert_eq!(doc["notes"][0]["body"], "Текст заметки");
    assert_eq!(doc["reminders"][0]["triggerAtUtc"], "2026-12-19T09:00:00Z");
}

#[test]
fn copies_recordings_and_flags_the_ones_it_could_not_read() {
    let audio = TempDir::new("audio");
    let target = TempDir::new("target");
    fs::write(audio.0.join("n2.webm"), b"voice bytes").unwrap();
    let conn = setup_conn();
    let request = ExportRequest {
        app_version: "0.1.22",
        audio_dir: &audio.0,
        audio_key: None,
        target_root: &target.0,
    };

    let summary = export(&conn, &request).unwrap();

    // n3: file is gone; r2: a stored name with a path in it is never followed.
    assert_eq!((summary.audio_files, summary.audio_missing), (1, 2));
    let doc = read_document(&summary);
    assert_eq!(doc["notes"][1]["audioFile"], "audio/n2.webm");
    assert_eq!(doc["notes"][1]["audioMissing"], false);
    assert_eq!(doc["notes"][2]["audioFile"], Value::Null);
    assert_eq!(doc["notes"][2]["audioMissing"], true);
    assert_eq!(doc["reminders"][1]["audioMissing"], true);
    assert_eq!(doc["notes"][0]["audioMissing"], false);
    let copied = fs::read(Path::new(&summary.path).join("audio/n2.webm")).unwrap();
    assert_eq!(copied, b"voice bytes");
}

#[test]
fn decrypts_encrypted_recordings_into_plain_files() {
    let audio = TempDir::new("audio");
    let target = TempDir::new("target");
    let sealed = audio_crypto::encrypt("vault-key", b"plain voice").unwrap();
    fs::write(audio.0.join("n2.webm"), sealed).unwrap();
    let conn = setup_conn();
    let request = ExportRequest {
        app_version: "0.1.22",
        audio_dir: &audio.0,
        audio_key: Some("vault-key"),
        target_root: &target.0,
    };

    let summary = export(&conn, &request).unwrap();

    let copied = fs::read(Path::new(&summary.path).join("audio/n2.webm")).unwrap();
    assert_eq!(copied, b"plain voice");
}

#[test]
fn a_second_export_in_the_same_second_gets_its_own_folder() {
    let target = TempDir::new("target");
    let first = create_export_folder(&target.0, "2026-12-18T10:15:00Z").unwrap();
    let second = create_export_folder(&target.0, "2026-12-18T10:15:00Z").unwrap();

    assert!(first.ends_with("FocusNook-export-2026-12-18-101500"));
    assert!(second.ends_with("FocusNook-export-2026-12-18-101500-2"));
}

#[test]
fn a_failed_export_leaves_no_folder_behind() {
    let audio = TempDir::new("audio");
    let target = TempDir::new("target");
    let conn = Connection::open_in_memory().unwrap(); // no tables: the queries fail
    let request = ExportRequest {
        app_version: "0.1.22",
        audio_dir: &audio.0,
        audio_key: None,
        target_root: &target.0,
    };

    assert!(export(&conn, &request).is_err());
    assert_eq!(fs::read_dir(&target.0).unwrap().count(), 0);
}
