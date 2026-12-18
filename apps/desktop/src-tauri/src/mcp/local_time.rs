//! Local wall-clock time for MCP tools. The model names local time; the planner turns it
//! into UTC with the OS time-zone rules (including daylight saving at that date), so the
//! model never does time-zone arithmetic (docs/assistant-agent.md, «Время и даты»).

use planner_sync::time::days_from_civil;

const MILLIS_PER_MINUTE: i64 = 60_000;
const MILLIS_PER_DAY: i64 = 86_400_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct LocalDateTime {
    pub(crate) year: i64,
    pub(crate) month: i64,
    pub(crate) day: i64,
    pub(crate) hour: i64,
    pub(crate) minute: i64,
}

pub(crate) trait LocalTime: Send + Sync {
    /// UTC milliseconds for a local wall-clock time, or `None` if the OS rejects it.
    fn to_utc_millis(&self, local: LocalDateTime) -> Option<i64>;
    /// Current local wall-clock time and its offset from UTC in minutes.
    fn now(&self) -> (LocalDateTime, i64);
}

/// The person's local "today", said once in tool descriptions that take dates.
pub(crate) fn today_sentence(time: &dyn LocalTime) -> String {
    let (now, offset) = time.now();
    let days = days_from_civil(now.year, now.month, now.day);
    const WEEKDAYS: [&str; 7] = [
        "Sunday",
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
    ];
    let weekday = WEEKDAYS[(days + 4).rem_euclid(7) as usize];
    let sign = if offset < 0 { '-' } else { '+' };
    let abs = offset.abs();
    format!(
        "Now on the person's device: {:04}-{:02}-{:02} ({weekday}) {:02}:{:02}, UTC{sign}{:02}:{:02}.",
        now.year,
        now.month,
        now.day,
        now.hour,
        now.minute,
        abs / 60,
        abs % 60
    )
}

pub(crate) fn civil_millis(local: LocalDateTime) -> i64 {
    days_from_civil(local.year, local.month, local.day) * MILLIS_PER_DAY
        + (local.hour * 60 + local.minute) * MILLIS_PER_MINUTE
}

/// A fixed offset for tests.
#[cfg(test)]
pub(crate) struct FixedOffset {
    pub(crate) offset_minutes: i64,
    pub(crate) utc_now_millis: i64,
}

#[cfg(test)]
impl LocalTime for FixedOffset {
    fn to_utc_millis(&self, local: LocalDateTime) -> Option<i64> {
        Some(civil_millis(local) - self.offset_minutes * MILLIS_PER_MINUTE)
    }

    fn now(&self) -> (LocalDateTime, i64) {
        let local = self.utc_now_millis + self.offset_minutes * MILLIS_PER_MINUTE;
        let days = local.div_euclid(MILLIS_PER_DAY);
        let minutes = local.rem_euclid(MILLIS_PER_DAY) / MILLIS_PER_MINUTE;
        let (year, month, day) = planner_sync::time::civil_from_days(days);
        let at = LocalDateTime {
            year,
            month,
            day,
            hour: minutes / 60,
            minute: minutes % 60,
        };
        (at, self.offset_minutes)
    }
}

#[cfg(windows)]
pub(crate) use windows_clock::WindowsClock as SystemClock;

#[cfg(windows)]
mod windows_clock {
    use super::{civil_millis, LocalDateTime, LocalTime, MILLIS_PER_MINUTE};
    use windows_sys::Win32::Foundation::SYSTEMTIME;
    use windows_sys::Win32::System::SystemInformation::{GetLocalTime, GetSystemTime};
    use windows_sys::Win32::System::Time::TzSpecificLocalTimeToSystemTime;

    pub(crate) struct WindowsClock;

    fn to_parts(st: &SYSTEMTIME) -> LocalDateTime {
        LocalDateTime {
            year: i64::from(st.wYear),
            month: i64::from(st.wMonth),
            day: i64::from(st.wDay),
            hour: i64::from(st.wHour),
            minute: i64::from(st.wMinute),
        }
    }

    fn to_systemtime(local: LocalDateTime) -> Option<SYSTEMTIME> {
        Some(SYSTEMTIME {
            wYear: u16::try_from(local.year).ok()?,
            wMonth: u16::try_from(local.month).ok()?,
            wDayOfWeek: 0,
            wDay: u16::try_from(local.day).ok()?,
            wHour: u16::try_from(local.hour).ok()?,
            wMinute: u16::try_from(local.minute).ok()?,
            wSecond: 0,
            wMilliseconds: 0,
        })
    }

    fn empty() -> SYSTEMTIME {
        SYSTEMTIME {
            wYear: 0,
            wMonth: 0,
            wDayOfWeek: 0,
            wDay: 0,
            wHour: 0,
            wMinute: 0,
            wSecond: 0,
            wMilliseconds: 0,
        }
    }

    impl LocalTime for WindowsClock {
        fn to_utc_millis(&self, local: LocalDateTime) -> Option<i64> {
            let input = to_systemtime(local)?;
            let mut utc = empty();
            // SAFETY: both pointers refer to live, properly aligned SYSTEMTIME values for
            // the duration of the call; a null time-zone pointer means "the current zone".
            let ok = unsafe { TzSpecificLocalTimeToSystemTime(std::ptr::null(), &input, &mut utc) };
            (ok != 0).then(|| civil_millis(to_parts(&utc)))
        }

        fn now(&self) -> (LocalDateTime, i64) {
            let mut local = empty();
            let mut utc = empty();
            // SAFETY: the functions only write into the SYSTEMTIME values passed in.
            unsafe {
                GetLocalTime(&mut local);
                GetSystemTime(&mut utc);
            }
            let local_parts = to_parts(&local);
            let diff = civil_millis(local_parts) - civil_millis(to_parts(&utc));
            // Round to whole minutes: the two calls are not taken at the same instant.
            let offset = (diff as f64 / MILLIS_PER_MINUTE as f64).round() as i64;
            (local_parts, offset)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fixed_offset_converts_both_ways() {
        let clock = FixedOffset {
            offset_minutes: 180,
            // 2026-12-15T21:30:00Z
            utc_now_millis: days_from_civil(2026, 12, 15) * MILLIS_PER_DAY
                + (21 * 60 + 30) * MILLIS_PER_MINUTE,
        };
        let (now, offset) = clock.now();
        assert_eq!(
            (now.year, now.month, now.day, now.hour, now.minute),
            (2026, 12, 16, 0, 30)
        );
        assert_eq!(offset, 180);
        assert_eq!(
            today_sentence(&clock),
            "Now on the person's device: 2026-12-16 (Wednesday) 00:30, UTC+03:00."
        );
        let local = LocalDateTime {
            year: 2026,
            month: 12,
            day: 16,
            hour: 9,
            minute: 0,
        };
        let utc = clock.to_utc_millis(local);
        assert_eq!(
            utc.map(planner_sync::time::format_utc_millis).as_deref(),
            Some("2026-12-16T06:00:00.000Z")
        );
    }

    #[cfg(windows)]
    #[test]
    fn windows_clock_round_trips_the_current_minute() {
        let clock = SystemClock;
        let (now, offset) = clock.now();
        let utc = clock.to_utc_millis(now);
        assert_eq!(utc, Some(civil_millis(now) - offset * MILLIS_PER_MINUTE));
    }
}
