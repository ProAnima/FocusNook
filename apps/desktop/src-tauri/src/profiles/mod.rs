use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::Mutex;

mod accounts;
mod create;
mod import;
mod registry;
mod setup;
#[cfg(test)]
mod tests;

// Пути `crate::profiles::X` остаются прежними — реэкспорт из подмодулей.
pub use accounts::{
    active_account_identity, active_password_matches, configure_active_account, lock_session,
    unlock_account, verify_account_password,
};
pub use create::{commit_create, prepare_create};
pub use import::{commit_import, prepare_import, PendingImport};
pub use registry::{
    active_profile_id, audio_dir, data_dir, init, list, set_active, vault_location,
};
pub use setup::{
    commit_account_setup, prepare_account_setup, prepare_imported_account_setup,
    verify_server_sync_binding,
};

// Раздел 8 ТЗ: UserProfile, урезано под Iteration 1 — locale/timezone/
// activeSyncProviderId/encryptionKeyRef придут вместе с i18n и sync, когда
// появится реальная надобность в них.
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ProfileRecord {
    id: String,
    display_name: String,
    avatar_color: String,
    // Раздел 16 ТЗ: "ключ базы не хранится рядом с базой" — здесь хранится
    // не сам ключ, а то, под каким именем его искать в OS keychain (нужно
    // разное имя на профиль, иначе все профили делили бы один ключ).
    keyring_user: String,
    #[serde(default)]
    email: Option<String>,
    #[serde(default)]
    password_hash: Option<String>,
    #[serde(default)]
    server_sync_binding: Option<String>,
    #[serde(default)]
    local_only: bool,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileDto {
    pub id: String,
    pub display_name: String,
    pub avatar_color: String,
    pub email: Option<String>,
    pub account_configured: bool,
    pub local_only: bool,
}

impl From<&ProfileRecord> for ProfileDto {
    fn from(record: &ProfileRecord) -> Self {
        ProfileDto {
            id: record.id.clone(),
            display_name: record.display_name.clone(),
            avatar_color: record.avatar_color.clone(),
            email: record.email.clone(),
            account_configured: record.email.is_some() && record.password_hash.is_some(),
            local_only: record.local_only,
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfilesResponse {
    pub profiles: Vec<ProfileDto>,
    pub active_profile_id: String,
    pub session_locked: bool,
}

#[derive(Clone, Serialize, Deserialize, Default)]
struct ProfilesFile {
    profiles: Vec<ProfileRecord>,
    active_profile_id: Option<String>,
    #[serde(default)]
    session_locked: bool,
}

pub struct ProfilesState {
    data_dir: PathBuf,
    file: Mutex<ProfilesFile>,
}

const PROFILES_FILENAME: &str = "profiles.json";
const LEGACY_VAULT_FILENAME: &str = "vault.db";
const LEGACY_KEYRING_USER: &str = "vault-key";
const AVATAR_COLORS: &[&str] = &["#f2b463", "#7cb9e8", "#a3d9a5", "#e8a3c9", "#c9a3e8"];

/// True while the person has locked FocusNook; agents get no access then (ADR 0017).
#[cfg(all(feature = "mcp", windows))]
pub fn is_session_locked(state: &ProfilesState) -> Result<bool, String> {
    let file = state.file.lock().map_err(|e| e.to_string())?;
    Ok(file.session_locked)
}

pub fn is_local_only(state: &ProfilesState, profile_id: &str) -> Result<bool, String> {
    let file = state.file.lock().map_err(|e| e.to_string())?;
    file.profiles
        .iter()
        .find(|record| record.id == profile_id)
        .map(|record| record.local_only)
        .ok_or_else(|| "account not found".to_string())
}
