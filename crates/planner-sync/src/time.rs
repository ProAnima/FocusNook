//! UTC timestamps as `YYYY-MM-DDTHH:MM:SS.mmmZ` ↔ milliseconds since the Unix epoch.
//! Hand-rolled (Hinnant's civil-date algorithms) instead of a date crate: the HLC and
//! reminders only need this one fixed format.

const MILLIS_PER_DAY: i64 = 86_400_000;

/// Days since 1970-01-01 for a proleptic Gregorian date.
pub fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = if m > 2 { m - 3 } else { m + 9 };
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Inverse of [`days_from_civil`]: `(year, month, day)`.
pub fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { y + 1 } else { y }, m, d)
}

/// Parses `YYYY-MM-DDTHH:MM:SS[.mmm]Z`. Field ranges are not validated, as before the
/// move into this crate: callers only parse timestamps they or another client produced.
pub fn parse_utc_millis(value: &str) -> Option<i64> {
    let bytes = value.as_bytes();
    if bytes.len() < 20 || *bytes.last()? != b'Z' {
        return None;
    }
    let year: i64 = value.get(0..4)?.parse().ok()?;
    let month: i64 = value.get(5..7)?.parse().ok()?;
    let day: i64 = value.get(8..10)?.parse().ok()?;
    let hour: i64 = value.get(11..13)?.parse().ok()?;
    let minute: i64 = value.get(14..16)?.parse().ok()?;
    let second: i64 = value.get(17..19)?.parse().ok()?;
    let millis: i64 = if bytes.len() >= 24 && bytes[19] == b'.' {
        value.get(20..23)?.parse().ok()?
    } else {
        0
    };
    let seconds_of_day = hour * 3600 + minute * 60 + second;
    Some(days_from_civil(year, month, day) * MILLIS_PER_DAY + seconds_of_day * 1000 + millis)
}

/// Formats as `YYYY-MM-DDTHH:MM:SS.mmmZ` (always milliseconds, always `Z`).
pub fn format_utc_millis(millis: i64) -> String {
    let days = millis.div_euclid(MILLIS_PER_DAY);
    let ms_of_day = millis.rem_euclid(MILLIS_PER_DAY);
    let (y, m, d) = civil_from_days(days);
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}.{:03}Z",
        ms_of_day / 3_600_000,
        (ms_of_day % 3_600_000) / 60_000,
        (ms_of_day % 60_000) / 1000,
        ms_of_day % 1000
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn epoch_and_y2k_references() {
        assert_eq!(parse_utc_millis("1970-01-01T00:00:00.000Z"), Some(0));
        assert_eq!(parse_utc_millis("1970-01-01T00:00:00.001Z"), Some(1));
        assert_eq!(
            parse_utc_millis("2000-01-01T00:00:00Z"),
            Some(946_684_800_000)
        );
    }

    #[test]
    fn format_is_the_inverse_of_parse() {
        for millis in [0, 1, 946_684_800_000, 1_783_000_000_123, -86_400_001] {
            assert_eq!(parse_utc_millis(&format_utc_millis(millis)), Some(millis));
        }
        assert_eq!(
            format_utc_millis(1_783_000_000_123),
            "2026-07-02T13:46:40.123Z"
        );
    }

    #[test]
    fn rejects_values_without_the_fixed_shape() {
        assert_eq!(parse_utc_millis("2026-07-06 19:22:10"), None);
        assert_eq!(parse_utc_millis("2026-07-06T19:22:10.000"), None);
        assert_eq!(parse_utc_millis("YYYY-07-06T19:22:10.000Z"), None);
    }

    #[test]
    fn civil_round_trip_across_eras() {
        for days in [-800_000, -1, 0, 59, 10_957, 20_000, 2_000_000] {
            let (y, m, d) = civil_from_days(days);
            assert_eq!(days_from_civil(y, m, d), days);
        }
    }
}
