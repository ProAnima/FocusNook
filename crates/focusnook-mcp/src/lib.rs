//! FocusNook local MCP server (ADR 0017).
//!
//! Two processes share this crate:
//! - the `focusnook-mcp` binary, which an external agent (Claude Code, Codex, Hermes)
//!   starts over stdio. It holds no data and never opens the database;
//! - the desktop app, which serves a named pipe of the current OS user and runs the
//!   tools with the same domain functions as its own UI.
//!
//! `pipe` is the wire format between them, `tools` the list of tools both sides show.

pub mod pipe;
pub mod tools;
