//! `focusnook-mcp`: the stdio MCP server an external agent starts. Every tool call goes
//! to the running FocusNook app over a named pipe (ADR 0017); this process keeps nothing.
//!
//! stdout carries only JSON-RPC; diagnostics go to stderr and never include tool
//! arguments or results.

mod link;
mod rpc;

use std::io::{self, BufRead, Write};

fn main() {
    let link = link::PipeLink::for_current_user();
    let mut session = rpc::Session::default();
    let stdin = io::stdin();
    let mut stdout = io::stdout();
    for line in stdin.lock().lines() {
        let Ok(line) = line else {
            break;
        };
        if line.trim().is_empty() {
            continue;
        }
        if let Some(reply) = rpc::handle_line(&mut session, &link, &line) {
            let written = writeln!(stdout, "{reply}").and_then(|()| stdout.flush());
            if written.is_err() {
                break;
            }
        }
    }
}
