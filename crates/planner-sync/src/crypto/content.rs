//! Sealing operation payloads and attachments with the content key:
//! `"FNS2" ‖ nonce (96 random bits) ‖ AES-256-GCM`.

use super::keys::{cipher, DataKey};
use super::{decode_base64, encode_base64, CryptoError, CONTENT_MAGIC, NONCE_LEN, TAG_LEN};
use aes_gcm::aead::{Aead, AeadCore, OsRng, Payload};
use aes_gcm::{Aes256Gcm, Nonce};

const CONTENT_INFO: &[u8] = b"focusnook/v2/content";

/// What an operation's ciphertext is bound to. Decrypting with any other value fails.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OperationAad<'a> {
    pub entity_type: &'a str,
    pub entity_id: &'a str,
    pub operation_id: &'a str,
}

impl OperationAad<'_> {
    /// Magic, then each part length-prefixed so `("ab", "c")` and `("a", "bc")` differ.
    fn encode(&self) -> Vec<u8> {
        let mut out = CONTENT_MAGIC.to_vec();
        for part in [self.entity_type, self.entity_id, self.operation_id] {
            out.extend_from_slice(&(part.len() as u64).to_be_bytes());
            out.extend_from_slice(part.as_bytes());
        }
        out
    }
}

/// Seals an operation payload; base64, as it travels in `payloadCiphertext`.
pub fn seal_operation(
    key: &DataKey,
    aad: OperationAad<'_>,
    plaintext: &[u8],
) -> Result<String, CryptoError> {
    seal(key, &aad.encode(), plaintext).map(|bytes| encode_base64(&bytes))
}

pub fn open_operation(
    key: &DataKey,
    aad: OperationAad<'_>,
    payload: &str,
) -> Result<Vec<u8>, CryptoError> {
    open(key, &aad.encode(), &decode_base64(payload)?)
}

/// Seals an attachment (binary, as `POST /v1/blobs` carries it after base64).
pub fn seal_blob(key: &DataKey, plaintext: &[u8]) -> Result<Vec<u8>, CryptoError> {
    seal(key, CONTENT_MAGIC, plaintext)
}

pub fn open_blob(key: &DataKey, data: &[u8]) -> Result<Vec<u8>, CryptoError> {
    open(key, CONTENT_MAGIC, data)
}

fn seal(key: &DataKey, aad: &[u8], plaintext: &[u8]) -> Result<Vec<u8>, CryptoError> {
    let content_key = key.subkey(CONTENT_INFO)?;
    let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
    let sealed = cipher(&content_key)
        .encrypt(
            &nonce,
            Payload {
                msg: plaintext,
                aad,
            },
        )
        .map_err(|_| CryptoError::Encryption)?;
    let mut out = Vec::with_capacity(CONTENT_MAGIC.len() + NONCE_LEN + sealed.len());
    out.extend_from_slice(CONTENT_MAGIC);
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&sealed);
    Ok(out)
}

fn open(key: &DataKey, aad: &[u8], data: &[u8]) -> Result<Vec<u8>, CryptoError> {
    let rest = data
        .strip_prefix(CONTENT_MAGIC)
        .ok_or(CryptoError::Format)?;
    if rest.len() < NONCE_LEN + TAG_LEN {
        return Err(CryptoError::Format);
    }
    let (nonce, sealed) = rest.split_at(NONCE_LEN);
    let content_key = key.subkey(CONTENT_INFO)?;
    cipher(&content_key)
        .decrypt(Nonce::from_slice(nonce), Payload { msg: sealed, aad })
        .map_err(|_| CryptoError::Decryption)
}
