//! Runs one MCP tool against the active profile with the same domain functions the UI
//! uses. Order of checks: known tool → write switch → rate limit → arguments.

use super::args::{self, MAX_LIST_DAYS};
use super::local_time::{self, LocalTime};
use super::store::{self, EntryKind};
use crate::sync_log::HlcClock;
use crate::{notes, plan_items, reminders};
use focusnook_mcp::pipe::ErrorCode;
use focusnook_mcp::tools::{self, Access};
use planner_sync::time::{format_utc_millis, parse_utc_millis};
use rusqlite::Connection;
use serde_json::{json, Value};
use std::collections::VecDeque;

pub(crate) const WRITES_PER_MINUTE: usize = 30;
const MAX_LIST_ITEMS: usize = 1000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct ToolError {
    pub(crate) code: ErrorCode,
    pub(crate) message: String,
}

impl ToolError {
    fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    fn invalid(message: String) -> Self {
        Self::new(ErrorCode::InvalidArguments, message)
    }

    pub(crate) fn internal() -> Self {
        Self::new(
            ErrorCode::Internal,
            "FocusNook could not complete the call.",
        )
    }
}

/// Sliding one-minute window of write calls: protection from an agent stuck in a loop.
#[derive(Default)]
pub(crate) struct RateWindow(VecDeque<i64>);

impl RateWindow {
    fn admit(&mut self, now_millis: i64) -> bool {
        while self.0.front().is_some_and(|&at| now_millis - at >= 60_000) {
            self.0.pop_front();
        }
        if self.0.len() >= WRITES_PER_MINUTE {
            return false;
        }
        self.0.push_back(now_millis);
        true
    }
}

pub(crate) struct Call<'a> {
    pub(crate) conn: &'a mut Connection,
    pub(crate) clock: &'a mut HlcClock,
    pub(crate) profile_id: &'a str,
    pub(crate) time: &'a dyn LocalTime,
    pub(crate) rate: &'a mut RateWindow,
    pub(crate) now_millis: i64,
    pub(crate) client: &'a str,
}

/// What changed, so the caller can refresh the UI and start a sync.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Change {
    None,
    Added(EntryKind),
}

pub(crate) fn list_tools(conn: &Connection, time: &dyn LocalTime) -> Result<Value, ToolError> {
    let permissions = store::permissions(conn).map_err(|_| ToolError::internal())?;
    let today = local_time::today_sentence(time);
    tools::list(|area| permissions.allows(area), Some(&today)).map_err(|_| ToolError::internal())
}

pub(crate) fn call_tool(
    call: Call,
    name: &str,
    arguments: Value,
) -> Result<(Value, Change), ToolError> {
    let spec = tools::find(name)
        .ok_or_else(|| ToolError::new(ErrorCode::UnknownTool, format!("Unknown tool {name}.")))?;
    if let Access::Write(area) = spec.access {
        let permissions = store::permissions(call.conn).map_err(|_| ToolError::internal())?;
        if !permissions.allows(area) {
            return Err(ToolError::new(
                ErrorCode::NotPermitted,
                "The person has not allowed agents to add this in FocusNook. They can turn it on in FocusNook Settings → Agents (MCP).",
            ));
        }
        if !call.rate.admit(call.now_millis) {
            return Err(ToolError::new(
                ErrorCode::RateLimited,
                format!("Too many additions: at most {WRITES_PER_MINUTE} a minute. Wait a minute before adding more."),
            ));
        }
    }
    match name {
        "plan_items_list" => list_plan_items(call.conn, arguments).map(unchanged),
        "reminders_list" => list_reminders(call.conn, arguments).map(unchanged),
        "notes_search" => search_notes(call.conn, arguments).map(unchanged),
        "plan_items_create" => create_plan_item(call, arguments),
        "notes_create" => create_note(call, arguments),
        "reminders_create" => create_reminder(call, arguments),
        _ => Err(ToolError::new(
            ErrorCode::UnknownTool,
            format!("Unknown tool {name}."),
        )),
    }
}

fn unchanged(value: Value) -> (Value, Change) {
    (value, Change::None)
}

fn list_plan_items(conn: &Connection, arguments: Value) -> Result<Value, ToolError> {
    let input: args::PlanItemsList = args::parse(arguments).map_err(ToolError::invalid)?;
    let from = args::local_date("from", &input.from).map_err(ToolError::invalid)?;
    let to = args::local_date("to", &input.to).map_err(ToolError::invalid)?;
    if to < from || to - from >= MAX_LIST_DAYS {
        return Err(ToolError::invalid(format!(
            "to must not be before from, and the range must be at most {MAX_LIST_DAYS} days."
        )));
    }
    let mut items =
        plan_items::list_range(conn, &input.from, &input.to).map_err(|_| ToolError::internal())?;
    items.truncate(MAX_LIST_ITEMS);
    Ok(json!({ "items": items }))
}

fn list_reminders(conn: &Connection, arguments: Value) -> Result<Value, ToolError> {
    let input: args::RemindersList = args::parse(arguments).map_err(ToolError::invalid)?;
    let moment = |field: &str, value: &str| {
        parse_utc_millis(value).ok_or_else(|| {
            ToolError::invalid(format!(
                "{field} must be a UTC moment like 2026-12-16T06:00:00Z."
            ))
        })
    };
    let (from, to) = (moment("from", &input.from)?, moment("to", &input.to)?);
    let all = reminders::list(conn).map_err(|_| ToolError::internal())?;
    let found: Vec<Value> = all
        .into_iter()
        .filter(|r| reminders::parse_trigger_millis(&r.trigger_at_utc).is_some_and(|at| at >= from && at <= to))
        .take(MAX_LIST_ITEMS)
        .map(|r| json!({ "id": r.id, "title": r.title, "triggerAtUtc": r.trigger_at_utc, "status": r.status }))
        .collect();
    Ok(json!({ "reminders": found }))
}

fn search_notes(conn: &Connection, arguments: Value) -> Result<Value, ToolError> {
    let input: args::NotesSearch = args::parse(arguments).map_err(ToolError::invalid)?;
    let query = args::text("query", &input.query, 1, 200).map_err(ToolError::invalid)?;
    let limit = input.limit.unwrap_or(10);
    if !(1..=50).contains(&limit) {
        return Err(ToolError::invalid(
            "limit must be between 1 and 50.".to_string(),
        ));
    }
    let needle = query.to_lowercase();
    let notes = notes::list(conn).map_err(|_| ToolError::internal())?;
    let found: Vec<Value> = notes
        .into_iter()
        .filter(|n| n.kind == "text")
        .filter_map(|n| {
            let haystack = format!("{}\n{}", n.title.clone().unwrap_or_default(), n.body);
            snippet(&haystack, &needle)
                .map(|s| json!({ "id": n.id, "title": n.title, "snippet": s }))
        })
        .take(limit as usize)
        .collect();
    Ok(json!({ "notes": found }))
}

/// Up to ~200 characters around the first case-insensitive match.
pub(crate) fn snippet(text: &str, needle_lower: &str) -> Option<String> {
    let chars: Vec<char> = text.chars().collect();
    let mut lowered = String::new();
    // For every character of `lowered`, the index of the original character.
    let mut origin = Vec::new();
    for (index, c) in chars.iter().enumerate() {
        for lower in c.to_lowercase() {
            lowered.push(lower);
            origin.push(index);
        }
    }
    let byte_pos = lowered.find(needle_lower)?;
    let position = *origin.get(lowered[..byte_pos].chars().count())?;
    let start = position.saturating_sub(80);
    let end = (position + needle_lower.chars().count() + 120).min(chars.len());
    let piece: String = chars[start..end].iter().collect();
    Some(piece.split_whitespace().collect::<Vec<_>>().join(" "))
}

fn create_plan_item(call: Call, arguments: Value) -> Result<(Value, Change), ToolError> {
    let input: args::PlanItemsCreate = args::parse(arguments).map_err(ToolError::invalid)?;
    let title = args::text("title", &input.title, 1, 500).map_err(ToolError::invalid)?;
    args::local_date("planDate", &input.plan_date).map_err(ToolError::invalid)?;
    let mut item = plan_items::create(
        call.conn,
        call.clock,
        call.profile_id,
        &title,
        &input.plan_date,
    )
    .map_err(|_| ToolError::internal())?;
    if input.is_long_running {
        item = plan_items::toggle_long_running(call.conn, call.clock, call.profile_id, &item.id)
            .map_err(|_| ToolError::internal())?;
    }
    journal(
        call.conn,
        EntryKind::PlanItem,
        &item.id,
        call.client,
        call.now_millis,
    );
    Ok((json!({ "item": item }), Change::Added(EntryKind::PlanItem)))
}

fn create_note(call: Call, arguments: Value) -> Result<(Value, Change), ToolError> {
    let input: args::NotesCreate = args::parse(arguments).map_err(ToolError::invalid)?;
    let body = args::text("body", &input.body, 1, 20_000).map_err(ToolError::invalid)?;
    let text = match input
        .title
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty())
    {
        Some(title) => {
            let title = args::text("title", title, 1, 500).map_err(ToolError::invalid)?;
            format!("{title}\n\n{body}")
        }
        None => body,
    };
    let note = notes::create(call.conn, call.clock, call.profile_id, &text, None)
        .map_err(|_| ToolError::internal())?;
    journal(
        call.conn,
        EntryKind::Note,
        &note.id,
        call.client,
        call.now_millis,
    );
    Ok((json!({ "noteId": note.id }), Change::Added(EntryKind::Note)))
}

fn create_reminder(call: Call, arguments: Value) -> Result<(Value, Change), ToolError> {
    let input: args::RemindersCreate = args::parse(arguments).map_err(ToolError::invalid)?;
    let title = args::text("title", &input.title, 1, 500).map_err(ToolError::invalid)?;
    let local = args::local_date_time("triggerAtLocal", &input.trigger_at_local)
        .map_err(ToolError::invalid)?;
    let utc = call.time.to_utc_millis(local).ok_or_else(|| {
        ToolError::invalid(
            "triggerAtLocal is not a valid time in the person's time zone.".to_string(),
        )
    })?;
    if utc <= call.now_millis {
        let now = local_time::today_sentence(call.time);
        return Err(ToolError::invalid(format!(
            "triggerAtLocal is in the past. {now}"
        )));
    }
    let reminder = reminders::create(
        call.conn,
        call.clock,
        call.profile_id,
        &title,
        &format_utc_millis(utc),
    )
    .map_err(|_| ToolError::internal())?;
    journal(
        call.conn,
        EntryKind::Reminder,
        &reminder.id,
        call.client,
        call.now_millis,
    );
    let value = json!({ "reminder": {
        "id": reminder.id, "title": reminder.title,
        "triggerAtUtc": reminder.trigger_at_utc, "status": reminder.status
    } });
    Ok((value, Change::Added(EntryKind::Reminder)))
}

/// The record is already saved; a journal failure must not turn the call into an error.
fn journal(conn: &Connection, kind: EntryKind, id: &str, client: &str, now_millis: i64) {
    if let Err(err) = store::record(conn, kind, id, client, now_millis) {
        log::warn!("mcp: journal entry for {id} not written: {err}");
    }
}
