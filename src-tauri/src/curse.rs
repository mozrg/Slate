use crate::{
    models::*,
    mods::extra::{commit, Pending},
    storage::Storage,
};
use anyhow::{ensure, Context, Result};
use reqwest::Client;
use serde::Deserialize;
use std::collections::HashSet;
fn api(
    path: &str,
    mc: Option<&str>,
    loader: Option<&ModLoader>,
) -> Result<reqwest::RequestBuilder> {
    let base = option_env!("SLATE_API_BASE")
        .filter(|s| s.starts_with("https://"))
        .unwrap_or("https://slate-website-mauve.vercel.app");
    let client = Client::builder()
        .user_agent(concat!(
            "SlateLauncher/",
            env!("CARGO_PKG_VERSION"),
            " (+https://github.com/mozrg/Slate)"
        ))
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(30))
        .build()?;
    let mut req = client
        .get(format!("{}/api/curseforge", base.trim_end_matches('/')))
        .header("Accept", "application/json")
        .query(&[("path", path)]);
    if let Some(version) = mc {
        req = req.query(&[("gameVersion", version)])
    }
    if let Some(loader) = loader {
        let n = match loader {
            ModLoader::Forge => 1,
            ModLoader::Fabric => 4,
            ModLoader::Quilt => 5,
            ModLoader::NeoForge => 6,
            ModLoader::Vanilla => 0,
        };
        if n != 0 {
            req = req.query(&[("modLoaderType", n)])
        }
    }
    Ok(req)
}
async fn request<T: serde::de::DeserializeOwned>(req: reqwest::RequestBuilder) -> Result<T> {
    let response = req
        .send()
        .await
        .map_err(|_| anyhow::anyhow!("Нет связи с каталогом Slate"))?;
    let code = response.status().as_u16();
    match code {
        200 => response
            .json()
            .await
            .map_err(|_| anyhow::anyhow!("Сервер Slate вернул неверный формат каталога")),
        401 | 403 => anyhow::bail!(
            "Vercel отклонил запрос каталога ({code}). Проверьте доступ к сайту Slate."
        ),
        404 => anyhow::bail!("Серверный маршрут CurseForge не опубликован (404)"),
        424 => anyhow::bail!("CurseForge отклонил серверный ключ или доступ к Minecraft"),
        503 => anyhow::bail!("На сервере Slate не настроен ключ CurseForge"),
        429 => anyhow::bail!("Слишком много запросов. Повторите через минуту."),
        _ => anyhow::bail!("Каталог CurseForge недоступен ({code})"),
    }
}
#[derive(Deserialize)]
struct Page<T> {
    data: Vec<T>,
    pagination: Pagination,
}
#[derive(Deserialize)]
struct Pagination {
    #[serde(rename = "totalCount")]
    total: u64,
}
#[derive(Deserialize)]
struct Named {
    name: String,
}
#[derive(Deserialize)]
struct Logo {
    url: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Links {
    website_url: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Project {
    id: u64,
    name: String,
    slug: String,
    summary: String,
    authors: Vec<Named>,
    categories: Vec<Named>,
    logo: Option<Logo>,
    links: Links,
    date_modified: String,
    download_count: u64,
    screenshots: Vec<Logo>,
}
pub async fn search(
    query: &str,
    kind: &ContentKind,
    mc: Option<&str>,
    loader: Option<&ModLoader>,
    sort: &str,
    offset: u32,
    limit: u32,
) -> Result<ModSearchResponse> {
    let class = match kind {
        ContentKind::Mod => 6,
        ContentKind::Shader => 6552,
        ContentKind::Resourcepack => 12,
        _ => anyhow::bail!("Выберите Modrinth для сборок"),
    };
    let sort = match sort {
        "downloads" => 6,
        "updated" => 3,
        "newest" => 11,
        _ => 1,
    };
    let page: Page<Project> = request(
        api("mods/search", mc, loader)?
            .query(&[
                ("gameId", 432),
                ("classId", class),
                ("sortField", sort),
                ("index", offset),
                ("pageSize", limit.min(50)),
            ])
            .query(&[("searchFilter", query), ("sortOrder", "desc")]),
    )
    .await?;
    Ok(ModSearchResponse {
        offset,
        limit,
        total_hits: page.pagination.total,
        items: page
            .data
            .into_iter()
            .map(|p| ModSearchItem {
                id: p.id.to_string(),
                slug: p.slug,
                title: p.name,
                description: p.summary,
                author: p
                    .authors
                    .into_iter()
                    .map(|a| a.name)
                    .collect::<Vec<_>>()
                    .join(", "),
                icon_url: p.logo.map(|l| l.url),
                downloads: p.download_count,
                updated_at: p.date_modified,
                categories: p.categories.into_iter().map(|c| c.name).collect(),
                source: ModSource::CurseForge,
                content_kind: kind.clone(),
                website_url: p.links.website_url,
                gallery: p.screenshots.into_iter().take(6).map(|p| p.url).collect(),
            })
            .collect(),
    })
}
#[derive(Deserialize)]
struct Hash {
    algo: u32,
    value: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Dependency {
    mod_id: u64,
    relation_type: u32,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct File {
    id: u64,
    display_name: String,
    file_name: String,
    release_type: u32,
    hashes: Vec<Hash>,
    file_date: String,
    file_length: u64,
    download_count: u64,
    download_url: Option<String>,
    game_versions: Vec<String>,
    dependencies: Vec<Dependency>,
    is_available: bool,
}
impl File {
    fn sha(&self) -> Option<String> {
        self.hashes
            .iter()
            .find(|h| h.algo == 1)
            .map(|h| h.value.clone())
    }
    fn related(&self, kind: u32) -> Vec<u64> {
        self.dependencies
            .iter()
            .filter(|d| d.relation_type == kind)
            .map(|d| d.mod_id)
            .collect()
    }
}
async fn files(
    id: u64,
    mc: Option<&str>,
    loader: Option<&ModLoader>,
    selected: Option<u64>,
) -> Result<Vec<File>> {
    let mut list = vec![];
    for page in 0..20 {
        let result: Page<File> = request(
            api(&format!("mods/{id}/files"), mc, loader)?
                .query(&[("pageSize", 50), ("index", page * 50)]),
        )
        .await?;
        let done = result.data.is_empty()
            || result.pagination.total <= (page * 50 + result.data.len()) as u64;
        list.extend(result.data.into_iter().filter(|f| {
            f.is_available
                && f.download_url.is_some()
                && f.sha().is_some()
                && selected.is_none_or(|v| v == f.id)
        }));
        if done || selected.is_none() || !list.is_empty() {
            break;
        }
    }
    list.sort_by(|a, b| b.file_date.cmp(&a.file_date));
    Ok(list)
}
#[tauri::command]
pub async fn curseforge_description(project_id: String) -> Result<String, String> {
    #[derive(Deserialize)]
    struct Body {
        data: String,
    }
    let id: u64 = project_id.parse().map_err(|_| "Неверный проект".to_string())?;
    let request_builder = api(&format!("mods/{id}/description"), None, None).map_err(|e| e.to_string())?;
    request::<Body>(request_builder).await.map(|b| b.data).map_err(|e| e.to_string())
}
pub async fn versions(
    project: &str,
    mc: Option<&str>,
    loader: Option<&ModLoader>,
) -> Result<Vec<ModVersionFile>> {
    Ok(files(project.parse()?, mc, loader, None)
        .await?
        .into_iter()
        .map(|f| ModVersionFile {
            sha1: f.sha(),
            required_dependencies: f.related(3).iter().map(ToString::to_string).collect(),
            id: f.id.to_string(),
            version_number: f.display_name.clone(),
            name: f.display_name,
            game_versions: f.game_versions,
            loaders: loader.iter().map(|l| l.as_str().to_owned()).collect(),
            file_name: f.file_name,
            file_size: f.file_length,
            download_url: f.download_url,
            published_at: f.file_date,
            downloads: f.download_count,
            version_type: match f.release_type {
                1 => "release",
                2 => "beta",
                _ => "alpha",
            }
            .into(),
        })
        .collect())
}
pub async fn install(
    client: &Client,
    storage: &Storage,
    id: &str,
    project: &str,
    version: Option<&str>,
    kind: ContentKind,
    title: Option<String>,
    author: Option<String>,
    icon: Option<String>,
) -> Result<ModInstallResult> {
    let inst = storage.load_instance(id)?;
    let root = project.parse::<u64>()?;
    let loader = (kind == ContentKind::Mod).then_some(&inst.loader);
    let meta = storage.load_mods_meta(id);
    let dir = storage.instance_dir(id).join(kind.folder_name());
    let mut seen = HashSet::new();
    let mut queue = vec![root];
    let mut jobs = vec![];
    let mut conflicts = vec![];
    for m in meta
        .items
        .values()
        .filter(|m| matches!(m.source, ModSource::CurseForge) && m.content_kind == kind)
    {
        if let Some(pid) = m.project_id.as_ref().and_then(|p| p.parse::<u64>().ok()) {
            if dir.join(&m.file_name).is_file() {
                seen.insert(pid);
            }
        }
    }
    ensure!(!seen.contains(&root), "Этот проект уже установлен");
    while let Some(pid) = queue.pop() {
        if !seen.insert(pid) {
            continue;
        }
        let main = pid == root;
        let selected = if main {
            version.map(str::parse).transpose()?
        } else {
            None
        };
        let f=files(pid,Some(&inst.mc_version),loader,selected).await?.into_iter().next().with_context(||format!("CurseForge не предоставил совместимый файл для проекта {pid}. Проверьте версию игры и разрешение на скачивание."))?;
        if loader.is_some() {
            queue.extend(f.related(3));
            conflicts.extend(f.related(5));
        }
        ensure!(
            !dir.join(format!("{}.disabled", f.file_name)).exists(),
            "Включите {}",
            f.file_name
        );
        jobs.push(Pending {
            previous: None,
            sha: f.sha().context("Нет SHA1")?,
            url: f.download_url.context("Скачивание запрещено")?,
            meta: InstalledModMeta {
                name: if main {
                    title.clone().unwrap_or_else(|| f.display_name.clone())
                } else {
                    f.display_name.clone()
                },
                file_name: f.file_name,
                project_id: Some(pid.to_string()),
                version_id: Some(f.id.to_string()),
                author: if main { author.clone() } else { None },
                icon_url: if main { icon.clone() } else { None },
                version: f.display_name,
                source: ModSource::CurseForge,
                content_kind: kind.clone(),
                installed_at: chrono::Utc::now().timestamp(),
            },
        });
    }
    for pid in conflicts {
        ensure!(!seen.contains(&pid), "Конфликт с модом CurseForge {pid}")
    }
    Ok(ModInstallResult {
        dependencies_installed: jobs.len().saturating_sub(1),
        installed_files: commit(client, storage, id, &kind, jobs).await?,
    })
}

#[test]
fn extracts_only_required_and_incompatible_projects() {
    let file:File=serde_json::from_value(serde_json::json!({
 "id":123,"displayName":"Test","fileName":"test.jar","releaseType":1,"fileDate":"2026-01-01","fileLength":10,
 "downloadCount":0,"isAvailable":true,"gameVersions":["Fabric","1.21"],"hashes":[{"algo":2,"value":"md5"},{"algo":1,"value":"sha1"}],
 "dependencies":[{"modId":12,"relationType":3},{"modId":13,"relationType":2},{"modId":14,"relationType":5}]
 })).unwrap();
    assert_eq!(file.related(3), vec![12]);
    assert_eq!(file.related(5), vec![14]);
    assert_eq!(file.sha().as_deref(), Some("sha1"));
    assert!(file.download_url.is_none());
}
