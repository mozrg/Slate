use crate::downloader::{download_batch, download_single_file, DownloadItem};
use crate::loaders;
use crate::models::{
    AppConfig, ContentKind, ImportExecuteRequest, ImportResult, ImportedEntry, InspectedFile,
    InstalledModMeta, Instance, ModLoader, ModSource, UrlInspectResult, UrlReleaseAsset,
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

// ─────────────────────────────────────────────────────────────────────────────
// Smart Archive & File Inspector (detects folder modpacks like ARACHNID-Forge-1.20.1-Full.zip!)
// ─────────────────────────────────────────────────────────────────────────────

pub fn detect_mc_version_from_text(text: &str) -> Option<String> {
    // Matches both classic 1.20.1 / 1.16.5 / 1.21.4 and modern 26.1 / 26.2
    let re = Regex::new(r"(?:^|[^0-9])(1\.(?:7|8|9|1\d|2\d)(?:\.\d{1,2})?|2[6-9]\.\d{1,2}(?:\.\d{1,2})?)(?:[^0-9]|$)").ok()?;
    let mut counts: HashMap<String, usize> = HashMap::new();
    for cap in re.captures_iter(text) {
        if let Some(m) = cap.get(1) {
            *counts.entry(m.as_str().to_string()).or_insert(0) += 1;
        }
    }
    counts
        .into_iter()
        .max_by_key(|(_, c)| *c)
        .map(|(v, _)| v)
}

pub fn detect_loader_from_text(text: &str) -> Option<ModLoader> {
    let lower = text.to_lowercase();
    let nf = lower.matches("neoforge").count();
    let fb = lower.matches("fabric").count();
    let ql = lower.matches("quilt").count();
    // Subtract neoforge hits from forge count
    let fg = lower.matches("forge").count().saturating_sub(nf);

    let best = [
        (ModLoader::NeoForge, nf),
        (ModLoader::Fabric, fb),
        (ModLoader::Quilt, ql),
        (ModLoader::Forge, fg),
    ]
    .into_iter()
    .max_by_key(|(_, count)| *count);

    match best {
        Some((ldr, count)) if count > 0 => Some(ldr),
        _ => None,
    }
}

fn clean_pack_name(file_name: &str) -> String {
    let stem = file_name
        .trim_end_matches(".mrpack")
        .trim_end_matches(".zip")
        .trim_end_matches(".jar");
    stem.replace(['_', '-'], " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn inspect_local_files(paths: Vec<String>) -> Result<Vec<InspectedFile>> {
    let mut out = Vec::new();

    for raw in paths {
        let path = PathBuf::from(&raw);
        if !path.exists() || !path.is_file() {
            continue;
        }
        let file_name = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("file")
            .to_string();
        let size_bytes = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        let lower = file_name.to_lowercase();

        if lower.ends_with(".jar") {
            let (mod_name, mod_ver) = mods::inspect_jar_metadata(&path)
                .unwrap_or_else(|| (file_name.trim_end_matches(".jar").to_string(), String::new()));
            let label = if mod_ver.is_empty() {
                mod_name.clone()
            } else {
                format!("{} ({})", mod_name, mod_ver)
            };
            out.push(InspectedFile {
                path: raw,
                file_name: file_name.clone(),
                size_bytes,
                detected_kind: "mod".to_string(),
                is_modpack: false,
                suggested_name: mod_name,
                suggested_mc_version: detect_mc_version_from_text(&file_name),
                suggested_loader: detect_loader_from_text(&file_name),
                suggested_loader_version: None,
                mod_count: 1,
                config_count: 0,
                resourcepack_count: 0,
                shader_count: 0,
                has_options: false,
                total_entries: 1,
                sample_entries: vec![label],
            });
            continue;
        }

        if lower.ends_with(".mrpack") || lower.ends_with(".zip") {
            let inspected = inspect_zip_archive(&raw, &path, &file_name, size_bytes)?;
            out.push(inspected);
        }
    }

    if out.is_empty() {
        return Err(anyhow!("No supported files (.jar, .zip, .mrpack)"));
    }
    Ok(out)
}

fn inspect_zip_archive(
    raw: &str,
    path: &Path,
    file_name: &str,
    size_bytes: u64,
) -> Result<InspectedFile> {
    let f = std::fs::File::open(path)?;
    let mut archive = zip::ZipArchive::new(f)?;
    let total_entries = archive.len();

    let mut has_mrpack_index = false;
    let mut has_cf_manifest = false;
    let mut has_pack_mcmeta = false;
    let mut has_shaders_dir = false;
    let mut has_options = false;

    let mut mod_files: Vec<String> = Vec::new();
    let mut config_count = 0usize;
    let mut resourcepack_count = 0usize;
    let mut shader_count = 0usize;
    let mut all_names: Vec<String> = Vec::new();

    for i in 0..total_entries {
        let Ok(entry) = archive.by_index(i) else {
            continue;
        };
        let name = entry.name().replace('\\', "/");
        if name.is_empty() || name.ends_with('/') {
            if name.to_lowercase().ends_with("shaders/") {
                has_shaders_dir = true;
            }
            continue;
        }
        all_names.push(name.clone());
        let l = name.to_lowercase();

        if l == "modrinth.index.json" || l.ends_with("/modrinth.index.json") {
            has_mrpack_index = true;
        } else if l == "manifest.json" || l.ends_with("/manifest.json") {
            has_cf_manifest = true;
        } else if l == "pack.mcmeta" || l.ends_with("/pack.mcmeta") {
            // Only root-level pack.mcmeta indicates a standalone resourcepack
            if name.matches('/').count() <= 1 {
                has_pack_mcmeta = true;
            }
        } else if l == "options.txt" || l.ends_with("/options.txt") {
            has_options = true;
        }

        if (l.starts_with("mods/") || l.contains("/mods/")) && l.ends_with(".jar") {
            if let Some(jar_name) = name.rsplit('/').next() {
                mod_files.push(jar_name.to_string());
            }
        } else if l.starts_with("config/") || l.contains("/config/") {
            config_count += 1;
        } else if (l.starts_with("resourcepacks/") || l.contains("/resourcepacks/"))
            && l.ends_with(".zip")
        {
            resourcepack_count += 1;
        } else if (l.starts_with("shaderpacks/") || l.contains("/shaderpacks/"))
            && l.ends_with(".zip")
        {
            shader_count += 1;
        } else if l.starts_with("shaders/") || l.contains("/shaders/") {
            has_shaders_dir = true;
        }
    }

    // 1. Modrinth .mrpack
    if has_mrpack_index {
        let mut mr_name = clean_pack_name(file_name);
        let mut mc_ver = None;
        let mut loader = Some(ModLoader::Vanilla);
        let mut loader_ver = None;
        let mut mr_mod_count = mod_files.len();

        if let Ok(mut idx) = archive.by_name("modrinth.index.json") {
            let mut s = String::new();
            if idx.read_to_string(&mut s).is_ok() {
                if let Ok(parsed) = serde_json::from_str::<MrPackIndex>(&s) {
                    mr_name = parsed.name;
                    mc_ver = parsed.dependencies.get("minecraft").cloned();
                    mr_mod_count = parsed.files.len();
                    if let Some(v) = parsed.dependencies.get("fabric-loader") {
                        loader = Some(ModLoader::Fabric);
                        loader_ver = Some(v.clone());
                    } else if let Some(v) = parsed.dependencies.get("neoforge") {
                        loader = Some(ModLoader::NeoForge);
                        loader_ver = Some(v.clone());
                    } else if let Some(v) = parsed.dependencies.get("forge") {
                        loader = Some(ModLoader::Forge);
                        loader_ver = Some(v.clone());
                    } else if let Some(v) = parsed.dependencies.get("quilt-loader") {
                        loader = Some(ModLoader::Quilt);
                        loader_ver = Some(v.clone());
                    }
                }
            }
        }

        return Ok(InspectedFile {
            path: raw.to_string(),
            file_name: file_name.to_string(),
            size_bytes,
            detected_kind: "modrinth_pack".to_string(),
            is_modpack: true,
            suggested_name: mr_name,
            suggested_mc_version: mc_ver,
            suggested_loader: loader,
            suggested_loader_version: loader_ver,
            mod_count: mr_mod_count,
            config_count,
            resourcepack_count,
            shader_count,
            has_options,
            total_entries,
            sample_entries: all_names.into_iter().take(28).collect(),
        });
    }

    // 2. CurseForge ZIP pack
    if has_cf_manifest {
        let mut cf_name = clean_pack_name(file_name);
        let mut mc_ver = None;
        let mut loader = Some(ModLoader::Vanilla);
        let mut loader_ver = None;
        if let Ok(mut entry) = archive.by_name("manifest.json") {
            let mut s = String::new();
            if entry.read_to_string(&mut s).is_ok() {
                if let Ok(m) = serde_json::from_str::<CfPackManifest>(&s) {
                    cf_name = m.name;
                    mc_ver = Some(m.minecraft.version);
                    let primary = m
                        .minecraft
                        .mod_loaders
                        .iter()
                        .find(|l| l.primary)
                        .or_else(|| m.minecraft.mod_loaders.first());
                    if let Some(pl) = primary {
                        if pl.id.starts_with("fabric-") {
                            loader = Some(ModLoader::Fabric);
                            loader_ver = Some(pl.id.trim_start_matches("fabric-").to_string());
                        } else if pl.id.starts_with("neoforge-") {
                            loader = Some(ModLoader::NeoForge);
                            loader_ver = Some(pl.id.trim_start_matches("neoforge-").to_string());
                        } else if pl.id.starts_with("forge-") {
                            loader = Some(ModLoader::Forge);
                            loader_ver = Some(pl.id.trim_start_matches("forge-").to_string());
                        } else if pl.id.starts_with("quilt-") {
                            loader = Some(ModLoader::Quilt);
                            loader_ver = Some(pl.id.trim_start_matches("quilt-").to_string());
                        }
                    }
                }
            }
        }
        return Ok(InspectedFile {
            path: raw.to_string(),
            file_name: file_name.to_string(),
            size_bytes,
            detected_kind: "curseforge_pack".to_string(),
            is_modpack: true,
            suggested_name: cf_name,
            suggested_mc_version: mc_ver,
            suggested_loader: loader,
            suggested_loader_version: loader_ver,
            mod_count: mod_files.len(),
            config_count,
            resourcepack_count,
            shader_count,
            has_options,
            total_entries,
            sample_entries: all_names.into_iter().take(28).collect(),
        });
    }

    // 3. Community / Folder Modpack ZIP (like ARACHNID-Forge-1.20.1-Full.zip: has mods/*.jar or config/ + options.txt!)
    let is_folder_modpack = !mod_files.is_empty() || (config_count > 0 && has_options);
    if is_folder_modpack {
        let combined_hints = format!("{} {}", file_name, mod_files.join(" "));
        let mc_ver = detect_mc_version_from_text(&combined_hints)
            .or_else(|| detect_mc_version_from_text(file_name));
        let loader = detect_loader_from_text(&combined_hints)
            .or_else(|| detect_loader_from_text(file_name))
            .unwrap_or(ModLoader::Forge);

        let mut samples = mod_files.clone();
        if samples.len() < 28 {
            for n in &all_names {
                if !n.to_lowercase().ends_with(".jar") && samples.len() < 28 {
                    samples.push(n.clone());
                }
            }
        }

        return Ok(InspectedFile {
            path: raw.to_string(),
            file_name: file_name.to_string(),
            size_bytes,
            detected_kind: "folder_modpack".to_string(),
            is_modpack: true,
            suggested_name: clean_pack_name(file_name),
            suggested_mc_version: mc_ver,
            suggested_loader: Some(loader),
            suggested_loader_version: None,
            mod_count: mod_files.len(),
            config_count,
            resourcepack_count,
            shader_count,
            has_options,
            total_entries,
            sample_entries: samples.into_iter().take(28).collect(),
        });
    }

    // 4. Standalone Shaderpack or Resourcepack
    let kind = if has_shaders_dir {
        "shader"
    } else if has_pack_mcmeta {
        "resourcepack"
    } else {
        "resourcepack"
    };

    Ok(InspectedFile {
        path: raw.to_string(),
        file_name: file_name.to_string(),
        size_bytes,
        detected_kind: kind.to_string(),
        is_modpack: false,
        suggested_name: clean_pack_name(file_name),
        suggested_mc_version: detect_mc_version_from_text(file_name),
        suggested_loader: None,
        suggested_loader_version: None,
        mod_count: 0,
        config_count: 0,
        resourcepack_count: if kind == "resourcepack" { 1 } else { 0 },
        shader_count: if kind == "shader" { 1 } else { 0 },
        has_options: false,
        total_entries,
        sample_entries: all_names.into_iter().take(20).collect(),
    })
}

/// Detects if all entries in a ZIP share a single wrapper root folder (e.g. `ARACHNID/mods/...`)
/// so we strip it cleanly when extracting into the instance directory.
fn detect_common_root_prefix(archive: &mut zip::ZipArchive<std::fs::File>) -> String {
    let known_mc_dirs = [
        "mods",
        "config",
        "resourcepacks",
        "shaderpacks",
        "saves",
        "scripts",
        "kubejs",
        "defaultconfigs",
        "datapacks",
    ];
    let mut first_segment: Option<String> = None;

    for i in 0..archive.len() {
        let Ok(entry) = archive.by_index(i) else {
            continue;
        };
        let norm = entry.name().replace('\\', "/");
        let trimmed = norm.trim_start_matches('/');
        if trimmed.is_empty() {
            continue;
        }
        let Some((head, _rest)) = trimmed.split_once('/') else {
            // Root-level file exists -> no single wrapper directory
            return String::new();
        };
        if known_mc_dirs.contains(&head.to_lowercase().as_str()) {
            return String::new();
        }
        match first_segment {
            None => first_segment = Some(head.to_string()),
            Some(ref existing) if existing != head => return String::new(),
            _ => {}
        }
    }

    first_segment.map(|s| format!("{}/", s)).unwrap_or_default()
}

pub async fn execute_import_plan(
    app: &AppHandle,
    client: &Client,
    storage: &Storage,
    cfg: &AppConfig,
    req: ImportExecuteRequest,
) -> Result<ImportResult> {
    let inspected = inspect_local_files(req.paths.clone())?;
    let mut imported = Vec::new();

    if req.mode == "new_instance" {
        let primary = inspected
            .first()
            .ok_or_else(|| anyhow!("No files to import"))?;

        // 1. Modrinth .mrpack native install
        if primary.detected_kind == "modrinth_pack" {
            let mut inst =
                install_mrpack_from_path(app, client, storage, cfg, Path::new(&primary.path))
                    .await?;
            if let Some(ref custom_name) = req.new_instance_name {
                if !custom_name.trim().is_empty() {
                    inst.name = custom_name.trim().to_string();
                    storage.save_instance(&inst)?;
                }
            }
            imported.push(ImportedEntry {
                file_name: primary.file_name.clone(),
                detected_kind: "modpack".to_string(),
                target_instance_id: Some(inst.id.clone()),
                message: inst.name.clone(),
            });
            crate::game_options::prepare(storage, &inst)?;
            return Ok(ImportResult {
                imported,
                created_instance: Some(inst),
            });
        }

        // 2. Folder modpack ZIP / CurseForge ZIP / multi-jar bundle -> create new isolated instance!
        let mc_ver = req
            .mc_version
            .clone()
            .or_else(|| primary.suggested_mc_version.clone())
            .unwrap_or_else(|| "1.20.1".to_string());
        let loader = req
            .loader
            .clone()
            .or_else(|| primary.suggested_loader.clone())
            .unwrap_or(ModLoader::Forge);

        let mut loader_ver = req
            .loader_version
            .clone()
            .or_else(|| primary.suggested_loader_version.clone());

        // Auto-resolve recommended loader version if user didn't pick one explicitly
        if loader != ModLoader::Vanilla && loader_ver.as_deref().unwrap_or("").is_empty() {
            if let Ok(vers) = loaders::fetch_loader_versions(client, storage, &loader, &mc_ver).await {
                loader_ver = vers
                    .iter()
                    .find(|v| v.stable)
                    .or_else(|| vers.first())
                    .map(|v| v.version.clone());
            }
        }

        let inst_name = req
            .new_instance_name
            .clone()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| primary.suggested_name.clone());

        let instance_id = uuid::Uuid::new_v4().to_string();
        let instance = Instance {
            id: instance_id.clone(),
            name: inst_name,
            mc_version: mc_ver,
            loader,
            loader_version: loader_ver,
            memory_mb: cfg.default_memory_mb,
            java_path: None,
            jvm_args: cfg.default_jvm_args.clone(),
            window_width: 1280,
            window_height: 720,
            created_at: chrono::Utc::now().timestamp(),
            last_played: None,
            play_time_secs: 0,
            accent_color: None,
            icon_path: None,
            icon_data_url: None,
            notes: String::new(),
            mod_count: 0,
            is_running: false,
        };
        storage.save_instance(&instance)?;
        let inst_dir = storage.instance_dir(&instance_id);

        for item in &inspected {
            let src = PathBuf::from(&item.path);
            if item.detected_kind == "folder_modpack" || item.detected_kind == "curseforge_pack" {
                let src_clone = src.clone();
                let dst_clone = inst_dir.clone();
                let is_cf = item.detected_kind == "curseforge_pack";
                tokio::task::spawn_blocking(move || -> Result<()> {
                    let f = std::fs::File::open(&src_clone)?;
                    let mut archive = zip::ZipArchive::new(f)?;
                    let strip_prefix = if is_cf {
                        "overrides/".to_string()
                    } else {
                        detect_common_root_prefix(&mut archive)
                    };
                    for i in 0..archive.len() {
                        let mut entry = archive.by_index(i)?;
                        let norm = entry.name().replace('\\', "/");
                        let rel = if !strip_prefix.is_empty() {
                            match norm.strip_prefix(&strip_prefix) {
                                Some(r) => r,
                                None => continue,
                            }
                        } else {
                            norm.as_str()
                        };
                        if rel.is_empty() || rel.contains("..") {
                            continue;
                        }
                        let dest = dst_clone.join(rel);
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
                imported.push(ImportedEntry {
                    file_name: item.file_name.clone(),
                    detected_kind: item.detected_kind.clone(),
                    target_instance_id: Some(instance_id.clone()),
                    message: instance.name.clone(),
                });
            } else if item.detected_kind == "mod" {
                std::fs::copy(&src, inst_dir.join("mods").join(&item.file_name))?;
                imported.push(ImportedEntry {
                    file_name: item.file_name.clone(),
                    detected_kind: "mod".to_string(),
                    target_instance_id: Some(instance_id.clone()),
                    message: item.suggested_name.clone(),
                });
            } else if item.detected_kind == "shader" {
                std::fs::copy(&src, inst_dir.join("shaderpacks").join(&item.file_name))?;
                imported.push(ImportedEntry {
                    file_name: item.file_name.clone(),
                    detected_kind: "shader".to_string(),
                    target_instance_id: Some(instance_id.clone()),
                    message: item.file_name.clone(),
                });
            } else {
                std::fs::copy(&src, inst_dir.join("resourcepacks").join(&item.file_name))?;
                imported.push(ImportedEntry {
                    file_name: item.file_name.clone(),
                    detected_kind: "resourcepack".to_string(),
                    target_instance_id: Some(instance_id.clone()),
                    message: item.file_name.clone(),
                });
            }
        }

        let final_inst = storage.load_instance(&instance_id)?;
        crate::game_options::prepare(storage, &final_inst)?;
        return Ok(ImportResult {
            imported,
            created_instance: Some(final_inst),
        });
    }

    // Mode: "into_instance"
    let inst_id = req
        .target_instance_id
        .as_deref()
        .ok_or_else(|| anyhow!("Select a target instance"))?;
    let inst_dir = storage.instance_dir(inst_id);
    let mut meta_store = storage.load_mods_meta(inst_id);

    for item in inspected {
        let src = PathBuf::from(&item.path);
        if item.detected_kind == "folder_modpack" {
            // Merge mods/ & config/ cleanly into target instance
            let src_clone = src.clone();
            let dst_clone = inst_dir.clone();
            tokio::task::spawn_blocking(move || -> Result<()> {
                let f = std::fs::File::open(&src_clone)?;
                let mut archive = zip::ZipArchive::new(f)?;
                let strip_prefix = detect_common_root_prefix(&mut archive);
                for i in 0..archive.len() {
                    let mut entry = archive.by_index(i)?;
                    let norm = entry.name().replace('\\', "/");
                    let rel = if !strip_prefix.is_empty() {
                        match norm.strip_prefix(&strip_prefix) {
                            Some(r) => r,
                            None => continue,
                        }
                    } else {
                        norm.as_str()
                    };
                    if rel.is_empty() || rel.contains("..") {
                        continue;
                    }
                    let dest = dst_clone.join(rel);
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
            imported.push(ImportedEntry {
                file_name: item.file_name,
                detected_kind: "folder_modpack".to_string(),
                target_instance_id: Some(inst_id.to_string()),
                message: item.suggested_name,
            });
            continue;
        }

        let target_kind = req.content_kind.clone().unwrap_or_else(|| match item.detected_kind.as_str() {
            "mod" => ContentKind::Mod,
            "shader" => ContentKind::Shader,
            _ => ContentKind::Resourcepack,
        });
        let target_dir = inst_dir.join(target_kind.folder_name());
        std::fs::create_dir_all(&target_dir)?;
        let dest = target_dir.join(&item.file_name);
        std::fs::copy(&src, &dest)?;

        if target_kind == ContentKind::Mod {
            let (name, version) = mods::inspect_jar_metadata(&dest)
                .unwrap_or_else(|| (item.suggested_name.clone(), "local".into()));
            meta_store.items.insert(
                item.file_name.clone(),
                InstalledModMeta {
                    file_name: item.file_name.clone(),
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
            imported.push(ImportedEntry {
                file_name: item.file_name,
                detected_kind: "mod".to_string(),
                target_instance_id: Some(inst_id.to_string()),
                message: name,
            });
        } else {
            imported.push(ImportedEntry {
                file_name: item.file_name.clone(),
                detected_kind: target_kind.folder_name().to_string(),
                target_instance_id: Some(inst_id.to_string()),
                message: item.file_name,
            });
        }
    }

    storage.save_mods_meta(inst_id, &meta_store)?;
    Ok(ImportResult {
        imported,
        created_instance: None,
    })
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
        accent_color: None,
        icon_path: None,
        icon_data_url: None,
        notes: String::new(),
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

// ─────────────────────────────────────────────────────────────────────────────
// Add-by-URL Inspector & Installer (GitHub, Modrinth, CurseForge via CFWidget, Direct URLs)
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

#[derive(Deserialize)]
struct CfWidgetResp {
    title: String,
    summary: Option<String>,
    #[serde(default)]
    files: Vec<CfWidgetFile>,
}

#[derive(Deserialize)]
struct CfWidgetFile {
    id: u64,
    name: String,
    filesize: Option<u64>,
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
        let raw_name = path_without_query.rsplit('/').next().unwrap_or("download.zip");
        let file_name = urlencoding::decode(raw_name)
            .map(|s| s.into_owned())
            .unwrap_or_else(|_| raw_name.to_string());
        let is_pack = lower_path.ends_with(".mrpack")
            || (lower_path.ends_with(".zip")
                && (detect_loader_from_text(&file_name).is_some()
                    || file_name.to_lowercase().contains("pack")
                    || file_name.to_lowercase().contains("full")));
        let detected_kind = if is_pack {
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
            title: clean_pack_name(&file_name),
            subtitle: url.to_string(),
            version: None,
            project_id: None,
            content_kind: detected_kind.clone(),
            is_modpack: is_pack,
            suggested_mc_version: detect_mc_version_from_text(&file_name),
            suggested_loader: detect_loader_from_text(&file_name),
            assets: vec![UrlReleaseAsset {
                name: file_name,
                download_url: url.to_string(),
                size: 0,
                recommended: true,
                detected_kind,
            }],
        });
    }

    // 2. Modrinth project URL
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
            is_modpack: proj.project_type == "modpack",
            content_kind: proj.project_type,
            suggested_mc_version: None,
            suggested_loader: None,
            assets: Vec::new(),
        });
    }

    // 3. CurseForge project URL via open CFWidget API (zero API key needed!)
    let cf_re = Regex::new(r"curseforge\.com/minecraft/(mc-mods|modpacks|texture-packs|shaders)/([^/?#]+)")?;
    if let Some(caps) = cf_re.captures(url) {
        let cat = &caps[1];
        let slug = &caps[2];
        let cf_url = format!("https://api.cfwidget.com/minecraft/{}/{}", cat, slug);
        let resp: CfWidgetResp = client
            .get(&cf_url)
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;

        let is_pack = cat == "modpacks";
        let kind = match cat {
            "modpacks" => "modpack",
            "texture-packs" => "resourcepack",
            "shaders" => "shader",
            _ => "mod",
        };
        let assets: Vec<UrlReleaseAsset> = resp
            .files
            .into_iter()
            .take(12)
            .enumerate()
            .map(|(idx, f)| UrlReleaseAsset {
                download_url: format!(
                    "https://edge.forgecdn.net/files/{}/{}/{}",
                    f.id / 1000,
                    f.id % 1000,
                    urlencoding::encode(&f.name)
                ),
                name: f.name,
                size: f.filesize.unwrap_or(0),
                recommended: idx == 0,
                detected_kind: kind.to_string(),
            })
            .collect();

        return Ok(UrlInspectResult {
            provider: "curseforge".to_string(),
            title: resp.title,
            subtitle: resp.summary.unwrap_or_else(|| format!("CurseForge · {}", slug)),
            version: None,
            project_id: None,
            content_kind: kind.to_string(),
            is_modpack: is_pack,
            suggested_mc_version: None,
            suggested_loader: None,
            assets,
        });
    }

    // 4. GitHub repo or release tag URL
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
                let is_pack = l.ends_with(".mrpack")
                    || (l.ends_with(".zip")
                        && (detect_loader_from_text(&a.name).is_some()
                            || l.contains("pack")
                            || l.contains("modpack")));
                let kind = if is_pack {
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
        let all_names = assets.iter().map(|a| a.name.as_str()).collect::<Vec<_>>().join(" ");
        return Ok(UrlInspectResult {
            provider: "github".to_string(),
            title: rel
                .name
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| format!("{}/{}", owner, repo)),
            subtitle: format!("{}/{} · {}", owner, repo, rel.tag_name),
            version: Some(rel.tag_name),
            project_id: None,
            is_modpack: primary_kind == "modpack",
            content_kind: primary_kind,
            suggested_mc_version: detect_mc_version_from_text(&all_names),
            suggested_loader: detect_loader_from_text(&all_names),
            assets,
        });
    }

    Err(anyhow!(
        "Unsupported URL. Paste a GitHub repo/release, Modrinth, CurseForge, or direct .jar/.zip/.mrpack link"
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
    mode: Option<&str>,
    new_instance_name: Option<String>,
    mc_version: Option<String>,
    loader: Option<ModLoader>,
    loader_version: Option<String>,
) -> Result<ImportResult> {
    let info = inspect_url_source(client, url).await?;

    // Modrinth URL path
    if info.provider == "modrinth" {
        let project_id = info
            .project_id
            .ok_or_else(|| anyhow!("Missing Modrinth project ID"))?;
        if info.is_modpack || mode == Some("new_instance") {
            let mut inst = mods::install_modrinth_modpack(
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
            if let Some(ref custom) = new_instance_name {
                if !custom.trim().is_empty() {
                    inst.name = custom.trim().to_string();
                    storage.save_instance(&inst)?;
                }
            }
            crate::game_options::prepare(storage, &inst)?;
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

    // Download asset to cache, then inspect & execute with our unified smart importer!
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
        .unwrap_or("download.zip");
    let decoded_name = urlencoding::decode(raw_file_name)
        .map(|s| s.into_owned())
        .unwrap_or_else(|_| raw_file_name.to_string());

    let tmp_path = storage.cache_dir().join(&decoded_name);
    download_single_file(client, &chosen_url, &tmp_path, None, None).await?;

    let inspected = inspect_local_files(vec![tmp_path.to_string_lossy().to_string()])?;
    let auto_mode = mode.unwrap_or_else(|| {
        if inspected.first().map(|f| f.is_modpack).unwrap_or(false) {
            "new_instance"
        } else {
            "into_instance"
        }
    });

    let res = execute_import_plan(
        app,
        client,
        storage,
        cfg,
        ImportExecuteRequest {
            paths: vec![tmp_path.to_string_lossy().to_string()],
            mode: auto_mode.to_string(),
            target_instance_id: instance_id.map(|s| s.to_string()),
            content_kind: None,
            new_instance_name,
            mc_version,
            loader,
            loader_version,
        },
    )
    .await;

    let _ = std::fs::remove_file(&tmp_path);
    res
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_dropped_mrpack_with_version() {
        use std::io::Write;
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("Моя сборка.mrpack");
        let mut archive = zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
        archive.start_file("modrinth.index.json", zip::write::SimpleFileOptions::default()).unwrap();
        archive.write_all(br#"{"name":"Test","dependencies":{"minecraft":"1.21.1","fabric-loader":"0.16.0"},"files":[]}"#).unwrap();
        archive.finish().unwrap();
        let files = inspect_local_files(vec![path.to_string_lossy().into_owned()]).unwrap();
        assert_eq!(files.len(), 1);
        assert!(files[0].is_modpack);
        assert_eq!(files[0].detected_kind, "modrinth_pack");
        assert_eq!(files[0].suggested_mc_version.as_deref(), Some("1.21.1"));
        assert_eq!(files[0].suggested_loader, Some(ModLoader::Fabric));
    }

    #[test]
    fn detects_arachnid_folder_modpack_if_present() {
        let p = Path::new(r"c:\Users\Miver\Downloads\Telegram Desktop\ARACHNID-Forge-1.20.1-Full.zip");
        if !p.exists() {
            return;
        }
        let res = inspect_local_files(vec![p.to_string_lossy().to_string()]).expect("inspect failed");
        assert_eq!(res.len(), 1);
        let item = &res[0];
        println!(
            "INSPECTED: kind={} is_modpack={} name='{}' mc={:?} loader={:?} mods={} configs={} opts={} total={} samples={:?}",
            item.detected_kind,
            item.is_modpack,
            item.suggested_name,
            item.suggested_mc_version,
            item.suggested_loader,
            item.mod_count,
            item.config_count,
            item.has_options,
            item.total_entries,
            &item.sample_entries[..item.sample_entries.len().min(6)]
        );
        assert_eq!(item.detected_kind, "folder_modpack");
        assert!(item.is_modpack);
        assert_eq!(item.suggested_mc_version.as_deref(), Some("1.20.1"));
        assert_eq!(item.suggested_loader, Some(ModLoader::Forge));
        assert!(item.mod_count >= 15);
    }
}
