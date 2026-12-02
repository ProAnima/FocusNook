//! X1 acceptance at the level of the protocol model: the sync server, knowing everything
//! a client sends it, cannot decrypt the payload. The client side is replayed with the
//! real functions; the "server" then tries every derivation it could compute from what
//! it holds. Only the password opens the data.
#![allow(clippy::unwrap_used)]

use planner_sync::crypto::{open_operation, seal_operation, DataKey, OperationAad, PasswordKeys};

const EMAIL: &str = "owner@example.test";
const PASSWORD: &str = "correct horse battery";
const NOTE: &[u8] = br#"{"title":"Card 2200 1234"}"#;

struct ServerView {
    email: String,
    auth_key: String,
    wrapped_data_key: String,
    payload: String,
}

fn aad() -> OperationAad<'static> {
    OperationAad {
        entity_type: "note",
        entity_id: "note-1",
        operation_id: "op-1",
    }
}

/// Register, then upload one operation — exactly what reaches the server.
fn client_registers_and_uploads() -> ServerView {
    let keys = PasswordKeys::derive(EMAIL, PASSWORD).unwrap();
    let data_key = DataKey::generate();
    ServerView {
        email: EMAIL.to_string(),
        auth_key: keys.auth_key(),
        wrapped_data_key: keys.wrap(&data_key).unwrap(),
        payload: seal_operation(&data_key, aad(), NOTE).unwrap(),
    }
}

fn opens_with(view: &ServerView, keys: &PasswordKeys) -> bool {
    keys.unwrap(&view.wrapped_data_key)
        .and_then(|data_key| open_operation(&data_key, aad(), &view.payload))
        .is_ok()
}

#[test]
fn the_server_cannot_decrypt_with_what_it_receives() {
    let view = client_registers_and_uploads();
    assert!(!view.payload.contains("2200"));

    // The auth key treated as a password (the server could run the client's KDF on it).
    let from_auth_key = PasswordKeys::derive(&view.email, &view.auth_key).unwrap();
    assert!(!opens_with(&view, &from_auth_key));

    // The auth key treated as a data key, in hex as clients store data keys.
    let auth_bytes = base64_decode(&view.auth_key);
    let as_data_key = DataKey::from_hex(&hex(&auth_bytes)).unwrap();
    assert!(open_operation(&as_data_key, aad(), &view.payload).is_err());

    // The email alone, with an empty or email-shaped password.
    for guess in ["", EMAIL] {
        let keys = PasswordKeys::derive(&view.email, guess).unwrap();
        assert!(!opens_with(&view, &keys));
    }

    // The client, with the password, can.
    let owner = PasswordKeys::derive(EMAIL, PASSWORD).unwrap();
    let data_key = owner.unwrap(&view.wrapped_data_key).unwrap();
    assert_eq!(
        open_operation(&data_key, aad(), &view.payload).unwrap(),
        NOTE
    );
}

#[test]
fn a_second_device_gets_the_same_data_key_from_the_password_alone() {
    let view = client_registers_and_uploads();
    let second_device = PasswordKeys::derive(" Owner@Example.TEST", PASSWORD).unwrap();
    assert_eq!(second_device.auth_key(), view.auth_key);
    assert!(opens_with(&view, &second_device));
}

fn base64_decode(value: &str) -> Vec<u8> {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD
        .decode(value)
        .unwrap()
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}
