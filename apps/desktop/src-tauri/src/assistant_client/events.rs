//! The device event stream (`GET /v1/events`): new approval cards and every change of a
//! card, from any device of the account. One background task per app, started when the
//! webview first asks for it; it reconnects with a growing pause and re-reads the token
//! each time, so a profile switch or a new sign-in is picked up.

use super::error::AssistantError;
use super::http::Connection;
use super::stream::{read_events, StreamEnd};
use focusnook_assistant_contracts::api::DeviceEvent;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

pub(crate) const DEVICE_EVENT: &str = "assistant-device-event";
/// Emitted on every (re)connect: events may have been missed, so the webview reloads.
pub(crate) const CONNECTED_EVENT: &str = "assistant-events-connected";

const FIRST_PAUSE: Duration = Duration::from_secs(2);
const LONGEST_PAUSE: Duration = Duration::from_secs(60);

static WATCHING: AtomicBool = AtomicBool::new(false);

/// What the watcher needs from the app; a trait so the loop is tested without Tauri.
pub(crate) trait EventSink: Send + Sync + 'static {
    fn connection(&self) -> Result<Connection, AssistantError>;
    fn connected(&self);
    fn event(&self, event: DeviceEvent);
}

/// Starts the watcher once per process; later calls do nothing.
pub(crate) fn watch(sink: impl EventSink) {
    if WATCHING.swap(true, Ordering::SeqCst) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        let mut pause = FIRST_PAUSE;
        loop {
            pause = match watch_once(&sink).await {
                // A clean close is the server's stream lifetime: reconnect at once.
                Ok(StreamEnd::Closed) => Duration::ZERO,
                Ok(StreamEnd::Broken) => FIRST_PAUSE,
                Err(AssistantError::NotConfigured | AssistantError::SignedOut) => LONGEST_PAUSE,
                Err(_) => next_pause(pause),
            };
            tokio::time::sleep(pause).await;
        }
    });
}

async fn watch_once(sink: &impl EventSink) -> Result<StreamEnd, AssistantError> {
    let connection = sink.connection()?;
    let response = connection.get_stream("/v1/events").await?;
    sink.connected();
    Ok(read_events::<DeviceEvent>(response, |typed| sink.event(typed.event)).await)
}

#[cfg(test)]
pub(crate) async fn watch_once_for_test(
    sink: &impl EventSink,
) -> Result<StreamEnd, AssistantError> {
    watch_once(sink).await
}

fn next_pause(pause: Duration) -> Duration {
    (pause.max(FIRST_PAUSE) * 2).min(LONGEST_PAUSE)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_pause_grows_to_a_minute() {
        let mut pause = Duration::ZERO;
        let mut seen = Vec::new();
        for _ in 0..7 {
            pause = next_pause(pause);
            seen.push(pause.as_secs());
        }
        assert_eq!(seen, vec![4, 8, 16, 32, 60, 60, 60]);
    }
}
