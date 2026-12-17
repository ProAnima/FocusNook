pub(crate) mod account;
pub(crate) mod account_auth;
mod active_account;
mod apply;
mod apply_entities;
mod attachments;
mod authentication;
mod credentials;
pub(crate) mod engine;
mod journal;
pub(crate) mod onboarding;
mod patch;
mod payload;
mod protocol;
#[cfg(test)]
mod test_support;
mod transport;

use std::sync::atomic::AtomicBool;

const MAX_OPS_PER_EXCHANGE: usize = 100;
const MAX_PENDING_OPERATION_SCAN: usize = MAX_OPS_PER_EXCHANGE * 10;
const MAX_EXCHANGE_ROUNDS: usize = 20;
const PERIODIC_SYNC_INTERVAL: std::time::Duration = std::time::Duration::from_secs(60);
const SERVER_EVENT_WAIT_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(25);
const SERVER_EVENT_ERROR_BACKOFF: std::time::Duration = std::time::Duration::from_secs(10);
const HTTP_CONNECT_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);
const HTTP_REQUEST_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(45);
const BLOB_TRANSFER_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(180);
const FULL_RECONCILE_INTERVAL_SECONDS: i64 = 15 * 60;
const PRIVACY_POLICY_VERSION: &str = "2026-07-16";
static SYNC_IN_FLIGHT: AtomicBool = AtomicBool::new(false);
static SYNC_RERUN_REQUESTED: AtomicBool = AtomicBool::new(false);
/// Manual and background sync share one serialized run, so two exchanges never interleave.
static SYNC_RUN_GATE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

#[cfg(feature = "cloud-providers")]
pub(crate) use account::ensure_local_device_id;
pub use active_account::begin_active_account_change;
#[cfg(feature = "cloud-providers")]
pub(crate) use apply::{apply_remote_operation, reconcile_remote_reminder_alarm};
pub use engine::{spawn_best_effort, spawn_periodic_best_effort, spawn_server_event_listener};
#[cfg(feature = "cloud-providers")]
pub(crate) use journal::{mark_synced, store_last_pulled_hlc, unsynced_operations};
#[cfg(feature = "cloud-providers")]
pub(crate) use patch::audio_blob_id_from_operation;
#[cfg(feature = "cloud-providers")]
pub(crate) use payload::remote_operation_from_local;
#[cfg(feature = "cloud-providers")]
pub(crate) use protocol::{LocalOperation, RemoteOperation};

/// Device token of a profile's sync account: the assistant accepts the same token (AS-F4),
/// so its client (`assistant_client`, AS-C6) borrows it. `None` when the profile is not
/// signed in. The token stays in Rust and never reaches the webview.
#[cfg(feature = "assistant")]
pub(crate) fn device_token(
    conn: Option<&rusqlite::Connection>,
    profile_id: &str,
) -> Result<Option<String>, String> {
    Ok(credentials::load_credentials(conn, profile_id)?.map(|stored| stored.token))
}
#[cfg(feature = "assistant")]
pub(crate) use credentials::normalize_endpoint;

/// An archive can play its existing audio, but must never recover it using old credentials.
pub async fn ensure_audio_blob_downloaded(
    db: &crate::db::Db,
    profiles_state: &crate::profiles::ProfilesState,
    profile_id: &str,
    audio_dir: &std::path::Path,
    audio_key: Option<&str>,
    blob_id: &str,
) -> Result<(), String> {
    if crate::profiles::is_local_only(profiles_state, profile_id)? {
        if crate::profiles::active_profile_id(profiles_state)? != profile_id {
            return Err("active account changed during sync".to_string());
        }
        return local_archive_audio(audio_dir, blob_id);
    }
    attachments::ensure_audio_blob_downloaded(
        db,
        profiles_state,
        profile_id,
        audio_dir,
        audio_key,
        blob_id,
    )
    .await
}

fn local_archive_audio(audio_dir: &std::path::Path, blob_id: &str) -> Result<(), String> {
    if crate::sync_blobs::audio_file_path(audio_dir, blob_id)?.is_file() {
        Ok(())
    } else {
        Err("local_only".to_string())
    }
}

#[cfg(test)]
mod archive_tests {
    #[test]
    fn archived_audio_remains_playable_but_missing_audio_never_downloads() -> Result<(), String> {
        let dir =
            std::env::temp_dir().join(format!("focusnook-local-audio-{}", uuid::Uuid::now_v7()));
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let blob_id = uuid::Uuid::now_v7().to_string();
        let path = crate::sync_blobs::audio_file_path(&dir, &blob_id)?;
        assert_eq!(
            super::local_archive_audio(&dir, &blob_id),
            Err("local_only".into())
        );
        std::fs::write(path, b"encrypted-audio-fixture").map_err(|e| e.to_string())?;
        super::local_archive_audio(&dir, &blob_id)?;
        assert!(super::local_archive_audio(&dir, "../other-vault").is_err());
        std::fs::remove_dir_all(dir).map_err(|e| e.to_string())
    }
}
