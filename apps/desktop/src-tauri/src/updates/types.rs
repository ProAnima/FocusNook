//! Public, content-free updater DTOs. Errors never contain URLs or filesystem paths.
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum UpdateError {
    NotConfigured,
    Unsupported,
    Busy,
    Network,
    InvalidManifest,
    InvalidSignature,
    Expired,
    TooLarge,
    Integrity,
    Storage,
    Cancelled,
    NotReady,
    Install,
}

pub type Result<T> = std::result::Result<T, UpdateError>;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum InstallKind {
    Windows,
    Manual,
    Store,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Offer {
    pub version: String,
    pub size: u64,
    pub kind: InstallKind,
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    Idle,
    Checking,
    Available,
    Downloading,
    Ready,
    Installing,
    Error,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub phase: Phase,
    pub offer: Option<Offer>,
    pub received: u64,
    pub error: Option<UpdateError>,
    pub last_checked: Option<u64>,
}

impl Default for Snapshot {
    fn default() -> Self {
        Self {
            phase: Phase::Idle,
            offer: None,
            received: 0,
            error: None,
            last_checked: None,
        }
    }
}
