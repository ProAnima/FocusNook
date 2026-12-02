//! Client-side key hierarchy and content encryption, format v2 (ADR 0012).
//!
//! ```text
//! password ─Argon2id(salt = SHA-256("focusnook/v2/salt" ‖ email))─► root
//! root ─HKDF "focusnook/v2/auth"─► auth key   → sent to the server instead of the password
//! root ─HKDF "focusnook/v2/kek"──► KEK        → never leaves the device
//! data key = 32 random bytes; the server stores only  "FNK2" ‖ nonce ‖ AES-GCM(KEK, data key)
//! data key ─HKDF "focusnook/v2/content"─► content key → operations and attachments
//! ```
//!
//! Invariants:
//! - nothing the server receives (email, auth key, wrapped key, ciphertexts) lets it
//!   derive the KEK or the data key (see `tests/server_blind.rs`);
//! - nonces are 96 random bits from the OS CSPRNG; there is no fallback KDF;
//! - an operation's ciphertext is bound to its entity type, entity id and operation id
//!   (AAD), so the server cannot move a payload to another operation;
//! - key types never print their bytes (`Debug` is redacted).

mod content;
mod keys;

pub use content::{open_blob, open_operation, seal_blob, seal_operation, OperationAad};
pub use keys::{DataKey, PasswordKeys};

/// `kdfVersion` on the wire. Accounts created before ADR 0012 have version 1 on the
/// server and must be re-created.
pub const KDF_VERSION: u8 = 2;

/// Magic of a wrapped data key and of sealed content.
const WRAPPED_KEY_MAGIC: &[u8; 4] = b"FNK2";
const CONTENT_MAGIC: &[u8; 4] = b"FNS2";
const KEY_LEN: usize = 32;
const NONCE_LEN: usize = 12;
const TAG_LEN: usize = 16;
/// Length of a decoded wrapped key: magic, nonce, encrypted key and tag.
const WRAPPED_KEY_LEN: usize = WRAPPED_KEY_MAGIC.len() + NONCE_LEN + KEY_LEN + TAG_LEN;

/// What went wrong, without any detail that could carry key or content bytes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CryptoError {
    /// Argon2 rejected the input (for example an empty salt); no fallback is tried.
    KeyDerivation,
    /// The CSPRNG or the cipher failed while sealing.
    Encryption,
    /// Wrong key, wrong AAD or tampered bytes: the AEAD tag did not verify.
    Decryption,
    /// Not base64/hex, wrong length or unknown magic.
    Format,
}

impl std::fmt::Display for CryptoError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(match self {
            Self::KeyDerivation => "key derivation failed",
            Self::Encryption => "encryption failed",
            Self::Decryption => "decryption failed",
            Self::Format => "malformed key or ciphertext",
        })
    }
}

impl std::error::Error for CryptoError {}

/// Length rule for a new account password, in characters. The server only ever sees
/// the derived auth key, so this rule lives with the client (it used to be checked on
/// the server). Existing passwords are not re-checked at sign-in.
pub const MIN_NEW_PASSWORD_CHARS: usize = 6;
pub const MAX_NEW_PASSWORD_CHARS: usize = 256;

pub fn is_acceptable_new_password(password: &str) -> bool {
    (MIN_NEW_PASSWORD_CHARS..=MAX_NEW_PASSWORD_CHARS).contains(&password.chars().count())
}

/// Email as it salts the key derivation: trimmed and lowercased, as the server stores it.
pub fn normalize_email(email: &str) -> String {
    email.trim().to_lowercase()
}

/// Server-side shape check of an auth key: base64 of exactly 32 bytes.
pub fn is_well_formed_auth_key(value: &str) -> bool {
    decode_base64(value).is_ok_and(|bytes| bytes.len() == KEY_LEN)
}

/// Server-side shape check of a wrapped data key: base64, right length and magic. The
/// server cannot check more without the KEK, which it never has.
pub fn is_well_formed_wrapped_key(value: &str) -> bool {
    decode_base64(value)
        .is_ok_and(|bytes| bytes.len() == WRAPPED_KEY_LEN && bytes.starts_with(WRAPPED_KEY_MAGIC))
}

fn encode_base64(bytes: &[u8]) -> String {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

fn decode_base64(value: &str) -> Result<Vec<u8>, CryptoError> {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD
        .decode(value.trim())
        .map_err(|_| CryptoError::Format)
}

#[cfg(test)]
mod tests;
