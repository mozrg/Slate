use crate::downloader::download_single_file;
use crate::models::{DownloadProgressEvent, UpdateInfo};
use crate::storage::Storage;
use anyhow::{anyhow, Result};
use reqwest::Client;
use serde::Deserialize;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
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

pub async fn check_for_updates(client: &Client) -> Result<UpdateInfo> {
    let url = format!("https://api.github.com/repos/{}/releases/latest", GITHUB_REPO);
    let resp = client
        .get(&url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await?;

    if resp.status().as_u16() == 404 {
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
    }

    let rel: GhRelease = resp.error_for_status()?.json().await?;
    let latest_clean = rel
        .tag_name
        .trim()
        .trim_start_matches('v')
        .trim_start_matches('V')
        .to_string();

    // Pick best Windows installer asset: Slate-Setup-x64.exe > *-setup.exe > .msi > portable .exe
    let chosen_asset = rel
        .assets
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case("Slate-Setup-x64.exe"))
        .or_else(|| {
            rel.assets.iter().find(|a| {
                let l = a.name.to_lowercase();
                l.ends_with("-setup.exe") || l.ends_with("_setup.exe")
            })
        })
        .or_else(|| {
            rel.assets
                .iter()
                .find(|a| a.name.to_lowercase().ends_with(".msi"))
        })
        .or_else(|| {
            rel.assets
                .iter()
                .find(|a| a.name.to_lowercase().ends_with(".exe"))
        });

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

pub async fn download_and_install_update(
    app: &AppHandle,
    client: &Client,
    storage: &Storage,
    download_url: &str,
    asset_name: &str,
    expected_size: u64,
) -> Result<()> {
    let updates_dir = storage.cache_dir().join("updates");
    std::fs::create_dir_all(&updates_dir)?;
    let safe_name = std::path::Path::new(asset_name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("Slate-setup.exe");
    let dest = updates_dir.join(safe_name);

    let downloaded = Arc::new(AtomicU64::new(0));
    let dl_clone = downloaded.clone();
    let app_clone = app.clone();
    let name_owned = safe_name.to_string();

    let cb: Arc<dyn Fn(u64) + Send + Sync> = Arc::new(move |n| {
        let cur = dl_clone.fetch_add(n, Ordering::Relaxed) + n;
        let _ = app_clone.emit(
            "download-progress",
            DownloadProgressEvent {
                task_id: "slate-update".to_string(),
                instance_id: None,
                stage: "Slate update".to_string(),
                completed_files: 0,
                total_files: 1,
                downloaded_bytes: cur,
                total_bytes: expected_size.max(cur),
                speed_bytes_per_sec: 0,
                active_threads: 1,
                message: name_owned.clone(),
                done: false,
            },
        );
    });

    download_single_file(client, download_url, &dest, None, Some(cb)).await?;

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
            message: safe_name.to_string(),
            done: true,
        },
    );

    #[cfg(target_os = "windows")]
    {
        if safe_name.to_lowercase().ends_with(".msi") {
            std::process::Command::new("msiexec")
                .args(["/i", &dest.to_string_lossy()])
                .spawn()
                .map_err(|e| anyhow!("Failed to launch installer: {}", e))?;
        } else {
            std::process::Command::new(&dest)
                .spawn()
                .map_err(|e| anyhow!("Failed to launch installer: {}", e))?;
        }
    }

    // Exit current instance cleanly so installer can overwrite files
    let app_exit = app.clone();
    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(600)).await;
        app_exit.exit(0);
    });

    Ok(())
}
