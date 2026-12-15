//! Local MCP server for external agents (ADR 0017, AS-M1).
//!
//! `focusnook-mcp` (crates/focusnook-mcp) is started by the agent over stdio and sends
//! each call here over a named pipe of the current Windows user (`server`). Calls run the
//! same domain functions as the UI (`dispatch`), against the active profile, only while it
//! is unlocked. Reading is always allowed; adding tasks, notes and reminders needs the
//! switch for each (`store`). Nothing here logs tool arguments or results.

pub(crate) mod args;
pub(crate) mod dispatch;
pub(crate) mod local_time;
#[cfg(windows)]
mod server;
pub(crate) mod store;
#[cfg(test)]
mod tests;

#[cfg(windows)]
pub(crate) use server::spawn;

use crate::sync_log::HlcClock;
use crate::{notes, plan_items, reminders};
use rusqlite::Connection;
use std::path::Path;
use std::sync::Mutex;
use store::EntryKind;

/// Events the UI listens to after an agent changed something.
pub(crate) const CHANGED_EVENT: &str = "mcp-changed";

#[derive(Default)]
pub(crate) struct McpState {
    pub(crate) rate: Mutex<dispatch::RateWindow>,
}

/// Removes what an agent added. Returns the kind removed, or `None` when the entry was
/// already undone or the person had deleted the record themselves.
pub(crate) fn undo(
    conn: &mut Connection,
    clock: &mut HlcClock,
    profile_id: &str,
    audio_dir: &Path,
    seq: i64,
) -> Result<Option<EntryKind>, String> {
    let Some((kind, id)) = store::pending_undo(conn, seq).map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    let exists = store::entity_exists(conn, kind, &id).map_err(|e| e.to_string())?;
    if exists {
        match kind {
            EntryKind::PlanItem => {
                plan_items::delete(conn, clock, profile_id, &id).map_err(|e| e.to_string())?
            }
            EntryKind::Note => notes::delete(conn, clock, profile_id, audio_dir, &id)?,
            EntryKind::Reminder => reminders::delete(conn, clock, profile_id, audio_dir, &id)?,
        }
    }
    store::mark_undone(conn, seq).map_err(|e| e.to_string())?;
    Ok(exists.then_some(kind))
}

/// Where Settings expect the bridge: next to the app executable.
pub(crate) fn bridge_path() -> Option<String> {
    let exe = std::env::current_exe().ok()?;
    let candidate = exe.parent()?.join("focusnook-mcp.exe");
    candidate
        .is_file()
        .then(|| candidate.to_string_lossy().into_owned())
}
