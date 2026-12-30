use crate::downloader::download_with_progress;
use crate::models::{DownloadProgressEvent, UpdateInfo};
use anyhow::{anyhow, Result};
use reqwest::Client;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};

pub const GITHUB_REPO: &str = "mozrg/Slate";
pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Deserialize)]
struct GhRelease {
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    html_url: String,
    published_at: Option<String>,
    #[serde(default)]
    assets: Vec<GhAsset>,
}

#[derive(Deserialize)]
struct GhAsset {
    name: String,
    browser_download_url: String,
    size: u64,
    digest: Option<String>,
}

fn parse_semver(v: &str) -> (u64, u64, u64) {
    let clean = v.trim().trim_start_matches('v').trim_start_matches('V');
    let core = clean.split('-').next().unwrap_or(clean);
    let parts: Vec<u64> = core
        .split('.')
        .map(|p| p.parse::<u64>().unwrap_or(0))
        .collect();
    (
        parts.first().copied().unwrap_or(0),
        parts.get(1).copied().unwrap_or(0),
        parts.get(2).copied().unwrap_or(0),
    )
}

pub fn is_newer_version(latest: &str, current: &str) -> bool {
    parse_semver(latest) > parse_semver(current)
}

async fn fetch_latest_release(client: &Client) -> Result<Option<GhRelease>> {
    let url = format!(
        "https://api.github.com/repos/{}/releases/latest",
        GITHUB_REPO
    );
    let mut last_err = None;
    for attempt in 0..3 {
        let res = client
            .get(&url)
            .header("Accept", "application/vnd.github+json")
            .header(reqwest::header::ACCEPT_ENCODING, "identity")
            .send()
            .await;
        match res {
            Ok(resp) if resp.status().as_u16() == 404 => return Ok(None),
            Ok(resp) if resp.status().is_success() => match resp.json::<GhRelease>().await {
                Ok(rel) => return Ok(Some(rel)),
                Err(e) => last_err = Some(anyhow!("Failed to read release info: {}", e)),
            },
            Ok(resp) => {
                let status = resp.status();
                last_err = Some(anyhow!("GitHub API HTTP {}", status));
                if status.is_client_error() && status.as_u16() != 429 && status.as_u16() != 408 {
                    break;
                }
            }
            Err(e) => last_err = Some(e.into()),
        }
        tokio::time::sleep(std::time::Duration::from_millis(400 * (attempt + 1) as u64)).await;
    }
    Err(last_err.unwrap_or_else(|| anyhow!("Failed to fetch latest release")))
}

pub async fn check_for_updates(client: &Client) -> Result<UpdateInfo> {
    let Some(rel) = fetch_latest_release(client).await? else {
        return Ok(UpdateInfo {
            current_version: CURRENT_VERSION.to_string(),
            latest_version: CURRENT_VERSION.to_string(),
            has_update: false,
            release_name: format!("Slate {}", CURRENT_VERSION),
            release_notes: String::new(),
            release_url: format!("https://github.com/{}/releases", GITHUB_REPO),
            published_at: String::new(),
            download_url: None,
            asset_name: None,
            asset_size: 0,
        });
    };

    let latest_clean = rel
        .tag_name
        .trim()
        .trim_start_matches('v')
        .trim_start_matches('V')
        .to_string();

    let chosen_asset = rel.assets.iter().find(|a| a.name == PORTABLE);

    Ok(UpdateInfo {
        current_version: CURRENT_VERSION.to_string(),
        latest_version: latest_clean.clone(),
        has_update: is_newer_version(&latest_clean, CURRENT_VERSION),
        release_name: rel.name.unwrap_or_else(|| rel.tag_name.clone()),
        release_notes: rel.body.unwrap_or_default(),
        release_url: rel.html_url,
        published_at: rel.published_at.unwrap_or_default(),
        download_url: chosen_asset.map(|a| a.browser_download_url.clone()),
        asset_name: chosen_asset.map(|a| a.name.clone()),
        asset_size: chosen_asset.map(|a| a.size).unwrap_or(0),
    })
}

const PORTABLE: &str = "Slate-Portable-x64.exe";

#[cfg(windows)]
pub fn cleanup_helper() {
    let Some(dir) = std::env::var_os("SLATE_UPDATE_DIR").map(std::path::PathBuf::from) else {
        return;
    };
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    if dir.parent() != exe.parent()
        || !dir
            .file_name()
            .is_some_and(|n| n.to_string_lossy().starts_with(".slate-update-"))
    {
        return;
    }
    std::thread::spawn(move || {
        let helper = dir.join("Slate-Updater.exe");
        for _ in 0..20 {
            std::thread::sleep(std::time::Duration::from_millis(250));
            if std::fs::remove_file(&helper).is_ok() {
                let _ = std::fs::remove_dir(&dir);
                break;
            }
        }
    });
}

#[cfg(windows)]
pub async fn download_and_install_update(
    app: &AppHandle,
    client: &Client,
    version: &str,
) -> Result<()> {
    // Resolve the asset from GitHub again. Never execute a URL supplied by the UI.
    let release = fetch_latest_release(client)
        .await?
        .ok_or_else(|| anyhow!("No releases published yet"))?;
    anyhow::ensure!(
        release.tag_name == format!("v{version}") && is_newer_version(version, CURRENT_VERSION),
        "Release changed. Check for updates again."
    );
    let asset = release
        .assets
        .iter()
        .find(|a| a.name == PORTABLE)
        .ok_or_else(|| anyhow!("Missing Slate portable update"))?;
    let expected_size = asset.size;
    let digest = asset
        .digest
        .as_deref()
        .and_then(|d| d.strip_prefix("sha256:"))
        .ok_or_else(|| anyhow!("Missing release SHA-256"))?;
    let target = std::env::current_exe()?;
    let staging = tempfile::Builder::new()
        .prefix(".slate-update-")
        .tempdir_in(target.parent().unwrap())?;
    let dest = staging.path().join("new.exe");
    let helper = staging.path().join("Slate-Updater.exe");
    let mut last = None;
    let size = download_with_progress(
        client,
        &asset.browser_download_url,
        &dest,
        None,
        |_, cur| {
            let now = std::time::Instant::now();
            if cur != expected_size && last.is_some_and(|t| now.duration_since(t).as_millis() < 60)
            {
                return;
            }
            last = Some(now);
            let _ = app.emit(
                "download-progress",
                DownloadProgressEvent {
                    task_id: "slate-update".to_string(),
                    instance_id: None,
                    stage: "Slate update".to_string(),
                    completed_files: 0,
                    total_files: 1,
                    downloaded_bytes: cur,
                    total_bytes: expected_size,
                    speed_bytes_per_sec: 0,
                    active_threads: 1,
                    message: PORTABLE.to_string(),
                    done: false,
                },
            );
        },
    )
    .await?;
    anyhow::ensure!(size == expected_size && size > 0, "Incomplete Slate update");
    let _ = app.emit("update-phase", "verify");
    let bytes = tokio::fs::read(&dest).await?;
    anyhow::ensure!(
        hex::encode(Sha256::digest(&bytes)) == digest,
        "Slate update checksum mismatch"
    );
    std::fs::write(
        &helper,
        include_bytes!(concat!(env!("OUT_DIR"), "/Slate-Updater.exe")),
    )?;
    let _ = app.emit("update-phase", "restart");
    // Let the webview paint the transition before the helper takes over.
    tokio::time::sleep(std::time::Duration::from_millis(450)).await;
    std::process::Command::new(&helper).arg(&target).spawn()?;
    let _ = staging.keep();

    let _ = app.emit(
        "download-progress",
        DownloadProgressEvent {
            task_id: "slate-update".to_string(),
            instance_id: None,
            stage: "Slate update".to_string(),
            completed_files: 1,
            total_files: 1,
            downloaded_bytes: expected_size,
            total_bytes: expected_size,
            speed_bytes_per_sec: 0,
            active_threads: 0,
            message: PORTABLE.to_string(),
            done: true,
        },
    );

    app.exit(0);
    Ok(())
}

#[cfg(not(windows))]
pub async fn download_and_install_update(_: &AppHandle, _: &Client, _: &str) -> Result<()> {
    Err(anyhow!("Automatic updates require Windows"))
}
