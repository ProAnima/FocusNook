//! Hybrid logical clock (Kulkarni et al.) in the string form every operation carries:
//! `2026-07-04T12:10:22.003Z-0004-device`.
//!
//! Invariants:
//! - ordering of [`Hlc`] values equals ordering of their strings (millis, then counter,
//!   then device id), so the server can sort by the text column;
//! - the counter has a fixed width of 4 digits, which keeps parsing unambiguous even
//!   when the device id contains dashes (UUIDs);
//! - [`ClockState::tick`] never goes backwards, whatever the wall clock does.

use crate::time::{format_utc_millis, parse_utc_millis};

/// Position of the dash between the timestamp and the counter, and after the counter.
const TIMESTAMP_END: usize = 24;
const COUNTER_END: usize = 29;
/// Shortest valid string: timestamp, two dashes, counter and a one-character device id.
const MIN_LEN: usize = 31;
/// Fixed separators of `YYYY-MM-DDTHH:MM:SS.mmmZ-CCCC-`, by byte position. The sync
/// server checked exactly these before the format moved into this crate.
const SEPARATORS: [(usize, u8); 9] = [
    (4, b'-'),
    (7, b'-'),
    (10, b'T'),
    (13, b':'),
    (16, b':'),
    (19, b'.'),
    (23, b'Z'),
    (TIMESTAMP_END, b'-'),
    (COUNTER_END, b'-'),
];

/// Field order matters: derived `Ord` compares millis, then counter, then device id —
/// the same order as the formatted strings.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct Hlc {
    millis: i64,
    counter: u32,
    device_id: String,
}

impl Hlc {
    pub fn new(millis: i64, counter: u32, device_id: impl Into<String>) -> Self {
        Self {
            millis,
            counter,
            device_id: device_id.into(),
        }
    }

    pub fn millis(&self) -> i64 {
        self.millis
    }

    pub fn counter(&self) -> u32 {
        self.counter
    }

    pub fn device_id(&self) -> &str {
        &self.device_id
    }

    pub fn to_string_repr(&self) -> String {
        format!(
            "{}-{:04}-{}",
            format_utc_millis(self.millis),
            self.counter,
            self.device_id
        )
    }

    pub fn parse(input: &str) -> Option<Hlc> {
        let bytes = input.as_bytes();
        let shaped = input.len() >= MIN_LEN
            && SEPARATORS
                .iter()
                .all(|(index, byte)| bytes.get(*index) == Some(byte));
        if !shaped {
            return None;
        }
        let millis = parse_utc_millis(input.get(0..TIMESTAMP_END)?)?;
        let counter: u32 = input.get(TIMESTAMP_END + 1..COUNTER_END)?.parse().ok()?;
        let device_id = input.get(COUNTER_END + 1..)?;
        if device_id.is_empty() {
            return None;
        }
        Some(Hlc::new(millis, counter, device_id))
    }
}

/// The last HLC a device issued or observed. Callers persist it together with the
/// operation it stamps, so the clock and the operation log cannot diverge.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ClockState {
    pub last_millis: i64,
    pub last_counter: u32,
}

impl ClockState {
    /// Next local timestamp: the wall clock if it moved forward, otherwise the previous
    /// time with the counter incremented (same millisecond, NTP correction, manual change).
    pub fn tick(&mut self, wall_now_millis: i64, device_id: &str) -> Hlc {
        if wall_now_millis > self.last_millis {
            self.last_millis = wall_now_millis;
            self.last_counter = 0;
        } else {
            self.last_counter += 1;
        }
        Hlc::new(self.last_millis, self.last_counter, device_id)
    }

    /// Moves the clock past a remote timestamp. Returns whether the state changed (and
    /// so needs to be persisted).
    pub fn observe(&mut self, remote: &Hlc) -> bool {
        let ahead = remote.millis > self.last_millis
            || (remote.millis == self.last_millis && remote.counter > self.last_counter);
        if ahead {
            self.last_millis = remote.millis;
            self.last_counter = remote.counter;
        }
        ahead
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const DEVICE: &str = "6f1c1d4e-2b8a-4c1e-9d7f-3a2b1c0d9e8f";

    #[test]
    fn string_form_matches_the_documented_format_and_parses_back() {
        let hlc = Hlc::new(1_783_000_000_123, 4, DEVICE);
        let text = hlc.to_string_repr();
        assert_eq!(text, format!("2026-07-02T13:46:40.123Z-0004-{DEVICE}"));
        assert_eq!(Hlc::parse(&text), Some(hlc));
    }

    #[test]
    fn rejects_malformed_strings() {
        for bad in [
            "",
            "2026-07-06T19:22:10.100Z-0001-",
            "2026-07-06T19:22:10.100Z-1-device",
            "2026-07-06 19:22:10.100Z-0001-device",
            "2026-07-06T19:22:10.100Z-00x1-device",
        ] {
            assert_eq!(Hlc::parse(bad), None, "{bad}");
        }
    }

    #[test]
    fn value_order_equals_string_order() {
        let values = [
            Hlc::new(1_000, 0, "b"),
            Hlc::new(1_000, 1, "a"),
            Hlc::new(1_000, 1, "b"),
            Hlc::new(1_001, 0, "a"),
        ];
        for pair in values.windows(2) {
            assert!(pair[0] < pair[1]);
            assert!(pair[0].to_string_repr() < pair[1].to_string_repr());
        }
    }

    #[test]
    fn tick_is_monotonic_when_the_wall_clock_goes_back() {
        let mut clock = ClockState::default();
        let first = clock.tick(5_000, "d");
        let same_ms = clock.tick(5_000, "d");
        let went_back = clock.tick(4_000, "d");
        let forward = clock.tick(6_000, "d");
        assert!(first < same_ms && same_ms < went_back && went_back < forward);
        assert_eq!((went_back.millis(), went_back.counter()), (5_000, 2));
        assert_eq!((forward.millis(), forward.counter()), (6_000, 0));
    }

    #[test]
    fn observe_moves_only_forward() {
        let mut clock = ClockState {
            last_millis: 5_000,
            last_counter: 3,
        };
        assert!(!clock.observe(&Hlc::new(5_000, 2, "r")));
        assert!(clock.observe(&Hlc::new(5_000, 7, "r")));
        assert_eq!(clock.tick(4_000, "d").counter(), 8);
        assert!(!clock.observe(&Hlc::new(4_999, 99, "r")));
    }
}
