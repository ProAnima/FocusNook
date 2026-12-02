use super::accounts::{hash_authenticated_password, hash_password, normalize_email};
use super::registry::{save, to_response};
use super::{ProfileRecord, ProfilesResponse, ProfilesState};

pub struct PendingAccountSetup {
    record: ProfileRecord,
}

impl PendingAccountSetup {
    pub fn profile_id(&self) -> &str {
        &self.record.id
    }
}

pub fn prepare_account_setup(
    state: &ProfilesState,
    display_name: &str,
    email: &str,
    password: &str,
) -> Result<PendingAccountSetup, String> {
    let password_hash = hash_password(password)?;
    prepare_with_hash(state, display_name, email, password_hash)
}

pub fn prepare_imported_account_setup(
    state: &ProfilesState,
    display_name: &str,
    email: &str,
    password: &str,
    binding: &str,
) -> Result<PendingAccountSetup, String> {
    let mut pending = prepare_with_hash(
        state,
        display_name,
        email,
        hash_authenticated_password(password)?,
    )?;
    pending.record.server_sync_binding = Some(binding.to_string());
    Ok(pending)
}

fn prepare_with_hash(
    state: &ProfilesState,
    display_name: &str,
    email: &str,
    password_hash: String,
) -> Result<PendingAccountSetup, String> {
    let email = normalize_email(email)?;
    let name = display_name.trim();
    if name.is_empty() {
        return Err("account name is required".to_string());
    }
    let file = state.file.lock().map_err(|e| e.to_string())?;
    let active_id = file.active_profile_id.as_deref();
    if file.profiles.iter().any(|record| {
        Some(record.id.as_str()) != active_id && record.email.as_deref() == Some(email.as_str())
    }) {
        return Err("an account with this email already exists on this device".to_string());
    }
    let mut record = file
        .profiles
        .iter()
        .find(|record| Some(record.id.as_str()) == active_id)
        .cloned()
        .ok_or_else(|| "active account not found".to_string())?;
    if record.password_hash.is_some() {
        return Err("account is already configured".to_string());
    }
    record.display_name = name.to_string();
    record.email = Some(email);
    record.password_hash = Some(password_hash);
    Ok(PendingAccountSetup { record })
}

pub fn verify_server_sync_binding(
    state: &ProfilesState,
    profile_id: &str,
    binding: &str,
) -> Result<(), String> {
    let file = state.file.lock().map_err(|e| e.to_string())?;
    if file.profiles.iter().any(|record| {
        record.id == profile_id
            && record.password_hash.is_some()
            && record.email.is_some()
            && record.server_sync_binding.as_deref() == Some(binding)
    }) {
        Ok(())
    } else {
        Err("local account setup must finish before synchronization".to_string())
    }
}

pub fn commit_account_setup(
    state: &ProfilesState,
    pending: PendingAccountSetup,
) -> Result<ProfilesResponse, String> {
    let mut file = state.file.lock().map_err(|e| e.to_string())?;
    if file.active_profile_id.as_deref() != Some(pending.profile_id()) {
        return Err("active account changed during setup".to_string());
    }
    let mut candidate = file.clone();
    let record = candidate
        .profiles
        .iter_mut()
        .find(|record| record.id == pending.record.id)
        .ok_or_else(|| "active account not found".to_string())?;
    if record.password_hash.is_some() {
        return Err("account is already configured".to_string());
    }
    *record = pending.record;
    candidate.session_locked = false;
    save(&state.data_dir, &candidate)?;
    *file = candidate;
    to_response(&file)
}

#[cfg(test)]
mod tests;
