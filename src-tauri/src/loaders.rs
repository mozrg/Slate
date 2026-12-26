use crate::downloader::download_single_file;
use crate::models::{DownloadProgressEvent, LoaderVersionOption, ModLoader};
use crate::mojang::VersionProfile;
use crate::storage::{atomic_write, Storage};
use anyhow::{anyhow, Context, Result};
use regex::Regex;
use reqwest::Client;
use serde::Deserialize;
use std::collections::HashMap;
use std::path::Path;
use std::process::Command;
use tauri::{AppHandle, Emitter};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Deserialize)]
struct FabricLoaderEntry {
    loader: FabricLoaderMeta,
}

#[derive(Deserialize)]
struct FabricLoaderMeta {
    version: String,
    #[serde(default)]
    stable: bool,
}

#[derive(Deserialize)]
struct NeoForgeVersionsResp {
    versions: Vec<String>,
}

#[derive(Deserialize)]
struct ForgePromotions {
    promos: HashMap<String, String>,
}

pub async fn fetch_loader_versions(
    client: &Client,
    loader: &ModLoader,
    mc_version: &str,
) -> Result<Vec<LoaderVersionOption>> {
    match loader {
        ModLoader::Vanilla => Ok(Vec::new()),
        ModLoader::Fabric => {
            let url = format!(
                "https://meta.fabricmc.net/v2/versions/loader/{}",
                urlencoding::encode(mc_version)
            );
            let entries: Vec<FabricLoaderEntry> = client
                .get(&url)
                .send()
                .await?
                .error_for_status()?
                .json()
                .await?;
            Ok(entries
                .into_iter()
                .take(40)
                .map(|e| LoaderVersionOption {
                    version: e.loader.version,
                    stable: e.loader.stable,
                })
                .collect())
        }
        ModLoader::Quilt => {
            let url = format!(
                "https://meta.quiltmc.org/v3/versions/loader/{}",
                urlencoding::encode(mc_version)
            );
            let entries: Vec<FabricLoaderEntry> = client
                .get(&url)
                .send()
                .await?
                .error_for_status()?
                .json()
                .await?;
            Ok(entries
                .into_iter()
                .take(40)
                .map(|e| {
                    let stable = !e.loader.version.contains("beta");
                    LoaderVersionOption {
                        version: e.loader.version,
                        stable,
                    }
                })
                .collect())
        }
        ModLoader::NeoForge => {
            let url = "https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge";
            let resp: NeoForgeVersionsResp = client
                .get(url)
                .send()
                .await?
                .error_for_status()?
                .json()
                .await?;

            // NeoForge version mapping: MC 1.21.1 -> prefix "21.1.", MC 1.21 -> "21.0.", MC 1.20.4 -> "20.4."
            let prefix = neoforge_prefix_for_mc(mc_version);
            let mut matched: Vec<LoaderVersionOption> = resp
                .versions
                .into_iter()
                .filter(|v| {
                    if let Some(ref p) = prefix {
                        v.starts_with(p)
                    } else {
                        true
                    }
                })
                .map(|v| {
                    let stable = !v.contains("beta") && !v.contains("alpha");
                    LoaderVersionOption { version: v, stable }
                })
                .collect();
            matched.reverse();
            matched.truncate(40);
            Ok(matched)
        }
        ModLoader::Forge => {
            let mut results = Vec::new();
            // 1. Fetch promotions for recommended/latest badges
            let promos: Option<ForgePromotions> = match client
                .get("https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json")
                .send()
                .await
            {
                Ok(r) => r.json::<ForgePromotions>().await.ok(),
                Err(_) => None,
            };

            let recommended = promos
                .as_ref()
                .and_then(|p| p.promos.get(&format!("{}-recommended", mc_version)))
                .cloned();
            let latest = promos
                .as_ref()
                .and_then(|p| p.promos.get(&format!("{}-latest", mc_version)))
                .cloned();

            // 2. Fetch full version list from Maven metadata XML
            if let Ok(resp) = client
                .get("https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml")
                .send()
                .await
            {
                if let Ok(xml) = resp.text().await {
                    let re = Regex::new(r"<version>([^<]+)</version>")?;
                    let prefix = format!("{}-", mc_version);
                    let mut versions: Vec<String> = re
                        .captures_iter(&xml)
                        .filter_map(|c| c.get(1).map(|m| m.as_str().to_string()))
                        .filter(|v| v.starts_with(&prefix))
                        .map(|v| v.trim_start_matches(&prefix).to_string())
                        .collect();
                    versions.reverse();
                    for v in versions.into_iter().take(40) {
                        let is_rec = recommended.as_deref() == Some(v.as_str());
                        results.push(LoaderVersionOption {
                            version: v,
                            stable: is_rec,
                        });
                    }
                }
            }

            if results.is_empty() {
                if let Some(rec) = recommended {
                    results.push(LoaderVersionOption {
                        version: rec,
                        stable: true,
                    });
                }
                if let Some(lat) = latest {
                    if !results.iter().any(|r| r.version == lat) {
                        results.push(LoaderVersionOption {
                            version: lat,
                            stable: false,
                        });
                    }
                }
            }

            Ok(results)
        }
    }
}

fn neoforge_prefix_for_mc(mc_version: &str) -> Option<String> {
    let parts: Vec<&str> = mc_version.split('.').collect();
    if parts.len() >= 2 && parts[0] == "1" {
        let minor = parts[1];
        let patch = parts.get(2).copied().unwrap_or("0");
        return Some(format!("{}.{}.", minor, patch));
    }
    None
}

pub async fn resolve_loader_profile(
    app: &AppHandle,
    client: &Client,
    storage: &Storage,
    instance_id: &str,
    mc_version: &str,
    loader: &ModLoader,
    loader_version: &str,
    java_exec: &Path,
) -> Result<Option<VersionProfile>> {
    match loader {
        ModLoader::Vanilla => Ok(None),
        ModLoader::Fabric => {
            let id = format!("fabric-loader-{}-{}", loader_version, mc_version);
            let path = storage
                .versions_dir()
                .join(&id)
                .join(format!("{}.json", id));
            if path.exists() {
                let raw = std::fs::read_to_string(&path)?;
                return Ok(Some(serde_json::from_str(&raw)?));
            }
            let url = format!(
                "https://meta.fabricmc.net/v2/versions/loader/{}/{}/profile/json",
                urlencoding::encode(mc_version),
                urlencoding::encode(loader_version)
            );
            let text = client.get(&url).send().await?.error_for_status()?.text().await?;
            atomic_write(&path, text.as_bytes())?;
            Ok(Some(serde_json::from_str(&text)?))
        }
        ModLoader::Quilt => {
            let id = format!("quilt-loader-{}-{}", loader_version, mc_version);
            let path = storage
                .versions_dir()
                .join(&id)
                .join(format!("{}.json", id));
            if path.exists() {
                let raw = std::fs::read_to_string(&path)?;
                return Ok(Some(serde_json::from_str(&raw)?));
            }
            let url = format!(
                "https://meta.quiltmc.org/v3/versions/loader/{}/{}/profile/json",
                urlencoding::encode(mc_version),
                urlencoding::encode(loader_version)
            );
            let text = client.get(&url).send().await?.error_for_status()?.text().await?;
            atomic_write(&path, text.as_bytes())?;
            Ok(Some(serde_json::from_str(&text)?))
        }
        ModLoader::NeoForge => {
            install_via_official_installer(
                app,
                client,
                storage,
                instance_id,
                format!("neoforge-{}", loader_version),
                format!(
                    "https://maven.neoforged.net/releases/net/neoforged/neoforge/{}/neoforge-{}-installer.jar",
                    loader_version, loader_version
                ),
                java_exec,
                "NeoForge",
            )
            .await
        }
        ModLoader::Forge => {
            let full_ver = format!("{}-{}", mc_version, loader_version);
            install_via_official_installer(
                app,
                client,
                storage,
                instance_id,
                format!("{}-forge-{}", mc_version, loader_version),
                format!(
                    "https://maven.minecraftforge.net/net/minecraftforge/forge/{}/forge-{}-installer.jar",
                    full_ver, full_ver
                ),
                java_exec,
                "Forge",
            )
            .await
        }
    }
}

#[allow(clippy::too_many_arguments)]
async fn install_via_official_installer(
    app: &AppHandle,
    client: &Client,
    storage: &Storage,
    instance_id: &str,
    expected_id: String,
    installer_url: String,
    java_exec: &Path,
    label: &str,
) -> Result<Option<VersionProfile>> {
    let profile_path = storage
        .versions_dir()
        .join(&expected_id)
        .join(format!("{}.json", expected_id));
    if profile_path.exists() {
        let raw = std::fs::read_to_string(&profile_path)?;
        return Ok(Some(serde_json::from_str(&raw)?));
    }

    let _ = app.emit(
        "download-progress",
        DownloadProgressEvent {
            task_id: format!("loader-{}", instance_id),
            instance_id: Some(instance_id.to_string()),
            stage: format!("{} installer", label),
            completed_files: 0,
            total_files: 2,
            downloaded_bytes: 0,
            total_bytes: 0,
            speed_bytes_per_sec: 0,
            active_threads: 1,
            message: format!("Downloading {} installer", label),
            done: false,
        },
    );

    let installer_path = storage
        .cache_dir()
        .join(format!("{}-installer.jar", expected_id));
    download_single_file(client, &installer_url, &installer_path, None, None)
        .await
        .with_context(|| format!("Failed to download {} installer", label))?;

    // Forge/NeoForge headless installer expects launcher_profiles.json in target root
    let profiles_json = storage.base_dir.join("launcher_profiles.json");
    if !profiles_json.exists() {
        atomic_write(&profiles_json, br#"{"profiles":{}}"#)?;
    }

    let _ = app.emit(
        "download-progress",
        DownloadProgressEvent {
            task_id: format!("loader-{}", instance_id),
            instance_id: Some(instance_id.to_string()),
            stage: format!("{} patcher", label),
            completed_files: 1,
            total_files: 2,
            downloaded_bytes: 0,
            total_bytes: 0,
            speed_bytes_per_sec: 0,
            active_threads: 1,
            message: format!("Running {} client processors", label),
            done: false,
        },
    );

    // Prefer java.exe for CLI installer output capture
    let cli_java = if java_exec
        .file_name()
        .and_then(|s| s.to_str())
        .map(|s| s.eq_ignore_ascii_case("javaw.exe"))
        .unwrap_or(false)
    {
        let sibling = java_exec.with_file_name("java.exe");
        if sibling.exists() {
            sibling
        } else {
            java_exec.to_path_buf()
        }
    } else {
        java_exec.to_path_buf()
    };

    let base_dir = storage.base_dir.clone();
    let installer_clone = installer_path.clone();
    let output = tokio::task::spawn_blocking(move || {
        let mut cmd = Command::new(&cli_java);
        cmd.arg("-jar")
            .arg(&installer_clone)
            .arg("--installClient")
            .arg(&base_dir);
        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd.output()
    })
    .await??;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        return Err(anyhow!(
            "{} installer failed (exit {:?}): {}\n{}",
            label,
            output.status.code(),
            stderr.trim(),
            stdout.lines().rev().take(6).collect::<Vec<_>>().join("\n")
        ));
    }

    let _ = app.emit(
        "download-progress",
        DownloadProgressEvent {
            task_id: format!("loader-{}", instance_id),
            instance_id: Some(instance_id.to_string()),
            stage: format!("{} ready", label),
            completed_files: 2,
            total_files: 2,
            downloaded_bytes: 0,
            total_bytes: 0,
            speed_bytes_per_sec: 0,
            active_threads: 0,
            message: format!("{} installed", label),
            done: true,
        },
    );

    // Locate generated version JSON (exact id or matching version dir)
    if profile_path.exists() {
        let raw = std::fs::read_to_string(&profile_path)?;
        return Ok(Some(serde_json::from_str(&raw)?));
    }

    // Fallback scan inside versions/ for newly generated folder matching label
    let lower_label = label.to_lowercase();
    if let Ok(entries) = std::fs::read_dir(storage.versions_dir()) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_string();
            if name.to_lowercase().contains(&lower_label)
                && expected_id
                    .split('-')
                    .last()
                    .map(|ver| name.contains(ver))
                    .unwrap_or(false)
            {
                let candidate = entry.path().join(format!("{}.json", name));
                if candidate.exists() {
                    let raw = std::fs::read_to_string(&candidate)?;
                    return Ok(Some(serde_json::from_str(&raw)?));
                }
            }
        }
    }

    Err(anyhow!(
        "{} installer finished, but profile {} was not found",
        label,
        expected_id
    ))
}
