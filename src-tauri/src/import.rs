use crate::downloader::{download_batch, download_single_file, DownloadItem};
use crate::models::{
    AppConfig, ContentKind, ImportResult, ImportedEntry, InstalledModMeta, Instance, ModLoader,
    ModSource, UrlInspectResult, UrlReleaseAsset,
};
use crate::mods;
use crate::storage::Storage;
use anyhow::{anyhow, Context, Result};
use regex::Regex;
use reqwest::Client;
use serde::Deserialize;
use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use tauri::AppHandle;

// ─────────────────────────────────────────────────────────────────────────────
// Local Drag-and-Drop / File Importer (.jar, .mrpack, .zip)
// ─────────────────────────────────────────────────────────────────────────────

#[derive(Deserialize)]
struct MrPackIndex {
    name: String,
    #[serde(default)]
    dependencies: HashMap<String, String>,
    #[serde(default)]
    files: Vec<MrPackFile>,
}

#[derive(Deserialize)]
struct MrPackFile {
    path: String,
    #[serde(default)]
    hashes: HashMap<String, String>,
    #[serde(default)]
    downloads: Vec<String>,
    #[serde(default, rename = "fileSize")]
    file_size: u64,
    #[serde(default)]
    env: Option<HashMap<String, String>>,
}

#[derive(Deserialize)]
struct CfPackManifest {
    name: String,
    minecraft: CfPackMinecraft,
    #[serde(default)]
    overrides: Option<String>,
}

#[derive(Deserialize)]
struct CfPackMinecraft {
    version: String,
    #[serde(default, rename = "modLoaders")]
    mod_loaders: Vec<CfPackLoader>,
}

#[derive(Deserialize)]
struct CfPackLoader {
    id: String,
    #[serde(default)]
    primary: bool,
}

pub async fn import_local_files(
    app: &AppHandle,
    client: &Client,
    storage: &Storage,
    cfg: &AppConfig,
    instance_id: Option<&str>,
    paths: Vec<String>,
    preferred_kind: Option<ContentKind>,
) -> Result<ImportResult> {
    let mut imported = Vec::new();
    let mut created_instance: Option<Instance> = None;

    for raw_path in paths {
        let path = PathBuf::from(&raw_path);
        if !path.exists() || !path.is_file() {
            continue;
        }
        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("file")
            .to_string();
        let lower = file_name.to_lowercase();

        if lower.ends_with(".mrpack") {
            let inst = install_mrpack_from_path(app, client, storage, cfg, &path).await?;
            imported.push(ImportedEntry {
                file_name,
                detected_kind: "modpack".to_string(),
                target_instance_id: Some(inst.id.clone()),
                message: inst.name.clone(),
            });
            created_instance = Some(inst);
            continue;
        }

        if lower.ends_with(".jar") {
            let inst_id = instance_id
                .ok_or_else(|| anyhow!("Create or select an instance before dropping .jar mods"))?;
            let mods_dir = storage.instance_dir(inst_id).join("mods");
            std::fs::create_dir_all(&mods_dir)?;
            let dest = mods_dir.join(&file_name);
            std::fs::copy(&path, &dest)?;

            let (name, version) = mods::inspect_jar_metadata(&dest)
                .unwrap_or_else(|| (file_name.trim_end_matches(".jar").to_string(), "local".into()));

            let mut meta_store = storage.load_mods_meta(inst_id);
            meta_store.items.insert(
                file_name.clone(),
                InstalledModMeta {
                    file_name: file_name.clone(),
                    project_id: None,
                    version_id: None,
                    name: name.clone(),
                    version,
                    author: None,
                    icon_url: None,
                    source: ModSource::Local,
                    content_kind: ContentKind::Mod,
                    installed_at: chrono::Utc::now().timestamp(),
                },
            );
            storage.save_mods_meta(inst_id, &meta_store)?;

            imported.push(ImportedEntry {
                file_name,
                detected_kind: "mod".to_string(),
                target_instance_id: Some(inst_id.to_string()),
                message: name,
            });
            continue;
        }

        if lower.ends_with(".zip") {
            let zip_kind = detect_zip_kind(&path, preferred_kind.clone());
            match zip_kind.as_str() {
                "mrpack" => {
                    let inst = install_mrpack_from_path(app, client, storage, cfg, &path).await?;
                    imported.push(ImportedEntry {
                        file_name,
                        detected_kind: "modpack".to_string(),
                        target_instance_id: Some(inst.id.clone()),
                        message: inst.name.clone(),
                    });
                    created_instance = Some(inst);
                }
                "cfpack" => {
                    let inst = install_cf_zip_pack(storage, cfg, &path)?;
                    imported.push(ImportedEntry {
                        file_name,
                        detected_kind: "modpack".to_string(),
                        target_instance_id: Some(inst.id.clone()),
                        message: inst.name.clone(),
                    });
                    created_instance = Some(inst);
                }
                kind_str => {
                    let inst_id = instance_id.ok_or_else(|| {
                        anyhow!("Create or select an instance before dropping packs")
                    })?;
                    let ck = if kind_str == "shader" {
                        ContentKind::Shader
                    } else {
                        ContentKind::Resourcepack
                    };
                    let target_dir = storage.instance_dir(inst_id).join(ck.folder_name());
                    std::fs::create_dir_all(&target_dir)?;
                    std::fs::copy(&path, target_dir.join(&file_name))?;
                    imported.push(ImportedEntry {
                        file_name: file_name.clone(),
                        detected_kind: kind_str.to_string(),
                        target_instance_id: Some(inst_id.to_string()),
                        message: file_name,
                    });
                }
            }
        }
    }

    if imported.is_empty() {
        return Err(anyhow!(
            "No supported files found (.jar, .zip, .mrpack)"
        ));
    }

    Ok(ImportResult {
        imported,
        created_instance,
    })
}

fn detect_zip_kind(path: &Path, preferred: Option<ContentKind>) -> String {
    let Ok(f) = std::fs::File::open(path) else {
        return preferred
            .map(|k| match k {
                ContentKind::Shader => "shader",
                _ => "resourcepack",
            })
            .unwrap_or("resourcepack")
            .to_string();
    };
    let Ok(mut archive) = zip::ZipArchive::new(f) else {
        return "resourcepack".to_string();
    };

    let mut has_shaders = false;
    let mut has_pack_meta = false;

    for i in 0..archive.len().min(300) {
        let Ok(entry) = archive.by_index(i) else {
            continue;
        };
        let name = entry.name();
        if name == "modrinth.index.json" {
            return "mrpack".to_string();
        }
        if name == "manifest.json" {
            return "cfpack".to_string();
        }
        if name.starts_with("shaders/") || name.contains("/shaders/") {
            has_shaders = true;
        }
        if name == "pack.mcmeta" || name.ends_with("/pack.mcmeta") {
            has_pack_meta = true;
        }
    }

    if has_shaders {
        "shader".to_string()
    } else if has_pack_meta {
        "resourcepack".to_string()
    } else if let Some(ContentKind::Shader) = preferred {
        "shader".to_string()
    } else {
        "resourcepack".to_string()
    }
}

pub async fn install_mrpack_from_path(
    app: &AppHandle,
    client: &Client,
    storage: &Storage,
    cfg: &AppConfig,
    pack_path: &Path,
) -> Result<Instance> {
    let index: MrPackIndex = {
        let f = std::fs::File::open(pack_path)?;
        let mut archive = zip::ZipArchive::new(f)?;
        let mut idx_entry = archive
            .by_name("modrinth.index.json")
            .context("Invalid .mrpack: missing modrinth.index.json")?;
        let mut raw = String::new();
        idx_entry.read_to_string(&mut raw)?;
        serde_json::from_str(&raw)?
    };

    let mc_version = index
        .dependencies
        .get("minecraft")
        .cloned()
        .ok_or_else(|| anyhow!("Modpack missing Minecraft version"))?;

    let (loader, loader_version) = if let Some(v) = index.dependencies.get("fabric-loader") {
        (ModLoader::Fabric, Some(v.clone()))
    } else if let Some(v) = index.dependencies.get("quilt-loader") {
        (ModLoader::Quilt, Some(v.clone()))
    } else if let Some(v) = index.dependencies.get("neoforge") {
        (ModLoader::NeoForge, Some(v.clone()))
    } else if let Some(v) = index.dependencies.get("forge") {
        (ModLoader::Forge, Some(v.clone()))
    } else {
        (ModLoader::Vanilla, None)
    };

    let instance_id = uuid::Uuid::new_v4().to_string();
    let instance = Instance {
        id: instance_id.clone(),
        name: index.name,
        mc_version,
        loader,
        loader_version,
        memory_mb: cfg.default_memory_mb,
        java_path: None,
        jvm_args: cfg.default_jvm_args.clone(),
        window_width: 1280,
        window_height: 720,
        created_at: chrono::Utc::now().timestamp(),
        last_played: None,
        play_time_secs: 0,
        mod_count: 0,
        is_running: false,
    };
    storage.save_instance(&instance)?;
    let inst_dir = storage.instance_dir(&instance_id);

    let mut dls = Vec::new();
    for f in index.files {
        if let Some(ref env) = f.env {
            if env.get("client").map(|s| s.as_str()) == Some("unsupported") {
                continue;
            }
        }
        let Some(url) = f.downloads.first() else {
            continue;
        };
        if f.path.contains("..") {
            continue;
        }
        dls.push(DownloadItem {
            url: url.clone(),
            path: inst_dir.join(&f.path),
            sha1: f.hashes.get("sha1").cloned(),
            size: f.file_size,
        });
    }

    download_batch(
        app,
        client,
        &format!("mrpack-{}", instance_id),
        Some(instance_id.clone()),
        "Modpack files",
        dls,
        cfg.max_concurrent_downloads,
    )
    .await?;

    let pack_owned = pack_path.to_path_buf();
    let out_dir = inst_dir.clone();
    tokio::task::spawn_blocking(move || -> Result<()> {
        let f = std::fs::File::open(&pack_owned)?;
        let mut archive = zip::ZipArchive::new(f)?;
        for i in 0..archive.len() {
            let mut entry = archive.by_index(i)?;
            let name = entry.name().to_string();
            let rel = if let Some(r) = name.strip_prefix("overrides/") {
                r
            } else if let Some(r) = name.strip_prefix("client-overrides/") {
                r
            } else {
                continue;
            };
            if rel.is_empty() || rel.contains("..") {
                continue;
            }
            let dest = out_dir.join(rel);
            if entry.is_dir() {
                std::fs::create_dir_all(&dest)?;
            } else {
                if let Some(p) = dest.parent() {
                    std::fs::create_dir_all(p)?;
                }
                let mut out_f = std::fs::File::create(&dest)?;
                std::io::copy(&mut entry, &mut out_f)?;
            }
        }
        Ok(())
    })
    .await??;

    storage.load_instance(&instance_id)
}

fn install_cf_zip_pack(storage: &Storage, cfg: &AppConfig, pack_path: &Path) -> Result<Instance> {
    let manifest: CfPackManifest = {
        let f = std::fs::File::open(pack_path)?;
        let mut archive = zip::ZipArchive::new(f)?;
        let mut entry = archive.by_name("manifest.json")?;
        let mut raw = String::new();
        entry.read_to_string(&mut raw)?;
        serde_json::from_str(&raw)?
    };

    let primary_loader = manifest
        .minecraft
        .mod_loaders
        .iter()
        .find(|l| l.primary)
        .or_else(|| manifest.minecraft.mod_loaders.first());

    let (loader, loader_version) = match primary_loader {
        Some(l) if l.id.starts_with("fabric-") => (
            ModLoader::Fabric,
            Some(l.id.trim_start_matches("fabric-").to_string()),
        ),
        Some(l) if l.id.starts_with("neoforge-") => (
            ModLoader::NeoForge,
            Some(l.id.trim_start_matches("neoforge-").to_string()),
        ),
        Some(l) if l.id.starts_with("forge-") => (
            ModLoader::Forge,
            Some(l.id.trim_start_matches("forge-").to_string()),
        ),
        Some(l) if l.id.starts_with("quilt-") => (
            ModLoader::Quilt,
            Some(l.id.trim_start_matches("quilt-").to_string()),
        ),
        _ => (ModLoader::Vanilla, None),
    };

    let instance_id = uuid::Uuid::new_v4().to_string();
    let instance = Instance {
        id: instance_id.clone(),
        name: manifest.name,
        mc_version: manifest.minecraft.version,
        loader,
        loader_version,
        memory_mb: cfg.default_memory_mb,
        java_path: None,
        jvm_args: cfg.default_jvm_args.clone(),
        window_width: 1280,
        window_height: 720,
        created_at: chrono::Utc::now().timestamp(),
        last_played: None,
        play_time_secs: 0,
        mod_count: 0,
        is_running: false,
    };
    storage.save_instance(&instance)?;

    let overrides_prefix = format!("{}/", manifest.overrides.unwrap_or_else(|| "overrides".into()).trim_end_matches('/'));
    let inst_dir = storage.instance_dir(&instance_id);
    let f = std::fs::File::open(pack_path)?;
    let mut archive = zip::ZipArchive::new(f)?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i)?;
        let name = entry.name().to_string();
        let Some(rel) = name.strip_prefix(&overrides_prefix) else {
            continue;
        };
        if rel.is_empty() || rel.contains("..") {
            continue;
        }
        let dest = inst_dir.join(rel);
        if entry.is_dir() {
            std::fs::create_dir_all(&dest)?;
        } else {
            if let Some(p) = dest.parent() {
                std::fs::create_dir_all(p)?;
            }
            let mut out_f = std::fs::File::create(&dest)?;
            std::io::copy(&mut entry, &mut out_f)?;
        }
    }

    storage.load_instance(&instance_id)
}

// ─────────────────────────────────────────────────────────────────────────────
// Add-by-URL Inspector & Installer (GitHub, Modrinth, Direct URLs)
// ─────────────────────────────────────────────────────────────────────────────

#[derive(Deserialize)]
struct GhRelease {
    tag_name: String,
    name: Option<String>,
    #[serde(default)]
    assets: Vec<GhAsset>,
}

#[derive(Deserialize)]
struct GhAsset {
    name: String,
    browser_download_url: String,
    size: u64,
}

#[derive(Deserialize)]
struct ModrinthProjectLookup {
    id: String,
    title: String,
    description: String,
    project_type: String,
}

pub async fn inspect_url_source(client: &Client, raw_url: &str) -> Result<UrlInspectResult> {
    let url = raw_url.trim();
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err(anyhow!("Enter a valid http:// or https:// URL"));
    }

    // 1. Direct downloadable file (.jar / .mrpack / .zip)
    let path_without_query = url.split('?').next().unwrap_or(url);
    let lower_path = path_without_query.to_lowercase();
    if lower_path.ends_with(".jar") || lower_path.ends_with(".mrpack") || lower_path.ends_with(".zip") {
        let file_name = path_without_query
            .rsplit('/')
            .next()
            .unwrap_or("download.jar")
            .to_string();
        let detected_kind = if lower_path.ends_with(".mrpack") {
            "modpack"
        } else if lower_path.ends_with(".jar") {
            "mod"
        } else {
            "resourcepack"
        }
        .to_string();

        return Ok(UrlInspectResult {
            provider: if url.contains("github.com") {
                "github".to_string()
            } else {
                "direct".to_string()
            },
            title: file_name.clone(),
            subtitle: url.to_string(),
            version: None,
            project_id: None,
            content_kind: detected_kind.clone(),
            assets: vec![UrlReleaseAsset {
                name: file_name,
                download_url: url.to_string(),
                size: 0,
                recommended: true,
                detected_kind,
            }],
        });
    }

    // 2. Modrinth project URL: https://modrinth.com/{type}/{slug}
    let mr_re = Regex::new(r"modrinth\.com/(mod|modpack|resourcepack|shader|plugin|datapack)/([^/?#]+)")?;
    if let Some(caps) = mr_re.captures(url) {
        let slug = &caps[2];
        let proj: ModrinthProjectLookup = client
            .get(format!("https://api.modrinth.com/v2/project/{}", urlencoding::encode(slug)))
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;

        return Ok(UrlInspectResult {
            provider: "modrinth".to_string(),
            title: proj.title,
            subtitle: proj.description,
            version: None,
            project_id: Some(proj.id),
            content_kind: proj.project_type,
            assets: Vec::new(),
        });
    }

    // 3. GitHub repo or release tag URL: https://github.com/{owner}/{repo}[/releases/tag/{tag}]
    let gh_re = Regex::new(r"github\.com/([^/]+)/([^/?#]+)(?:/releases/tag/([^/?#]+))?")?;
    if let Some(caps) = gh_re.captures(url) {
        let owner = &caps[1];
        let repo = caps[2].trim_end_matches(".git");
        let api_url = if let Some(tag) = caps.get(3) {
            format!(
                "https://api.github.com/repos/{}/{}/releases/tags/{}",
                owner,
                repo,
                urlencoding::encode(tag.as_str())
            )
        } else {
            format!(
                "https://api.github.com/repos/{}/{}/releases/latest",
                owner, repo
            )
        };

        let resp = client
            .get(&api_url)
            .header("Accept", "application/vnd.github+json")
            .send()
            .await?;

        if !resp.status().is_success() {
            return Err(anyhow!(
                "No published GitHub release found for {}/{} (HTTP {})",
                owner,
                repo,
                resp.status()
            ));
        }

        let rel: GhRelease = resp.json().await?;
        let mut assets: Vec<UrlReleaseAsset> = rel
            .assets
            .into_iter()
            .filter(|a| {
                let l = a.name.to_lowercase();
                l.ends_with(".jar") || l.ends_with(".mrpack") || l.ends_with(".zip")
            })
            .map(|a| {
                let l = a.name.to_lowercase();
                let is_dev = l.contains("-sources")
                    || l.contains("-javadoc")
                    || l.contains("-dev.")
                    || l.contains("-api.");
                let kind = if l.ends_with(".mrpack") {
                    "modpack"
                } else if l.ends_with(".jar") {
                    "mod"
                } else {
                    "resourcepack"
                }
                .to_string();
                UrlReleaseAsset {
                    name: a.name,
                    download_url: a.browser_download_url,
                    size: a.size,
                    recommended: !is_dev,
                    detected_kind: kind,
                }
            })
            .collect();

        // Sort recommended assets first
        assets.sort_by(|a, b| b.recommended.cmp(&a.recommended));

        if assets.is_empty() {
            return Err(anyhow!(
                "Release {} in {}/{} contains no .jar, .mrpack, or .zip files",
                rel.tag_name,
                owner,
                repo
            ));
        }

        let primary_kind = assets[0].detected_kind.clone();
        return Ok(UrlInspectResult {
            provider: "github".to_string(),
            title: rel.name.filter(|s| !s.trim().is_empty()).unwrap_or_else(|| format!("{}/{}", owner, repo)),
            subtitle: format!("{}/{} · {}", owner, repo, rel.tag_name),
            version: Some(rel.tag_name),
            project_id: None,
            content_kind: primary_kind,
            assets,
        });
    }

    Err(anyhow!(
        "Unsupported URL. Paste a GitHub repo/release link, Modrinth link, or direct .jar/.zip/.mrpack URL"
    ))
}

#[allow(clippy::too_many_arguments)]
pub async fn install_from_url(
    app: &AppHandle,
    client: &Client,
    storage: &Storage,
    cfg: &AppConfig,
    instance_id: Option<&str>,
    url: &str,
    asset_url: Option<&str>,
    preferred_kind: Option<ContentKind>,
) -> Result<ImportResult> {
    let info = inspect_url_source(client, url).await?;

    // Modrinth URL path
    if info.provider == "modrinth" {
        let project_id = info
            .project_id
            .ok_or_else(|| anyhow!("Missing Modrinth project ID"))?;
        if info.content_kind == "modpack" {
            let inst = mods::install_modrinth_modpack(
                app,
                client,
                storage,
                &project_id,
                None,
                cfg.default_memory_mb,
                &cfg.default_jvm_args,
                cfg.max_concurrent_downloads,
            )
            .await?;
            return Ok(ImportResult {
                imported: vec![ImportedEntry {
                    file_name: inst.name.clone(),
                    detected_kind: "modpack".to_string(),
                    target_instance_id: Some(inst.id.clone()),
                    message: inst.name.clone(),
                }],
                created_instance: Some(inst),
            });
        } else {
            let inst_id = instance_id
                .ok_or_else(|| anyhow!("Select an instance to install this Modrinth project"))?;
            let ck = match info.content_kind.as_str() {
                "resourcepack" => ContentKind::Resourcepack,
                "shader" => ContentKind::Shader,
                _ => ContentKind::Mod,
            };
            let res = mods::install_modrinth_mod(
                client,
                storage,
                inst_id,
                &project_id,
                None,
                ck,
                Some(info.title.clone()),
                None,
                None,
            )
            .await?;
            return Ok(ImportResult {
                imported: res
                    .installed_files
                    .into_iter()
                    .map(|f| ImportedEntry {
                        file_name: f,
                        detected_kind: info.content_kind.clone(),
                        target_instance_id: Some(inst_id.to_string()),
                        message: info.title.clone(),
                    })
                    .collect(),
                created_instance: None,
            });
        }
    }

    // GitHub release asset or direct file download
    let chosen_url = asset_url
        .map(|s| s.to_string())
        .or_else(|| info.assets.first().map(|a| a.download_url.clone()))
        .ok_or_else(|| anyhow!("No downloadable asset found"))?;

    let raw_file_name = chosen_url
        .split('?')
        .next()
        .unwrap_or(&chosen_url)
        .rsplit('/')
        .next()
        .unwrap_or("download.jar");
    let decoded_name = urlencoding::decode(raw_file_name)
        .map(|s| s.into_owned())
        .unwrap_or_else(|_| raw_file_name.to_string());

    let tmp_path = storage.cache_dir().join(&decoded_name);
    download_single_file(client, &chosen_url, &tmp_path, None, None).await?;

    let res = import_local_files(
        app,
        client,
        storage,
        cfg,
        instance_id,
        vec![tmp_path.to_string_lossy().to_string()],
        preferred_kind,
    )
    .await;

    let _ = std::fs::remove_file(&tmp_path);
    res
}
