//! Server-sent events decoder for the assistant streams (`POST /v1/turns`,
//! `GET /v1/events`). Works on bytes, so a chunk may end inside a UTF-8 character or a
//! line; only complete events are returned. Comments (`: ping`) are skipped.

/// An event larger than this is not something the assistant sends (a card preview is at
/// most 20,000 characters): the stream is dropped instead of buffering without end.
const MAX_EVENT_BYTES: usize = 1024 * 1024;

#[derive(Debug, PartialEq, Eq)]
pub(crate) struct EventTooLarge;

#[derive(Default)]
pub(crate) struct SseDecoder {
    buffer: Vec<u8>,
}

impl SseDecoder {
    /// Feeds a chunk and returns the `data` of each event it completed, in order.
    pub(crate) fn push(&mut self, chunk: &[u8]) -> Result<Vec<String>, EventTooLarge> {
        self.buffer.extend_from_slice(chunk);
        let mut events = Vec::new();
        while let Some((end, separator)) = boundary(&self.buffer) {
            let block: Vec<u8> = self.buffer.drain(..end + separator).collect();
            if let Some(data) = data_of(&block[..end]) {
                events.push(data);
            }
        }
        if self.buffer.len() > MAX_EVENT_BYTES {
            return Err(EventTooLarge);
        }
        Ok(events)
    }
}

/// End of the first event and the length of its blank-line separator.
fn boundary(buffer: &[u8]) -> Option<(usize, usize)> {
    (0..buffer.len()).find_map(|at| {
        let rest = &buffer[at..];
        if rest.starts_with(b"\r\n\r\n") {
            Some((at, 4))
        } else if rest.starts_with(b"\n\n") {
            Some((at, 2))
        } else {
            None
        }
    })
}

fn data_of(block: &[u8]) -> Option<String> {
    let text = String::from_utf8_lossy(block);
    let lines: Vec<&str> = text
        .split('\n')
        .map(|line| line.strip_suffix('\r').unwrap_or(line))
        .filter_map(|line| line.strip_prefix("data:"))
        .map(|value| value.strip_prefix(' ').unwrap_or(value))
        .collect();
    (!lines.is_empty()).then(|| lines.join("\n"))
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;

    #[test]
    fn returns_complete_events_and_skips_comments() {
        let mut decoder = SseDecoder::default();
        let events = decoder
            .push(b": ping\n\ndata: {\"a\":1}\n\ndata: {\"b\":2}\n\n")
            .unwrap();
        assert_eq!(events, vec![r#"{"a":1}"#, r#"{"b":2}"#]);
    }

    #[test]
    fn keeps_a_split_event_and_a_split_character_until_complete() {
        let text = "data: {\"text\":\"Привет\"}\n\n".as_bytes();
        let mut decoder = SseDecoder::default();
        let mut seen = Vec::new();
        for byte in text {
            seen.extend(decoder.push(std::slice::from_ref(byte)).unwrap());
        }
        assert_eq!(seen, vec![r#"{"text":"Привет"}"#]);
    }

    #[test]
    fn accepts_crlf_and_multi_line_data() {
        let mut decoder = SseDecoder::default();
        let events = decoder.push(b"data: one\r\ndata:two\r\n\r\n").unwrap();
        assert_eq!(events, vec!["one\ntwo"]);
    }

    #[test]
    fn refuses_an_event_without_end() {
        let mut decoder = SseDecoder::default();
        let chunk = vec![b'x'; MAX_EVENT_BYTES + 1];
        assert_eq!(decoder.push(&chunk), Err(EventTooLarge));
    }
}
