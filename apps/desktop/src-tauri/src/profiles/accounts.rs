use super::registry::{save, to_response};
use super::{ProfileRecord, ProfilesResponse, ProfilesState};
use argon2::{password_hash::SaltString, Argon2, PasswordHash, PasswordHasher, PasswordVerifier};

pub(super) fn normalize_email(value: &str) -> Result<String, String> {
    let email = value.trim().to_lowercase();
    if email.len() < 3
        || email.len() > 254
        || !email.contains('@')
        || email.chars().any(char::is_whitespace)
    {
        return Err("invalid account email".to_string());
    }
    Ok(email)
}

pub(super) fn hash_password(password: &str) -> Result<String, String> {
    // One rule for the local profile and the sync account (planner-sync, ADR 0012).
    if !planner_sync::crypto::is_acceptable_new_password(password) {
        return Err("account password must contain 6 to 256 characters".to_string());
    }
    hash_authenticated_password(password)
}

// Import only after successful server authentication; existing accounts can have
// passwords shorter than the current local account-creation requirement.
pub(super) fn hash_authenticated_password(password: &str) -> Result<String, String> {
    if password.is_empty() {
        return Err("account password is required".to_string());
    }
    let salt =
        SaltString::encode_b64(uuid::Uuid::now_v7().as_bytes()).map_err(|e| e.to_string())?;
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map(|hash| hash.to_string())
        .map_err(|e| e.to_string())
}

/// Whether `password` unlocks the active profile. `Ok(false)` is a wrong password;
/// `Err` is a broken profile store, so callers can tell the two apart by type.
pub fn active_password_matches(state: &ProfilesState, password: &str) -> Result<bool, String> {
    let file = state.file.lock().map_err(|e| e.to_string())?;
    let active_id = file
        .active_profile_id
        .as_deref()
        .ok_or_else(|| "no active account".to_string())?;
    let record = file
        .profiles
        .iter()
        .find(|record| record.id == active_id)
        .ok_or_else(|| "active account not found".to_string())?;
    password_matches(record, password)
}

fn password_matches(record: &ProfileRecord, password: &str) -> Result<bool, String> {
    let encoded = record
        .password_hash
        .as_deref()
        .ok_or_else(|| "account is not configured".to_string())?;
    let parsed = PasswordHash::new(encoded).map_err(|e| e.to_string())?;
    Ok(Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_ok())
}

pub fn verify_account_password(
    state: &ProfilesState,
    profile_id: &str,
    password: &str,
) -> Result<(), String> {
    let file = state.file.lock().map_err(|e| e.to_string())?;
    let record = file
        .profiles
        .iter()
        .find(|record| record.id == profile_id)
        .ok_or_else(|| "account not found".to_string())?;
    if password_matches(record, password)? {
        Ok(())
    } else {
        Err("invalid account password".to_string())
    }
}

pub fn configure_active_account(
    state: &ProfilesState,
    display_name: &str,
    email: &str,
    password: &str,
) -> Result<ProfilesResponse, String> {
    let pending = super::prepare_account_setup(state, display_name, email, password)?;
    super::commit_account_setup(state, pending)
}

pub fn lock_session(state: &ProfilesState) -> Result<ProfilesResponse, String> {
    let mut file = state.file.lock().map_err(|e| e.to_string())?;
    file.session_locked = true;
    save(&state.data_dir, &file)?;
    to_response(&file)
}

pub fn unlock_account(
    state: &ProfilesState,
    profile_id: &str,
    password: &str,
) -> Result<(), String> {
    let mut file = state.file.lock().map_err(|e| e.to_string())?;
    let record = file
        .profiles
        .iter()
        .find(|record| record.id == profile_id)
        .ok_or_else(|| "account not found".to_string())?;
    if !password_matches(record, password)? {
        return Err("invalid account password".to_string());
    }
    file.active_profile_id = Some(profile_id.to_string());
    file.session_locked = false;
    save(&state.data_dir, &file)
}

pub fn active_account_identity(state: &ProfilesState) -> Result<(String, String), String> {
    let file = state.file.lock().map_err(|e| e.to_string())?;
    let active_id = file
        .active_profile_id
        .as_deref()
        .ok_or_else(|| "no active account".to_string())?;
    let record = file
        .profiles
        .iter()
        .find(|record| record.id == active_id)
        .ok_or_else(|| "active account not found".to_string())?;
    let email = record
        .email
        .clone()
        .ok_or_else(|| "account is not configured".to_string())?;
    Ok((record.display_name.clone(), email))
}
