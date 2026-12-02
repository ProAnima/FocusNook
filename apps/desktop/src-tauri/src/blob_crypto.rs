// Шифрование синхронизируемого содержимого — формат v2 из planner-sync (ADR 0012, X1).
// Ключ данных аккаунта случайный; на устройстве он лежит в защищённом хранилище учётных
// данных синхронизации в hex (credentials.rs), на сервере — только обёрнутым ключом из
// пароля. Здесь — тонкий адаптер: hex → DataKey и типизированная ошибка → строка без
// подробностей (в ней нет ни ключа, ни содержимого).
use planner_sync::crypto::{self, CryptoError, DataKey};
use sha2::{Digest, Sha256};

/// Why synced content could not be sealed or opened. Carries no key or content bytes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ContentError {
    MalformedKey,
    Crypto(CryptoError),
    NotJson,
}

impl std::fmt::Display for ContentError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::MalformedKey => formatter.write_str("sync data key is malformed"),
            Self::Crypto(err) => write!(formatter, "sync content: {err}"),
            Self::NotJson => formatter.write_str("sync operation payload is not json"),
        }
    }
}

impl std::error::Error for ContentError {}

impl From<CryptoError> for ContentError {
    fn from(err: CryptoError) -> Self {
        Self::Crypto(err)
    }
}

// Sync modules still report errors as strings (agent-roadmap C1); the conversion lives
// here once instead of a map_err at every call site.
impl From<ContentError> for String {
    fn from(err: ContentError) -> Self {
        err.to_string()
    }
}

pub(crate) fn data_key(data_key_hex: &str) -> Result<DataKey, ContentError> {
    DataKey::from_hex(data_key_hex).or(Err(ContentError::MalformedKey))
}

pub(crate) fn encrypt(data_key_hex: &str, plaintext: &[u8]) -> Result<Vec<u8>, ContentError> {
    Ok(crypto::seal_blob(&data_key(data_key_hex)?, plaintext)?)
}

pub(crate) fn decrypt(data_key_hex: &str, data: &[u8]) -> Result<Vec<u8>, ContentError> {
    Ok(crypto::open_blob(&data_key(data_key_hex)?, data)?)
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[cfg(test)]
pub(crate) const TEST_DATA_KEY: &str =
    "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::*;

    const OTHER_KEY: &str = "ff0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";

    #[test]
    fn sync_blob_roundtrips_and_is_not_plaintext() {
        let encrypted = encrypt(TEST_DATA_KEY, b"voice bytes").unwrap();
        assert!(encrypted.starts_with(b"FNS2"));
        assert!(!encrypted.windows(11).any(|window| window == b"voice bytes"));
        assert_eq!(decrypt(TEST_DATA_KEY, &encrypted).unwrap(), b"voice bytes");
    }

    #[test]
    fn wrong_key_cannot_decrypt_sync_blob() {
        let encrypted = encrypt(TEST_DATA_KEY, b"voice bytes").unwrap();
        assert!(decrypt(OTHER_KEY, &encrypted).is_err());
    }

    #[test]
    fn a_malformed_key_is_an_error_not_a_derived_key() {
        assert!(encrypt("not-a-hex-key", b"voice bytes").is_err());
    }
}
