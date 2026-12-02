//! Hub may rewrite its Tauri wrapper; only the signed FocusNook payload is trusted.
use std::collections::BTreeMap;

use base64::{engine::general_purpose::STANDARD, Engine};
use minisign_verify::{PublicKey, Signature};
use reqwest::Url;
use serde::Deserialize;

use super::types::{InstallKind, Offer, Result, UpdateError};

pub const MAX_PACKAGE: u64 = 160 * 1024 * 1024;
pub const HUB: &str = "https://hub.proanima.net";

#[derive(Deserialize)]
struct Wrapper {
    focusnook: Envelope,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope {
    payload: String,
    signature: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Manifest {
    schema: u32,
    app: String,
    channel: String,
    version: String,
    expires_at: u64,
    platforms: BTreeMap<String, Package>,
}

#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Package {
    pub url: String,
    pub size: u64,
    pub sha256: String,
    pub kind: InstallKind,
}

#[derive(Clone)]
pub struct Release {
    pub offer: Offer,
    pub package: Package,
    pub expires_at: u64,
}

/// Accept the raw minisign public key or Tauri's base64-encoded public-key file.
pub fn public_key(value: &str) -> Result<PublicKey> {
    if let Ok(key) = PublicKey::decode(value.trim()) {
        return Ok(key);
    }
    if let Ok(key) = PublicKey::from_base64(value.trim()) {
        return Ok(key);
    }
    let decoded = STANDARD
        .decode(value.trim())
        .map_err(|_| UpdateError::NotConfigured)?;
    let text = std::str::from_utf8(&decoded).map_err(|_| UpdateError::NotConfigured)?;
    PublicKey::decode(text).map_err(|_| UpdateError::NotConfigured)
}

pub fn verify_payload(payload: &[u8], signature: &str, key: &PublicKey) -> Result<()> {
    let decoded = STANDARD
        .decode(signature.trim())
        .map_err(|_| UpdateError::InvalidSignature)?;
    let text = std::str::from_utf8(&decoded).map_err(|_| UpdateError::InvalidSignature)?;
    let signature = Signature::decode(text).map_err(|_| UpdateError::InvalidSignature)?;
    key.verify(payload, &signature, false)
        .map_err(|_| UpdateError::InvalidSignature)
}

pub fn parse(
    bytes: &[u8],
    key: &PublicKey,
    target: &str,
    current: &str,
    now: u64,
) -> Result<Option<Release>> {
    let wrapper: Wrapper =
        serde_json::from_slice(bytes).map_err(|_| UpdateError::InvalidManifest)?;
    let payload = STANDARD
        .decode(wrapper.focusnook.payload)
        .map_err(|_| UpdateError::InvalidManifest)?;
    verify_payload(&payload, &wrapper.focusnook.signature, key)?;
    select(&payload, target, current, now)
}

pub(super) fn select(
    payload: &[u8],
    target: &str,
    current: &str,
    now: u64,
) -> Result<Option<Release>> {
    let manifest: Manifest =
        serde_json::from_slice(payload).map_err(|_| UpdateError::InvalidManifest)?;
    if manifest.schema != 1
        || manifest.app != "com.proanima.focusnook"
        || manifest.channel != "stable"
    {
        return Err(UpdateError::InvalidManifest);
    }
    if manifest.expires_at <= now {
        return Err(UpdateError::Expired);
    }
    let next = stable_version(&manifest.version)?;
    if next <= stable_version(current)? {
        return Ok(None);
    }
    let package = manifest
        .platforms
        .get(target)
        .ok_or(UpdateError::Unsupported)?
        .clone();
    validate_package(&package, target, &manifest.version)?;
    let offer = Offer {
        version: manifest.version,
        size: package.size,
        kind: package.kind,
    };
    Ok(Some(Release {
        offer,
        package,
        expires_at: manifest.expires_at,
    }))
}

fn stable_version(value: &str) -> Result<semver::Version> {
    let version = semver::Version::parse(value).map_err(|_| UpdateError::InvalidManifest)?;
    if !version.pre.is_empty() || !version.build.is_empty() || value.len() > 40 {
        return Err(UpdateError::InvalidManifest);
    }
    Ok(version)
}

fn validate_package(package: &Package, target: &str, version: &str) -> Result<()> {
    let url = Url::parse(&package.url).map_err(|_| UpdateError::InvalidManifest)?;
    let binary = package.kind != InstallKind::Store;
    if !secure_url(&url) || package.size > MAX_PACKAGE || (binary && package.size == 0) {
        return Err(UpdateError::InvalidManifest);
    }
    if binary
        && (package.sha256.len() != 64 || !package.sha256.bytes().all(|c| c.is_ascii_hexdigit()))
    {
        return Err(UpdateError::InvalidManifest);
    }
    let correct_kind = if target.starts_with("windows-") {
        package.kind == InstallKind::Windows
    } else {
        package.kind == InstallKind::Manual || package.kind == InstallKind::Store
    };
    let correct_url = if package.kind == InstallKind::Store {
        store_url(&url)
    } else {
        let prefix = format!("/v1/focusnook/download/{version}/");
        url.origin().ascii_serialization() == HUB
            && url.path().starts_with(&prefix)
            && url.query().is_none()
            && !url.path().contains('%')
            && !url.path()[prefix.len()..].contains('/')
            && url
                .path()
                .ends_with(if package.kind == InstallKind::Windows {
                    ".exe"
                } else {
                    ".apk"
                })
    };
    if !correct_kind || !correct_url {
        return Err(UpdateError::InvalidManifest);
    }
    Ok(())
}

pub fn secure_url(url: &Url) -> bool {
    url.scheme() == "https"
        && url.username().is_empty()
        && url.password().is_none()
        && url.port().is_none_or(|p| p == 443)
        && url.fragment().is_none()
}

fn store_url(url: &Url) -> bool {
    (url.host_str() == Some("www.rustore.ru")
        && url.path() == "/catalog/app/com.proanima.focusnook")
        || (url.host_str() == Some("appgallery.huawei.com") && url.path().starts_with("/app/"))
        || (url.host_str() == Some("play.google.com")
            && url.path() == "/store/apps/details"
            && url
                .query_pairs()
                .any(|(k, v)| k == "id" && v == "com.proanima.focusnook"))
}

/// GitHub's short-lived asset redirect is allowed, never a plain HTTP/local host.
pub fn download_host(url: &Url) -> bool {
    secure_url(url)
        && matches!(
            url.host_str(),
            Some(
                "hub.proanima.net"
                    | "github.com"
                    | "release-assets.githubusercontent.com"
                    | "objects.githubusercontent.com"
            )
        )
}
