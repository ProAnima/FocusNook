use super::AccountSignInError;
use crate::{android_vault_key, db, profiles, sync_log, AudioKeyState};

#[cfg(test)]
mod tests;

pub(super) struct FreshVault {
    pub conn: rusqlite::Connection,
    clock: sync_log::HlcClock,
    audio_key: Option<String>,
}

impl FreshVault {
    pub fn open(
        app: &tauri::AppHandle,
        profiles: &profiles::ProfilesState,
        pending: &profiles::PendingImport,
        device_id: &str,
    ) -> Result<Self, String> {
        let android_key = android_vault_key::resolve_for_platform(
            app,
            profiles::data_dir(profiles),
            pending.keyring_user(),
        )?;
        let conn = db::open(
            &pending.vault_path(profiles),
            pending.keyring_user(),
            android_key.as_deref(),
        )?;
        Self::with_connection(
            conn,
            device_id,
            resolve_audio_key(android_key, pending.keyring_user())?,
        )
    }

    pub(super) fn with_connection(
        conn: rusqlite::Connection,
        device_id: &str,
        audio_key: Option<String>,
    ) -> Result<Self, String> {
        conn.execute(
            "INSERT INTO device_identity (id, device_id) VALUES (0, ?1)",
            [device_id],
        )
        .map_err(|e| e.to_string())?;
        let clock =
            sync_log::HlcClock::load(&conn, device_id.to_string()).map_err(|e| e.to_string())?;
        Ok(Self {
            conn,
            clock,
            audio_key,
        })
    }

    // Acquire every fallible lock before committing the registry. Once the
    // atomic registry replacement succeeds, the runtime switch cannot fail.
    pub fn commit(
        self,
        db: &db::Db,
        hlc: &sync_log::HlcClockState,
        audio: &AudioKeyState,
        profiles: &profiles::ProfilesState,
        pending: profiles::PendingImport,
    ) -> Result<profiles::ProfilesResponse, AccountSignInError> {
        let failed = |_| AccountSignInError::LocalSetupFailed;
        let mut conn = db.0.lock().map_err(failed)?;
        let mut clock = hlc
            .0
            .lock()
            .map_err(|_| AccountSignInError::LocalSetupFailed)?;
        let mut audio_key = audio
            .0
            .lock()
            .map_err(|_| AccountSignInError::LocalSetupFailed)?;
        let response = profiles::commit_import(profiles, pending)
            .map_err(|_| AccountSignInError::LocalSetupFailed)?;
        *conn = self.conn;
        *clock = self.clock;
        *audio_key = self.audio_key;
        Ok(response)
    }
}

fn resolve_audio_key(
    android_key: Option<String>,
    keyring_user: &str,
) -> Result<Option<String>, String> {
    #[cfg(target_os = "android")]
    {
        let _ = keyring_user;
        Ok(android_key)
    }
    #[cfg(not(target_os = "android"))]
    {
        match android_key {
            Some(key) => Ok(Some(key)),
            None => db::vault_key_for_audio(keyring_user),
        }
    }
}
