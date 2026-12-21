// Единственное место, где открываются записи OS keyring: ключи vault
// (db/vault_key.rs), учётные данные VDS (server_sync/credentials.rs) и
// refresh-токены облачных провайдеров (sync_tokens.rs).
//
// В юнит-тестах (`cfg(test)`) записи живут в хранилище в памяти процесса, а не
// в OS keyring: раньше каждый `cargo test` оставлял в настоящем Windows
// Credential Manager разработчика записи `*-test-<uuid>` рядом с реальными
// ключами FocusNook. Хранилище общее для всех записей с той же парой
// (service, user), поэтому round-trip и «тот же ключ при повторном open()»
// ведут себя как с настоящим backend. Сам backend проверяет один smoke-тест
// ниже, который убирает свою запись на любом пути выхода.

#[cfg(not(test))]
pub(crate) fn entry(service: &str, user: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(service, user).map_err(|e| e.to_string())
}

#[cfg(test)]
pub(crate) fn entry(service: &str, user: &str) -> Result<keyring::Entry, String> {
    Ok(memory::entry(service, user))
}

#[cfg(test)]
mod memory {
    use keyring::credential::CredentialApi;
    use std::collections::HashMap;
    use std::sync::{Mutex, OnceLock, PoisonError};

    type Secrets = HashMap<(String, String), Vec<u8>>;

    fn with_secrets<T>(f: impl FnOnce(&mut Secrets) -> T) -> T {
        static SECRETS: OnceLock<Mutex<Secrets>> = OnceLock::new();
        let mut secrets = SECRETS
            .get_or_init(Mutex::default)
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        f(&mut secrets)
    }

    #[derive(Debug)]
    struct MemoryCredential {
        service: String,
        user: String,
    }

    impl MemoryCredential {
        fn key(&self) -> (String, String) {
            (self.service.clone(), self.user.clone())
        }
    }

    impl CredentialApi for MemoryCredential {
        fn set_secret(&self, secret: &[u8]) -> keyring::Result<()> {
            with_secrets(|secrets| secrets.insert(self.key(), secret.to_vec()));
            Ok(())
        }

        fn get_secret(&self) -> keyring::Result<Vec<u8>> {
            with_secrets(|secrets| secrets.get(&self.key()).cloned()).ok_or(keyring::Error::NoEntry)
        }

        fn delete_credential(&self) -> keyring::Result<()> {
            with_secrets(|secrets| secrets.remove(&self.key()))
                .map(|_| ())
                .ok_or(keyring::Error::NoEntry)
        }

        fn as_any(&self) -> &dyn std::any::Any {
            self
        }
    }

    pub(super) fn entry(service: &str, user: &str) -> keyring::Entry {
        keyring::Entry::new_with_credential(Box::new(MemoryCredential {
            service: service.to_string(),
            user: user.to_string(),
        }))
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]
    use super::entry;

    // Отдельный service, не совпадающий ни с одним боевым: даже оставшись после
    // аварийно убитого процесса, запись не смешается с ключами профилей.
    const TEST_SERVICE: &str = "com.proanima.focusnook.test";

    fn unique_user() -> String {
        format!("os-keyring-test-{}", uuid::Uuid::now_v7())
    }

    #[test]
    fn test_entries_share_secrets_by_service_and_user() {
        let user = unique_user();
        entry(TEST_SERVICE, &user)
            .unwrap()
            .set_password("s3cret")
            .unwrap();

        assert_eq!(
            entry(TEST_SERVICE, &user).unwrap().get_password().unwrap(),
            "s3cret"
        );
        assert!(matches!(
            entry("com.proanima.focusnook.other", &user)
                .unwrap()
                .get_password(),
            Err(keyring::Error::NoEntry)
        ));

        entry(TEST_SERVICE, &user)
            .unwrap()
            .delete_credential()
            .unwrap();
        assert!(matches!(
            entry(TEST_SERVICE, &user).unwrap().delete_credential(),
            Err(keyring::Error::NoEntry)
        ));
    }

    // Удаляет запись при выходе из теста, в том числе после упавшего assert
    // или unwrap (Drop выполняется при раскрутке паники).
    #[cfg(windows)]
    struct RemoveOnDrop(keyring::Entry);

    #[cfg(windows)]
    impl Drop for RemoveOnDrop {
        fn drop(&mut self) {
            let _ = self.0.delete_credential();
        }
    }

    // Регрессия из db/vault_key.rs: без фичи `windows-native` keyring v3 молча
    // работает с mock-хранилищем, и ключ vault теряется между запусками.
    // Единственный тест, который трогает настоящий Credential Manager.
    #[cfg(windows)]
    #[test]
    fn windows_credential_manager_keeps_a_secret_between_entries() {
        let user = unique_user();
        let stored = RemoveOnDrop(keyring::Entry::new(TEST_SERVICE, &user).unwrap());
        stored.0.set_password("smoke").unwrap();

        let reopened = keyring::Entry::new(TEST_SERVICE, &user).unwrap();
        assert_eq!(reopened.get_password().unwrap(), "smoke");

        stored.0.delete_credential().unwrap();
        assert!(matches!(
            reopened.get_password(),
            Err(keyring::Error::NoEntry)
        ));
    }

    #[cfg(windows)]
    #[test]
    fn test_entries_never_reach_the_os_keyring() {
        let user = unique_user();
        let _cleanup = RemoveOnDrop(keyring::Entry::new(TEST_SERVICE, &user).unwrap());
        entry(TEST_SERVICE, &user)
            .unwrap()
            .set_password("in-memory")
            .unwrap();

        let os_entry = keyring::Entry::new(TEST_SERVICE, &user).unwrap();
        assert!(matches!(
            os_entry.get_password(),
            Err(keyring::Error::NoEntry)
        ));
        entry(TEST_SERVICE, &user)
            .unwrap()
            .delete_credential()
            .unwrap();
    }
}
