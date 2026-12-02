//! Account-switch safety for server sync.
//!
//! A sync run captures the active account and a generation number when it starts. Switching
//! or creating an account bumps the generation twice (on start and on finish of the change),
//! so an odd generation means "a change is in progress". Before every write a run checks that
//! the account and the generation are still the ones it started with — otherwise a response
//! for account A could land in account B's vault after a switch.
use crate::profiles;
use std::sync::atomic::{AtomicU64, Ordering};

static ACTIVE_ACCOUNT_GENERATION: AtomicU64 = AtomicU64::new(0);
static ACTIVE_ACCOUNT_CHANGED: tokio::sync::Notify = tokio::sync::Notify::const_new();

/// The account a sync run was started for.
pub(super) struct ActiveSyncContext<'a> {
    pub(super) profiles_state: &'a profiles::ProfilesState,
    pub(super) generation: u64,
    pub(super) local_profile_id: &'a str,
    pub(super) remote_profile_id: &'a str,
}

impl ActiveSyncContext<'_> {
    pub(super) fn ensure_active(&self) -> Result<(), String> {
        ensure_active_account(self.profiles_state, self.local_profile_id, self.generation)
    }
}

pub(super) fn current_generation() -> u64 {
    ACTIVE_ACCOUNT_GENERATION.load(Ordering::SeqCst)
}

pub(super) fn active_sync_account(
    profiles_state: &profiles::ProfilesState,
) -> Result<(String, u64), String> {
    let generation = current_generation();
    let profile_id = profiles::active_profile_id(profiles_state)?;
    ensure_active_account(profiles_state, &profile_id, generation)?;
    Ok((profile_id, generation))
}

/// Drop in-flight HTTP futures before a changed/archived account can send another request.
pub(super) async fn account_changed(generation: u64) {
    let changed = ACTIVE_ACCOUNT_CHANGED.notified();
    tokio::pin!(changed);
    changed.as_mut().enable();
    if current_generation() == generation {
        changed.await;
    }
}

pub(super) fn ensure_active_account(
    profiles_state: &profiles::ProfilesState,
    expected_profile_id: &str,
    expected_generation: u64,
) -> Result<(), String> {
    let current_generation = current_generation();
    let current_profile_id = profiles::active_profile_id(profiles_state)?;
    if !active_account_matches(
        expected_profile_id,
        expected_generation,
        &current_profile_id,
        current_generation,
    ) {
        return Err("active account changed during sync".to_string());
    }
    if profiles::is_local_only(profiles_state, expected_profile_id)? {
        return Err("local_only".to_string());
    }
    Ok(())
}

fn active_account_matches(
    expected_profile_id: &str,
    expected_generation: u64,
    current_profile_id: &str,
    current_generation: u64,
) -> bool {
    expected_generation.is_multiple_of(2)
        && expected_generation == current_generation
        && expected_profile_id == current_profile_id
}

/// Held while the active account changes; dropping it ends the change.
pub struct ActiveAccountChangeGuard;

impl Drop for ActiveAccountChangeGuard {
    fn drop(&mut self) {
        ACTIVE_ACCOUNT_GENERATION.fetch_add(1, Ordering::SeqCst);
        ACTIVE_ACCOUNT_CHANGED.notify_waiters();
        super::SYNC_RERUN_REQUESTED.store(true, Ordering::SeqCst);
    }
}

/// Invalidates every in-flight sync run before the vault changes and asks for a rerun.
pub fn begin_active_account_change() -> ActiveAccountChangeGuard {
    ACTIVE_ACCOUNT_GENERATION.fetch_add(1, Ordering::SeqCst);
    ACTIVE_ACCOUNT_CHANGED.notify_waiters();
    super::SYNC_RERUN_REQUESTED.store(true, Ordering::SeqCst);
    ActiveAccountChangeGuard
}

#[cfg(test)]
pub(super) fn test_profile_state(
    local_only: bool,
) -> Result<(profiles::ProfilesState, String), String> {
    let id = uuid::Uuid::now_v7().to_string();
    let dir = std::env::temp_dir().join(format!("focusnook-sync-archive-test-{id}"));
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let file = serde_json::json!({
        "profiles": [{"id": id, "displayName": "Archive test", "avatarColor": "#112233",
            "keyringUser": format!("sync-archive-test-{id}"), "localOnly": local_only}],
        "active_profile_id": id,
        "session_locked": false
    });
    std::fs::write(dir.join("profiles.json"), file.to_string()).map_err(|e| e.to_string())?;
    Ok((profiles::init(&dir)?, id))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sync_context_expires_when_the_active_account_changes() {
        assert!(active_account_matches("account-a", 2, "account-a", 2));
        assert!(!active_account_matches("account-a", 2, "account-b", 2));
        assert!(!active_account_matches("account-a", 2, "account-a", 4));
        assert!(!active_account_matches("account-a", 3, "account-a", 3));
    }

    #[test]
    fn local_only_profile_rejects_sync_and_binding_before_credentials_are_loaded(
    ) -> Result<(), String> {
        let (state, id) = test_profile_state(true)?;
        let generation = current_generation();
        assert_eq!(
            ensure_active_account(&state, &id, generation),
            Err("local_only".into())
        );
        assert_eq!(active_sync_account(&state), Err("local_only".into()));
        let account = ActiveSyncContext {
            profiles_state: &state,
            generation,
            local_profile_id: &id,
            remote_profile_id: "remote",
        };
        assert_eq!(account.ensure_active(), Err("local_only".into()));
        std::fs::remove_dir_all(profiles::data_dir(&state)).map_err(|e| e.to_string())
    }

    #[test]
    fn normal_profile_can_start_sync_but_a_different_generation_cannot() -> Result<(), String> {
        let (state, id) = test_profile_state(false)?;
        let generation = current_generation();
        ensure_active_account(&state, &id, generation)?;
        assert_eq!(active_sync_account(&state)?, (id.clone(), generation));
        assert!(ensure_active_account(&state, &id, generation.wrapping_add(2)).is_err());
        std::fs::remove_dir_all(profiles::data_dir(&state)).map_err(|e| e.to_string())
    }

    #[test]
    fn account_change_notifier_wakes_in_flight_requests_and_detects_prior_changes() {
        use std::{
            future::Future,
            task::{Context, Waker},
        };
        let mut context = Context::from_waker(Waker::noop());
        let mut waiting = Box::pin(account_changed(current_generation()));
        assert!(waiting.as_mut().poll(&mut context).is_pending());
        ACTIVE_ACCOUNT_CHANGED.notify_waiters();
        assert!(waiting.as_mut().poll(&mut context).is_ready());
        let mut stale = Box::pin(account_changed(current_generation().wrapping_add(2)));
        assert!(stale.as_mut().poll(&mut context).is_ready());
    }
}
