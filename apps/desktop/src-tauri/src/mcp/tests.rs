#![allow(clippy::unwrap_used)]

use super::dispatch::{
    call_tool, list_tools, snippet, Call, Change, RateWindow, WRITES_PER_MINUTE,
};
use super::local_time::FixedOffset;
use super::store::{self, EntryKind};
use crate::sync_log::HlcClock;
use focusnook_mcp::pipe::ErrorCode;
use focusnook_mcp::tools::WriteArea;
use planner_sync::time::parse_utc_millis;
use rusqlite::Connection;
use serde_json::{json, Value};

const PROFILE: &str = "profile-1";

struct Fixture {
    conn: Connection,
    clock: HlcClock,
    rate: RateWindow,
    time: FixedOffset,
}

impl Fixture {
    fn new() -> Self {
        let conn = Connection::open_in_memory().unwrap();
        crate::db::apply_schema(&conn).unwrap();
        let clock = HlcClock::load(&conn, "device-a".to_string()).unwrap();
        // 2026-12-15T21:30:00Z, UTC+3 → 00:30 on the 16th locally.
        let time = FixedOffset {
            offset_minutes: 180,
            utc_now_millis: parse_utc_millis("2026-12-15T21:30:00Z").unwrap(),
        };
        Self {
            conn,
            clock,
            rate: RateWindow::default(),
            time,
        }
    }

    fn allow(&self, area: WriteArea) {
        store::set_permission(&self.conn, area, true).unwrap();
    }

    fn call(
        &mut self,
        name: &str,
        arguments: Value,
    ) -> Result<(Value, Change), (ErrorCode, String)> {
        let now = self.time.utc_now_millis;
        let call = Call {
            conn: &mut self.conn,
            clock: &mut self.clock,
            profile_id: PROFILE,
            time: &self.time,
            rate: &mut self.rate,
            now_millis: now,
            client: "claude-code",
        };
        call_tool(call, name, arguments).map_err(|e| (e.code, e.message))
    }

    fn operations(&self) -> i64 {
        self.conn
            .query_row("SELECT COUNT(*) FROM sync_operations", [], |row| row.get(0))
            .unwrap()
    }
}

fn names(list: &Value) -> Vec<&str> {
    list.as_array()
        .unwrap()
        .iter()
        .map(|t| t["name"].as_str().unwrap())
        .collect()
}

#[test]
fn tools_are_read_only_until_a_switch_is_on() {
    let fx = Fixture::new();
    let list = list_tools(&fx.conn, &fx.time).unwrap();
    assert_eq!(
        names(&list),
        ["plan_items_list", "reminders_list", "notes_search"]
    );
    assert!(list[0]["description"]
        .as_str()
        .unwrap()
        .contains("2026-12-16 (Wednesday) 00:30, UTC+03:00"));
    fx.allow(WriteArea::PlanItems);
    let list = list_tools(&fx.conn, &fx.time).unwrap();
    assert!(names(&list).contains(&"plan_items_create"));
    assert!(!names(&list).contains(&"notes_create"));
}

#[test]
fn write_is_refused_while_its_switch_is_off() {
    let mut fx = Fixture::new();
    let err = fx
        .call(
            "plan_items_create",
            json!({"title": "Проверить выкладку", "planDate": "2026-12-16"}),
        )
        .unwrap_err();
    assert_eq!(err.0, ErrorCode::NotPermitted);
    assert_eq!(fx.operations(), 0);
    fx.allow(WriteArea::Notes);
    let err = fx
        .call(
            "plan_items_create",
            json!({"title": "t", "planDate": "2026-12-16"}),
        )
        .unwrap_err();
    assert_eq!(
        err.0,
        ErrorCode::NotPermitted,
        "the notes switch does not allow tasks"
    );
}

#[test]
fn added_task_goes_to_sync_and_to_the_journal() {
    let mut fx = Fixture::new();
    fx.allow(WriteArea::PlanItems);
    let (value, change) = fx
        .call("plan_items_create", json!({"title": "  Проверить выкладку ", "planDate": "2026-12-16", "isLongRunning": true}))
        .unwrap();
    assert_eq!(change, Change::Added(EntryKind::PlanItem));
    assert_eq!(value["item"]["title"], "Проверить выкладку");
    assert_eq!(value["item"]["planDate"], "2026-12-16");
    assert_eq!(value["item"]["isLongRunning"], true);
    assert_eq!(fx.operations(), 2, "create + long-running toggle");
    let journal = store::journal(&fx.conn, 10).unwrap();
    assert_eq!(journal.len(), 1);
    assert_eq!(journal[0].client, "claude-code");
    assert_eq!(journal[0].title.as_deref(), Some("Проверить выкладку"));
    let listed = fx
        .call(
            "plan_items_list",
            json!({"from": "2026-12-16", "to": "2026-12-16"}),
        )
        .unwrap();
    assert_eq!(listed.0["items"][0]["id"], value["item"]["id"]);
    assert_eq!(listed.1, Change::None);
}

#[test]
fn bad_dates_explain_the_format() {
    let mut fx = Fixture::new();
    fx.allow(WriteArea::PlanItems);
    let err = fx
        .call(
            "plan_items_create",
            json!({"title": "t", "planDate": "завтра"}),
        )
        .unwrap_err();
    assert_eq!(err.0, ErrorCode::InvalidArguments);
    assert!(err.1.contains("YYYY-MM-DD"));
    let err = fx
        .call(
            "plan_items_list",
            json!({"from": "2026-12-16", "to": "2026-12-01"}),
        )
        .unwrap_err();
    assert_eq!(err.0, ErrorCode::InvalidArguments);
    let err = fx
        .call(
            "plan_items_list",
            json!({"from": "2026-01-01", "to": "2027-01-02"}),
        )
        .unwrap_err();
    assert_eq!(err.0, ErrorCode::InvalidArguments);
    let err = fx
        .call(
            "plan_items_create",
            json!({"title": "t", "planDate": "2026-12-16", "status": "done"}),
        )
        .unwrap_err();
    assert_eq!(
        err.0,
        ErrorCode::InvalidArguments,
        "unknown fields are refused"
    );
    assert_eq!(fx.operations(), 0);
}

#[test]
fn writes_are_rate_limited_per_minute() {
    let mut fx = Fixture::new();
    fx.allow(WriteArea::PlanItems);
    for i in 0..WRITES_PER_MINUTE {
        fx.call(
            "plan_items_create",
            json!({"title": format!("t{i}"), "planDate": "2026-12-16"}),
        )
        .unwrap();
    }
    let err = fx
        .call(
            "plan_items_create",
            json!({"title": "one more", "planDate": "2026-12-16"}),
        )
        .unwrap_err();
    assert_eq!(err.0, ErrorCode::RateLimited);
    // Reading is not limited.
    fx.call(
        "plan_items_list",
        json!({"from": "2026-12-16", "to": "2026-12-16"}),
    )
    .unwrap();
    fx.time.utc_now_millis += 60_000;
    fx.call(
        "plan_items_create",
        json!({"title": "next minute", "planDate": "2026-12-16"}),
    )
    .unwrap();
}

#[test]
fn reminder_time_is_local_and_must_be_in_the_future() {
    let mut fx = Fixture::new();
    fx.allow(WriteArea::Reminders);
    let (value, _) = fx
        .call(
            "reminders_create",
            json!({"title": "Позвонить", "triggerAtLocal": "2026-12-16T09:00"}),
        )
        .unwrap();
    assert_eq!(
        value["reminder"]["triggerAtUtc"],
        "2026-12-16T06:00:00.000Z"
    );
    let err = fx
        .call(
            "reminders_create",
            json!({"title": "t", "triggerAtLocal": "2026-12-16T00:15"}),
        )
        .unwrap_err();
    assert_eq!(err.0, ErrorCode::InvalidArguments);
    assert!(err.1.contains("in the past"));
    let err = fx
        .call(
            "reminders_create",
            json!({"title": "t", "triggerAtUtc": "2026-12-16T06:00:00Z"}),
        )
        .unwrap_err();
    assert_eq!(err.0, ErrorCode::InvalidArguments);
    let listed = fx
        .call(
            "reminders_list",
            json!({"from": "2026-12-16T00:00:00Z", "to": "2026-12-17T00:00:00Z"}),
        )
        .unwrap();
    assert_eq!(listed.0["reminders"].as_array().unwrap().len(), 1);
}

#[test]
fn notes_are_created_and_found_case_insensitively() {
    let mut fx = Fixture::new();
    fx.allow(WriteArea::Notes);
    fx.call(
        "notes_create",
        json!({"title": "Выкладка", "body": "Проверить ЛОГИ после релиза"}),
    )
    .unwrap();
    let found = fx.call("notes_search", json!({"query": "логи"})).unwrap().0;
    assert_eq!(found["notes"].as_array().unwrap().len(), 1);
    assert!(found["notes"][0]["snippet"]
        .as_str()
        .unwrap()
        .contains("ЛОГИ"));
    let none = fx
        .call("notes_search", json!({"query": "нет такого"}))
        .unwrap()
        .0;
    assert!(none["notes"].as_array().unwrap().is_empty());
}

#[test]
fn edits_and_deletes_are_not_offered() {
    let mut fx = Fixture::new();
    fx.allow(WriteArea::PlanItems);
    for name in [
        "plan_items_rename",
        "plan_items_move",
        "plan_items_set_status",
        "plan_items_delete",
    ] {
        let err = fx.call(name, json!({})).unwrap_err();
        assert_eq!(err.0, ErrorCode::UnknownTool, "{name}");
    }
}

#[test]
fn undo_removes_the_added_record_once() {
    let mut fx = Fixture::new();
    fx.allow(WriteArea::PlanItems);
    fx.call(
        "plan_items_create",
        json!({"title": "t", "planDate": "2026-12-16"}),
    )
    .unwrap();
    let seq = store::journal(&fx.conn, 1).unwrap()[0].seq;
    let dir = std::env::temp_dir();
    let removed = super::undo(&mut fx.conn, &mut fx.clock, PROFILE, &dir, seq).unwrap();
    assert_eq!(removed, Some(EntryKind::PlanItem));
    let left: i64 = fx
        .conn
        .query_row("SELECT COUNT(*) FROM plan_items", [], |r| r.get(0))
        .unwrap();
    assert_eq!(left, 0);
    assert_eq!(
        super::undo(&mut fx.conn, &mut fx.clock, PROFILE, &dir, seq).unwrap(),
        None
    );
    assert!(store::journal(&fx.conn, 1).unwrap()[0].undone);
}

#[test]
fn snippet_handles_multibyte_text() {
    let text = "Начало. ".repeat(30) + "Ключевое СЛОВО здесь";
    let piece = snippet(&text, "слово").unwrap();
    assert!(piece.contains("СЛОВО"));
    assert!(piece.chars().count() <= 210);
    assert!(snippet("abc", "x").is_none());
}
