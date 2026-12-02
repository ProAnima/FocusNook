#![allow(clippy::unwrap_used)]
use super::*;

#[test]
fn fresh_vault_reuses_setup_but_legacy_content_requires_isolation() {
    let conn = crate::server_sync::test_support::sync_test_conn();
    assert!(!has_local_data(&conn).unwrap());
    conn.execute("INSERT INTO notes (id, body, kind, created_at) VALUES ('synthetic', 'fixture', 'text', '2026-01-01')", []).unwrap();
    assert!(has_local_data(&conn).unwrap());
}

#[test]
fn outbox_only_vault_and_tombstones_are_also_preserved() {
    let conn = crate::server_sync::test_support::sync_test_conn();
    conn.execute("INSERT INTO sync_operations (operation_id, profile_id, device_id, entity_type, entity_id, op, patch, hlc, schema_version, created_at) VALUES ('synthetic', 'profile', 'device', 'note', 'synthetic-note', 'delete', '{}', '2026-01-01T00:00:00.000Z-0000-device', 1, '2026-01-01')", []).unwrap();
    assert!(has_local_data(&conn).unwrap());
}
