//! Import a remote account without assigning the old vault's contents to it.
use super::accounts::{hash_authenticated_password, normalize_email};
use super::registry::{pick_color, save, to_response, vault_filename};
use super::{ProfileRecord, ProfilesResponse, ProfilesState};
use std::path::PathBuf;

pub struct PendingImport {
    source_id: String,
    record: ProfileRecord,
    password_hash: String,
}

impl PendingImport {
    pub fn profile_id(&self) -> &str {
        &self.record.id
    }
    pub fn keyring_user(&self) -> &str {
        &self.record.keyring_user
    }
    pub fn binding(&self) -> Option<&str> {
        self.record.server_sync_binding.as_deref()
    }
    pub fn vault_path(&self, state: &ProfilesState) -> PathBuf {
        state.data_dir.join(vault_filename(&self.record.id))
    }
}

// Called only after successful remote authentication. The old data remains in
// its original vault/keychain entry, accessible with the authenticated password.
pub fn prepare_import(
    state: &ProfilesState,
    source_id: &str,
    name: &str,
    email: &str,
    password: &str,
) -> Result<PendingImport, String> {
    let email = normalize_email(email)?;
    let password_hash = hash_authenticated_password(password)?;
    let file = state.file.lock().map_err(|e| e.to_string())?;
    if file
        .profiles
        .iter()
        .any(|record| record.email.as_deref() == Some(&email))
    {
        return Err("account already exists on this device".to_string());
    }
    ensure_source(&file, source_id)?;
    let id = uuid::Uuid::now_v7().to_string();
    Ok(PendingImport {
        source_id: source_id.to_string(),
        password_hash: password_hash.clone(),
        record: ProfileRecord {
            keyring_user: format!("vault-key-{id}"),
            id,
            display_name: name.trim().to_string(),
            avatar_color: pick_color(file.profiles.len()),
            email: Some(email),
            password_hash: Some(password_hash),
            local_only: false,
            server_sync_binding: Some(uuid::Uuid::now_v7().to_string()),
        },
    })
}

fn ensure_source(file: &super::ProfilesFile, source_id: &str) -> Result<(), String> {
    if file.active_profile_id.as_deref() == Some(source_id)
        && file.profiles.iter().any(|record| {
            record.id == source_id && record.password_hash.is_none() && !record.local_only
        })
    {
        Ok(())
    } else {
        Err("active account changed during setup".to_string())
    }
}

pub fn commit_import(
    state: &ProfilesState,
    pending: PendingImport,
) -> Result<ProfilesResponse, String> {
    let mut file = state.file.lock().map_err(|e| e.to_string())?;
    ensure_source(&file, &pending.source_id)?;
    if file
        .profiles
        .iter()
        .any(|record| record.email == pending.record.email)
    {
        return Err("account already exists on this device".to_string());
    }
    let mut candidate = file.clone();
    let old = candidate
        .profiles
        .iter_mut()
        .find(|record| record.id == pending.source_id)
        .ok_or_else(|| "source account not found".to_string())?;
    old.email = None;
    old.password_hash = Some(pending.password_hash);
    old.server_sync_binding = None;
    old.local_only = true;
    candidate.active_profile_id = Some(pending.record.id.clone());
    candidate.profiles.push(pending.record);
    candidate.session_locked = false;
    let response = to_response(&candidate)?;
    save(&state.data_dir, &candidate)?;
    *file = candidate;
    Ok(response)
}

#[cfg(test)]
mod tests;
