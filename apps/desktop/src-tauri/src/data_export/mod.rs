//! "Выгрузить мои данные" (бренд `set-data`): задачи, заметки, папки заметок
//! и напоминания активного профиля — в открытом формате. Папка выгрузки:
//! `FocusNook-export-<UTC-время>/` с `focusnook-data.json` (форма описана в
//! docs/data-export.md) и `audio/` — голосовые записи заметок и напоминаний,
//! расшифрованные в исходный WebM. Запись, которую не удалось прочитать, не
//! пропадает молча: у неё `audioFile: null`, `audioMissing: true`, а счётчик
//! `audio_missing` возвращается в UI.

use crate::audio_crypto;
use rusqlite::{Connection, Row};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

mod rows;

pub const FORMAT: &str = "focusnook-export";
pub const SCHEMA: u32 = 1;
pub const DATA_FILE: &str = "focusnook-data.json";
pub const AUDIO_DIR: &str = "audio";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportDocument {
    pub format: &'static str,
    pub schema: u32,
    pub app_version: String,
    pub exported_at: String,
    pub tasks: Vec<rows::ExportTask>,
    pub note_folders: Vec<rows::ExportFolder>,
    pub notes: Vec<rows::ExportNote>,
    pub reminders: Vec<rows::ExportReminder>,
}

/// What the UI shows after an export: where it went and how much it holds.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSummary {
    pub path: String,
    pub tasks: usize,
    pub note_folders: usize,
    pub notes: usize,
    pub reminders: usize,
    pub audio_files: usize,
    pub audio_missing: usize,
}

pub struct ExportRequest<'a> {
    pub app_version: &'a str,
    /// The active profile's audio folder.
    pub audio_dir: &'a Path,
    /// Vault key for encrypted recordings; `None` when they are stored as is.
    pub audio_key: Option<&'a str>,
    /// Where the export folder is created (Downloads, or the data folder).
    pub target_root: &'a Path,
}

/// Writes the export folder and returns its summary. A half-written folder is
/// removed on failure, so a failed export leaves nothing behind.
pub fn export(conn: &Connection, request: &ExportRequest) -> Result<ExportSummary, String> {
    let exported_at: String = conn
        .query_row("SELECT strftime('%Y-%m-%dT%H:%M:%SZ', 'now')", [], |row| {
            row.get(0)
        })
        .map_err(|e| e.to_string())?;
    let folder = create_export_folder(request.target_root, &exported_at)?;
    match write_export(conn, request, &folder, exported_at) {
        Ok(summary) => Ok(summary),
        Err(err) => {
            // Best effort: the folder is ours and new, nothing else is in it.
            let _ = fs::remove_dir_all(&folder);
            Err(err)
        }
    }
}

fn write_export(
    conn: &Connection,
    request: &ExportRequest,
    folder: &Path,
    exported_at: String,
) -> Result<ExportSummary, String> {
    let mut audio = AudioCopier::new(request, folder);
    let notes = rows::notes(conn, |name| audio.copy(name))?;
    let reminders = rows::reminders(conn, |name| audio.copy(name))?;
    let document = ExportDocument {
        format: FORMAT,
        schema: SCHEMA,
        app_version: request.app_version.to_string(),
        exported_at,
        tasks: rows::tasks(conn)?,
        note_folders: rows::folders(conn)?,
        notes,
        reminders,
    };
    let json = serde_json::to_string_pretty(&document).map_err(|e| e.to_string())?;
    fs::write(folder.join(DATA_FILE), json).map_err(|e| e.to_string())?;
    Ok(ExportSummary {
        path: folder.display().to_string(),
        tasks: document.tasks.len(),
        note_folders: document.note_folders.len(),
        notes: document.notes.len(),
        reminders: document.reminders.len(),
        audio_files: audio.copied,
        audio_missing: audio.missing,
    })
}

/// `FocusNook-export-2026-12-18-101500`, with `-2`, `-3`… if that name is taken.
fn create_export_folder(root: &Path, exported_at: &str) -> Result<PathBuf, String> {
    let stamp: String = exported_at
        .chars()
        .filter(|c| *c != 'Z')
        .map(|c| if c == 'T' { '-' } else { c })
        .filter(|c| *c != ':')
        .collect();
    let base = format!("FocusNook-export-{stamp}");
    for attempt in 1..=100 {
        let name = if attempt == 1 {
            base.clone()
        } else {
            format!("{base}-{attempt}")
        };
        let candidate = root.join(name);
        match fs::create_dir(&candidate) {
            Ok(()) => return Ok(candidate),
            Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(err) => return Err(err.to_string()),
        }
    }
    Err("не удалось подобрать имя папки выгрузки".to_string())
}

/// Copies recordings into `audio/`, decrypting them; counts what it could not read.
struct AudioCopier<'a> {
    request: &'a ExportRequest<'a>,
    target: PathBuf,
    copied: usize,
    missing: usize,
}

impl<'a> AudioCopier<'a> {
    fn new(request: &'a ExportRequest<'a>, folder: &Path) -> Self {
        Self {
            request,
            target: folder.join(AUDIO_DIR),
            copied: 0,
            missing: 0,
        }
    }

    /// The exported file's path relative to the export folder, or `None` if
    /// the recording could not be read (missing file, wrong key, bad name).
    fn copy(&mut self, name: &str) -> Option<String> {
        match self.try_copy(name) {
            Ok(relative) => {
                self.copied += 1;
                Some(relative)
            }
            Err(()) => {
                self.missing += 1;
                None
            }
        }
    }

    fn try_copy(&self, name: &str) -> Result<String, ()> {
        // audio_path is a bare file name; anything else is not ours to read.
        if Path::new(name).file_name().and_then(|n| n.to_str()) != Some(name) {
            return Err(());
        }
        let source = self.request.audio_dir.join(name);
        let bytes = match self.request.audio_key {
            Some(key) => audio_crypto::read_and_migrate(&source, key).map_err(|_| ())?,
            None => fs::read(&source).map_err(|_| ())?,
        };
        fs::create_dir_all(&self.target).map_err(|_| ())?;
        fs::write(self.target.join(name), bytes).map_err(|_| ())?;
        Ok(format!("{AUDIO_DIR}/{name}"))
    }
}

fn collect<T>(
    conn: &Connection,
    sql: &str,
    map: impl FnMut(&Row) -> rusqlite::Result<T>,
) -> Result<Vec<T>, String> {
    let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], map)
        .map_err(|e| e.to_string())?
        .collect::<rusqlite::Result<Vec<_>>>()
        .map_err(|e| e.to_string())?;
    Ok(rows)
}

#[cfg(test)]
mod tests;
