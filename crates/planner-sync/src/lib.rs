//! Sync core shared by the FocusNook desktop client, the sync server and
//! `planner-bridge` (ADR 0005, card P1 in `docs/agent-roadmap.md`).
//!
//! - [`hlc`]: the hybrid logical clock and its string form, which orders operations;
//! - [`protocol`]: the JSON bodies of the `/v1/accounts`, `/v1/sync`, `/v1/blobs` and
//!   `/v1/devices` endpoints. Client and server use the same types, so renaming a field
//!   on one side breaks the build of the other instead of the wire format.
//!
//! No I/O, no storage, no async runtime: callers persist clock state and send requests.

pub mod hlc;
pub mod protocol;
pub mod time;
