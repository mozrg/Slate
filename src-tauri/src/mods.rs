use crate::downloader::{download_batch, download_single_file, DownloadItem};
use crate::models::{
    ContentKind, InstalledMod, InstalledModMeta, Instance, ModInstallResult, ModLoader,
    ModSearchItem, ModSearchResponse, ModSource, ModVersionFile,
};
use crate::storage::Storage;
use anyhow::{anyhow, Result};
use reqwest::Client;
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::path::Path;
use tauri::AppHandle;

// ─────────────────────────────────────────────────────────────────────────────
// Modrinth API v2
// ─────────────────────────────────────────────────────────────────────────────

#[derive(Deserialize)]
struct ModrinthSearchResp {
    hits: Vec<ModrinthHit>,
    total_hits: u64,
    offset: u32,
    limit: u32,
}

#[derive(Deserialize)]
struct ModrinthHit {
    project_id: String,
    slug: String,
    title: String,
    description: String,
    author: String,
    icon_url: Option<String>,
    downloads: u64,
    date_modified: String,
    #[serde(default)]
    categories: Vec<String>,
    #[serde(default)]
    gallery: Vec<String>,
}

#[derive(Deserialize)]
struct ModrinthVersion {
    id: String,
    project_id: String,
    name: String,
    version_number: String,
    #[serde(default)]
    game_versions: Vec<String>,
    #[serde(default)]
    loaders: Vec<String>,
    #[serde(default)]
    files: Vec<ModrinthFile>,
    #[serde(default)]
    dependencies: Vec<ModrinthDependency>,
    date_published: String,
    downloads: u64,
    version_type: String,
}

#[derive(Deserialize)]
struct ModrinthFile {
    url: String,
    filename: String,
    primary: bool,
    size: u64,
    hashes: HashMap<String, String>,
}

#[derive(Deserialize)]
struct ModrinthDependency {
    version_id: Option<String>,
    project_id: Option<String>,
    dependency_type: String,
}

#[derive(Deserialize)]
struct ModrinthProject {
    title: String,
    icon_url: Option<String>,
}

pub async fn search_modrinth(
    client: &Client,
    query: &str,
    content_kind: &ContentKind,
    mc_version: Option<&str>,
    loader: Option<&ModLoader>,
    sort: &str,
    offset: u32,
    limit: u32,
) -> Result<ModSearchResponse> {
    let mut facets: Vec<Vec<String>> = vec![vec![format!(
        "project_type:{}",
        content_kind.modrinth_project_type()
    )]];

    if let Some(ver) = mc_version {
        if !ver.trim().is_empty() {
            facets.push(vec![format!("versions:{}", ver)]);
        }
    }

    if *content_kind == ContentKind::Mod || *content_kind == ContentKind::Modpack {
        if let Some(ldr) = loader {
            if *ldr != ModLoader::Vanilla {
                facets.push(vec![format!("categories:{}", ldr.as_str())]);
            }
        }
    }

    let facets_json = serde_json::to_string(&facets)?;
    let index = match sort {
        "downloads" => "downloads",
        "updated" => "updated",
        "newest" => "newest",
        _ => "relevance",
    };

    let url = format!(
        "https://api.modrinth.com/v2/search?query={}&facets={}&index={}&offset={}&limit={}",
        urlencoding::encode(query),
        urlencoding::encode(&facets_json),
        index,
        offset,
        limit.clamp(1, 50)
    );

    let resp: ModrinthSearchResp = client
        .get(&url)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;

    let items = resp
        .hits
        .into_iter()
        .map(|h| {
            let web_path = match content_kind {
                ContentKind::Mod => "mod",
                ContentKind::Resourcepack => "resourcepack",
                ContentKind::Shader => "shader",
                ContentKind::Modpack => "modpack",
            };
            ModSearchItem {
                id: h.project_id,
                slug: h.slug.clone(),
                title: h.title,
                description: h.description,
                author: h.author,
                icon_url: h.icon_url.filter(|u| !u.is_empty()),
                downloads: h.downloads,
                updated_at: h.date_modified,
                categories: h.categories,
                source: ModSource::Modrinth,
                content_kind: content_kind.clone(),
                website_url: format!("https://modrinth.com/{}/{}", web_path, h.slug),
                gallery: h.gallery,
            }
        })
        .collect();

    Ok(ModSearchResponse {
        items,
        total_hits: resp.total_hits,
        offset: resp.offset,
        limit: resp.limit,
    })
}

pub async fn get_modrinth_versions(
    client: &Client,
    project_id: &str,
    mc_version: Option<&str>,
    loader: Option<&ModLoader>,
) -> Result<Vec<ModVersionFile>> {
    let mut url = format!(
        "https://api.modrinth.com/v2/project/{}/version",
        urlencoding::encode(project_id)
    );
    let mut params = Vec::new();
    if let Some(ver) = mc_version {
        if !ver.trim().is_empty() {
            params.push(format!(
                "game_versions={}",
                urlencoding::encode(&format!("[\"{}\"]", ver))
            ));
        }
    }
    if let Some(ldr) = loader {
        if *ldr != ModLoader::Vanilla {
            params.push(format!(
                "loaders={}",
                urlencoding::encode(&format!("[\"{}\"]", ldr.as_str()))
            ));
        }
    }
    if !params.is_empty() {
        url.push('?');
        url.push_str(&params.join("&"));
    }

    let versions: Vec<ModrinthVersion> = client
        .get(&url)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;

    Ok(versions
        .into_iter()
        .filter_map(|v| {
            let file = v
                .files
                .iter()
                .find(|f| f.primary)
                .or_else(|| v.files.first())?;
            let deps = v
                .dependencies
                .into_iter()
                .filter(|d| d.dependency_type == "required")
                .filter_map(|d| d.project_id)
                .collect();
            Some(ModVersionFile {
                id: v.id,
                version_number: v.version_number,
                name: v.name,
                game_versions: v.game_versions,
                loaders: v.loaders,
                file_name: file.filename.clone(),
                file_size: file.size,
                download_url: Some(file.url.clone()),
                sha1: file.hashes.get("sha1").cloned(),
                published_at: v.date_published,
                downloads: v.downloads,
                version_type: v.version_type,
                required_dependencies: deps,
            })
        })
        .collect())
}

#[allow(clippy::too_many_arguments)]
pub async fn install_modrinth_mod(
    client: &Client,
    storage: &Storage,
    instance_id: &str,
    project_id: &str,
    version_id: Option<&str>,
    content_kind: ContentKind,
    title_hint: Option<String>,
    author_hint: Option<String>,
    icon_hint: Option<String>,
) -> Result<ModInstallResult> {
    let instance = storage.load_instance(instance_id)?;
    let target_dir = storage
        .instance_dir(instance_id)
        .join(content_kind.folder_name());
    std::fs::create_dir_all(&target_dir)?;

    let mut meta_store = storage.load_mods_meta(instance_id);
    let mut installed_files = Vec::new();
    let mut visited_projects: HashSet<String> = HashSet::new();

    // Also mark already installed project IDs so we skip duplicate deps
    for item in meta_store.items.values() {
        if let Some(ref pid) = item.project_id {
            visited_projects.insert(pid.clone());
        }
    }

    let primary_version = if let Some(vid) = version_id {
        client
            .get(format!("https://api.modrinth.com/v2/version/{}", vid))
            .send()
            .await?
            .error_for_status()?
            .json::<ModrinthVersion>()
            .await?
    } else {
        let loader_filter = if content_kind == ContentKind::Mod {
            Some(&instance.loader)
        } else {
            None
        };
        let list = get_modrinth_versions(
            client,
            project_id,
            Some(&instance.mc_version),
            loader_filter,
        )
        .await?;
        let chosen = list.first().ok_or_else(|| {
            anyhow!(
                "No compatible version found for Minecraft {} ({})",
                instance.mc_version,
                instance.loader.as_str()
            )
        })?;
        client
            .get(format!("https://api.modrinth.com/v2/version/{}", chosen.id))
            .send()
            .await?
            .error_for_status()?
            .json::<ModrinthVersion>()
            .await?
    };

    // BFS install primary + required dependencies
    let mut queue: Vec<(ModrinthVersion, Option<String>, Option<String>, Option<String>)> =
        vec![(primary_version, title_hint, author_hint, icon_hint)];
    let mut deps_installed = 0usize;

    while let Some((ver, t_hint, a_hint, i_hint)) = queue.pop() {
        let is_root = installed_files.is_empty();
        if !is_root && visited_projects.contains(&ver.project_id) {
            continue;
        }
        visited_projects.insert(ver.project_id.clone());

        let Some(file) = ver
            .files
            .iter()
            .find(|f| f.primary)
            .or_else(|| ver.files.first())
        else {
            continue;
        };

        let dest = target_dir.join(&file.filename);
        download_single_file(
            client,
            &file.url,
            &dest,
            file.hashes.get("sha1").map(|s| s.as_str()),
            None,
        )
        .await?;

        let (resolved_title, resolved_icon) = if t_hint.is_some() {
            (t_hint.unwrap_or_else(|| ver.name.clone()), i_hint)
        } else if let Ok(proj) = client
            .get(format!(
                "https://api.modrinth.com/v2/project/{}",
                ver.project_id
            ))
            .send()
            .await
            .and_then(|r| Ok(r))
        {
            if let Ok(p) = proj.json::<ModrinthProject>().await {
                (p.title, p.icon_url)
            } else {
                (ver.name.clone(), None)
            }
        } else {
            (ver.name.clone(), None)
        };

        meta_store.items.insert(
            file.filename.clone(),
            InstalledModMeta {
                file_name: file.filename.clone(),
                project_id: Some(ver.project_id.clone()),
                version_id: Some(ver.id.clone()),
                name: resolved_title,
                version: ver.version_number.clone(),
                author: a_hint,
                icon_url: resolved_icon,
                source: ModSource::Modrinth,
                content_kind: content_kind.clone(),
                installed_at: chrono::Utc::now().timestamp(),
            },
        );

        installed_files.push(file.filename.clone());
        if !is_root {
            deps_installed += 1;
        }

        // Queue required dependencies (only for mods)
        if content_kind == ContentKind::Mod {
            for dep in ver.dependencies {
                if dep.dependency_type != "required" {
                    continue;
                }
                if let Some(ref dep_pid) = dep.project_id {
                    if visited_projects.contains(dep_pid) {
                        continue;
                    }
                    let dep_ver = if let Some(ref dep_vid) = dep.version_id {
                        client
                            .get(format!("https://api.modrinth.com/v2/version/{}", dep_vid))
                            .send()
                            .await
                            .ok()
                    } else {
                        None
                    };

                    if let Some(resp) = dep_ver {
                        if let Ok(v) = resp.json::<ModrinthVersion>().await {
                            queue.push((v, None, None, None));
                            continue;
                        }
                    }

                    if let Ok(candidates) = get_modrinth_versions(
                        client,
                        dep_pid,
                        Some(&instance.mc_version),
                        Some(&instance.loader),
                    )
                    .await
                    {
                        if let Some(first) = candidates.first() {
                            if let Ok(resp) = client
                                .get(format!("https://api.modrinth.com/v2/version/{}", first.id))
                                .send()
                                .await
                            {
                                if let Ok(v) = resp.json::<ModrinthVersion>().await {
                                    queue.push((v, None, None, None));
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    storage.save_mods_meta(instance_id, &meta_store)?;
    Ok(ModInstallResult {
        installed_files,
        dependencies_installed: deps_installed,
    })
}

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

pub async fn install_modrinth_modpack(
    app: &AppHandle,
    client: &Client,
    storage: &Storage,
    project_id: &str,
    version_id: Option<&str>,
    default_memory_mb: u32,
    default_jvm_args: &str,
    concurrency: usize,
) -> Result<Instance> {
    let ver = if let Some(vid) = version_id {
        client
            .get(format!("https://api.modrinth.com/v2/version/{}", vid))
            .send()
            .await?
            .error_for_status()?
            .json::<ModrinthVersion>()
            .await?
    } else {
        let versions: Vec<ModrinthVersion> = client
            .get(format!(
                "https://api.modrinth.com/v2/project/{}/version",
                project_id
            ))
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        versions
            .into_iter()
            .next()
            .ok_or_else(|| anyhow!("No modpack versions found"))?
    };

    let mrpack_file = ver
        .files
        .iter()
        .find(|f| f.filename.ends_with(".mrpack"))
        .or_else(|| ver.files.first())
        .ok_or_else(|| anyhow!("No .mrpack archive in version"))?;

    let tmp_pack = storage
        .cache_dir()
        .join(format!("{}.mrpack", uuid::Uuid::new_v4().simple()));
    download_single_file(
        client,
        &mrpack_file.url,
        &tmp_pack,
        mrpack_file.hashes.get("sha1").map(|s| s.as_str()),
        None,
    )
    .await?;

    // Parse index & determine loader
    let index: MrPackIndex = {
        let f = std::fs::File::open(&tmp_pack)?;
        let mut archive = zip::ZipArchive::new(f)?;
        let mut idx_entry = archive.by_name("modrinth.index.json")?;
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
        memory_mb: default_memory_mb,
        java_path: None,
        jvm_args: default_jvm_args.to_string(),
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

    // Queue all client modpack files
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
        // Guard against path traversal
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
        &format!("modpack-{}", instance_id),
        Some(instance_id.clone()),
        "Modpack files",
        dls,
        concurrency,
    )
    .await?;

    // Extract overrides/ and client-overrides/
    let pack_path = tmp_pack.clone();
    let out_dir = inst_dir.clone();
    tokio::task::spawn_blocking(move || -> Result<()> {
        let f = std::fs::File::open(&pack_path)?;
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

    let _ = std::fs::remove_file(&tmp_pack);
    storage.load_instance(&instance_id)
}

// ─────────────────────────────────────────────────────────────────────────────
// CurseForge API v1
// ─────────────────────────────────────────────────────────────────────────────

#[derive(Deserialize)]
struct CfSearchResp {
    data: Vec<CfMod>,
    pagination: CfPagination,
}

#[derive(Deserialize)]
struct CfPagination {
    #[serde(rename = "totalCount")]
    total_count: u64,
    index: u32,
    #[serde(rename = "pageSize")]
    page_size: u32,
}

#[derive(Deserialize)]
struct CfMod {
    id: u64,
    slug: String,
    name: String,
    summary: String,
    #[serde(rename = "downloadCount")]
    download_count: u64,
    #[serde(rename = "dateModified")]
    date_modified: String,
    #[serde(default)]
    authors: Vec<CfAuthor>,
    logo: Option<CfLogo>,
    #[serde(default)]
    categories: Vec<CfCategory>,
    links: Option<CfLinks>,
    #[serde(default)]
    screenshots: Vec<CfScreenshot>,
}

#[derive(Deserialize)]
struct CfAuthor {
    name: String,
}

#[derive(Deserialize)]
struct CfLogo {
    url: Option<String>,
    #[serde(rename = "thumbnailUrl")]
    thumbnail_url: Option<String>,
}

#[derive(Deserialize)]
struct CfCategory {
    name: String,
}

#[derive(Deserialize)]
struct CfLinks {
    #[serde(rename = "websiteUrl")]
    website_url: Option<String>,
}

#[derive(Deserialize)]
struct CfScreenshot {
    url: Option<String>,
}

#[derive(Deserialize)]
struct CfFilesResp {
    data: Vec<CfFile>,
}

#[derive(Deserialize)]
struct CfSingleFileResp {
    data: CfFile,
}

#[derive(Deserialize)]
struct CfFile {
    id: u64,
    #[serde(rename = "displayName")]
    display_name: String,
    #[serde(rename = "fileName")]
    file_name: String,
    #[serde(rename = "fileLength")]
    file_length: u64,
    #[serde(rename = "downloadUrl")]
    download_url: Option<String>,
    #[serde(rename = "fileDate")]
    file_date: String,
    #[serde(rename = "downloadCount")]
    download_count: u64,
    #[serde(rename = "releaseType")]
    release_type: u32,
    #[serde(default, rename = "gameVersions")]
    game_versions: Vec<String>,
    #[serde(default)]
    hashes: Vec<CfHash>,
    #[serde(default)]
    dependencies: Vec<CfDep>,
}

#[derive(Deserialize)]
struct CfHash {
    value: String,
    algo: u32, // 1 = sha1, 2 = md5
}

#[derive(Deserialize)]
struct CfDep {
    #[serde(rename = "modId")]
    mod_id: u64,
    #[serde(rename = "relationType")]
    relation_type: u32, // 3 = RequiredDependency
}

#[allow(clippy::too_many_arguments)]
pub async fn search_curseforge(
    client: &Client,
    api_key: &str,
    query: &str,
    content_kind: &ContentKind,
    mc_version: Option<&str>,
    loader: Option<&ModLoader>,
    sort: &str,
    offset: u32,
    limit: u32,
) -> Result<ModSearchResponse> {
    let key = api_key.trim();
    if key.is_empty() {
        return Err(anyhow!("CURSEFORGE_KEY_REQUIRED"));
    }

    let sort_field = match sort {
        "downloads" => 6,
        "updated" => 3,
        "newest" => 11,
        _ => 2, // Popularity
    };

    let mut url = format!(
        "https://api.curseforge.com/v1/mods/search?gameId=432&classId={}&sortField={}&sortOrder=desc&index={}&pageSize={}",
        content_kind.curseforge_class_id(),
        sort_field,
        offset,
        limit.clamp(1, 50)
    );

    if !query.trim().is_empty() {
        url.push_str(&format!("&searchFilter={}", urlencoding::encode(query)));
    }
    if let Some(ver) = mc_version {
        if !ver.trim().is_empty() {
            url.push_str(&format!("&gameVersion={}", urlencoding::encode(ver)));
        }
    }
    if *content_kind == ContentKind::Mod {
        if let Some(ldr) = loader {
            if let Some(lid) = ldr.curseforge_loader_id() {
                url.push_str(&format!("&modLoaderType={}", lid));
            }
        }
    }

    let resp = client
        .get(&url)
        .header("x-api-key", key)
        .header("Accept", "application/json")
        .send()
        .await?;

    if resp.status().as_u16() == 403 {
        return Err(anyhow!("Invalid CurseForge API key (HTTP 403)"));
    }

    let parsed: CfSearchResp = resp.error_for_status()?.json().await?;
    let items = parsed
        .data
        .into_iter()
        .map(|m| ModSearchItem {
            id: m.id.to_string(),
            slug: m.slug.clone(),
            title: m.name,
            description: m.summary,
            author: m
                .authors
                .first()
                .map(|a| a.name.clone())
                .unwrap_or_else(|| "Unknown".into()),
            icon_url: m
                .logo
                .and_then(|l| l.thumbnail_url.or(l.url)),
            downloads: m.download_count,
            updated_at: m.date_modified,
            categories: m.categories.into_iter().map(|c| c.name).take(4).collect(),
            source: ModSource::CurseForge,
            content_kind: content_kind.clone(),
            website_url: m
                .links
                .and_then(|l| l.website_url)
                .unwrap_or_else(|| format!("https://www.curseforge.com/minecraft/mc-mods/{}", m.slug)),
            gallery: m.screenshots.into_iter().filter_map(|s| s.url).take(6).collect(),
        })
        .collect();

    Ok(ModSearchResponse {
        items,
        total_hits: parsed.pagination.total_count,
        offset: parsed.pagination.index,
        limit: parsed.pagination.page_size,
    })
}

pub async fn get_curseforge_versions(
    client: &Client,
    api_key: &str,
    mod_id: &str,
    mc_version: Option<&str>,
    loader: Option<&ModLoader>,
) -> Result<Vec<ModVersionFile>> {
    let key = api_key.trim();
    if key.is_empty() {
        return Err(anyhow!("CURSEFORGE_KEY_REQUIRED"));
    }

    let mut url = format!(
        "https://api.curseforge.com/v1/mods/{}/files?pageSize=25",
        urlencoding::encode(mod_id)
    );
    if let Some(ver) = mc_version {
        if !ver.trim().is_empty() {
            url.push_str(&format!("&gameVersion={}", urlencoding::encode(ver)));
        }
    }
    if let Some(ldr) = loader {
        if let Some(lid) = ldr.curseforge_loader_id() {
            url.push_str(&format!("&modLoaderType={}", lid));
        }
    }

    let parsed: CfFilesResp = client
        .get(&url)
        .header("x-api-key", key)
        .header("Accept", "application/json")
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;

    Ok(parsed
        .data
        .into_iter()
        .map(|f| {
            let dl_url = f.download_url.or_else(|| {
                Some(format!(
                    "https://edge.forgecdn.net/files/{}/{}/{}",
                    f.id / 1000,
                    f.id % 1000,
                    urlencoding::encode(&f.file_name)
                ))
            });
            let sha1 = f.hashes.into_iter().find(|h| h.algo == 1).map(|h| h.value);
            let deps = f
                .dependencies
                .into_iter()
                .filter(|d| d.relation_type == 3)
                .map(|d| d.mod_id.to_string())
                .collect();
            let vtype = match f.release_type {
                1 => "release",
                2 => "beta",
                _ => "alpha",
            };
            ModVersionFile {
                id: f.id.to_string(),
                version_number: f.display_name.clone(),
                name: f.display_name,
                game_versions: f.game_versions,
                loaders: Vec::new(),
                file_name: f.file_name,
                file_size: f.file_length,
                download_url: dl_url,
                sha1,
                published_at: f.file_date,
                downloads: f.download_count,
                version_type: vtype.to_string(),
                required_dependencies: deps,
            }
        })
        .collect())
}

#[allow(clippy::too_many_arguments)]
pub async fn install_curseforge_mod(
    client: &Client,
    api_key: &str,
    storage: &Storage,
    instance_id: &str,
    mod_id: &str,
    file_id: Option<&str>,
    content_kind: ContentKind,
    title_hint: Option<String>,
    author_hint: Option<String>,
    icon_hint: Option<String>,
) -> Result<ModInstallResult> {
    let key = api_key.trim();
    if key.is_empty() {
        return Err(anyhow!("CURSEFORGE_KEY_REQUIRED"));
    }

    let instance = storage.load_instance(instance_id)?;
    let target_dir = storage
        .instance_dir(instance_id)
        .join(content_kind.folder_name());
    std::fs::create_dir_all(&target_dir)?;

    let mut meta_store = storage.load_mods_meta(instance_id);
    let mut installed_files = Vec::new();
    let mut visited: HashSet<String> = HashSet::new();

    for item in meta_store.items.values() {
        if item.source == ModSource::CurseForge {
            if let Some(ref pid) = item.project_id {
                visited.insert(pid.clone());
            }
        }
    }

    let root_file: CfFile = if let Some(fid) = file_id {
        let resp: CfSingleFileResp = client
            .get(format!(
                "https://api.curseforge.com/v1/mods/{}/files/{}",
                mod_id, fid
            ))
            .header("x-api-key", key)
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        resp.data
    } else {
        let versions = get_curseforge_versions(
            client,
            key,
            mod_id,
            Some(&instance.mc_version),
            if content_kind == ContentKind::Mod {
                Some(&instance.loader)
            } else {
                None
            },
        )
        .await?;
        let first = versions.first().ok_or_else(|| {
            anyhow!(
                "No compatible CurseForge file for {} ({})",
                instance.mc_version,
                instance.loader.as_str()
            )
        })?;
        let resp: CfSingleFileResp = client
            .get(format!(
                "https://api.curseforge.com/v1/mods/{}/files/{}",
                mod_id, first.id
            ))
            .header("x-api-key", key)
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        resp.data
    };

    let mut queue: Vec<(String, CfFile, Option<String>, Option<String>, Option<String>)> = vec![(
        mod_id.to_string(),
        root_file,
        title_hint,
        author_hint,
        icon_hint,
    )];
    let mut deps_installed = 0usize;

    while let Some((mid, f, t_hint, a_hint, i_hint)) = queue.pop() {
        let is_root = installed_files.is_empty();
        if !is_root && visited.contains(&mid) {
            continue;
        }
        visited.insert(mid.clone());

        let url = f.download_url.clone().unwrap_or_else(|| {
            format!(
                "https://edge.forgecdn.net/files/{}/{}/{}",
                f.id / 1000,
                f.id % 1000,
                urlencoding::encode(&f.file_name)
            )
        });
        let sha1 = f.hashes.iter().find(|h| h.algo == 1).map(|h| h.value.as_str());
        let dest = target_dir.join(&f.file_name);
        download_single_file(client, &url, &dest, sha1, None).await?;

        meta_store.items.insert(
            f.file_name.clone(),
            InstalledModMeta {
                file_name: f.file_name.clone(),
                project_id: Some(mid),
                version_id: Some(f.id.to_string()),
                name: t_hint.unwrap_or_else(|| f.display_name.clone()),
                version: f.display_name.clone(),
                author: a_hint,
                icon_url: i_hint,
                source: ModSource::CurseForge,
                content_kind: content_kind.clone(),
                installed_at: chrono::Utc::now().timestamp(),
            },
        );
        installed_files.push(f.file_name.clone());
        if !is_root {
            deps_installed += 1;
        }

        if content_kind == ContentKind::Mod {
            for dep in f.dependencies {
                if dep.relation_type != 3 {
                    continue;
                }
                let dep_id = dep.mod_id.to_string();
                if visited.contains(&dep_id) {
                    continue;
                }
                if let Ok(vers) = get_curseforge_versions(
                    client,
                    key,
                    &dep_id,
                    Some(&instance.mc_version),
                    Some(&instance.loader),
                )
                .await
                {
                    if let Some(first) = vers.first() {
                        if let Ok(resp) = client
                            .get(format!(
                                "https://api.curseforge.com/v1/mods/{}/files/{}",
                                dep_id, first.id
                            ))
                            .header("x-api-key", key)
                            .send()
                            .await
                        {
                            if let Ok(single) = resp.json::<CfSingleFileResp>().await {
                                queue.push((dep_id, single.data, None, None, None));
                            }
                        }
                    }
                }
            }
        }
    }

    storage.save_mods_meta(instance_id, &meta_store)?;
    Ok(ModInstallResult {
        installed_files,
        dependencies_installed: deps_installed,
    })
}

// ─────────────────────────────────────────────────────────────────────────────
// Local Mod Inspector & Operations
// ─────────────────────────────────────────────────────────────────────────────

pub fn list_installed_content(
    storage: &Storage,
    instance_id: &str,
    content_kind: ContentKind,
) -> Result<Vec<InstalledMod>> {
    let dir = storage
        .instance_dir(instance_id)
        .join(content_kind.folder_name());
    if !dir.exists() {
        return Ok(Vec::new());
    }

    let meta_store = storage.load_mods_meta(instance_id);
    let mut items = Vec::new();

    for entry in std::fs::read_dir(&dir)?.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let file_name = entry.file_name().to_string_lossy().to_string();
        let lower = file_name.to_lowercase();
        let (enabled, base_name) = if lower.ends_with(".disabled") {
            (false, file_name.trim_end_matches(".disabled").to_string())
        } else {
            (true, file_name.clone())
        };

        let valid_ext = match content_kind {
            ContentKind::Mod => base_name.to_lowercase().ends_with(".jar"),
            ContentKind::Resourcepack | ContentKind::Shader => {
                base_name.to_lowercase().ends_with(".zip")
            }
            ContentKind::Modpack => false,
        };
        if !valid_ext {
            continue;
        }

        let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
        if let Some(meta) = meta_store
            .items
            .get(&base_name)
            .or_else(|| meta_store.items.get(&file_name))
        {
            items.push(InstalledMod {
                file_name,
                name: meta.name.clone(),
                version: meta.version.clone(),
                author: meta.author.clone(),
                icon_url: meta.icon_url.clone(),
                source: meta.source.clone(),
                project_id: meta.project_id.clone(),
                enabled,
                size_bytes,
                content_kind: content_kind.clone(),
            });
        } else {
            let (jar_name, jar_ver) = if content_kind == ContentKind::Mod {
                inspect_jar_metadata(&path)
                    .unwrap_or_else(|| (base_name.trim_end_matches(".jar").to_string(), "local".into()))
            } else {
                (
                    base_name.trim_end_matches(".zip").to_string(),
                    "local".into(),
                )
            };
            items.push(InstalledMod {
                file_name,
                name: jar_name,
                version: jar_ver,
                author: None,
                icon_url: None,
                source: ModSource::Local,
                project_id: None,
                enabled,
                size_bytes,
                content_kind: content_kind.clone(),
            });
        }
    }

    items.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(items)
}

pub fn inspect_jar_metadata(path: &Path) -> Option<(String, String)> {
    let f = std::fs::File::open(path).ok()?;
    let mut archive = zip::ZipArchive::new(f).ok()?;

    // 1. Fabric mod
    if let Ok(mut entry) = archive.by_name("fabric.mod.json") {
        let mut s = String::new();
        if entry.read_to_string(&mut s).is_ok() {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&s) {
                let name = val
                    .get("name")
                    .or_else(|| val.get("id"))
                    .and_then(|v| v.as_str())
                    .map(|v| v.to_string());
                let ver = val
                    .get("version")
                    .and_then(|v| v.as_str())
                    .unwrap_or("1.0")
                    .to_string();
                if let Some(n) = name {
                    return Some((n, ver));
                }
            }
        }
    }

    // 2. Quilt mod
    if let Ok(mut entry) = archive.by_name("quilt.mod.json") {
        let mut s = String::new();
        if entry.read_to_string(&mut s).is_ok() {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(&s) {
                let loader = val.get("quilt_loader");
                let name = loader
                    .and_then(|l| l.get("metadata"))
                    .and_then(|m| m.get("name"))
                    .and_then(|v| v.as_str())
                    .or_else(|| loader.and_then(|l| l.get("id")).and_then(|v| v.as_str()))
                    .map(|v| v.to_string());
                let ver = loader
                    .and_then(|l| l.get("version"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("1.0")
                    .to_string();
                if let Some(n) = name {
                    return Some((n, ver));
                }
            }
        }
    }

    // 3. NeoForge / Forge TOML
    for toml_path in ["META-INF/neoforge.mods.toml", "META-INF/mods.toml"] {
        if let Ok(mut entry) = archive.by_name(toml_path) {
            let mut s = String::new();
            if entry.read_to_string(&mut s).is_ok() {
                let mut name = None;
                let mut ver = None;
                for line in s.lines() {
                    let t = line.trim();
                    if name.is_none() && t.starts_with("displayName") {
                        name = t
                            .split_once('=')
                            .map(|(_, v)| v.trim().trim_matches('"').to_string());
                    }
                    if ver.is_none() && t.starts_with("version") {
                        ver = t
                            .split_once('=')
                            .map(|(_, v)| v.trim().trim_matches('"').to_string());
                    }
                }
                if let Some(n) = name {
                    return Some((n, ver.unwrap_or_else(|| "1.0".into())));
                }
            }
        }
    }

    None
}

pub fn toggle_installed_content(
    storage: &Storage,
    instance_id: &str,
    content_kind: ContentKind,
    file_name: &str,
) -> Result<String> {
    let dir = storage
        .instance_dir(instance_id)
        .join(content_kind.folder_name());
    let src = dir.join(file_name);
    if !src.exists() {
        return Err(anyhow!("File {} not found", file_name));
    }
    let new_name = if file_name.ends_with(".disabled") {
        file_name.trim_end_matches(".disabled").to_string()
    } else {
        format!("{}.disabled", file_name)
    };
    std::fs::rename(&src, dir.join(&new_name))?;
    Ok(new_name)
}

pub fn delete_installed_content(
    storage: &Storage,
    instance_id: &str,
    content_kind: ContentKind,
    file_name: &str,
) -> Result<()> {
    let dir = storage
        .instance_dir(instance_id)
        .join(content_kind.folder_name());
    let target = dir.join(file_name);
    if target.exists() {
        std::fs::remove_file(&target)?;
    }
    let mut store = storage.load_mods_meta(instance_id);
    let base = file_name.trim_end_matches(".disabled");
    store.items.remove(file_name);
    store.items.remove(base);
    storage.save_mods_meta(instance_id, &store)?;
    Ok(())
}
