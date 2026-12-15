//! Tool inputs, checked the way the contract `contracts/assistant/planner-tools` says.
//! Messages go back to the agent so it can correct the call; they are never logged.

use super::local_time::LocalDateTime;
use planner_sync::time::{civil_from_days, days_from_civil};
use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::Value;

pub(crate) const MAX_LIST_DAYS: i64 = 366;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct PlanItemsList {
    pub(crate) from: String,
    pub(crate) to: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct PlanItemsCreate {
    pub(crate) title: String,
    pub(crate) plan_date: String,
    #[serde(default)]
    pub(crate) is_long_running: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct NotesSearch {
    pub(crate) query: String,
    pub(crate) limit: Option<i64>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct NotesCreate {
    pub(crate) title: Option<String>,
    pub(crate) body: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct RemindersList {
    pub(crate) from: String,
    pub(crate) to: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct RemindersCreate {
    pub(crate) title: String,
    pub(crate) trigger_at_local: String,
}

pub(crate) fn parse<T: DeserializeOwned>(arguments: Value) -> Result<T, String> {
    serde_json::from_value(arguments).map_err(|e| format!("Invalid arguments: {e}."))
}

/// Trimmed text with a length in characters between `min` and `max`.
pub(crate) fn text(field: &str, value: &str, min: usize, max: usize) -> Result<String, String> {
    let trimmed = value.trim();
    let count = trimmed.chars().count();
    if count < min || count > max {
        return Err(format!("{field} must be {min} to {max} characters long."));
    }
    Ok(trimmed.to_string())
}

/// A real calendar date written as YYYY-MM-DD; returns days since 1970-01-01.
pub(crate) fn local_date(field: &str, value: &str) -> Result<i64, String> {
    let error = || format!("{field} must be a local date written as YYYY-MM-DD.");
    let bytes = value.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return Err(error());
    }
    let number = |range: std::ops::Range<usize>| -> Result<i64, String> {
        let part = value.get(range).ok_or_else(error)?;
        if !part.bytes().all(|b| b.is_ascii_digit()) {
            return Err(error());
        }
        part.parse().map_err(|_| error())
    };
    let (year, month, day) = (number(0..4)?, number(5..7)?, number(8..10)?);
    let days = days_from_civil(year, month, day);
    if civil_from_days(days) != (year, month, day) || year < 2000 {
        return Err(error());
    }
    Ok(days)
}

/// YYYY-MM-DDTHH:MM, the person's wall-clock time without an offset.
pub(crate) fn local_date_time(field: &str, value: &str) -> Result<LocalDateTime, String> {
    let error = || {
        format!(
            "{field} must be local wall-clock time written as YYYY-MM-DDTHH:MM, without an offset."
        )
    };
    if value.len() != 16 || value.as_bytes()[10] != b'T' || value.as_bytes()[13] != b':' {
        return Err(error());
    }
    let days = local_date(field, value.get(0..10).ok_or_else(error)?).map_err(|_| error())?;
    let part = |range: std::ops::Range<usize>| -> Result<i64, String> {
        let digits = value.get(range).ok_or_else(error)?;
        if !digits.bytes().all(|b| b.is_ascii_digit()) {
            return Err(error());
        }
        digits.parse().map_err(|_| error())
    };
    let (hour, minute) = (part(11..13)?, part(14..16)?);
    if hour > 23 || minute > 59 {
        return Err(error());
    }
    let (year, month, day) = civil_from_days(days);
    Ok(LocalDateTime {
        year,
        month,
        day,
        hour,
        minute,
    })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;
    use serde_json::json;

    #[test]
    fn dates_must_be_real_and_well_formed() {
        assert!(local_date("planDate", "2026-12-16").is_ok());
        assert!(local_date("planDate", "2028-02-29").is_ok());
        for bad in [
            "2026-02-30",
            "2026-13-01",
            "16.12.2026",
            "2026-12-16T00:00",
            "tomorrow",
            "+026-12-16",
        ] {
            assert!(local_date("planDate", bad).is_err(), "{bad}");
        }
        let err = local_date("planDate", "2026-02-30").unwrap_err();
        assert_eq!(err, "planDate must be a local date written as YYYY-MM-DD.");
    }

    #[test]
    fn local_date_time_has_no_offset() {
        let parsed = local_date_time("triggerAtLocal", "2026-12-16T09:05").unwrap();
        assert_eq!((parsed.day, parsed.hour, parsed.minute), (16, 9, 5));
        for bad in [
            "2026-12-16T09:00Z",
            "2026-12-16T09:00+03:00",
            "2026-12-16 09:00",
            "2026-12-16T24:00",
            "2026-12-16T9:00",
        ] {
            assert!(local_date_time("triggerAtLocal", bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn unknown_fields_and_bad_lengths_are_refused() {
        assert!(
            parse::<PlanItemsCreate>(json!({"title": "t", "planDate": "2026-12-16", "x": 1}))
                .is_err()
        );
        assert!(parse::<PlanItemsCreate>(json!({"title": "t", "planDate": "2026-12-16"})).is_ok());
        assert!(text("title", "   ", 1, 500).is_err());
        assert_eq!(
            text("title", "  Проверить  ", 1, 500).as_deref(),
            Ok("Проверить")
        );
        assert!(text("title", &"я".repeat(501), 1, 500).is_err());
    }
}
