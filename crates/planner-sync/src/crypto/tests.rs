#![allow(clippy::unwrap_used)]

use super::*;

const EMAIL: &str = "Owner@Example.test ";
const PASSWORD: &str = "correct horse battery";

fn aad() -> OperationAad<'static> {
    OperationAad {
        entity_type: "note",
        entity_id: "note-1",
        operation_id: "op-1",
    }
}

#[test]
fn derivation_is_deterministic_and_ignores_email_case_and_spaces() {
    let a = PasswordKeys::derive(EMAIL, PASSWORD).unwrap();
    let b = PasswordKeys::derive("owner@example.test", PASSWORD).unwrap();
    assert_eq!(a.auth_key(), b.auth_key());
    let other = PasswordKeys::derive("owner@example.test", "another password").unwrap();
    assert_ne!(a.auth_key(), other.auth_key());
}

#[test]
fn argon2_parameters_are_pinned() {
    // Known answer: changes only if the salt, the Argon2 parameters or the HKDF labels
    // change, which would lock every account out of its data.
    let keys = PasswordKeys::derive("owner@example.test", PASSWORD).unwrap();
    assert_eq!(keys.auth_key(), PINNED_AUTH_KEY);
}

const PINNED_AUTH_KEY: &str = "JZm56jdbW5Vb3Ld8Awx3hkcB69WSFG5LI+pr1R+jCPE=";

#[test]
fn wrap_round_trips_and_needs_the_same_password() {
    let keys = PasswordKeys::derive(EMAIL, PASSWORD).unwrap();
    let data_key = DataKey::generate();
    let wrapped = keys.wrap(&data_key).unwrap();
    assert!(is_well_formed_wrapped_key(&wrapped));
    assert_eq!(keys.unwrap(&wrapped).unwrap(), data_key);
    let wrong = PasswordKeys::derive(EMAIL, "wrong password").unwrap();
    assert_eq!(wrong.unwrap(&wrapped), Err(CryptoError::Decryption));
    assert_ne!(
        keys.wrap(&data_key).unwrap(),
        wrapped,
        "fresh nonce per wrap"
    );
}

#[test]
fn operations_are_bound_to_their_entity_and_id() {
    let key = DataKey::generate();
    let sealed = seal_operation(&key, aad(), b"{\"title\":\"x\"}").unwrap();
    assert_eq!(
        open_operation(&key, aad(), &sealed).unwrap(),
        b"{\"title\":\"x\"}"
    );
    for moved in [
        OperationAad {
            operation_id: "op-2",
            ..aad()
        },
        OperationAad {
            entity_id: "note-2",
            ..aad()
        },
        OperationAad {
            entity_type: "plan_item",
            ..aad()
        },
    ] {
        assert_eq!(
            open_operation(&key, moved, &sealed),
            Err(CryptoError::Decryption)
        );
    }
}

#[test]
fn aad_parts_are_length_prefixed() {
    let key = DataKey::generate();
    let a = OperationAad {
        entity_type: "ab",
        entity_id: "c",
        operation_id: "o",
    };
    let b = OperationAad {
        entity_type: "a",
        entity_id: "bc",
        operation_id: "o",
    };
    let sealed = seal_operation(&key, a, b"x").unwrap();
    assert_eq!(
        open_operation(&key, b, &sealed),
        Err(CryptoError::Decryption)
    );
}

#[test]
fn content_rejects_wrong_keys_tampering_and_old_formats() {
    let key = DataKey::generate();
    let mut sealed = seal_blob(&key, b"voice bytes").unwrap();
    assert_eq!(open_blob(&key, &sealed).unwrap(), b"voice bytes");
    assert_eq!(
        open_blob(&DataKey::generate(), &sealed),
        Err(CryptoError::Decryption)
    );
    let last = sealed.len() - 1;
    sealed[last] ^= 1;
    assert_eq!(open_blob(&key, &sealed), Err(CryptoError::Decryption));
    let mut v1 = b"FNSB".to_vec();
    v1.extend_from_slice(&[0_u8; 40]);
    assert_eq!(open_blob(&key, &v1), Err(CryptoError::Format));
    assert_eq!(
        open_operation(&key, aad(), "{\"plain\":\"json\"}"),
        Err(CryptoError::Format)
    );
}

#[test]
fn nonces_are_fresh() {
    let key = DataKey::generate();
    let a = seal_blob(&key, b"same").unwrap();
    let b = seal_blob(&key, b"same").unwrap();
    assert_ne!(a[4..16], b[4..16]);
}

#[test]
fn data_key_hex_round_trips_and_debug_is_redacted() {
    let key = DataKey::generate();
    assert_eq!(DataKey::from_hex(&key.to_hex()).unwrap(), key);
    assert_eq!(DataKey::from_hex("abc"), Err(CryptoError::Format));
    assert_eq!(
        DataKey::from_hex(&"zz".repeat(32)),
        Err(CryptoError::Format)
    );
    let printed = format!(
        "{key:?} {:?}",
        PasswordKeys::derive(EMAIL, PASSWORD).unwrap()
    );
    assert!(!printed.contains(&key.to_hex()));
    assert!(printed.contains("redacted"));
}

#[test]
fn new_passwords_need_more_than_six_characters() {
    assert!(!is_acceptable_new_password("abcdef"));
    assert!(is_acceptable_new_password("abcdefg"));
    assert!(is_acceptable_new_password("парольчик"));
    assert!(!is_acceptable_new_password(&"x".repeat(257)));
}

#[test]
fn server_shape_checks() {
    let keys = PasswordKeys::derive(EMAIL, PASSWORD).unwrap();
    assert!(is_well_formed_auth_key(&keys.auth_key()));
    assert!(!is_well_formed_auth_key(PASSWORD));
    assert!(!is_well_formed_wrapped_key(&keys.auth_key()));
}
