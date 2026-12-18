//! Bounded TLS downloads. No account token, install id or private data is sent.
use std::time::Duration;

use reqwest::{redirect::Policy, Client, Response, StatusCode, Url};

use super::{
    manifest,
    types::{Result, UpdateError},
};

pub const MAX_MANIFEST: usize = 64 * 1024;

pub fn client() -> Result<Client> {
    Client::builder()
        .https_only(true)
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(300))
        .user_agent("FocusNook-Updater/1")
        .redirect(Policy::custom(|attempt| {
            if attempt.previous().len() >= 4 || !manifest::download_host(attempt.url()) {
                attempt.error("update redirect refused")
            } else {
                attempt.follow()
            }
        }))
        .build()
        .map_err(|_| UpdateError::Network)
}

const CHECK_ATTEMPTS: u32 = 3;

pub async fn check(client: &Client, target: &str, current: &str) -> Result<Option<Vec<u8>>> {
    let (os, arch) = target.split_once('-').ok_or(UpdateError::Unsupported)?;
    let url = format!(
        "{}/v1/focusnook/update/{os}/{arch}/{current}",
        manifest::HUB
    );
    // Discovery is a plain GET: resend it when an unstable link drops the connection.
    let mut attempt = 1;
    let response = loop {
        match client
            .get(&url)
            .timeout(Duration::from_secs(20))
            .send()
            .await
        {
            Ok(response) => break response,
            Err(err) if attempt < CHECK_ATTEMPTS && (err.is_connect() || err.is_timeout()) => {
                log::debug!("update check attempt {attempt} failed to connect; retrying");
                tokio::time::sleep(Duration::from_millis(500) * attempt).await;
                attempt += 1;
            }
            Err(_) => return Err(UpdateError::Network),
        }
    };
    if response.status() == StatusCode::NO_CONTENT {
        return Ok(None);
    }
    let mut response = success(response)?;
    if response
        .content_length()
        .is_some_and(|n| n > MAX_MANIFEST as u64)
    {
        return Err(UpdateError::TooLarge);
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| UpdateError::Network)? {
        append_manifest(&mut bytes, &chunk)?;
    }
    Ok(Some(bytes))
}

pub(super) fn append_manifest(bytes: &mut Vec<u8>, chunk: &[u8]) -> Result<()> {
    if bytes.len().saturating_add(chunk.len()) > MAX_MANIFEST {
        return Err(UpdateError::TooLarge);
    }
    bytes.extend_from_slice(chunk);
    Ok(())
}

pub async fn package(client: &Client, url: &str, size: u64) -> Result<Response> {
    let url = Url::parse(url).map_err(|_| UpdateError::InvalidManifest)?;
    if !manifest::download_host(&url) {
        return Err(UpdateError::InvalidManifest);
    }
    let response = success(
        client
            .get(url)
            .send()
            .await
            .map_err(|_| UpdateError::Network)?,
    )?;
    if response.content_length().is_some_and(|n| n != size) {
        return Err(UpdateError::Integrity);
    }
    Ok(response)
}

fn success(response: Response) -> Result<Response> {
    if response.status() != StatusCode::OK {
        return Err(UpdateError::Network);
    }
    Ok(response)
}
