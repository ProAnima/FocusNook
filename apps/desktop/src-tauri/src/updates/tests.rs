use std::{
    fs::{self, File},
    path::PathBuf,
    sync::atomic::Ordering,
    time::Instant,
};

use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

use super::{manifest, storage, types::*, UpdatesState};

#[test]
fn manifest_limit_applies_even_without_a_content_length_header() -> Result<()> {
    let mut bytes = vec![0; super::transport::MAX_MANIFEST - 1];
    super::transport::append_manifest(&mut bytes, &[0])?;
    assert_eq!(
        super::transport::append_manifest(&mut bytes, &[0]),
        Err(UpdateError::TooLarge)
    );
    assert_eq!(bytes.len(), super::transport::MAX_MANIFEST);
    Ok(())
}

#[test]
fn streaming_sink_refuses_excess_and_truncated_data_and_cleans_partial_files() -> Result<()> {
    let root = temporary_dir();
    fs::create_dir_all(&root).map_err(|_| UpdateError::Storage)?;
    let result = (|| {
        let path = root.join("partial.part");
        {
            let partial = storage::Staged(path.clone());
            let file = File::create(&partial.0).map_err(|_| UpdateError::Storage)?;
            let mut sink = storage::DownloadSink::new(file, 4);
            assert_eq!(sink.push(b"te")?, 2);
            assert_eq!(sink.push(b"st-overflow"), Err(UpdateError::TooLarge));
            assert_eq!(
                sink.finish(&format!("{:x}", Sha256::digest(b"test"))),
                Err(UpdateError::Integrity)
            );
        }
        assert!(!path.exists());
        let file = File::create(&path).map_err(|_| UpdateError::Storage)?;
        let mut sink = storage::DownloadSink::new(file, 4);
        sink.push(b"te")?;
        sink.push(b"st")?;
        sink.finish(&format!("{:x}", Sha256::digest(b"test")))?;
        Ok(())
    })();
    fs::remove_dir_all(&root).map_err(|_| UpdateError::Storage)?;
    result
}

// Public minisign-verify upstream test vector; no private key/identity is generated.
const KEY: &str = "RWQf6LRCGA9i53mlYecO4IzT51TGPpvWucNSCh1CBM0QTaLn73Y7GFO3";

#[test]
fn canonical_focusnook_public_key_is_valid() -> Result<()> {
    manifest::public_key(include_str!("../../updates.pub"))?;
    Ok(())
}
const SIGNATURE: &str = "untrusted comment: signature from minisign secret key\nRUQf6LRCGA9i559r3g7V1qNyJDApGip8MfqcadIgT9CuhV3EMhHoN1mGTkUidF/z7SrlQgXdy8ofjb7bNJJylDOocrCo8KLzZwo=\ntrusted comment: timestamp:1556193335\tfile:test\ny/rUw2y8/hOUYjZU71eHp/Wo1KZ40fGy2VJEDl34XMJM+TX48Ss/17u3IvIfbVR1FkZZSNCisQbuQY+bHwhEBg==";

fn payload() -> Value {
    json!({"schema":1,"app":"com.proanima.focusnook","channel":"stable","version":"0.1.17",
        "expiresAt":2000,"platforms":{"windows-x86_64":{"url": "https://hub.proanima.net/v1/focusnook/download/0.1.17/FocusNook_0.1.17_x64-setup.exe",
            "size":4,"sha256":format!("{:x}", Sha256::digest(b"test")),"kind":"windows"}}})
}

fn select(value: &Value, current: &str) -> Result<Option<manifest::Release>> {
    manifest::select(
        &serde_json::to_vec(value).map_err(|_| UpdateError::InvalidManifest)?,
        "windows-x86_64",
        current,
        1000,
    )
}

fn temporary_dir() -> PathBuf {
    std::env::temp_dir().join(format!("focusnook-update-test-{}", uuid::Uuid::new_v4()))
}

#[test]
fn verifies_prehash_signature_and_rejects_tampering() -> Result<()> {
    let key = manifest::public_key(KEY)?;
    let signature = STANDARD.encode(SIGNATURE);
    manifest::verify_payload(b"test", &signature, &key)?;
    assert_eq!(
        manifest::verify_payload(b"Test", &signature, &key),
        Err(UpdateError::InvalidSignature)
    );
    assert_eq!(
        manifest::verify_payload(b"test", "bad", &key),
        Err(UpdateError::InvalidSignature)
    );
    let tauri_key = STANDARD.encode(format!("untrusted comment: public test vector\n{KEY}\n"));
    manifest::verify_payload(b"test", &signature, &manifest::public_key(&tauri_key)?)?;
    Ok(())
}

#[test]
fn untrusted_outer_metadata_cannot_supply_a_release() -> Result<()> {
    let wrapper = json!({"version":"9.0.0", "platforms":{}, "focusnook":{
        "payload":STANDARD.encode(serde_json::to_vec(&payload()).map_err(|_| UpdateError::InvalidManifest)?),
        "signature":STANDARD.encode(SIGNATURE)}});
    assert!(matches!(
        manifest::parse(
            wrapper.to_string().as_bytes(),
            &manifest::public_key(KEY)?,
            "windows-x86_64",
            "0.1.16",
            1000
        ),
        Err(UpdateError::InvalidSignature)
    ));
    Ok(())
}

#[test]
fn compares_semver_without_downgrades_or_prereleases() -> Result<()> {
    assert!(select(&payload(), "0.1.16")?.is_some());
    assert!(select(&payload(), "0.1.17")?.is_none());
    assert!(select(&payload(), "0.2.0")?.is_none());
    let mut value = payload();
    value["version"] = json!("0.1.18-beta.1");
    assert!(matches!(
        select(&value, "0.1.16"),
        Err(UpdateError::InvalidManifest)
    ));
    value["version"] = json!("0.1.18+other");
    assert!(matches!(
        select(&value, "0.1.16"),
        Err(UpdateError::InvalidManifest)
    ));
    Ok(())
}

#[test]
fn rejects_expired_wrong_app_channel_and_oversized_metadata() {
    for (field, wrong) in [
        ("schema", json!(2)),
        ("app", json!("other")),
        ("channel", json!("beta")),
    ] {
        let mut value = payload();
        value[field] = wrong;
        assert!(matches!(
            select(&value, "0.1.16"),
            Err(UpdateError::InvalidManifest)
        ));
    }
    let mut value = payload();
    value["expiresAt"] = json!(999);
    assert!(matches!(
        select(&value, "0.1.16"),
        Err(UpdateError::Expired)
    ));
    for size in [0, manifest::MAX_PACKAGE + 1] {
        let mut value = payload();
        value["platforms"]["windows-x86_64"]["size"] = json!(size);
        assert!(matches!(
            select(&value, "0.1.16"),
            Err(UpdateError::InvalidManifest)
        ));
    }
}

#[test]
fn rejects_cross_origin_traversal_credentials_queries_and_wrong_package_types() {
    for url in [
        "http://hub.proanima.net/v1/focusnook/download/0.1.17/a.exe",
        "https://evil.test/a.exe",
        "https://u:p@hub.proanima.net/v1/focusnook/download/0.1.17/a.exe",
        "https://hub.proanima.net/v1/focusnook/download/0.1.17/%2e%2e/a.exe",
        "https://hub.proanima.net/v1/focusnook/download/0.1.16/a.exe",
        "https://hub.proanima.net/v1/focusnook/download/0.1.17/a.exe?other=1",
        "https://hub.proanima.net/v1/focusnook/download/0.1.17/a.apk",
    ] {
        let mut value = payload();
        value["platforms"]["windows-x86_64"]["url"] = json!(url);
        assert!(
            matches!(select(&value, "0.1.16"), Err(UpdateError::InvalidManifest)),
            "{url}"
        );
    }
}

#[test]
fn permits_only_known_https_asset_redirect_hosts() -> Result<()> {
    for (url, allowed) in [
        (
            "https://release-assets.githubusercontent.com/x?token=synthetic",
            true,
        ),
        (
            "https://github.com/ProAnima/FocusNook/releases/download/v0.1.17/a.exe",
            true,
        ),
        ("http://github.com/x", false),
        ("https://github.com.evil.test/x", false),
        ("https://127.0.0.1/x", false),
        ("https://github.com:8443/x", false),
    ] {
        let url = reqwest::Url::parse(url).map_err(|_| UpdateError::InvalidManifest)?;
        assert_eq!(manifest::download_host(&url), allowed);
    }
    Ok(())
}

#[test]
fn android_manual_and_store_have_distinct_validated_actions() -> Result<()> {
    let mut value = payload();
    value["platforms"]["android-universal"] = json!({"url":"https://hub.proanima.net/v1/focusnook/download/0.1.17/FocusNook.apk",
        "size":4,"sha256":format!("{:x}", Sha256::digest(b"test")),"kind":"manual"});
    let parse = |v: &Value| {
        manifest::select(
            v.to_string().as_bytes(),
            "android-universal",
            "0.1.16",
            1000,
        )
    };
    assert_eq!(
        parse(&value)?.ok_or(UpdateError::NotReady)?.offer.kind,
        InstallKind::Manual
    );
    value["platforms"]["android-universal"] = json!({"url":"https://www.rustore.ru/catalog/app/com.proanima.focusnook", "size":0,"sha256":"","kind":"store"});
    assert_eq!(
        parse(&value)?.ok_or(UpdateError::NotReady)?.offer.kind,
        InstallKind::Store
    );
    value["platforms"]["android-universal"]["url"] =
        json!("https://www.rustore.ru/catalog/app/other");
    assert!(matches!(parse(&value), Err(UpdateError::InvalidManifest)));
    Ok(())
}

#[test]
fn stage_verification_detects_replacement_and_cleanup_leaves_vault_files() -> Result<()> {
    let root = temporary_dir();
    fs::create_dir_all(&root).map_err(|_| UpdateError::Storage)?;
    let result = (|| {
        let cache = root.join("focusnook-updater");
        fs::create_dir_all(&cache).map_err(|_| UpdateError::Storage)?;
        let vault = root.join("vault.db");
        fs::write(&vault, b"encrypted fixture").map_err(|_| UpdateError::Storage)?;
        let part = cache.join(format!("{}.part", uuid::Uuid::new_v4()));
        fs::write(&part, b"partial").map_err(|_| UpdateError::Storage)?;
        fs::write(cache.join("not-ours.txt"), b"keep").map_err(|_| UpdateError::Storage)?;
        storage::prepare(&cache)?;
        assert!(!part.exists());
        assert!(vault.exists());
        assert!(cache.join("not-ours.txt").exists());
        let release = select(&payload(), "0.1.16")?.ok_or(UpdateError::NotReady)?;
        let file_path = cache.join("test.exe");
        fs::write(&file_path, b"test").map_err(|_| UpdateError::Storage)?;
        storage::verify_file(
            &mut File::open(&file_path).map_err(|_| UpdateError::Storage)?,
            &release,
        )?;
        fs::write(&file_path, b"Test").map_err(|_| UpdateError::Storage)?;
        assert_eq!(
            storage::verify_file(
                &mut File::open(&file_path).map_err(|_| UpdateError::Storage)?,
                &release
            ),
            Err(UpdateError::Integrity)
        );
        Ok(())
    })();
    fs::remove_dir_all(&root).map_err(|_| UpdateError::Storage)?;
    result
}

#[tokio::test]
async fn concurrent_actions_are_rejected_without_clearing_pending_state() -> Result<()> {
    let state = UpdatesState::default();
    let _lock = state.work.lock().await;
    assert!(matches!(
        state.check("0.1.16", false).await,
        Err(UpdateError::Busy)
    ));
    assert!(matches!(state.install().await, Err(UpdateError::Busy)));
    assert_eq!(state.snapshot()?.phase, Phase::Idle);
    state.cancel();
    assert!(state.cancelled.load(Ordering::Relaxed));
    Ok(())
}

#[tokio::test]
async fn launch_and_manual_checks_are_throttled_before_network() -> Result<()> {
    let state = UpdatesState::default();
    {
        let mut work = state.work.lock().await;
        work.attempted = Some(Instant::now());
        work.succeeded = true;
    }
    assert_eq!(state.check("0.1.16", false).await?.phase, Phase::Idle);
    assert_eq!(state.check("0.1.16", true).await?.phase, Phase::Idle);
    assert!(matches!(state.install().await, Err(UpdateError::NotReady)));
    Ok(())
}
