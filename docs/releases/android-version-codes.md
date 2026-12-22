# Android release ledger

Never reuse a `versionCode` after an artifact has been uploaded to any store,
including draft or rejected submissions. Tauri derives the code from semantic
version as `major * 1_000_000 + minor * 1_000 + patch`.

| Version | versionCode | Status | RuStore | AppGallery | Certificate SHA-256 |
|---|---:|---|---|---|---|
| 0.1.0 | 1000 | reserved for v1 candidate | not uploaded | not uploaded | fill after key creation |
| 0.1.1 | 1001 | mixed-DPI fix candidate | not uploaded | not uploaded | debug build only |
| 0.1.2 | 1002 | WebView zoom reset candidate | not uploaded | not uploaded | debug build only |
| 0.1.3 | 1003 | narrow CSS viewport fallback candidate | not uploaded | not uploaded | debug build only |
| 0.1.4 | 1004 | sync, resize and full task text candidate | not uploaded | not uploaded | debug build only |
| 0.1.5 | 1005 | anchored resize grip and in-card task details candidate | not uploaded | not uploaded | debug build only |
| 0.1.6 | 1006 | sync recovery and update data-preservation candidate | not uploaded | not uploaded | debug build only |
| 0.1.7 | 1007 | Android plaintext vault to SQLCipher migration hotfix | not uploaded | not uploaded | debug build only |
| 0.1.8 | 1008 | long-running tasks and hardened cross-device audio sync candidate; debug APK built, store AAB awaits permanent key | not uploaded | not uploaded | debug build only |
| 0.1.9 | 1009 | missing-audio isolation and stalled sync cursor recovery candidate | not uploaded | not uploaded | debug build only |
| 0.1.10 | 1010 | independent generic attachment outbox/inbox candidate | not uploaded | not uploaded | debug build only |
| 0.1.11 | 1011 | native window bounds and edge snapping fix | not uploaded | not uploaded | desktop build only |
| 0.1.12 | 1012 | compact desktop window minimum size | not uploaded | not uploaded | desktop build only |
| 0.1.16 | 1016 | notes editing and same-device sync recovery; universal ARM debug APK built and verified 2026-11-15; physical acceptance pending | not uploaded | not uploaded | debug: `ad00dece55f48ed0715807bcbcbb492b6fc75c8f4dabd63d97f77bfce1a89171` |

| 0.1.17 | 1017 | initial existing-account login, feedback and updater; local debug APK verified, superseded by legacy-login recovery | not uploaded | not uploaded | same debug certificate as 0.1.16 |
| 0.1.18 | 1018 | isolated remote login with preserved local data; universal ARM debug APK built and verified 2026-11-15, physical acceptance pending | not uploaded | not uploaded | same debug certificate as 0.1.16 |

| 0.1.19 | 1019 | universal debug APK built; manifest, v2 signature and both ARM libraries verified; physical upgrade/two-device acceptance pending | not uploaded | not uploaded | same debug certificate as 0.1.16 |
| 0.1.20 | 1020 | desktop folder rail restoration; Windows artifact only, no Android build | not uploaded | not uploaded | no Android artifact |
| 0.1.21 | 1021 | X1 key hierarchy (ADR 0012): auth key instead of password, wrapped data key; universal ARM debug APK built and verified 2026-12-02, physical acceptance pending | not uploaded | not uploaded | same debug certificate as 0.1.16 |
| 0.1.24 | 1024 | first-run tour, installer on brand 2.14.0, new updater key; Windows artifact only, no Android build | not uploaded | not uploaded | no Android artifact |

Before each upload, record the artifact SHA-256 and store submission id in the
release evidence file created from `docs/releases/release-evidence-template.md`.
