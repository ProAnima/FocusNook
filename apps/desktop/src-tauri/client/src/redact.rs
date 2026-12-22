//! What is cut out of a log or a crash report.

const USER_FOLDERS: [&str; 3] = ["\\users\\", "/users/", "/home/"];
/// `name=value` with one of these names loses its value, however short.
const SECRET_NAMES: [&str; 11] = [
    "token",
    "access_token",
    "refresh_token",
    "api_key",
    "apikey",
    "key",
    "secret",
    "password",
    "passwd",
    "passkey",
    "authorization",
];

/// Cuts out what could name the person or open something of theirs: the names of user folders,
/// mail addresses, links past their host, magnet links, passwords and tokens given by name, and
/// long runs that look like keys. Places in the code stay readable. Doing it twice changes
/// nothing.
#[must_use]
pub fn redact(text: &str) -> String {
    text.split_inclusive('\n').map(line).collect()
}

fn line(line: &str) -> String {
    let line = user_folders(line);
    let mut out = String::with_capacity(line.len());
    let mut from = 0;
    for (at, c) in line.char_indices() {
        if c.is_whitespace() || matches!(c, '"' | '\'' | '(' | ')' | '<' | '>' | ',') {
            out.push_str(&word(&line[from..at]));
            out.push(c);
            from = at + c.len_utf8();
        }
    }
    out.push_str(&word(&line[from..]));
    out
}

/// `C:\Users\<name>\…`, `/home/<name>/…`, `/Users/<name>/…`, in any case.
fn user_folders(line: &str) -> String {
    // ASCII only, so every byte stays where it was.
    let lower = line.to_ascii_lowercase();
    let mut out = String::with_capacity(line.len());
    let mut at = 0;
    while let Some((start, folder)) = USER_FOLDERS
        .iter()
        .filter_map(|folder| lower[at..].find(folder).map(|i| (at + i, folder)))
        .min_by_key(|(start, _)| *start)
    {
        let name = start + folder.len();
        out.push_str(&line[at..name]);
        // A name may hold spaces: it ends at the next separator, unless that is far off or
        // belongs to another path; then at the next space.
        let rest = &line[name..];
        let space = rest.find([' ', '\r', '\n', ')']).unwrap_or(rest.len());
        let end = match rest.find(['\\', '/', '\r', '\n', '"', '\'']) {
            Some(end) if end <= 64 && !rest[..end].contains(':') => end,
            _ => space,
        };
        if end > 0 {
            out.push_str("<user>");
        }
        at = name + end;
    }
    out.push_str(&line[at..]);
    out
}

fn word(word: &str) -> String {
    let lower = word.to_ascii_lowercase();
    if lower.starts_with("magnet:") {
        return "magnet:…".into();
    }
    if let Some((scheme, rest)) = word.split_once("://") {
        let host = rest.split(['/', '?', '#', '\\']).next().unwrap_or_default();
        let host = host.rsplit('@').next().unwrap_or_default();
        return format!("{scheme}://{host}/…");
    }
    if let Some((name, value)) = word.split_once('=') {
        let named = lower[..name.len()].trim_start_matches(|c: char| !c.is_ascii_alphanumeric());
        if !value.is_empty() && SECRET_NAMES.contains(&named) {
            return format!("{name}=…");
        }
    }
    if word.contains('@') && word.contains('.') && !word.starts_with('@') {
        return "…@…".into();
    }
    let run = word.trim_matches(|c: char| !c.is_ascii_alphanumeric());
    if run.len() >= 24
        && run
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_=+/".contains(&b))
        && run.bytes().any(|b| b.is_ascii_digit())
        && run.bytes().any(|b| b.is_ascii_alphabetic())
    {
        return word.replace(run, "…");
    }
    word.to_owned()
}

#[cfg(test)]
mod tests {
    use serde_json::Value;

    use super::*;

    #[test]
    fn nothing_personal_survives_and_code_stays_readable() {
        let cases: Vec<Value> =
            serde_json::from_str(include_str!("../vectors/redact.json")).unwrap();
        assert!(!cases.is_empty());
        for case in cases {
            let given = case["text"].as_str().unwrap();
            let clean = redact(given);
            assert_eq!(clean, case["clean"].as_str().unwrap(), "{given}");
            assert_eq!(redact(&clean), clean, "twice: {given}");
        }
    }
}
