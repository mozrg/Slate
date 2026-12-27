use crate::downloader::download_single_file;
use crate::models::{DownloadProgressEvent, JavaRuntime};
use crate::storage::Storage;
use anyhow::{anyhow, Result};
use regex::Regex;
use reqwest::Client;
use serde::Deserialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub fn required_java_major(mc_version: &str, json_major: Option<u32>) -> u32 {
    if let Some(m) = json_major {
        return m;
    }
    let parts: Vec<u32> = mc_version
        .split(|c: char| !c.is_ascii_digit())
        .filter(|s| !s.is_empty())
        .filter_map(|s| s.parse().ok())
        .collect();
    if parts.len() >= 2 && parts[0] == 1 {
        let minor = parts[1];
        let patch = parts.get(2).copied().unwrap_or(0);
        if minor >= 21 || (minor == 20 && patch >= 5) {
            return 21;
        }
        if minor >= 18 {
            return 17;
        }
        if minor == 17 {
            return 17;
        }
        return 8;
    }
    21
}

pub fn discover_java_runtimes(storage: &Storage) -> Vec<JavaRuntime> {
    let mut candidates: Vec<(PathBuf, bool)> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    let mut push_candidate = |p: PathBuf, managed: bool| {
        if p.exists() && p.is_file() {
            let key = p
                .canonicalize()
                .unwrap_or_else(|_| p.clone())
                .to_string_lossy()
                .to_lowercase();
            if seen.insert(key) {
                candidates.push((p, managed));
            }
        }
    };

    // 1. Managed runtimes inside SlateLauncher/runtimes
    let runtimes_dir = storage.runtimes_dir();
    if let Ok(entries) = std::fs::read_dir(&runtimes_dir) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() {
                push_candidate(p.join("bin").join("javaw.exe"), true);
                push_candidate(p.join("bin").join("java.exe"), true);
                if let Ok(sub_entries) = std::fs::read_dir(&p) {
                    for sub in sub_entries.flatten() {
                        push_candidate(sub.path().join("bin").join("javaw.exe"), true);
                        push_candidate(sub.path().join("bin").join("java.exe"), true);
                    }
                }
            }
        }
    }

    // 2. Common Windows JDK/JRE directories
    let search_roots = [
        r"C:\Program Files\Java",
        r"C:\Program Files\Eclipse Adoptium",
        r"C:\Program Files\AdoptOpenJDK",
        r"C:\Program Files\Microsoft",
        r"C:\Program Files\Zulu",
        r"C:\Program Files\Amazon Corretto",
        r"C:\Program Files\BellSoft",
        r"C:\Program Files\Semeru",
        r"C:\Program Files (x86)\Java",
    ];
    for root in search_roots {
        let root_path = Path::new(root);
        if let Ok(entries) = std::fs::read_dir(root_path) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_dir() {
                    let javaw = p.join("bin").join("javaw.exe");
                    let java = p.join("bin").join("java.exe");
                    if javaw.exists() {
                        push_candidate(javaw, false);
                    } else if java.exists() {
                        push_candidate(java, false);
                    }
                }
            }
        }
    }

    // 3. Official Minecraft Launcher bundled runtimes if installed
    if let Ok(local_app) = std::env::var("LOCALAPPDATA") {
        let mc_runtimes = PathBuf::from(&local_app)
            .join("Packages")
            .join("Microsoft.4297127D64EC6_8wekyb3d8bbwe")
            .join("LocalCache")
            .join("Local")
            .join("runtime");
        scan_nested_java(&mc_runtimes, &mut push_candidate);
    }

    // 4. JAVA_HOME and PATH
    if let Ok(java_home) = std::env::var("JAVA_HOME") {
        let home = PathBuf::from(java_home);
        let javaw = home.join("bin").join("javaw.exe");
        let java = home.join("bin").join("java.exe");
        if javaw.exists() {
            push_candidate(javaw, false);
        } else if java.exists() {
            push_candidate(java, false);
        }
    }

    let mut runtimes = Vec::new();
    for (path, managed) in candidates {
        if let Some(rt) = probe_java_binary(&path, managed) {
            runtimes.push(rt);
        }
    }

    runtimes.sort_by(|a, b| {
        b.major_version
            .cmp(&a.major_version)
            .then_with(|| b.is_managed.cmp(&a.is_managed))
    });
    runtimes
}

fn scan_nested_java(root: &Path, push: &mut impl FnMut(PathBuf, bool)) {
    if !root.exists() {
        return;
    }
    for entry in walkdir::WalkDir::new(root)
        .max_depth(5)
        .into_iter()
        .flatten()
    {
        if entry.file_type().is_file() {
            if let Some(name) = entry.path().file_name().and_then(|n| n.to_str()) {
                if name.eq_ignore_ascii_case("javaw.exe") {
                    push(entry.path().to_path_buf(), false);
                }
            }
        }
    }
}

pub fn probe_java_binary(path: &Path, is_managed: bool) -> Option<JavaRuntime> {
    // Use java.exe sibling when probing version so stderr prints properly on Windows
    let probe_path = if path
        .file_name()
        .and_then(|s| s.to_str())
        .map(|s| s.eq_ignore_ascii_case("javaw.exe"))
        .unwrap_or(false)
    {
        let sibling = path.with_file_name("java.exe");
        if sibling.exists() {
            sibling
        } else {
            path.to_path_buf()
        }
    } else {
        path.to_path_buf()
    };

    let mut cmd = Command::new(&probe_path);
    cmd.arg("-version");
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let out = cmd.output().ok()?;
    let text = format!(
        "{}\n{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    );
    let version_re = Regex::new(r#"version "([^"]+)""#).ok()?;
    let version = version_re
        .captures(&text)
        .and_then(|c| c.get(1))
        .map(|m| m.as_str().to_string())?;

    let major_version = parse_major_version(&version);
    let lower = text.to_lowercase();
    let vendor = if lower.contains("temurin") || lower.contains("adoptium") {
        "Eclipse Temurin"
    } else if lower.contains("microsoft") {
        "Microsoft OpenJDK"
    } else if lower.contains("zulu") {
        "Azul Zulu"
    } else if lower.contains("corretto") {
        "Amazon Corretto"
    } else if lower.contains("graal") {
        "GraalVM"
    } else if lower.contains("openjdk") {
        "OpenJDK"
    } else {
        "Oracle Java"
    }
    .to_string();

    let arch = if lower.contains("64-bit") || lower.contains("amd64") || lower.contains("x86_64") {
        "x64"
    } else if lower.contains("aarch64") || lower.contains("arm64") {
        "arm64"
    } else {
        "x86"
    }
    .to_string();

    Some(JavaRuntime {
        path: path.to_string_lossy().to_string(),
        version,
        major_version,
        vendor,
        arch,
        is_managed,
    })
}

fn parse_major_version(ver: &str) -> u32 {
    let parts: Vec<&str> = ver.split(|c| c == '.' || c == '_' || c == '-' || c == '+').collect();
    if parts.is_empty() {
        return 0;
    }
    if parts[0] == "1" && parts.len() > 1 {
        parts[1].parse().unwrap_or(8)
    } else {
        parts[0].parse().unwrap_or(0)
    }
}

pub fn select_best_java(
    runtimes: &[JavaRuntime],
    required_major: u32,
    preferred_path: Option<&str>,
) -> Option<JavaRuntime> {
    if let Some(pref) = preferred_path {
        if !pref.trim().is_empty() && Path::new(pref).exists() {
            if let Some(found) = runtimes.iter().find(|r| r.path.eq_ignore_ascii_case(pref)) {
                return Some(found.clone());
            }
            if let Some(probed) = probe_java_binary(Path::new(pref), false) {
                return Some(probed);
            }
        }
    }

    // 1. Exact major version match (prefer 64-bit)
    if let Some(exact) = runtimes
        .iter()
        .find(|r| r.major_version == required_major && r.arch == "x64")
        .or_else(|| runtimes.iter().find(|r| r.major_version == required_major))
    {
        return Some(exact.clone());
    }

    // 2. For Java 17/21, higher compatible LTS is usually fine (e.g. JDK 21 runs MC 1.18-1.21)
    if required_major >= 17 {
        if let Some(newer) = runtimes
            .iter()
            .filter(|r| r.major_version >= required_major && r.arch == "x64")
            .min_by_key(|r| r.major_version)
        {
            return Some(newer.clone());
        }
    }

    // 3. Fallback to closest available
    runtimes.first().cloned()
}

#[derive(Deserialize)]
struct AdoptiumAsset {
    binary: AdoptiumBinary,
}

#[derive(Deserialize)]
struct AdoptiumBinary {
    package: AdoptiumPackage,
}

#[derive(Deserialize)]
struct AdoptiumPackage {
    link: String,
    size: u64,
}

pub async fn download_temurin_jre(
    app: &AppHandle,
    client: &Client,
    storage: &Storage,
    major: u32,
) -> Result<JavaRuntime> {
    let url = format!(
        "https://api.adoptium.net/v3/assets/latest/{}/hotspot?architecture=x64&image_type=jre&os=windows&vendor=eclipse",
        major
    );
    let assets: Vec<AdoptiumAsset> = client.get(&url).send().await?.json().await?;
    let pkg = &assets
        .first()
        .ok_or_else(|| anyhow!("No Temurin JRE {} release found for Windows x64", major))?
        .binary
        .package;

    let zip_path = storage.cache_dir().join(format!("temurin-{}.zip", major));
    let total_size = pkg.size;
    let downloaded = Arc::new(AtomicU64::new(0));
    let app_clone = app.clone();
    let dl_clone = downloaded.clone();
    let task_id = format!("java-{}", major);
    let task_clone = task_id.clone();

    let cb: Arc<dyn Fn(u64) + Send + Sync> = Arc::new(move |n| {
        let cur = dl_clone.fetch_add(n, Ordering::Relaxed) + n;
        let _ = app_clone.emit(
            "download-progress",
            DownloadProgressEvent {
                task_id: task_clone.clone(),
                instance_id: None,
                stage: format!("Java {}", major),
                completed_files: 0,
                total_files: 1,
                downloaded_bytes: cur,
                total_bytes: total_size.max(cur),
                speed_bytes_per_sec: 0,
                active_threads: 1,
                message: format!("Eclipse Temurin JRE {}", major),
                done: false,
            },
        );
    });

    download_single_file(client, &pkg.link, &zip_path, None, Some(cb)).await?;

    let target_dir = storage.runtimes_dir().join(format!("temurin-{}", major));
    if target_dir.exists() {
        let _ = std::fs::remove_dir_all(&target_dir);
    }
    std::fs::create_dir_all(&target_dir)?;

    let zip_for_extract = zip_path.clone();
    let out_dir = target_dir.clone();
    tokio::task::spawn_blocking(move || -> Result<()> {
        let file = std::fs::File::open(&zip_for_extract)?;
        let mut archive = zip::ZipArchive::new(file)?;
        for i in 0..archive.len() {
            let mut entry = archive.by_index(i)?;
            let Some(enclosed) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
                continue;
            };
            let out_path = out_dir.join(enclosed);
            if entry.is_dir() {
                std::fs::create_dir_all(&out_path)?;
            } else {
                if let Some(parent) = out_path.parent() {
                    std::fs::create_dir_all(parent)?;
                }
                let mut out_file = std::fs::File::create(&out_path)?;
                std::io::copy(&mut entry, &mut out_file)?;
            }
        }
        Ok(())
    })
    .await??;

    std::fs::write(target_dir.join(".slate-managed"),"1")?;
    let _ = std::fs::remove_file(&zip_path);

    let _ = app.emit(
        "download-progress",
        DownloadProgressEvent {
            task_id,
            instance_id: None,
            stage: format!("Java {}", major),
            completed_files: 1,
            total_files: 1,
            downloaded_bytes: total_size,
            total_bytes: total_size,
            speed_bytes_per_sec: 0,
            active_threads: 0,
            message: format!("Temurin {} ready", major),
            done: true,
        },
    );

    let runtimes = discover_java_runtimes(storage);
    runtimes
        .into_iter()
        .find(|r| r.is_managed && r.major_version == major)
        .ok_or_else(|| anyhow!("Extracted Java {} runtime not found", major))
}
