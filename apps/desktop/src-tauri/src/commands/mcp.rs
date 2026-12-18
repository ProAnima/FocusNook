//! Settings for the local MCP server (ADR 0017). The commands exist in every build so the
//! frontend needs no build flag: without the `mcp` feature `mcp_status` says
//! "not available" and Settings show no section.

use serde::Serialize;

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub(crate) struct McpStatusDto {
    available: bool,
    allow_plan_items: bool,
    allow_notes: bool,
    allow_reminders: bool,
    /// Full path of `focusnook-mcp.exe` next to the app, shown so the person can paste
    /// it into their agent's settings; never logged.
    bridge_path: Option<String>,
    journal: Vec<JournalEntryDto>,
}

#[cfg(feature = "mcp")]
type JournalEntryDto = crate::mcp::store::JournalEntry;
#[cfg(not(feature = "mcp"))]
type JournalEntryDto = ();

#[cfg(feature = "mcp")]
mod enabled {
    use super::McpStatusDto;
    use crate::commands::{audio_dir, trigger_server_sync};
    use crate::mcp::{self, store, CHANGED_EVENT};
    use crate::{db, profiles, sync_log};
    use focusnook_mcp::tools::WriteArea;
    use rusqlite::Connection;
    use tauri::Emitter;

    const JOURNAL_SHOWN: i64 = 20;

    pub(super) fn status(conn: &Connection) -> Result<McpStatusDto, String> {
        let permissions = store::permissions(conn).map_err(|e| e.to_string())?;
        Ok(McpStatusDto {
            available: cfg!(windows),
            allow_plan_items: permissions.plan_items,
            allow_notes: permissions.notes,
            allow_reminders: permissions.reminders,
            bridge_path: mcp::bridge_path(),
            journal: store::journal(conn, JOURNAL_SHOWN).map_err(|e| e.to_string())?,
        })
    }

    pub(super) fn set_permission(
        db: &db::Db,
        area: &str,
        allowed: bool,
    ) -> Result<McpStatusDto, String> {
        let area = match area {
            "planItems" => WriteArea::PlanItems,
            "notes" => WriteArea::Notes,
            "reminders" => WriteArea::Reminders,
            _ => return Err("unknown MCP permission".to_string()),
        };
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        store::set_permission(&conn, area, allowed).map_err(|e| e.to_string())?;
        log::info!("mcp: write permission changed");
        status(&conn)
    }

    pub(super) fn undo(
        app: &tauri::AppHandle,
        db: &db::Db,
        hlc_state: &sync_log::HlcClockState,
        profiles_state: &tauri::State<profiles::ProfilesState>,
        seq: i64,
    ) -> Result<McpStatusDto, String> {
        let dir = audio_dir(profiles_state);
        let mut conn = db.0.lock().map_err(|e| e.to_string())?;
        let mut clock = hlc_state.0.lock().map_err(|e| e.to_string())?;
        let profile_id = profiles::active_profile_id(profiles_state)?;
        let removed = mcp::undo(&mut conn, &mut clock, &profile_id, &dir, seq)?;
        drop(clock);
        let dto = status(&conn)?;
        drop(conn);
        if let Some(kind) = removed {
            let _ = app.emit(CHANGED_EVENT, ());
            if kind == store::EntryKind::Reminder {
                let _ = app.emit("reminders-changed", ());
            }
            trigger_server_sync(app);
        }
        Ok(dto)
    }
}

#[tauri::command]
pub(crate) fn mcp_status(db: tauri::State<crate::db::Db>) -> Result<McpStatusDto, String> {
    #[cfg(feature = "mcp")]
    {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        enabled::status(&conn)
    }
    #[cfg(not(feature = "mcp"))]
    {
        let _ = db;
        Ok(McpStatusDto::default())
    }
}

#[tauri::command]
pub(crate) fn mcp_set_permission(
    db: tauri::State<crate::db::Db>,
    area: String,
    allowed: bool,
) -> Result<McpStatusDto, String> {
    #[cfg(feature = "mcp")]
    {
        enabled::set_permission(&db, &area, allowed)
    }
    #[cfg(not(feature = "mcp"))]
    {
        let _ = (db, area, allowed);
        Err("MCP is not available in this build".to_string())
    }
}

#[tauri::command]
pub(crate) fn mcp_undo(
    app: tauri::AppHandle,
    db: tauri::State<crate::db::Db>,
    hlc_state: tauri::State<crate::sync_log::HlcClockState>,
    profiles_state: tauri::State<crate::profiles::ProfilesState>,
    seq: i64,
) -> Result<McpStatusDto, String> {
    #[cfg(feature = "mcp")]
    {
        enabled::undo(&app, &db, &hlc_state, &profiles_state, seq)
    }
    #[cfg(not(feature = "mcp"))]
    {
        let _ = (app, db, hlc_state, profiles_state, seq);
        Err("MCP is not available in this build".to_string())
    }
}
