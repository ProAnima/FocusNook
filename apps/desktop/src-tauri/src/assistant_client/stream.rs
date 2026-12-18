//! Reads an event stream of the assistant into contract types. An event that does not
//! match the contract (a newer server, a bug) is skipped with a warning, never passed on.

use super::sse::SseDecoder;
use serde::de::DeserializeOwned;

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum StreamEnd {
    /// The server closed the stream.
    Closed,
    /// The connection broke, timed out or sent garbage.
    Broken,
}

/// A decoded event and the value of its `type` field.
pub(crate) struct Typed<T> {
    pub(crate) kind: String,
    pub(crate) event: T,
}

pub(crate) async fn read_events<T: DeserializeOwned>(
    mut response: reqwest::Response,
    mut on_event: impl FnMut(Typed<T>),
) -> StreamEnd {
    let mut decoder = SseDecoder::default();
    loop {
        let chunk = match response.chunk().await {
            Ok(Some(chunk)) => chunk,
            Ok(None) => return StreamEnd::Closed,
            Err(_) => return StreamEnd::Broken,
        };
        let Ok(events) = decoder.push(&chunk) else {
            return StreamEnd::Broken;
        };
        for data in events {
            match decode::<T>(&data) {
                Some(typed) => on_event(typed),
                None => log::warn!("assistant: an event does not match the contract"),
            }
        }
    }
}

pub(crate) fn decode<T: DeserializeOwned>(data: &str) -> Option<Typed<T>> {
    let value: serde_json::Value = serde_json::from_str(data).ok()?;
    let kind = value.get("type")?.as_str()?.to_string();
    let event = serde_json::from_value(value).ok()?;
    Some(Typed { kind, event })
}

#[cfg(test)]
mod tests {
    use super::*;
    use focusnook_assistant_contracts::api::TurnEvent;

    #[test]
    fn decodes_contract_events_and_refuses_others() {
        let delta = r#"{"type":"text_delta","turnId":"0193a7c2-5b1e-7c3d-9f00-0000000000aa","text":"Привет"}"#;
        let typed = decode::<TurnEvent>(delta).map(|typed| typed.kind);
        assert_eq!(typed.as_deref(), Some("text_delta"));
        let unknown = r#"{"type":"surprise","turnId":"0193a7c2-5b1e-7c3d-9f00-0000000000aa"}"#;
        assert!(decode::<TurnEvent>(unknown).is_none());
        assert!(decode::<TurnEvent>("not json").is_none());
    }
}
