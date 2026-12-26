use crate::downloader::DownloadItem;
use crate::models::MinecraftVersionSummary;
use crate::storage::{atomic_write, Storage};
use anyhow::{anyhow, Context, Result};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

const VERSION_MANIFEST_URL: &str =
    "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct VersionManifest {
    pub latest: LatestVersions,
    pub versions: Vec<ManifestVersionEntry>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct LatestVersions {
    pub release: String,
    pub snapshot: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ManifestVersionEntry {
    pub id: String,
    #[serde(rename = "type")]
    pub version_type: String,
    pub url: String,
    #[serde(rename = "releaseTime")]
    pub release_time: String,
    pub sha1: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct VersionProfile {
    pub id: String,
    #[serde(rename = "inheritsFrom")]
    pub inherits_from: Option<String>,
    #[serde(rename = "mainClass")]
    pub main_class: Option<String>,
    #[serde(rename = "type")]
    pub version_type: Option<String>,
    #[serde(rename = "assetIndex")]
    pub asset_index: Option<AssetIndexRef>,
    pub assets: Option<String>,
    pub downloads: Option<VersionDownloads>,
    #[serde(default)]
    pub libraries: Vec<LibraryEntry>,
    pub arguments: Option<VersionArguments>,
    #[serde(rename = "minecraftArguments")]
    pub minecraft_arguments: Option<String>,
    #[serde(rename = "javaVersion")]
    pub java_version: Option<JavaVersionRef>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct JavaVersionRef {
    pub component: Option<String>,
    #[serde(rename = "majorVersion")]
    pub major_version: u32,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct AssetIndexRef {
    pub id: String,
    pub sha1: String,
    pub size: u64,
    #[serde(rename = "totalSize")]
    pub total_size: Option<u64>,
    pub url: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct VersionDownloads {
    pub client: Option<DownloadArtifact>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct DownloadArtifact {
    pub path: Option<String>,
    pub sha1: Option<String>,
    #[serde(default)]
    pub size: u64,
    pub url: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct LibraryEntry {
    pub name: String,
    pub url: Option<String>,
    pub downloads: Option<LibraryDownloads>,
    pub natives: Option<HashMap<String, String>>,
    pub rules: Option<Vec<Rule>>,
    pub extract: Option<ExtractRule>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct LibraryDownloads {
    pub artifact: Option<DownloadArtifact>,
    pub classifiers: Option<HashMap<String, DownloadArtifact>>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ExtractRule {
    pub exclude: Option<Vec<String>>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Rule {
    pub action: String,
    pub os: Option<OsRule>,
    pub features: Option<HashMap<String, bool>>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct OsRule {
    pub name: Option<String>,
    pub arch: Option<String>,
    pub version: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct VersionArguments {
    #[serde(default)]
    pub game: Vec<Value>,
    #[serde(default)]
    pub jvm: Vec<Value>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AssetIndexFile {
    pub objects: HashMap<String, AssetObject>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AssetObject {
    pub hash: String,
    pub size: u64,
}

pub async fn fetch_version_manifest(
    client: &Client,
    storage: &Storage,
    include_snapshots: bool,
) -> Result<Vec<MinecraftVersionSummary>> {
    let cache_path = storage.cache_dir().join("version_manifest_v2.json");

    let manifest: VersionManifest = match client.get(VERSION_MANIFEST_URL).send().await {
        Ok(resp) if resp.status().is_success() => {
            let text = resp.text().await?;
            let _ = atomic_write(&cache_path, text.as_bytes());
            serde_json::from_str(&text)?
        }
        _ => {
            let cached = std::fs::read_to_string(&cache_path)
                .context("Unable to fetch Mojang version manifest and no local cache found")?;
            serde_json::from_str(&cached)?
        }
    };

    let mut out = Vec::new();
    for v in manifest.versions {
        if include_snapshots || v.version_type == "release" {
            out.push(MinecraftVersionSummary {
                id: v.id,
                version_type: v.version_type,
                release_time: v.release_time,
                url: v.url,
            });
        }
    }
    Ok(out)
}

pub async fn fetch_vanilla_profile(
    client: &Client,
    storage: &Storage,
    mc_version: &str,
) -> Result<VersionProfile> {
    let version_dir = storage.versions_dir().join(mc_version);
    let json_path = version_dir.join(format!("{}.json", mc_version));
    if json_path.exists() {
        if let Ok(raw) = std::fs::read_to_string(&json_path) {
            if let Ok(profile) = serde_json::from_str::<VersionProfile>(&raw) {
                return Ok(profile);
            }
        }
    }

    let manifest_list = fetch_version_manifest(client, storage, true).await?;
    let entry = manifest_list
        .into_iter()
        .find(|v| v.id == mc_version)
        .ok_or_else(|| anyhow!("Minecraft version {} not found in manifest", mc_version))?;

    let text = client
        .get(&entry.url)
        .send()
        .await?
        .error_for_status()?
        .text()
        .await?;
    atomic_write(&json_path, text.as_bytes())?;
    let profile: VersionProfile = serde_json::from_str(&text)?;
    Ok(profile)
}

pub fn current_os_name() -> &'static str {
    #[cfg(target_os = "windows")]
    {
        "windows"
    }
    #[cfg(target_os = "macos")]
    {
        "osx"
    }
    #[cfg(target_os = "linux")]
    {
        "linux"
    }
}

pub fn rules_allow(rules: Option<&[Rule]>, custom_res: bool) -> bool {
    let Some(rules) = rules else {
        return true;
    };
    if rules.is_empty() {
        return true;
    }

    let os_name = current_os_name();
    let arch = if cfg!(target_arch = "x86_64") {
        "x86_64"
    } else if cfg!(target_arch = "aarch64") {
        "arm64"
    } else {
        "x86"
    };

    let mut allowed = false;
    for rule in rules {
        let mut matched = true;
        if let Some(ref os) = rule.os {
            if let Some(ref name) = os.name {
                if name != os_name {
                    matched = false;
                }
            }
            if let Some(ref req_arch) = os.arch {
                if req_arch == "x86" && arch != "x86" {
                    matched = false;
                } else if req_arch == "arm64" && arch != "arm64" {
                    matched = false;
                }
            }
        }
        if let Some(ref features) = rule.features {
            for (k, v) in features {
                let actual = match k.as_str() {
                    "has_custom_resolution" => custom_res,
                    _ => false,
                };
                if actual != *v {
                    matched = false;
                }
            }
        }
        if matched {
            allowed = rule.action == "allow";
        }
    }
    allowed
}

/// Converts Maven coordinate `group:artifact:version[:classifier][@ext]` into relative path.
pub fn maven_coord_to_path(coord: &str) -> Option<String> {
    let (base, ext) = match coord.split_once('@') {
        Some((b, e)) => (b, e),
        None => (coord, "jar"),
    };
    let parts: Vec<&str> = base.split(':').collect();
    if parts.len() < 3 {
        return None;
    }
    let group_path = parts[0].replace('.', "/");
    let artifact = parts[1];
    let version = parts[2];
    let file = if parts.len() >= 4 {
        format!("{}-{}-{}.{}", artifact, version, parts[3], ext)
    } else {
        format!("{}-{}.{}", artifact, version, ext)
    };
    Some(format!("{}/{}/{}/{}", group_path, artifact, version, file))
}

/// Canonical library key `group:artifact[:classifier]` used to deduplicate classpath entries.
pub fn maven_dedup_key(coord: &str) -> String {
    let base = coord.split('@').next().unwrap_or(coord);
    let parts: Vec<&str> = base.split(':').collect();
    if parts.len() >= 4 {
        format!("{}:{}:{}", parts[0], parts[1], parts[3])
    } else if parts.len() >= 2 {
        format!("{}:{}", parts[0], parts[1])
    } else {
        coord.to_string()
    }
}

/// Filters out mismatched-architecture native artifacts (e.g., Mojang 26.2 ships
/// `natives-windows`, `natives-windows-arm64`, and `natives-windows-x86` all under `os.name=windows`).
fn matches_current_arch_classifier(coord: &str) -> bool {
    let lower = coord.to_lowercase();
    let is_arm64_lib = lower.ends_with("-arm64") || lower.ends_with("-aarch_64") || lower.ends_with("-aarch64");
    let is_x86_32_lib = lower.ends_with("-x86");
    let is_x86_64_lib = lower.ends_with("-x86_64") || lower.ends_with("-amd64");

    #[cfg(target_arch = "x86_64")]
    {
        if is_arm64_lib || is_x86_32_lib {
            return false;
        }
        let _ = is_x86_64_lib;
        true
    }
    #[cfg(target_arch = "aarch64")]
    {
        if is_x86_32_lib || is_x86_64_lib {
            return false;
        }
        // On ARM64, skip unsuffixed x64 natives if an ARM64 build exists? Keep plain natives unless explicitly x86/x86_64
        let _ = is_arm64_lib;
        true
    }
    #[cfg(not(any(target_arch = "x86_64", target_arch = "aarch64")))]
    {
        if is_arm64_lib || is_x86_64_lib {
            return false;
        }
        let _ = is_x86_32_lib;
        true
    }
}

pub fn resolve_library_downloads(
    storage: &Storage,
    libraries: &[LibraryEntry],
) -> (Vec<DownloadItem>, Vec<(String, PathBuf)>, Vec<PathBuf>) {
    let lib_root = storage.libraries_dir();
    let mut downloads = Vec::new();
    let mut classpath_entries: Vec<(String, PathBuf)> = Vec::new();
    let mut native_jars: Vec<PathBuf> = Vec::new();
    let os_name = current_os_name();

    for lib in libraries {
        if !rules_allow(lib.rules.as_deref(), false) {
            continue;
        }
        if !matches_current_arch_classifier(&lib.name) {
            continue;
        }

        // Primary artifact
        if let Some(ref dls) = lib.downloads {
            if let Some(ref art) = dls.artifact {
                let rel = art
                    .path
                    .clone()
                    .or_else(|| maven_coord_to_path(&lib.name))
                    .unwrap_or_default();
                if !rel.is_empty() {
                    let full = lib_root.join(&rel);
                    if !art.url.is_empty() {
                        downloads.push(DownloadItem {
                            url: art.url.clone(),
                            path: full.clone(),
                            sha1: art.sha1.clone(),
                            size: art.size,
                        });
                    }
                    if lib.natives.is_none() {
                        classpath_entries.push((maven_dedup_key(&lib.name), full));
                    }
                }
            }

            // Classifiers / natives (older MC versions like 1.8 - 1.18)
            if let Some(ref natives_map) = lib.natives {
                if let Some(raw_classifier) = natives_map.get(os_name) {
                    let classifier = raw_classifier.replace("${arch}", "64");
                    if let Some(ref classifiers) = dls.classifiers {
                        if let Some(native_art) = classifiers.get(&classifier) {
                            let rel = native_art
                                .path
                                .clone()
                                .or_else(|| {
                                    maven_coord_to_path(&format!("{}:{}", lib.name, classifier))
                                })
                                .unwrap_or_default();
                            if !rel.is_empty() {
                                let full = lib_root.join(&rel);
                                if !native_art.url.is_empty() {
                                    downloads.push(DownloadItem {
                                        url: native_art.url.clone(),
                                        path: full.clone(),
                                        sha1: native_art.sha1.clone(),
                                        size: native_art.size,
                                    });
                                }
                                native_jars.push(full);
                            }
                        }
                    }
                }
            }
        } else if let Some(rel) = maven_coord_to_path(&lib.name) {
            // Fabric / Quilt / Forge style library with base `url`
            let base_url = lib
                .url
                .as_deref()
                .unwrap_or("https://libraries.minecraft.net/");
            let full_url = format!("{}/{}", base_url.trim_end_matches('/'), rel);
            let full_path = lib_root.join(&rel);
            downloads.push(DownloadItem {
                url: full_url,
                path: full_path.clone(),
                sha1: None,
                size: 0,
            });
            classpath_entries.push((maven_dedup_key(&lib.name), full_path));
        }

        // Modern MC 1.19+ ships natives as separate artifact libs ending with `:natives-windows`
        if lib.name.contains(&format!("natives-{}", os_name)) {
            if let Some(rel) = lib
                .downloads
                .as_ref()
                .and_then(|d| d.artifact.as_ref())
                .and_then(|a| a.path.clone())
                .or_else(|| maven_coord_to_path(&lib.name))
            {
                let full = lib_root.join(rel);
                if !native_jars.contains(&full) {
                    native_jars.push(full);
                }
            }
        }
    }

    (downloads, classpath_entries, native_jars)
}

pub async fn resolve_asset_downloads(
    client: &Client,
    storage: &Storage,
    asset_index: &AssetIndexRef,
) -> Result<Vec<DownloadItem>> {
    let indexes_dir = storage.assets_dir().join("indexes");
    let index_path = indexes_dir.join(format!("{}.json", asset_index.id));

    let raw = if index_path.exists() {
        std::fs::read_to_string(&index_path)?
    } else {
        let text = client
            .get(&asset_index.url)
            .send()
            .await?
            .error_for_status()?
            .text()
            .await?;
        atomic_write(&index_path, text.as_bytes())?;
        text
    };

    let parsed: AssetIndexFile = serde_json::from_str(&raw)?;
    let objects_dir = storage.assets_dir().join("objects");
    let mut items = Vec::with_capacity(parsed.objects.len());

    for obj in parsed.objects.values() {
        if obj.hash.len() < 2 {
            continue;
        }
        let prefix = &obj.hash[0..2];
        let dest = objects_dir.join(prefix).join(&obj.hash);
        let url = format!(
            "https://resources.download.minecraft.net/{}/{}",
            prefix, obj.hash
        );
        items.push(DownloadItem {
            url,
            path: dest,
            sha1: Some(obj.hash.clone()),
            size: obj.size,
        });
    }

    Ok(items)
}

pub fn extract_native_jars(native_jars: &[PathBuf], natives_dir: &Path) -> Result<()> {
    std::fs::create_dir_all(natives_dir)?;
    for jar_path in native_jars {
        if !jar_path.exists() {
            continue;
        }
        let Ok(file) = std::fs::File::open(jar_path) else {
            continue;
        };
        let Ok(mut archive) = zip::ZipArchive::new(file) else {
            continue;
        };
        for i in 0..archive.len() {
            let Ok(mut entry) = archive.by_index(i) else {
                continue;
            };
            let name = entry.name().to_string();
            if entry.is_dir()
                || name.starts_with("META-INF/")
                || name.ends_with(".git")
                || name.ends_with(".sha1")
            {
                continue;
            }
            let lower = name.to_lowercase();
            let is_native = lower.ends_with(".dll")
                || lower.ends_with(".so")
                || lower.ends_with(".dylib")
                || lower.ends_with(".jnilib");
            if !is_native {
                continue;
            }
            if let Some(file_name) = Path::new(&name).file_name() {
                let out_path = natives_dir.join(file_name);
                if let Ok(mut out_file) = std::fs::File::create(&out_path) {
                    let _ = std::io::copy(&mut entry, &mut out_file);
                }
            }
        }
    }
    Ok(())
}

pub fn collect_arguments(args: &[Value], custom_res: bool) -> Vec<String> {
    let mut result = Vec::new();
    for item in args {
        match item {
            Value::String(s) => result.push(s.clone()),
            Value::Object(map) => {
                let rules: Option<Vec<Rule>> = map
                    .get("rules")
                    .and_then(|r| serde_json::from_value(r.clone()).ok());
                if !rules_allow(rules.as_deref(), custom_res) {
                    continue;
                }
                if let Some(val) = map.get("value") {
                    match val {
                        Value::String(s) => result.push(s.clone()),
                        Value::Array(arr) => {
                            for sub in arr {
                                if let Some(s) = sub.as_str() {
                                    result.push(s.to_string());
                                }
                            }
                        }
                        _ => {}
                    }
                }
            }
            _ => {}
        }
    }
    result
}
