use super::*;
use crate::commands::AppState;
use anyhow::{ensure, Context};
use serde_json::{json, Value};
use std::fs;

pub(crate) struct Pending {
    pub meta: InstalledModMeta,
    pub url: String,
    pub sha: String,
    pub previous: Option<String>,
}
pub(crate) async fn commit(
    client: &Client,
    storage: &Storage,
    id: &str,
    kind: &ContentKind,
    jobs: Vec<Pending>,
) -> Result<Vec<String>> {
    replace_files(client, storage, id, kind, jobs, vec![]).await
}

// Stage downloads first. Move all superseded files together, including removals
// without a replacement. Restore the original set on any commit error.
pub(crate) async fn replace_files(
    client: &Client,
    storage: &Storage,
    id: &str,
    kind: &ContentKind,
    jobs: Vec<Pending>,
    mut old: Vec<String>,
) -> Result<Vec<String>> {
    let dir = storage.instance_dir(id).join(kind.folder_name());
    fs::create_dir_all(&dir)?;
    let tmp = tempfile::tempdir_in(&dir)?;
    let mut store = storage.load_mods_meta(id);
    let mut names = vec![];
    for name in &old {
        ensure!(crate::workshop::valid(name) && name.to_ascii_lowercase().ends_with(".jar"));
        store.items.remove(name);
    }
    for job in &jobs {
        let name = &job.meta.file_name;
        ensure!(
            crate::workshop::valid(name) && !names.iter().any(|n: &String| n.eq_ignore_ascii_case(name)),
            "Некорректное или повторное имя файла {name}"
        );
        ensure!(
            !dir.join(name).try_exists()? || job.previous.as_ref() == Some(name) || old.contains(name),
            "Файл {name} уже существует"
        );
        if let Some(prev) = &job.previous {
            ensure!(
                crate::workshop::valid(prev) && !old.contains(prev),
                "Некорректный путь"
            );
            old.push(prev.clone());
            store.items.remove(prev.trim_end_matches(".disabled"));
        }
        let mut meta = job.meta.clone();
        meta.file_name = name.trim_end_matches(".disabled").to_owned();
        store.items.insert(meta.file_name.clone(), meta);
        names.push(name.clone());
        ensure!(
            job.url.starts_with("https://") && job.sha.len() == 40,
            "Нет проверенной ссылки для {name}"
        );
        download_single_file(
            client,
            &job.url,
            &tmp.path().join(name),
            Some(&job.sha),
            None,
        )
        .await?;
    }
    let backup = tmp.path().join("previous");
    fs::create_dir(&backup)?;
    let mut moved = vec![];
    let mut added = vec![];
    let result = (|| -> Result<()> {
        for name in &old {
            fs::rename(dir.join(name), backup.join(name))?;
            moved.push(name);
        }
        for name in &names {
            fs::rename(tmp.path().join(name), dir.join(name))?;
            added.push(name);
        }
        storage.save_mods_meta(id, &store)?;
        Ok(())
    })();
    if let Err(e) = result {
        for name in added {
            let _ = fs::remove_file(dir.join(name));
        }
        let mut failed = false;
        for name in moved {
            failed |= fs::rename(backup.join(name), dir.join(name)).is_err();
        }
        if failed {
            anyhow::bail!("Ошибка отката. Файлы сохранены в {}", tmp.keep().display())
        }
        return Err(e);
    }
    Ok(names)
}
type Inventory = HashMap<String, (String, ModrinthVersion)>;
async fn inventory(
    client: &Client,
    storage: &Storage,
    id: &str,
    updates: bool,
) -> Result<(Inventory, Vec<ModrinthVersion>, usize)> {
    use sha1::{Digest, Sha1};
    let inst = storage.load_instance(id)?;
    let dir = storage.instance_dir(id).join("mods");
    let hashes = tokio::task::spawn_blocking(move || -> Result<Vec<(String, String)>> {
        let mut files = vec![];
        if dir.try_exists()? {
            for entry in fs::read_dir(dir)? {
                let entry = entry?;
                let name = entry.file_name().to_string_lossy().to_string();
                if !entry.file_type()?.is_file()
                    || !name
                        .trim_end_matches(".disabled")
                        .to_lowercase()
                        .ends_with(".jar")
                {
                    continue;
                }
                let mut digest = Sha1::new();
                std::io::copy(&mut fs::File::open(entry.path())?, &mut digest)?;
                files.push((name, format!("{:x}", digest.finalize())));
            }
        }
        Ok(files)
    })
    .await??;
    let mut known = Inventory::new();
    let mut newer = vec![];
    for chunk in hashes.chunks(100) {
        let mut params = json!({"algorithm":"sha1","hashes":chunk.iter().map(|(_,hash)|hash).collect::<Vec<_>>()});
        let current = client
            .post("https://api.modrinth.com/v2/version_files")
            .json(&params)
            .send()
            .await?
            .error_for_status()?
            .json::<HashMap<String, ModrinthVersion>>()
            .await?;
        let mut latest = if updates {
            params["loaders"] = json!([inst.loader.as_str()]);
            params["game_versions"] = json!([inst.mc_version]);
            client
                .post("https://api.modrinth.com/v2/version_files/update")
                .json(&params)
                .send()
                .await?
                .error_for_status()?
                .json::<HashMap<String, ModrinthVersion>>()
                .await?
        } else {
            HashMap::new()
        };
        for (name, hash) in chunk {
            if let Some(v) = current.get(hash) {
                ensure!(
                    !known.contains_key(&v.project_id),
                    "Две копии мода {}. Уберите дубликат.",
                    v.name
                );
                if let Some(next) = latest.remove(hash) {
                    if next.project_id == v.project_id
                        && next.id != v.id
                        && next.date_published > v.date_published
                    {
                        newer.push(next)
                    }
                }
                known.insert(v.project_id.clone(), (name.clone(), v.clone()));
            }
        }
    }
    let unknown = hashes.len() - known.len();
    Ok((known, newer, unknown))
}
fn conflicts(a: &ModrinthVersion, b: &ModrinthVersion) -> bool {
    a.dependencies.iter().any(|d| {
        d.dependency_type == "incompatible"
            && d.version_id
                .as_ref()
                .map_or(d.project_id.as_ref() == Some(&b.project_id), |v| v == &b.id)
    })
}
async fn install(
    client: &Client,
    storage: &Storage,
    id: &str,
    kind: ContentKind,
    mut queue: Vec<ModrinthVersion>,
    known: Inventory,
    hints: (Option<String>, Option<String>, Option<String>),
) -> Result<ModInstallResult> {
    let inst = storage.load_instance(id)?;
    let root_id = queue.first().map(|v| v.project_id.clone());
    let roots = queue.len();
    let mut plan = HashMap::new();
    while let Some(v) = queue.pop() {
        if let Some(other) = plan.get(&v.project_id) {
            let other: &ModrinthVersion = other;
            ensure!(other.id == v.id, "Требуются разные версии {}", v.name);
            continue;
        }
        ensure!(
            v.game_versions.contains(&inst.mc_version),
            "{} не подходит для Minecraft {}",
            v.name,
            inst.mc_version
        );
        if kind == ContentKind::Mod {
            ensure!(
                v.loaders.iter().any(|l| l == inst.loader.as_str()),
                "{} не подходит для {}",
                v.name,
                inst.loader.as_str()
            );
            let disabled = known
                .get(&v.project_id)
                .is_some_and(|(n, _)| n.ends_with(".disabled"));
            for d in v
                .dependencies
                .iter()
                .filter(|d| d.dependency_type == "required" && !disabled)
            {
                if let Some(pid) = &d.project_id {
                    if pid == &v.project_id {
                        continue;
                    }
                    if let Some(existing) = plan
                        .get(pid)
                        .or_else(|| queue.iter().find(|q| q.project_id == *pid))
                        .or_else(|| known.get(pid).map(|p| &p.1))
                    {
                        ensure!(
                            d.version_id.as_ref().is_none_or(|x| *x == existing.id),
                            "{} требует другую версию {}",
                            v.name,
                            existing.name
                        );
                        ensure!(
                            !known
                                .get(pid)
                                .is_some_and(|(n, _)| n.ends_with(".disabled")),
                            "Включите зависимость {}",
                            existing.name
                        );
                        continue;
                    }
                }
                let dep_id = if let Some(vid) = &d.version_id {
                    vid.clone()
                } else {
                    let pid = d
                        .project_id
                        .as_deref()
                        .context("У зависимости нет идентификатора")?;
                    get_modrinth_versions(client, pid, Some(&inst.mc_version), Some(&inst.loader))
                        .await?
                        .first()
                        .with_context(|| format!("Для {} не найдена зависимость {pid}", v.name))?
                        .id
                        .clone()
                };
                let dep = client
                    .get(format!("https://api.modrinth.com/v2/version/{dep_id}"))
                    .send()
                    .await?
                    .error_for_status()?
                    .json::<ModrinthVersion>()
                    .await?;
                if dep.project_id != v.project_id {
                    queue.push(dep)
                }
            }
        }
        plan.insert(v.project_id.clone(), v);
    }
    for a in plan.values() {
        if known
            .get(&a.project_id)
            .is_some_and(|(n, _)| n.ends_with(".disabled"))
        {
            continue;
        }
        for b in plan.values().chain(
            known
                .values()
                .filter(|(n, v)| !n.ends_with(".disabled") && !plan.contains_key(&v.project_id))
                .map(|(_, b)| b),
        ) {
            if a.project_id != b.project_id && (conflicts(a, b) || conflicts(b, a)) {
                anyhow::bail!("Конфликт модов: {} и {}", a.name, b.name)
            }
        }
    }
    let meta = storage.load_mods_meta(id);
    let mut jobs = vec![];
    for (_, v) in plan {
        if known
            .get(&v.project_id)
            .is_some_and(|(_, old)| old.id == v.id)
        {
            continue;
        }
        let file = v
            .files
            .iter()
            .find(|f| f.primary)
            .or_else(|| v.files.first())
            .context("Нет файла")?;
        let previous = known.get(&v.project_id).map(|p| p.0.clone());
        let mut name = file.filename.clone();
        if previous.as_ref().is_some_and(|n| n.ends_with(".disabled")) {
            name.push_str(".disabled")
        }
        let old = previous
            .as_ref()
            .and_then(|n| meta.items.get(n.trim_end_matches(".disabled")));
        let hint = if roots == 1 && root_id.as_ref() == Some(&v.project_id) {
            hints.clone()
        } else {
            Default::default()
        };
        jobs.push(Pending {
            previous,
            url: file.url.clone(),
            sha: file.hashes.get("sha1").context("Нет SHA1")?.clone(),
            meta: InstalledModMeta {
                file_name: name,
                project_id: Some(v.project_id),
                version_id: Some(v.id),
                name: hint
                    .0
                    .or_else(|| old.map(|m| m.name.clone()))
                    .unwrap_or(v.name),
                author: hint.1.or_else(|| old.and_then(|m| m.author.clone())),
                icon_url: hint.2.or_else(|| old.and_then(|m| m.icon_url.clone())),
                source: ModSource::Modrinth,
                content_kind: kind.clone(),
                version: v.version_number,
                installed_at: chrono::Utc::now().timestamp(),
            },
        });
    }
    Ok(ModInstallResult {
        dependencies_installed: jobs.len().saturating_sub(roots),
        installed_files: commit(client, storage, id, &kind, jobs).await?,
    })
}
pub(super) async fn single(
    client: &Client,
    storage: &Storage,
    id: &str,
    kind: ContentKind,
    v: ModrinthVersion,
    hints: (Option<String>, Option<String>, Option<String>),
) -> Result<ModInstallResult> {
    let known = if kind == ContentKind::Mod {
        inventory(client, storage, id, false).await?.0
    } else {
        Inventory::new()
    };
    install(client, storage, id, kind, vec![v], known, hints).await
}
#[tauri::command]
pub async fn mod_updates(
    state: tauri::State<'_, AppState>,
    instance_id: String,
    apply: bool,
    selected: Option<Vec<String>>,
    pinned: Option<Vec<String>>,
    rollback: Option<String>,
) -> Result<Value, String> {
    let id = &instance_id;
    let _guard = if apply {
        crate::maintenance::before_mod_change(&state, id).await?
    } else {
        crate::workshop::lock(id)?
    };
    async {
        let (known, mut newer, unknown) = inventory(&state.client, &state.storage, id, rollback.is_none()).await?;
        let instance=state.storage.load_instance(id)?;
        let history=state.storage.instance_dir(id).join(".slate-versions.json");
        let mut previous:HashMap<String,(String,String)>=fs::read(&history).ok().and_then(|b|serde_json::from_slice(&b).ok()).unwrap_or_default();
        let base=|pid:&String| known[pid].0.trim_end_matches(".disabled").to_owned();
        let pinned=pinned.unwrap_or_default();
        let allowed=|pid:&String| !pinned.contains(&base(pid)) && !pinned.contains(pid);
        if let Some(file)=rollback {
            let (pid,(_,current))=known.iter().find(|(_, (n,_))| *n==file).context("Мод не найден")?;
            ensure!(allowed(pid),"Сначала снимите фиксацию версии");
            let (_,vid)=previous.get(pid).filter(|(now,_)|*now==current.id).context("Нет предыдущей версии")?;
            ensure!(vid.bytes().all(|c|c.is_ascii_alphanumeric()));
            let v=state.client.get(format!("https://api.modrinth.com/v2/version/{vid}")).send().await?.error_for_status()?.json::<ModrinthVersion>().await?;
            ensure!(v.project_id==*pid && v.id==*vid);
            newer=vec![v];
        }
        newer.retain(|v|allowed(&v.project_id) && selected.as_ref().is_none_or(|names|names.contains(&known[&v.project_id].0)));
        let details=known.iter().map(|(pid,(file,v))|{
            let next=newer.iter().find(|n|n.project_id==*pid);
            json!({"file":file,"id":pid,"version":v.version_number,"next":next.map(|n|&n.version_number),
                "notes":next.and_then(|n|n.changelog.as_deref()).map(|s|s.chars().take(5000).collect::<String>()),
                "rollback":previous.get(pid).is_some_and(|(now,_)|*now==v.id),
                "incompatible":!v.game_versions.contains(&instance.mc_version)||!v.loaders.iter().any(|l|l==instance.loader.as_str())||
                known.values().any(|(n,b)|!n.ends_with(".disabled") && b.project_id!=*pid && (conflicts(v,b)||conflicts(b,v)))})
        }).collect::<Vec<_>>();
        let changes: Vec<_> = newer
            .iter()
            .map(|v| format!("{} → {}", known[&v.project_id].0, v.version_number))
            .collect();
        if apply && !newer.is_empty() {
            for n in &newer {previous.insert(n.project_id.clone(),(n.id.clone(),known[&n.project_id].1.id.clone()));}
            install(
                &state.client,
                &state.storage,
                id,
                ContentKind::Mod,
                newer,
                known,
                Default::default(),
            )
            .await?;
            crate::storage::atomic_write(&history,&serde_json::to_vec(&previous)?)?;
        }
        Ok::<_, anyhow::Error>(json!({"changes":changes,"unknown":unknown,"details":details}))
    }
    .await
    .map_err(|e| format!("{e:#}"))
}

#[test]
fn conflict_matches_only_declared_versions() {
    let mut a:ModrinthVersion=serde_json::from_value(json!({"id":"a","project_id":"A","name":"A","version_number":"1","date_published":"","downloads":0,"version_type":"release"})).unwrap();
    let mut b = a.clone();
    b.id = "b1".into();
    b.project_id = "B".into();
    a.dependencies.push(ModrinthDependency {
        project_id: Some("B".into()),
        version_id: Some("b1".into()),
        dependency_type: "incompatible".into(),
    });
    assert!(conflicts(&a, &b));
    b.id = "b2".into();
    assert!(!conflicts(&a, &b));
    a.dependencies[0].version_id = None;
    assert!(conflicts(&a, &b));
}

#[tauri::command]
pub async fn fix_dependencies(
    state: tauri::State<'_, AppState>,
    instance_id: String,
) -> Result<Value, String> {
    let _guard = crate::maintenance::before_mod_change(&state, &instance_id).await?;
    async {
        let (known, _, unknown) =
            inventory(&state.client, &state.storage, &instance_id, false).await?;
        let roots = known
            .values()
            .filter(|(n, _)| !n.ends_with(".disabled"))
            .map(|(_, v)| v.clone())
            .collect::<Vec<_>>();
        let result = install(
            &state.client,
            &state.storage,
            &instance_id,
            ContentKind::Mod,
            roots,
            known,
            Default::default(),
        )
        .await?;
        Ok::<_, anyhow::Error>(json!({"added":result.installed_files.len(),"unknown":unknown}))
    }
    .await
    .map_err(|e| format!("{e:#}"))
}
