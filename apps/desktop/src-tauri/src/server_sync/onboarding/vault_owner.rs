use super::AccountSignInError;
use rusqlite::Connection;

#[cfg(test)]
mod tests;

// Any existing content stays in its original vault. Even a matching old server
// credential does not prove ownership of every legacy row in that vault.
pub(super) fn has_local_data(conn: &Connection) -> Result<bool, AccountSignInError> {
    conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM plan_items) OR EXISTS(SELECT 1 FROM notes)
          OR EXISTS(SELECT 1 FROM note_groups) OR EXISTS(SELECT 1 FROM reminders)
          OR EXISTS(SELECT 1 FROM sync_operations) OR EXISTS(SELECT 1 FROM sync_blobs)",
        [],
        |row| row.get(0),
    )
    .map_err(|_| AccountSignInError::LocalSetupFailed)
}
