//! Signed, bounded updates independent of sync/account state. Installs require an explicit command.
mod manifest;
mod storage;
mod transport;
mod types;
mod windows;

#[cfg(test)]
mod tests;

use std::{
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

pub use types::{InstallKind, Phase, Result, Snapshot, UpdateError};

#[derive(Default)]
struct Work {
    release: Option<manifest::Release>,
    staged: Option<storage::Staged>,
    attempted: Option<Instant>,
    succeeded: bool,
}

#[derive(Default)]
pub struct UpdatesState {
    work: tokio::sync::Mutex<Work>,
    view: Mutex<Snapshot>,
    cancelled: AtomicBool,
}

pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |n| n.as_secs())
}

fn target() -> Result<String> {
    match std::env::consts::OS {
        "windows" => Ok(format!("windows-{}", std::env::consts::ARCH)),
        "android" => match option_env!("FOCUSNOOK_ANDROID_UPDATE_MODE").unwrap_or("manual") {
            "manual" => Ok("android-universal".into()),
            "store" => Ok("android-store".into()),
            _ => Err(UpdateError::NotConfigured),
        },
        _ => Err(UpdateError::Unsupported),
    }
}

impl UpdatesState {
    pub fn snapshot(&self) -> Result<Snapshot> {
        self.view
            .lock()
            .map(|v| v.clone())
            .map_err(|_| UpdateError::Storage)
    }

    fn change(&self, update: impl FnOnce(&mut Snapshot)) -> Result<Snapshot> {
        let mut view = self.view.lock().map_err(|_| UpdateError::Storage)?;
        update(&mut view);
        Ok(view.clone())
    }

    fn finish(&self, result: Result<()>, phase: Phase) -> Result<Snapshot> {
        self.change(|v| {
            v.phase = if result.is_ok() { phase } else { Phase::Error };
            v.error = result.err();
        })
    }

    pub fn cancel(&self) {
        self.cancelled.store(true, Ordering::Relaxed);
    }

    pub async fn check(&self, current: &str, force: bool) -> Result<Snapshot> {
        let mut work = self.work.try_lock().map_err(|_| UpdateError::Busy)?;
        let interval = if force {
            30
        } else if work.succeeded {
            6 * 60 * 60
        } else {
            15 * 60
        };
        if work
            .attempted
            .is_some_and(|t| t.elapsed() < Duration::from_secs(interval))
        {
            return self.snapshot();
        }
        work.attempted = Some(Instant::now());
        self.change(|v| {
            v.phase = Phase::Checking;
            v.error = None;
        })?;
        let result = self.fetch(current).await;
        work.succeeded = result.is_ok();
        match result {
            Ok(release) => {
                // Invalidate any staged older offer before exposing new metadata.
                work.staged = None;
                work.release = release;
                self.change(|v| {
                    v.offer = work.release.as_ref().map(|r| r.offer.clone());
                    v.phase = if v.offer.is_some() {
                        Phase::Available
                    } else {
                        Phase::Idle
                    };
                    v.received = 0;
                    v.last_checked = Some(now());
                })
            }
            Err(error) => {
                work.release = None;
                work.staged = None;
                self.change(|v| v.offer = None)?;
                self.finish(Err(error), Phase::Idle)
            }
        }
    }

    async fn fetch(&self, current: &str) -> Result<Option<manifest::Release>> {
        let key = manifest::public_key(
            option_env!("FOCUSNOOK_UPDATE_PUBLIC_KEY")
                .filter(|value| !value.trim().is_empty())
                .unwrap_or(include_str!("../../updates.pub")),
        )?;
        let target = target()?;
        let bytes = transport::check(&transport::client()?, &target, current).await?;
        bytes
            .map(|b| manifest::parse(&b, &key, &target, current, now()))
            .transpose()
            .map(Option::flatten)
    }

    pub async fn download(&self, root: &Path) -> Result<Snapshot> {
        let mut work = self.work.try_lock().map_err(|_| UpdateError::Busy)?;
        let release = work.release.clone().ok_or(UpdateError::NotReady)?;
        fresh(&release)?;
        if release.offer.kind != InstallKind::Windows {
            return Err(UpdateError::Unsupported);
        }
        if work.staged.is_some() {
            return self.snapshot();
        }
        self.cancelled.store(false, Ordering::Relaxed);
        self.change(|v| {
            v.phase = Phase::Downloading;
            v.error = None;
            v.received = 0;
        })?;
        let result = self.stage(&release, root).await;
        match result {
            Ok(staged) => {
                work.staged = Some(staged);
                self.finish(Ok(()), Phase::Ready)
            }
            Err(error) => self.finish(Err(error), Phase::Available),
        }
    }

    async fn stage(&self, release: &manifest::Release, root: &Path) -> Result<storage::Staged> {
        let staged = storage::download(
            &transport::client()?,
            release,
            root,
            &self.cancelled,
            |received| {
                let _ = self.change(|v| v.received = received);
            },
        )
        .await?;
        fresh(release)?;
        Ok(staged)
    }

    pub async fn install(&self) -> Result<Snapshot> {
        let work = self.work.try_lock().map_err(|_| UpdateError::Busy)?;
        let release = work.release.as_ref().ok_or(UpdateError::NotReady)?;
        fresh(release)?;
        let staged = work.staged.as_ref().ok_or(UpdateError::NotReady)?;
        // On failure, keep the stage for an explicit retry; the app remains running.
        let result = windows::launch(&staged.0, release);
        self.finish(result, Phase::Installing)
    }

    pub async fn external_url(&self) -> Result<String> {
        let work = self.work.try_lock().map_err(|_| UpdateError::Busy)?;
        let release = work.release.as_ref().ok_or(UpdateError::NotReady)?;
        fresh(release)?;
        let configured = option_env!("FOCUSNOOK_ANDROID_UPDATE_MODE").unwrap_or("manual");
        let allowed = (configured == "manual" && release.offer.kind == InstallKind::Manual)
            || (configured == "store" && release.offer.kind == InstallKind::Store);
        if !allowed || std::env::consts::OS != "android" {
            return Err(UpdateError::Unsupported);
        }
        Ok(release.package.url.clone())
    }
}

fn fresh(release: &manifest::Release) -> Result<()> {
    if release.expires_at <= now() {
        return Err(UpdateError::Expired);
    }
    Ok(())
}
