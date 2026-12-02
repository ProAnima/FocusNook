//! Password-derived keys (auth key, KEK) and the random data key.

use super::{
    decode_base64, encode_base64, normalize_email, CryptoError, KEY_LEN, NONCE_LEN,
    WRAPPED_KEY_LEN, WRAPPED_KEY_MAGIC,
};
use aes_gcm::aead::rand_core::RngCore;
use aes_gcm::aead::{Aead, AeadCore, OsRng, Payload};
use aes_gcm::{Aes256Gcm, KeyInit, Nonce};
use argon2::{Algorithm, Argon2, Params, Version};
use hkdf::Hkdf;
use sha2::{Digest, Sha256};

/// Argon2id cost, pinned here instead of taken from the crate's defaults so a crate
/// upgrade cannot silently change every user's keys. OWASP minimum; fine on Android.
const ARGON2_MEMORY_KIB: u32 = 19_456;
const ARGON2_ITERATIONS: u32 = 2;
const ARGON2_LANES: u32 = 1;

const SALT_CONTEXT: &[u8] = b"focusnook/v2/salt";
const AUTH_INFO: &[u8] = b"focusnook/v2/auth";
const KEK_INFO: &[u8] = b"focusnook/v2/kek";

/// The two keys derived from the password. Only [`PasswordKeys::auth_key`] may leave
/// the device.
pub struct PasswordKeys {
    auth_key: [u8; KEY_LEN],
    kek: [u8; KEY_LEN],
}

impl std::fmt::Debug for PasswordKeys {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("PasswordKeys([redacted])")
    }
}

impl PasswordKeys {
    /// Runs Argon2id once (hundreds of milliseconds): call it off the UI thread.
    pub fn derive(email: &str, password: &str) -> Result<Self, CryptoError> {
        let salt = Sha256::new()
            .chain_update(SALT_CONTEXT)
            .chain_update(normalize_email(email).as_bytes())
            .finalize();
        let params = Params::new(
            ARGON2_MEMORY_KIB,
            ARGON2_ITERATIONS,
            ARGON2_LANES,
            Some(KEY_LEN),
        )
        .map_err(|_| CryptoError::KeyDerivation)?;
        let mut root = [0_u8; KEY_LEN];
        Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
            .hash_password_into(password.as_bytes(), &salt, &mut root)
            .map_err(|_| CryptoError::KeyDerivation)?;
        Ok(Self {
            auth_key: expand(&root, AUTH_INFO)?,
            kek: expand(&root, KEK_INFO)?,
        })
    }

    /// Base64 of the auth key: what the server verifies instead of the password.
    pub fn auth_key(&self) -> String {
        encode_base64(&self.auth_key)
    }

    /// `"FNK2" ‖ nonce ‖ AES-256-GCM(KEK, data key)`, base64. Stored by the server.
    pub fn wrap(&self, data_key: &DataKey) -> Result<String, CryptoError> {
        let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
        let sealed = cipher(&self.kek)
            .encrypt(
                &nonce,
                Payload {
                    msg: &data_key.0,
                    aad: WRAPPED_KEY_MAGIC,
                },
            )
            .map_err(|_| CryptoError::Encryption)?;
        let mut out = Vec::with_capacity(WRAPPED_KEY_LEN);
        out.extend_from_slice(WRAPPED_KEY_MAGIC);
        out.extend_from_slice(&nonce);
        out.extend_from_slice(&sealed);
        Ok(encode_base64(&out))
    }

    pub fn unwrap(&self, wrapped: &str) -> Result<DataKey, CryptoError> {
        let bytes = decode_base64(wrapped)?;
        if bytes.len() != WRAPPED_KEY_LEN || !bytes.starts_with(WRAPPED_KEY_MAGIC) {
            return Err(CryptoError::Format);
        }
        let (nonce, sealed) = bytes[WRAPPED_KEY_MAGIC.len()..].split_at(NONCE_LEN);
        let key = cipher(&self.kek)
            .decrypt(
                Nonce::from_slice(nonce),
                Payload {
                    msg: sealed,
                    aad: WRAPPED_KEY_MAGIC,
                },
            )
            .map_err(|_| CryptoError::Decryption)?;
        DataKey::from_slice(&key)
    }
}

/// The account's data key: random, the same on every device of the account.
#[derive(Clone, PartialEq, Eq)]
pub struct DataKey([u8; KEY_LEN]);

impl std::fmt::Debug for DataKey {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str("DataKey([redacted])")
    }
}

impl DataKey {
    pub fn generate() -> Self {
        let mut key = [0_u8; KEY_LEN];
        OsRng.fill_bytes(&mut key);
        Self(key)
    }

    /// Hex form for the client's secure storage (OS keychain / Android Keystore).
    pub fn to_hex(&self) -> String {
        self.0.iter().map(|byte| format!("{byte:02x}")).collect()
    }

    pub fn from_hex(value: &str) -> Result<Self, CryptoError> {
        let value = value.trim();
        if value.len() != KEY_LEN * 2 || !value.is_ascii() {
            return Err(CryptoError::Format);
        }
        let mut key = [0_u8; KEY_LEN];
        for (index, byte) in key.iter_mut().enumerate() {
            let pair = value
                .get(index * 2..index * 2 + 2)
                .ok_or(CryptoError::Format)?;
            *byte = u8::from_str_radix(pair, 16).map_err(|_| CryptoError::Format)?;
        }
        Ok(Self(key))
    }

    fn from_slice(bytes: &[u8]) -> Result<Self, CryptoError> {
        <[u8; KEY_LEN]>::try_from(bytes)
            .map(Self)
            .map_err(|_| CryptoError::Format)
    }

    pub(super) fn subkey(&self, info: &[u8]) -> Result<[u8; KEY_LEN], CryptoError> {
        expand(&self.0, info)
    }
}

fn expand(input_key: &[u8; KEY_LEN], info: &[u8]) -> Result<[u8; KEY_LEN], CryptoError> {
    let mut out = [0_u8; KEY_LEN];
    Hkdf::<Sha256>::new(None, input_key)
        .expand(info, &mut out)
        .map_err(|_| CryptoError::KeyDerivation)?;
    Ok(out)
}

pub(super) fn cipher(key: &[u8; KEY_LEN]) -> Aes256Gcm {
    Aes256Gcm::new(key.into())
}
