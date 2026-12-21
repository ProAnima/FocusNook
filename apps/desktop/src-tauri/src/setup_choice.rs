//! The language picked in the Windows installer (brand rule `inst-handoff`). ProAnima Setup
//! leaves `setup-choice.json` beside the app only when the person changed the language there.
//! This module only reads and checks the file; the window applies each choice once, by its
//! `written_at` (`src/shared/startupLocale.ts`), so a later change in the settings wins.

use serde::{Deserialize, Serialize};
use std::{fs, path::Path};

const FILE: &str = "setup-choice.json";
/// The file holds two short fields; anything larger is not the installer's.
const MAX_BYTES: u64 = 4096;
/// The installer's language codes (packaging/windows/setup.toml) and the app's locales.
const LANGUAGES: [(&str, &str); 10] = [
    ("ru", "ru"),
    ("en", "en"),
    ("es", "es"),
    ("de", "de"),
    ("fr", "fr"),
    ("pt-BR", "pt"),
    ("zh-Hans", "zh"),
    ("ja", "ja"),
    ("ko", "ko"),
    ("hi", "hi"),
];

#[derive(Deserialize)]
struct File {
    language: String,
    written_at: u64,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SetupChoice {
    /// One of the app's locales.
    pub locale: &'static str,
    /// When the installer wrote the file, in Unix seconds: the choice's identity.
    pub written_at: u64,
}

/// The choice in `dir`, or nothing when there is none or the file is not the installer's.
pub(crate) fn read(dir: &Path) -> Option<SetupChoice> {
    let path = dir.join(FILE);
    let meta = fs::symlink_metadata(&path).ok()?;
    if !meta.is_file() || meta.len() > MAX_BYTES {
        return None;
    }
    let file: File = serde_json::from_slice(&fs::read(path).ok()?).ok()?;
    let (_, locale) = LANGUAGES.iter().find(|(code, _)| *code == file.language)?;
    Some(SetupChoice {
        locale,
        written_at: file.written_at,
    })
}

/// The choice beside the running app.
pub(crate) fn read_beside_app() -> Option<SetupChoice> {
    let exe = std::env::current_exe().ok()?;
    read(exe.parent()?)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A fresh folder, removed when dropped.
    struct Dir(std::path::PathBuf);

    impl Dir {
        fn new() -> std::io::Result<Self> {
            let dir = std::env::temp_dir().join(format!(
                "focusnook-setup-choice-test-{}",
                uuid::Uuid::now_v7()
            ));
            fs::create_dir_all(&dir)?;
            Ok(Self(dir))
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for Dir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn reads_the_installer_choice_as_an_app_locale() -> Result<(), Box<dyn std::error::Error>> {
        let dir = Dir::new()?;
        assert_eq!(read(dir.path()), None);
        fs::write(
            dir.path().join(FILE),
            r#"{"language":"pt-BR","written_at":1766200000}"#,
        )?;
        assert_eq!(
            read(dir.path()),
            Some(SetupChoice {
                locale: "pt",
                written_at: 1_766_200_000
            })
        );
        fs::write(
            dir.path().join(FILE),
            r#"{"language":"zh-Hans","written_at":7}"#,
        )?;
        assert_eq!(read(dir.path()).map(|c| c.locale), Some("zh"));
        // Exactly as ProAnima Setup writes it (`handoff_text` in proanima-brand/setup).
        fs::write(
            dir.path().join(FILE),
            "{\"language\": \"de\", \"written_at\": 1766200001}\n",
        )?;
        assert_eq!(read(dir.path()).map(|c| c.written_at), Some(1_766_200_001));
        Ok(())
    }

    #[test]
    fn anything_else_is_ignored() -> Result<(), Box<dyn std::error::Error>> {
        let dir = Dir::new()?;
        for text in [
            r#"{"language":"ar","written_at":1}"#.to_owned(),
            r#"{"language":"pt","written_at":1}"#.to_owned(),
            r#"{"language":"ru"}"#.to_owned(),
            r#"{"language":"ru","written_at":-1}"#.to_owned(),
            "not json".to_owned(),
            format!(
                r#"{{"language":"ru","written_at":1,"pad":"{}"}}"#,
                "x".repeat(5000)
            ),
        ] {
            fs::write(dir.path().join(FILE), text)?;
            assert_eq!(read(dir.path()), None);
        }
        fs::remove_file(dir.path().join(FILE))?;
        fs::create_dir(dir.path().join(FILE))?;
        assert_eq!(read(dir.path()), None);
        Ok(())
    }
}
