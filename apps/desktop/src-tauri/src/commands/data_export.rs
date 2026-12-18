use super::audio_dir;
use crate::{data_export, db, profiles, AudioKeyState};
use std::path::PathBuf;
use tauri::Manager;

/// "Выгрузить мои данные" (бренд `set-data`): папка выгрузки в «Загрузках»,
/// а где их нет или туда нельзя писать (Android без доступа к общей папке) —
/// в каталоге данных приложения, как у диагностики. Путь возвращается в UI.
/// Окна выбора папки нет: ради него пришлось бы заводить tauri-plugin-dialog.
#[tauri::command]
pub(crate) fn export_user_data(
    app: tauri::AppHandle,
    db: tauri::State<db::Db>,
    profiles_state: tauri::State<profiles::ProfilesState>,
    audio_key_state: tauri::State<AudioKeyState>,
) -> Result<data_export::ExportSummary, String> {
    let fallback = profiles::data_dir(&profiles_state).to_path_buf();
    let audio = audio_dir(&profiles_state);
    let version = app.package_info().version.to_string();
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let audio_key = audio_key_state.0.lock().map_err(|e| e.to_string())?;
    let export_to = |root: &PathBuf| {
        data_export::export(
            &conn,
            &data_export::ExportRequest {
                app_version: &version,
                audio_dir: &audio,
                audio_key: audio_key.as_deref(),
                target_root: root,
            },
        )
    };
    let result = match downloads_dir(&app) {
        Some(downloads) => export_to(&downloads).or_else(|_| {
            log::warn!("data export: downloads folder not writable, using the data folder");
            export_to(&fallback)
        }),
        None => export_to(&fallback),
    };
    log_outcome(&result);
    result
}

/// Counts only: never paths or contents (AGENTS.md, «Логирование»).
fn log_outcome(result: &Result<data_export::ExportSummary, String>) {
    match result {
        Ok(summary) => log::info!(
            "data export: {} tasks, {} folders, {} notes, {} reminders, {} audio, {} audio missing",
            summary.tasks,
            summary.note_folders,
            summary.notes,
            summary.reminders,
            summary.audio_files,
            summary.audio_missing
        ),
        // The error text may carry a path with the user's name: not logged.
        Err(_) => log::error!("data export failed"),
    }
}

fn downloads_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path().download_dir().ok().filter(|dir| dir.is_dir())
}
