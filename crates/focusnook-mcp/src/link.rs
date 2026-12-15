//! Client side of the named pipe. The pipe is opened like a file: no extra crates.

use focusnook_mcp::pipe::{self, PipeRequest, PipeResponse, MAX_LINE_BYTES};
use std::io::{BufRead, BufReader, Read, Write};
use std::time::Duration;

/// Why the app could not answer. The agent sees one plain sentence for each.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LinkError {
    /// No pipe: FocusNook is not running (or was built without MCP).
    NotRunning,
    /// The pipe exists but the exchange failed.
    Broken,
}

pub trait AppLink {
    fn send(&self, request: &PipeRequest) -> Result<PipeResponse, LinkError>;
}

pub struct PipeLink {
    name: String,
}

impl PipeLink {
    pub fn for_current_user() -> Self {
        Self {
            name: pipe::pipe_name(&pipe::current_user_key()),
        }
    }
}

// Windows error codes, decided on by number (never by message text).
const ERROR_FILE_NOT_FOUND: i32 = 2;
const ERROR_PIPE_BUSY: i32 = 231;
const BUSY_RETRIES: u32 = 40;

impl AppLink for PipeLink {
    fn send(&self, request: &PipeRequest) -> Result<PipeResponse, LinkError> {
        let mut file = open_with_retry(&self.name)?;
        let mut line = serde_json::to_string(request).map_err(|_| LinkError::Broken)?;
        line.push('\n');
        file.write_all(line.as_bytes())
            .map_err(|_| LinkError::Broken)?;
        file.flush().map_err(|_| LinkError::Broken)?;
        let mut reader = BufReader::new(file.take(MAX_LINE_BYTES as u64 + 1));
        let mut reply = String::new();
        reader
            .read_line(&mut reply)
            .map_err(|_| LinkError::Broken)?;
        if reply.len() > MAX_LINE_BYTES || reply.trim().is_empty() {
            return Err(LinkError::Broken);
        }
        serde_json::from_str(reply.trim_end()).map_err(|_| LinkError::Broken)
    }
}

fn open_with_retry(name: &str) -> Result<std::fs::File, LinkError> {
    let mut attempt = 0;
    loop {
        match std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .open(name)
        {
            Ok(file) => return Ok(file),
            Err(err) => match err.raw_os_error() {
                Some(ERROR_PIPE_BUSY) if attempt < BUSY_RETRIES => {
                    attempt += 1;
                    std::thread::sleep(Duration::from_millis(50));
                }
                Some(ERROR_FILE_NOT_FOUND) => return Err(LinkError::NotRunning),
                _ if err.kind() == std::io::ErrorKind::NotFound => {
                    return Err(LinkError::NotRunning)
                }
                _ => return Err(LinkError::Broken),
            },
        }
    }
}
