//! Rows of the export document. Field names are the public format
//! (docs/data-export.md): renaming one is a schema change.

use super::collect;
use rusqlite::Connection;
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportTask {
    pub id: String,
    pub title: String,
    pub status: String,
    pub progress_percent: Option<i64>,
    pub plan_date: String,
    pub is_long_running: bool,
    pub created_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportFolder {
    pub id: String,
    pub name: String,
    pub created_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportNote {
    pub id: String,
    pub title: Option<String>,
    pub body: String,
    pub kind: String,
    pub folder_id: Option<String>,
    pub audio_file: Option<String>,
    pub audio_missing: bool,
    pub created_at: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportReminder {
    pub id: String,
    pub title: String,
    pub trigger_at_utc: String,
    pub status: String,
    pub audio_file: Option<String>,
    pub audio_missing: bool,
    pub created_at: String,
}

pub fn tasks(conn: &Connection) -> Result<Vec<ExportTask>, String> {
    collect(
        conn,
        "SELECT id, title, status, progress_percent, plan_date, is_long_running, created_at
         FROM plan_items ORDER BY plan_date, created_at",
        |row| {
            Ok(ExportTask {
                id: row.get(0)?,
                title: row.get(1)?,
                status: row.get(2)?,
                progress_percent: row.get(3)?,
                plan_date: row.get(4)?,
                is_long_running: row.get(5)?,
                created_at: row.get(6)?,
            })
        },
    )
}

pub fn folders(conn: &Connection) -> Result<Vec<ExportFolder>, String> {
    collect(
        conn,
        "SELECT id, name, created_at FROM note_groups ORDER BY created_at, name",
        |row| {
            Ok(ExportFolder {
                id: row.get(0)?,
                name: row.get(1)?,
                created_at: row.get(2)?,
            })
        },
    )
}

/// `copy_audio` gets the stored file name and returns the exported path, or
/// `None` when the recording could not be copied.
pub fn notes(
    conn: &Connection,
    mut copy_audio: impl FnMut(&str) -> Option<String>,
) -> Result<Vec<ExportNote>, String> {
    let rows = collect(
        conn,
        "SELECT id, title, body, kind, group_id, audio_path, created_at
         FROM notes ORDER BY created_at",
        |row| {
            Ok((
                ExportNote {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    body: row.get(2)?,
                    kind: row.get(3)?,
                    folder_id: row.get(4)?,
                    audio_file: None,
                    audio_missing: false,
                    created_at: row.get(6)?,
                },
                row.get::<_, Option<String>>(5)?,
            ))
        },
    )?;
    Ok(rows
        .into_iter()
        .map(|(mut note, stored)| {
            if let Some(name) = stored {
                note.audio_file = copy_audio(&name);
                note.audio_missing = note.audio_file.is_none();
            }
            note
        })
        .collect())
}

pub fn reminders(
    conn: &Connection,
    mut copy_audio: impl FnMut(&str) -> Option<String>,
) -> Result<Vec<ExportReminder>, String> {
    let rows = collect(
        conn,
        "SELECT id, title, trigger_at_utc, status, audio_path, created_at
         FROM reminders ORDER BY trigger_at_utc",
        |row| {
            Ok((
                ExportReminder {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    trigger_at_utc: row.get(2)?,
                    status: row.get(3)?,
                    audio_file: None,
                    audio_missing: false,
                    created_at: row.get(5)?,
                },
                row.get::<_, Option<String>>(4)?,
            ))
        },
    )?;
    Ok(rows
        .into_iter()
        .map(|(mut reminder, stored)| {
            if let Some(name) = stored {
                reminder.audio_file = copy_audio(&name);
                reminder.audio_missing = reminder.audio_file.is_none();
            }
            reminder
        })
        .collect())
}
