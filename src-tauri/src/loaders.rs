use crate::downloader::{download_single_file, verify_sha1_sync};
use crate::models::{DownloadProgressEvent, LoaderVersionOption, ModLoader};
use crate::mojang::{maven_coord_to_path, LibraryEntry, VersionProfile};
use crate::storage::{atomic_write, Storage};
use anyhow::{anyhow, Context, Result};
use regex::Regex;
use reqwest::Client;
use serde::Deserialize;
use std::collections::HashMap;
use std::io::Read;
use std::path::Path;
use std::process::Command;
use std::sync::Arc;
use std::time::{Duration, SystemTime};
use tauri::{AppHandle, Emitter};
use tokio::sync::Semaphore;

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

#[derive(Deserialize)]
struct InstallProfile {
    #[serde(default)]
    libraries: Vec<LibraryEntry>,
}

fn read_fresh_cache(path: &Path, max_age_secs: u64) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    let modified = meta.modified().ok()?;
    let elapsed = SystemTime::now().duration_since(modified).ok()?;
    if elapsed.as_secs() <= max_age_secs {
        std::fs::read_to_string(path).ok()
    } else {
        None
    }
}

async fn fetch_cached_text(
    client: &Client,
    storage: &Storage,
    cache_key: &str,
    url: &str,
    ttl_secs: u64,
) -> Result<String> {
    let cache_dir = storage.cache_dir().join("loaders");
    let _ = std::fs::create_dir_all(&cache_dir);
    let path = cache_dir.join(cache_key);

    if let Some(cached) = read_fresh_cache(&path, ttl_secs) {
        return Ok(cached);
    }

    match client
        .get(url)
        .timeout(Duration::from_secs(12))
        .send()
        .await
    {
        Ok(resp) if resp.status().is_success() => {
            let text = resp.text().await?;
            let _ = atomic_write(&path, text.as_bytes());
            Ok(text)
        }
        Ok(resp) => {
            if let Ok(stale) = std::fs::read_to_string(&path) {
                return Ok(stale);
            }
            Err(anyhow!("HTTP {} from {}", resp.status(), url))
        }
        Err(e) => {
            if let Ok(stale) = std::fs::read_to_string(&path) {
                return Ok(stale);
            }
            Err(e.into())
        }
    }
}

pub async fn fetch_loader_versions(
    client: &Client,
    storage: &Storage,
    loader: &ModLoader,
    mc_version: &str,
) -> Result<Vec<LoaderVersionOption>> {
    match loader {
        ModLoader::Vanilla => Ok(Vec::new()),
        ModLoader::Fabric => {
            let safe_mc = mc_version.replace(|c: char| !c.is_ascii_alphanumeric() && c != '.', "_");
            let url = format!(
                "https://meta.fabricmc.net/v2/versions/loader/{}",
                urlencoding::encode(mc_version)
            );
            let text = fetch_cached_text(
                client,
                storage,
                &format!("fabric-{}.json", safe_mc),
                &url,
                900,
            )
            .await?;
            let entries: Vec<FabricLoaderEntry> = serde_json::from_str(&text)?;
            Ok(entries
                .into_iter()
                .take(35)
                .map(|e| LoaderVersionOption {
                    version: e.loader.version,
                    stable: e.loader.stable,
                })
                .collect())
        }
        ModLoader::Quilt => {
            let safe_mc = mc_version.replace(|c: char| !c.is_ascii_alphanumeric() && c != '.', "_");
            let url = format!(
                "https://meta.quiltmc.org/v3/versions/loader/{}",
                urlencoding::encode(mc_version)
            );
            let text = fetch_cached_text(
                client,
                storage,
                &format!("quilt-{}.json", safe_mc),
                &url,
                900,
            )
            .await?;
            let entries: Vec<FabricLoaderEntry> = serde_json::from_str(&text)?;
            Ok(entries
                .into_iter()
                .take(35)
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
            let text = fetch_cached_text(client, storage, "neoforge-all.json", url, 1800).await?;
            let resp: NeoForgeVersionsResp = serde_json::from_str(&text)?;

            // Supports both 1.20.4 -> "20.4." / 1.21.1 -> "21.1." AND 2026+ year versions 26.1 -> "26.1."
            let prefixes = neoforge_prefixes_for_mc(mc_version);
            let mut matched: Vec<LoaderVersionOption> = resp
                .versions
                .into_iter()
                .filter(|v| prefixes.iter().any(|p| v.starts_with(p)))
                .map(|v| {
                    let stable = !v.contains("beta") && !v.contains("alpha");
                    LoaderVersionOption { version: v, stable }
                })
                .collect();
            matched.reverse();
            matched.truncate(35);
            Ok(matched)
        }
        ModLoader::Forge => {
            let mut results = Vec::new();
            // 1. Fast small JSON for recommended & latest builds
            let promos_text = fetch_cached_text(
                client,
                storage,
                "forge-promos.json",
                "https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json",
                1800,
            )
            .await
            .ok();
            let promos: Option<ForgePromotions> = promos_text
                .as_deref()
                .and_then(|s| serde_json::from_str(s).ok());

            let recommended = promos
                .as_ref()
                .and_then(|p| p.promos.get(&format!("{}-recommended", mc_version)))
                .cloned();
            let latest = promos
                .as_ref()
                .and_then(|p| p.promos.get(&format!("{}-latest", mc_version)))
                .cloned();

            // 2. Cached Maven metadata for full list
            if let Ok(xml) = fetch_cached_text(
                client,
                storage,
                "forge-maven-meta.xml",
                "https://maven.minecraftforge.net/net/minecraftforge/forge/maven-metadata.xml",
                3600,
            )
            .await
            {
                let re = Regex::new(r"<version>([^<]+)</version>")?;
                let prefix = format!("{}-", mc_version);
                let mut versions: Vec<String> = re
                    .captures_iter(&xml)
                    .filter_map(|c| c.get(1).map(|m| m.as_str().to_string()))
                    .filter(|v| v.starts_with(&prefix))
                    .map(|v| v.trim_start_matches(&prefix).to_string())
                    .collect();
                versions.reverse();
                for v in versions.into_iter().take(35) {
                    let is_rec = recommended.as_deref() == Some(v.as_str());
                    results.push(LoaderVersionOption {
                        version: v,
                        stable: is_rec,
                    });
                }
            }

            // Ensure recommended/latest appear even if Maven metadata was slow/unavailable
            if let Some(rec) = recommended {
                if !results.iter().any(|r| r.version == rec) {
                    results.insert(
                        0,
                        LoaderVersionOption {
                            version: rec,
                            stable: true,
                        },
                    );
                }
            }
            if let Some(lat) = latest {
                if !results.iter().any(|r| r.version == lat) {
                    results.push(LoaderVersionOption {
                        version: lat,
                        stable: false,
                    });
                }
            }

            Ok(results)
        }
    }
}

fn neoforge_prefixes_for_mc(mc_version: &str) -> Vec<String> {
    let parts: Vec<&str> = mc_version.split('.').collect();
    if parts.len() >= 2 && parts[0] == "1" {
        let minor = parts[1];
        let patch = parts.get(2).copied().unwrap_or("0");
        return vec![format!("{}.{}.", minor, patch)];
    }
    if parts.len() >= 2 {
        // Year-based MC versioning (e.g. 26.1 -> "26.1." or "26.1.0.")
        let mut out = vec![format!("{}.", mc_version)];
        if parts.len() == 2 {
            out.push(format!("{}.{}.", parts[0], parts[1]));
        }
        return out;
    }
    vec![format!("{}.", mc_version)]
}

#[allow(clippy::too_many_arguments)]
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

/// Pre-downloads all libraries referenced in Forge/NeoForge `install_profile.json` and `version.json`
/// using multiple resilient official mirrors (Mojang, Forge, NeoForged, Maven Central) so flaky mirrors
/// like CreeperHost never break installation.
async fn prefetch_installer_libraries(
    app: &AppHandle,
    client: &Client,
    storage: &Storage,
    instance_id: &str,
    installer_path: &Path,
    label: &str,
) -> Result<()> {
    let lib_root = storage.libraries_dir();

    // 1. Extract bundled `maven/` files + collect library specs from install_profile.json & version.json
    let installer_owned = installer_path.to_path_buf();
    let lib_root_clone = lib_root.clone();
    let libs: Vec<LibraryEntry> = tokio::task::spawn_blocking(move || -> Result<Vec<LibraryEntry>> {
        let f = std::fs::File::open(&installer_owned)?;
        let mut archive = zip::ZipArchive::new(f)?;
        let mut collected = Vec::new();

        // Extract any bundled maven/ artifacts first
        for i in 0..archive.len() {
            let Ok(mut entry) = archive.by_index(i) else {
                continue;
            };
            let name = entry.name().to_string();
            if let Some(rel) = name.strip_prefix("maven/") {
                if !rel.is_empty() && !entry.is_dir() && !rel.contains("..") {
                    let dest = lib_root_clone.join(rel);
                    if !dest.exists() {
                        if let Some(p) = dest.parent() {
                            let _ = std::fs::create_dir_all(p);
                        }
                        if let Ok(mut out_f) = std::fs::File::create(&dest) {
                            let _ = std::io::copy(&mut entry, &mut out_f);
                        }
                    }
                }
            }
        }

        if let Ok(mut entry) = archive.by_name("install_profile.json") {
            let mut s = String::new();
            if entry.read_to_string(&mut s).is_ok() {
                if let Ok(ip) = serde_json::from_str::<InstallProfile>(&s) {
                    collected.extend(ip.libraries);
                }
            }
        }
        if let Ok(mut entry) = archive.by_name("version.json") {
            let mut s = String::new();
            if entry.read_to_string(&mut s).is_ok() {
                if let Ok(vp) = serde_json::from_str::<VersionProfile>(&s) {
                    collected.extend(vp.libraries);
                }
            }
        }
        Ok(collected)
    })
    .await??;

    if libs.is_empty() {
        return Ok(());
    }

    let total = libs.len();
    let _ = app.emit(
        "download-progress",
        DownloadProgressEvent {
            task_id: format!("loader-libs-{}", instance_id),
            instance_id: Some(instance_id.to_string()),
            stage: format!("{} libraries", label),
            completed_files: 0,
            total_files: total,
            downloaded_bytes: 0,
            total_bytes: 0,
            speed_bytes_per_sec: 0,
            active_threads: 12,
            message: format!("Prefetching {} libraries", label),
            done: false,
        },
    );

    let sem = Arc::new(Semaphore::new(16));
    let mut handles = Vec::new();
    for lib in libs {
        let Some(rel) = lib
            .downloads
            .as_ref()
            .and_then(|d| d.artifact.as_ref())
            .and_then(|a| a.path.clone())
            .or_else(|| maven_coord_to_path(&lib.name))
        else {
            continue;
        };

        let dest = lib_root.join(&rel);
        let sha1 = lib
            .downloads
            .as_ref()
            .and_then(|d| d.artifact.as_ref())
            .and_then(|a| a.sha1.clone());

        if dest.exists() {
            if let Some(ref exp) = sha1 {
                if verify_sha1_sync(&dest, exp) {
                    continue;
                }
            } else {
                continue;
            }
        }

        // Build resilient mirror chain: Maven Central + Mojang + Forge + NeoForged + original URL
        let mut urls: Vec<String> = Vec::new();
        if let Some(orig) = lib
            .downloads
            .as_ref()
            .and_then(|d| d.artifact.as_ref())
            .map(|a| a.url.clone())
            .filter(|u| !u.is_empty())
        {
            urls.push(orig);
        }
        urls.push(format!("https://libraries.minecraft.net/{}", rel));
        urls.push(format!("https://maven.minecraftforge.net/{}", rel));
        urls.push(format!("https://maven.neoforged.net/releases/{}", rel));
        urls.push(format!("https://repo1.maven.org/maven2/{}", rel));

        let sem = sem.clone();
        let client = client.clone();
        handles.push(tokio::spawn(async move {
            let _permit = sem.acquire_owned().await.ok();
            for url in urls {
                if download_single_file(&client, &url, &dest, sha1.as_deref(), None)
                    .await
                    .is_ok()
                {
                    break;
                }
            }
        }));
    }

    for h in handles {
        let _ = h.await;
    }

    Ok(())
}

/// Verifies that every local/processor-generated library (`url == ""`) in a Forge/NeoForge
/// `VersionProfile` actually exists on disk (and matches its SHA-1 when specified).
/// Prevents reusing a broken partial installation where `<id>.json` was written before patching failed.
fn profile_generated_libs_valid(storage: &Storage, profile: &VersionProfile) -> bool {
    let lib_root = storage.libraries_dir();
    for lib in &profile.libraries {
        if let Some(ref dls) = lib.downloads {
            if let Some(ref art) = dls.artifact {
                if art.url.trim().is_empty() {
                    let Some(rel) = art
                        .path
                        .clone()
                        .or_else(|| maven_coord_to_path(&lib.name))
                    else {
                        continue;
                    };
                    let full = lib_root.join(&rel);
                    if !full.is_file() {
                        return false;
                    }
                    if let Ok(meta) = std::fs::metadata(&full) {
                        if meta.len() == 0 {
                            return false;
                        }
                    }
                    if let Some(ref sha1) = art.sha1 {
                        if !sha1.is_empty() && !verify_sha1_sync(&full, sha1) {
                            return false;
                        }
                    }
                }
            }
        }
    }
    true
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
        if let Ok(raw) = std::fs::read_to_string(&profile_path) {
            if let Ok(profile) = serde_json::from_str::<VersionProfile>(&raw) {
                if profile_generated_libs_valid(storage, &profile) {
                    return Ok(Some(profile));
                }
            }
        }
        // Stale or incomplete profile (e.g. missing patched client JAR) — reinstall cleanly
        let _ = std::fs::remove_file(&profile_path);
    }

    let _ = app.emit(
        "download-progress",
        DownloadProgressEvent {
            task_id: format!("loader-{}", instance_id),
            instance_id: Some(instance_id.to_string()),
            stage: format!("{} installer", label),
            completed_files: 0,
            total_files: 3,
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

    // Prefetch all libraries from resilient mirrors before invoking Forge/NeoForge installer!
    let _ = prefetch_installer_libraries(app, client, storage, instance_id, &installer_path, label).await;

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
            completed_files: 2,
            total_files: 3,
            downloaded_bytes: 0,
            total_bytes: 0,
            speed_bytes_per_sec: 0,
            active_threads: 1,
            message: format!("Running {} client processors", label),
            done: false,
        },
    );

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
        cmd.arg("-Djava.net.preferIPv4Stack=true")
            .arg("-jar")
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
            completed_files: 3,
            total_files: 3,
            downloaded_bytes: 0,
            total_bytes: 0,
            speed_bytes_per_sec: 0,
            active_threads: 0,
            message: format!("{} installed", label),
            done: true,
        },
    );

    if profile_path.exists() {
        let raw = std::fs::read_to_string(&profile_path)?;
        let profile: VersionProfile = serde_json::from_str(&raw)?;
        if !profile_generated_libs_valid(storage, &profile) {
            let _ = std::fs::remove_file(&profile_path);
            return Err(anyhow!(
                "{} installer finished, but patched client JAR was not generated. Try again.",
                label
            ));
        }
        return Ok(Some(profile));
    }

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
