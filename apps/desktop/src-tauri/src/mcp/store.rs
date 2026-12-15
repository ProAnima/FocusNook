//! Per-profile MCP switches and the journal of what agents added. Both tables are local
//! to this device and profile: they never enter `sync_operations`, so the sync format and
//! the server do not change (ADR 0017).

use focusnook_mcp::tools::WriteArea;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;

const JOURNAL_KEEP: i64 = 200;

pub(crate) fn ensure_tables(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS mcp_settings (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            allow_plan_items INTEGER NOT NULL DEFAULT 0,
            allow_notes INTEGER NOT NULL DEFAULT 0,
            allow_reminders INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS mcp_journal (
            seq INTEGER PRIMARY KEY AUTOINCREMENT,
            kind TEXT NOT NULL,
            entity_id TEXT NOT NULL,
            client TEXT NOT NULL,
            created_at_millis INTEGER NOT NULL,
            undone INTEGER NOT NULL DEFAULT 0
        );",
    )
}

/// Every write switch is off until the person turns it on.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(crate) struct Permissions {
    pub(crate) plan_items: bool,
    pub(crate) notes: bool,
    pub(crate) reminders: bool,
}

impl Permissions {
    pub(crate) fn allows(&self, area: WriteArea) -> bool {
        match area {
            WriteArea::PlanItems => self.plan_items,
            WriteArea::Notes => self.notes,
            WriteArea::Reminders => self.reminders,
        }
    }
}

pub(crate) fn permissions(conn: &Connection) -> rusqlite::Result<Permissions> {
    ensure_tables(conn)?;
    let row = conn
        .query_row(
            "SELECT allow_plan_items, allow_notes, allow_reminders FROM mcp_settings WHERE id = 1",
            [],
            |row| {
                Ok(Permissions {
                    plan_items: row.get(0)?,
                    notes: row.get(1)?,
                    reminders: row.get(2)?,
                })
            },
        )
        .optional()?;
    Ok(row.unwrap_or_default())
}

pub(crate) fn set_permission(
    conn: &Connection,
    area: WriteArea,
    allowed: bool,
) -> rusqlite::Result<Permissions> {
    ensure_tables(conn)?;
    let column = match area {
        WriteArea::PlanItems => "allow_plan_items",
        WriteArea::Notes => "allow_notes",
        WriteArea::Reminders => "allow_reminders",
    };
    conn.execute("INSERT OR IGNORE INTO mcp_settings (id) VALUES (1)", [])?;
    // `column` is one of three constants above, never input.
    conn.execute(
        &format!("UPDATE mcp_settings SET {column} = ?1 WHERE id = 1"),
        params![allowed],
    )?;
    permissions(conn)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum EntryKind {
    PlanItem,
    Note,
    Reminder,
}

impl EntryKind {
    fn as_str(self) -> &'static str {
        match self {
            EntryKind::PlanItem => "plan_item",
            EntryKind::Note => "note",
            EntryKind::Reminder => "reminder",
        }
    }

    fn parse(value: &str) -> Option<Self> {
        match value {
            "plan_item" => Some(EntryKind::PlanItem),
            "note" => Some(EntryKind::Note),
            "reminder" => Some(EntryKind::Reminder),
            _ => None,
        }
    }
}

pub(crate) fn record(
    conn: &Connection,
    kind: EntryKind,
    entity_id: &str,
    client: &str,
    now_millis: i64,
) -> rusqlite::Result<()> {
    ensure_tables(conn)?;
    conn.execute(
        "INSERT INTO mcp_journal (kind, entity_id, client, created_at_millis) VALUES (?1, ?2, ?3, ?4)",
        params![kind.as_str(), entity_id, client, now_millis],
    )?;
    conn.execute(
        "DELETE FROM mcp_journal WHERE seq <= (SELECT MAX(seq) FROM mcp_journal) - ?1",
        params![JOURNAL_KEEP],
    )?;
    Ok(())
}

/// What Settings show. `title` is read from the record itself; `None` once it is gone.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct JournalEntry {
    pub(crate) seq: i64,
    pub(crate) kind: String,
    pub(crate) entity_id: String,
    pub(crate) client: String,
    pub(crate) created_at_millis: i64,
    pub(crate) undone: bool,
    pub(crate) title: Option<String>,
}

pub(crate) fn journal(conn: &Connection, limit: i64) -> rusqlite::Result<Vec<JournalEntry>> {
    ensure_tables(conn)?;
    let mut stmt = conn.prepare(
        "SELECT j.seq, j.kind, j.entity_id, j.client, j.created_at_millis, j.undone,
                CASE j.kind
                    WHEN 'plan_item' THEN (SELECT title FROM plan_items WHERE id = j.entity_id)
                    WHEN 'reminder' THEN (SELECT title FROM reminders WHERE id = j.entity_id)
                    ELSE (SELECT substr(body, 1, 120) FROM notes WHERE id = j.entity_id)
                END
         FROM mcp_journal j ORDER BY j.seq DESC LIMIT ?1",
    )?;
    let rows = stmt.query_map(params![limit], |row| {
        Ok(JournalEntry {
            seq: row.get(0)?,
            kind: row.get(1)?,
            entity_id: row.get(2)?,
            client: row.get(3)?,
            created_at_millis: row.get(4)?,
            undone: row.get(5)?,
            title: row.get(6)?,
        })
    })?;
    rows.collect()
}

/// The entry to undo, if it exists and was not undone yet.
pub(crate) fn pending_undo(
    conn: &Connection,
    seq: i64,
) -> rusqlite::Result<Option<(EntryKind, String)>> {
    ensure_tables(conn)?;
    let row: Option<(String, String)> = conn
        .query_row(
            "SELECT kind, entity_id FROM mcp_journal WHERE seq = ?1 AND undone = 0",
            params![seq],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()?;
    Ok(row.and_then(|(kind, id)| EntryKind::parse(&kind).map(|kind| (kind, id))))
}

pub(crate) fn entity_exists(
    conn: &Connection,
    kind: EntryKind,
    id: &str,
) -> rusqlite::Result<bool> {
    let table = match kind {
        EntryKind::PlanItem => "plan_items",
        EntryKind::Note => "notes",
        EntryKind::Reminder => "reminders",
    };
    // `table` is one of three constants above, never input.
    conn.query_row(
        &format!("SELECT EXISTS (SELECT 1 FROM {table} WHERE id = ?1)"),
        params![id],
        |row| row.get(0),
    )
}

pub(crate) fn mark_undone(conn: &Connection, seq: i64) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE mcp_journal SET undone = 1 WHERE seq = ?1",
        params![seq],
    )?;
    Ok(())
}
