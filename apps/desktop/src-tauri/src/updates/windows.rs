//! Launch only a verified per-user NSIS update. Never uninstall, clear data or elevate.
use std::path::Path;

use super::{
    manifest::Release,
    types::{Result, UpdateError},
};

#[cfg(target_os = "windows")]
pub fn launch(path: &Path, release: &Release) -> Result<()> {
    use std::{fs::OpenOptions, os::windows::fs::OpenOptionsExt, process::Command};

    // Deny write/delete sharing until CreateProcess has opened this exact executable.
    let mut file = OpenOptions::new()
        .read(true)
        .share_mode(1)
        .open(path)
        .map_err(|_| UpdateError::Storage)?;
    super::storage::verify_file(&mut file, release)?;
    // These are Tauri's passive NSIS update flags; installer handles in-place upgrade.
    Command::new(path)
        .args(["/P", "/UPDATE", "/R"])
        .spawn()
        .map_err(|_| UpdateError::Install)?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn launch(_path: &Path, _release: &Release) -> Result<()> {
    Err(UpdateError::Unsupported)
}
