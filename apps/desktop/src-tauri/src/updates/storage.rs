//! Owns only updater cache files, never app data, vaults, keys or migrations.
use std::{
    fs::{self, File, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};

use sha2::{Digest, Sha256};
#[cfg(any(target_os = "windows", test))]
use std::io::Read;

use super::{
    manifest::Release,
    transport,
    types::{Result, UpdateError},
};

pub struct Staged(pub PathBuf);

pub(super) struct DownloadSink {
    file: File,
    hasher: Sha256,
    received: u64,
    size: u64,
}

impl DownloadSink {
    pub fn new(file: File, size: u64) -> Self {
        Self {
            file,
            hasher: Sha256::new(),
            received: 0,
            size,
        }
    }

    pub fn push(&mut self, chunk: &[u8]) -> Result<u64> {
        let next = self
            .received
            .checked_add(chunk.len() as u64)
            .ok_or(UpdateError::TooLarge)?;
        if next > self.size {
            return Err(UpdateError::TooLarge);
        }
        self.file
            .write_all(chunk)
            .map_err(|_| UpdateError::Storage)?;
        self.hasher.update(chunk);
        self.received = next;
        Ok(next)
    }

    pub fn finish(self, expected: &str) -> Result<()> {
        if self.received != self.size
            || format!("{:x}", self.hasher.finalize()) != expected.to_ascii_lowercase()
        {
            return Err(UpdateError::Integrity);
        }
        self.file.sync_all().map_err(|_| UpdateError::Storage)
    }
}

impl Drop for Staged {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

/// Directory is dedicated to this feature; remove only our flat UUID filenames.
pub fn prepare(root: &Path) -> Result<()> {
    fs::create_dir_all(root).map_err(|_| UpdateError::Storage)?;
    for entry in fs::read_dir(root).map_err(|_| UpdateError::Storage)? {
        let entry = entry.map_err(|_| UpdateError::Storage)?;
        let path = entry.path();
        let ours = path
            .file_stem()
            .and_then(|s| s.to_str())
            .is_some_and(|s| uuid::Uuid::parse_str(s).is_ok())
            && path
                .extension()
                .and_then(|s| s.to_str())
                .is_some_and(|s| s == "part" || s == "exe");
        if ours
            && entry
                .file_type()
                .map_err(|_| UpdateError::Storage)?
                .is_file()
        {
            fs::remove_file(path).map_err(|_| UpdateError::Storage)?;
        }
    }
    Ok(())
}

pub async fn download(
    client: &reqwest::Client,
    release: &Release,
    root: &Path,
    cancelled: &AtomicBool,
    progress: impl Fn(u64),
) -> Result<Staged> {
    prepare(root)?;
    let part = Staged(root.join(format!("{}.part", uuid::Uuid::new_v4())));
    let file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&part.0)
        .map_err(|_| UpdateError::Storage)?;
    let mut response =
        transport::package(client, &release.package.url, release.package.size).await?;
    let mut sink = DownloadSink::new(file, release.package.size);
    while let Some(chunk) = response.chunk().await.map_err(|_| UpdateError::Network)? {
        if cancelled.load(Ordering::Relaxed) {
            return Err(UpdateError::Cancelled);
        }
        progress(sink.push(&chunk)?);
    }
    if cancelled.load(Ordering::Relaxed) {
        return Err(UpdateError::Cancelled);
    }
    sink.finish(&release.package.sha256)?;
    let staged = Staged(part.0.with_extension("exe"));
    fs::rename(&part.0, &staged.0).map_err(|_| UpdateError::Storage)?;
    Ok(staged)
}

#[cfg(any(target_os = "windows", test))]
pub fn verify_file(file: &mut File, release: &Release) -> Result<()> {
    if file.metadata().map_err(|_| UpdateError::Storage)?.len() != release.package.size {
        return Err(UpdateError::Integrity);
    }
    let mut buffer = [0_u8; 64 * 1024];
    let mut hasher = Sha256::new();
    loop {
        let read = file.read(&mut buffer).map_err(|_| UpdateError::Storage)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    if format!("{:x}", hasher.finalize()) != release.package.sha256.to_ascii_lowercase() {
        return Err(UpdateError::Integrity);
    }
    Ok(())
}
