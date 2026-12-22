//! The task the hub gives before a form: a moment of the computer's work, so forms are not posted
//! by the thousand. Any project gives one, whether it checks the answer yet or not.

use serde::Deserialize;
use sha2::{Digest, Sha256};

/// The hub's hardest task is 1.6 million numbers; one far past it is not worth the battery.
const MOST_WORK: u64 = 5_000_000;

#[derive(Deserialize)]
struct Task {
    algorithm: String,
    salt: String,
    challenge: String,
    maxnumber: u64,
    signature: String,
}

/// The `X-Human` header for the hub's task, or `None` when it is not one this crate knows.
pub fn answer(task: &[u8]) -> Option<String> {
    let task: Task = serde_json::from_slice(task).ok()?;
    let plain = |text: &str| {
        (1..=200).contains(&text.len())
            && text.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.')
    };
    if task.algorithm != "SHA-256" || !plain(&task.salt) || !plain(&task.signature) {
        return None;
    }
    let wanted = from_hex(&task.challenge)?;
    let salted = Sha256::new_with_prefix(&task.salt);
    (0..=task.maxnumber.min(MOST_WORK))
        .find(|number| {
            let hash = salted.clone().chain_update(number.to_string());
            hash.finalize()[..] == wanted
        })
        .map(|number| format!("{}.{number}.{}", task.salt, task.signature))
}

fn from_hex(text: &str) -> Option<[u8; 32]> {
    if text.len() != 64 || !text.is_ascii() {
        return None;
    }
    let mut bytes = [0; 32];
    for (i, byte) in bytes.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&text[i * 2..i * 2 + 2], 16).ok()?;
    }
    Some(bytes)
}

#[cfg(test)]
mod tests {
    use serde_json::{json, Value};

    use super::*;

    #[test]
    fn it_finds_the_number() {
        let cases: Vec<Value> =
            serde_json::from_str(include_str!("../vectors/human.json")).unwrap();
        assert!(!cases.is_empty());
        for case in cases {
            let found = answer(&serde_json::to_vec(&case["task"]).unwrap());
            assert_eq!(json!(found), case["answer"], "{}", case["why"]);
        }
    }
}
