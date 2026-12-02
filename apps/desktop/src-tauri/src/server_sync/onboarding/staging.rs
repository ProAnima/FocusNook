//! Only journaled, unreferenced imports may be reclaimed; unknown files are never swept.
#[cfg(not(target_os = "android"))]
use crate::db;
use crate::profiles;
use serde::{Deserialize, Serialize};
use std::{fs, io::Write, path::Path};

const PREFIX: &str = ".account-import-";
type RemoveSecrets = fn(&str, &str) -> Result<(), String>;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Entry {
    profile_id: String,
    keyring_user: String,
    phase: Phase,
}

#[derive(Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum Phase {
    Preparing,
    CommitAttempted,
}

impl Entry {
    fn validate(&self) -> Result<(), String> {
        let id = uuid::Uuid::parse_str(&self.profile_id).map_err(|_| "invalid staged import")?;
        if id.hyphenated().to_string() != self.profile_id
            || self.keyring_user != format!("vault-key-{id}")
        {
            return Err("invalid staged import".into());
        }
        Ok(())
    }

    fn journal_name(&self) -> String {
        format!("{PREFIX}{}.json", self.profile_id)
    }

    fn resource_names(&self) -> Vec<String> {
        let vault = format!("vault-{}.db", self.profile_id);
        vec![
            format!("{vault}-journal"),
            format!("{vault}-wal"),
            format!("{vault}-shm"),
            vault,
            format!("vault-key-{}.enc.json", self.keyring_user),
        ]
    }
}

pub(super) struct ImportStage<'a> {
    state: &'a profiles::ProfilesState,
    entry: Entry,
    remove_secrets: RemoveSecrets,
}

impl<'a> ImportStage<'a> {
    pub fn begin(
        state: &'a profiles::ProfilesState,
        pending: &profiles::PendingImport,
    ) -> Result<Self, String> {
        let entry = Entry {
            profile_id: pending.profile_id().to_string(),
            keyring_user: pending.keyring_user().to_string(),
            phase: Phase::Preparing,
        };
        entry.validate()?;
        let root = profiles::data_dir(state);
        for name in entry.resource_names() {
            if root.join(name).try_exists().map_err(|e| e.to_string())? {
                return Err("staged import resource already exists".into());
            }
        }
        write_journal(root, &entry)?;
        Ok(Self {
            state,
            entry,
            remove_secrets,
        })
    }

    pub fn about_to_commit(&mut self) -> Result<(), String> {
        self.entry.phase = Phase::CommitAttempted;
        let path = profiles::data_dir(self.state).join(self.entry.journal_name());
        let result = fs::OpenOptions::new()
            .write(true)
            .truncate(true)
            .open(path)
            .map_err(|e| e.to_string())
            .and_then(|mut file| persist(&mut file, &self.entry));
        if result.is_err() {
            self.entry.phase = Phase::Preparing;
        }
        result
    }

    pub fn finish(&mut self, committed: bool) {
        // Only this process knows an explicit commit error happened before registry rename.
        // Leave the durable phase ambiguous until cleanup completes, in case we crash here.
        if !committed {
            self.entry.phase = Phase::Preparing;
        }
    }
}

impl Drop for ImportStage<'_> {
    fn drop(&mut self) {
        if cleanup(self.state, &self.entry, self.remove_secrets).is_err() {
            log::warn!("account import: staged cleanup deferred");
        }
    }
}

fn write_journal(root: &Path, entry: &Entry) -> Result<(), String> {
    let path = root.join(entry.journal_name());
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|e| e.to_string())?;
    let result = (|| {
        persist(&mut file, entry)?;
        #[cfg(unix)]
        fs::File::open(root)
            .and_then(|dir| dir.sync_all())
            .map_err(|e| e.to_string())?;
        Ok(())
    })();
    drop(file);
    if result.is_err() {
        let _ = fs::remove_file(path);
    }
    result
}

fn persist(file: &mut fs::File, entry: &Entry) -> Result<(), String> {
    let raw = serde_json::to_vec(entry).map_err(|e| e.to_string())?;
    file.write_all(&raw).map_err(|e| e.to_string())?;
    file.sync_all().map_err(|e| e.to_string())
}

#[derive(Deserialize)]
struct Registry {
    profiles: Vec<Reference>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Reference {
    id: String,
    keyring_user: String,
}

fn referenced(state: &profiles::ProfilesState, entry: &Entry) -> Result<bool, String> {
    // Disk is authoritative even if rename succeeded but the runtime was never swapped.
    let raw =
        fs::read(profiles::data_dir(state).join("profiles.json")).map_err(|e| e.to_string())?;
    let registry: Registry =
        serde_json::from_slice(&raw).map_err(|_| "cannot read import registry")?;
    if registry
        .profiles
        .iter()
        .any(|r| r.id == entry.profile_id || r.keyring_user == entry.keyring_user)
    {
        return Ok(true);
    }
    for profile in profiles::list(state)?.profiles {
        if profile.id == entry.profile_id
            || profiles::vault_location(state, &profile.id)?.1 == entry.keyring_user
        {
            return Ok(true);
        }
    }
    Ok(false)
}

fn remove_file(path: &Path) -> Result<(), String> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.file_type().is_file() => {
            fs::remove_file(path).map_err(|e| e.to_string())
        }
        Ok(_) => Err("unexpected staged import file type".into()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

fn cleanup(
    state: &profiles::ProfilesState,
    entry: &Entry,
    remove: RemoveSecrets,
) -> Result<(), String> {
    entry.validate()?;
    let root = profiles::data_dir(state)
        .canonicalize()
        .map_err(|e| e.to_string())?;
    if !referenced(state, entry)? {
        if entry.phase == Phase::CommitAttempted {
            return Err("ambiguous account import retained for recovery".into());
        }
        // Every name is derived from a canonical UUID: no paths from the journal are trusted.
        for name in entry.resource_names() {
            remove_file(&root.join(name))?;
        }
        remove(&entry.profile_id, &entry.keyring_user)?;
    }
    remove_file(&root.join(entry.journal_name()))
}

fn remove_secrets(profile_id: &str, keyring_user: &str) -> Result<(), String> {
    #[cfg(not(target_os = "android"))]
    {
        super::super::credentials::delete_credentials(None, profile_id)?;
        db::delete_vault_key(keyring_user)?;
    }
    // Android credentials live inside the discarded vault; the wrapped vault key is a file.
    // The plugin has no delete API: its now-unreferenced AES wrapping alias remains in Keystore.
    #[cfg(target_os = "android")]
    let _ = (profile_id, keyring_user);
    Ok(())
}

pub(super) fn recover(state: &profiles::ProfilesState) {
    if recover_with(state, remove_secrets).is_err() {
        log::warn!("account import: interrupted cleanup deferred");
    }
}

fn recover_with(state: &profiles::ProfilesState, remove: RemoveSecrets) -> Result<(), String> {
    let root = profiles::data_dir(state);
    let mut failed = false;
    for file in fs::read_dir(root).map_err(|e| e.to_string())? {
        let file = file.map_err(|e| e.to_string())?;
        let name = file.file_name();
        let Some(name) = name
            .to_str()
            .filter(|n| n.starts_with(PREFIX) && n.ends_with(".json"))
        else {
            continue;
        };
        let result = (|| {
            if !file.file_type().map_err(|e| e.to_string())?.is_file() {
                return Err("invalid import journal".into());
            }
            let entry: Entry =
                serde_json::from_slice(&fs::read(file.path()).map_err(|e| e.to_string())?)
                    .map_err(|_| "invalid import journal".to_string())?;
            entry.validate()?;
            if name != entry.journal_name() {
                return Err("invalid import journal name".into());
            }
            cleanup(state, &entry, remove)
        })();
        failed |= result.is_err();
    }
    if failed {
        Err("staged import recovery incomplete".into())
    } else {
        Ok(())
    }
}

#[cfg(test)]
mod tests;
