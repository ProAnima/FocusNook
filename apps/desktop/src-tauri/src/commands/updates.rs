//! Thin update commands. No arbitrary URLs/paths or install arguments cross IPC.
use tauri::{AppHandle, Manager, State};
use tauri_plugin_opener::OpenerExt;

use crate::updates::{Phase, Result, Snapshot, UpdateError, UpdatesState};

#[tauri::command]
pub fn update_status(state: State<'_, UpdatesState>) -> Result<Snapshot> {
    state.snapshot()
}

#[tauri::command]
pub async fn check_for_updates(
    app: AppHandle,
    state: State<'_, UpdatesState>,
    force: bool,
) -> Result<Snapshot> {
    state
        .check(&app.package_info().version.to_string(), force)
        .await
}

#[tauri::command]
pub async fn download_update(app: AppHandle, state: State<'_, UpdatesState>) -> Result<Snapshot> {
    let root = app
        .path()
        .app_cache_dir()
        .map_err(|_| UpdateError::Storage)?
        .join("focusnook-updater");
    state.download(&root).await
}

#[tauri::command]
pub fn cancel_update_download(state: State<'_, UpdatesState>) {
    state.cancel();
}

#[tauri::command]
pub async fn install_update(app: AppHandle, state: State<'_, UpdatesState>) -> Result<Snapshot> {
    let snapshot = state.install().await?;
    if snapshot.phase == Phase::Installing {
        app.exit(0);
    }
    Ok(snapshot)
}

#[tauri::command]
pub async fn open_update_download(app: AppHandle, state: State<'_, UpdatesState>) -> Result<()> {
    app.opener()
        .open_url(state.external_url().await?, None::<&str>)
        .map_err(|_| UpdateError::Install)
}
