use crate::{
    commands::AppState,
    storage::Storage,
    workshop::{copy_tree, tree, valid},
};
use anyhow::{ensure, Context, Result};
use base64::Engine;
use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    time::Duration,
};
use tauri::State;

pub async fn before_mod_change(
    state: &AppState,
    id: &str,
) -> Result<crate::workshop::Guard, String> {
    let guard = crate::workshop::protect(state, id).await?;
    let store = state.storage.clone();
    let id = id.to_owned();
    tokio::task::spawn_blocking(move || checkpoint(&store, &id))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
    Ok(guard)
}
fn history(s: &Storage, id: &str) -> PathBuf {
    s.base_dir.join("mod-history").join(id)
}
fn checkpoint(s: &Storage, id: &str) -> Result<()> {
    let root = history(s, id);
    let dir = s.instance_dir(id);
    let list = crate::workshop::copies(&root)?;
    let tmp = tempfile::tempdir_in(&root)?;
    let mods = dir.join("mods");
    fs::create_dir_all(&mods)?;
    fs::create_dir(tmp.path().join("mods"))?;
    // Never link a live mod to its history. Only reuse files in older snapshots.
    let previous = list.first().map(|name| root.join(name).join("mods"));
    let files = tree(&mods)?;
    let mut same = previous
        .as_ref()
        .is_some_and(|p| tree(p).ok().as_ref() == Some(&files));
    for rel in files {
        let src = mods.join(&rel);
        let dst = tmp.path().join("mods").join(&rel);
        fs::create_dir_all(dst.parent().unwrap())?;
        let info = fs::metadata(&src)?;
        let old = previous.as_ref().map(|base| base.join(&rel));
        let unchanged = old
            .as_ref()
            .and_then(|p| fs::symlink_metadata(p).ok())
            .is_some_and(|m| {
                m.is_file() && m.len() == info.len() && m.modified().ok() == info.modified().ok()
            });
        if unchanged && fs::hard_link(old.as_ref().unwrap(), &dst).is_ok() {
            continue;
        }
        same &= unchanged;
        fs::copy(&src, &dst)?;
    }
    if same {
        return Ok(());
    }
    fs::write(
        tmp.path().join("meta.json"),
        serde_json::to_vec(&s.load_mods_meta(id))?,
    )?;
    fs::rename(
        tmp.path(),
        root.join(chrono::Utc::now().format("%Y%m%d%H%M%S%3f").to_string()),
    )?;
    for old in list.iter().skip(4) {
        fs::remove_dir_all(root.join(old))?
    }
    Ok(())
}
fn rollback(s: &Storage, id: &str, key: &str) -> Result<()> {
    restore_snapshot(s, id, key, true)
}
/// Returns the mods to the newest state that differs from the current one. Repeating goes further back.
fn undo(s: &Storage, id: &str) -> Result<bool> {
    let root = history(s, id);
    let listing = |dir: &Path| -> Result<Vec<(PathBuf, u64)>> {
        tree(dir)?
            .into_iter()
            .map(|f| Ok((f.clone(), fs::metadata(dir.join(f))?.len())))
            .collect()
    };
    let now = listing(&s.instance_dir(id).join("mods"))?;
    for key in crate::workshop::copies(&root)? {
        let different = listing(&root.join(&key).join("mods"))? != now;
        if different {
            restore_snapshot(s, id, &key, false)?;
        }
        // Used and identical snapshots are dropped, so the next undo moves on.
        fs::remove_dir_all(root.join(&key))?;
        if different {
            return Ok(true);
        }
    }
    Ok(false)
}
fn restore_snapshot(s: &Storage, id: &str, key: &str, keep_current: bool) -> Result<()> {
    let root = history(s, id);
    ensure!(crate::workshop::copies(&root)?.iter().any(|n| n == key));
    let from = root.join(key);
    let target = s.instance_dir(id).join("mods");
    let next = tempfile::tempdir_in(s.instance_dir(id))?;
    let src = from.join("mods");
    copy_tree(&src, next.path(), &tree(&src)?)?;
    let meta: crate::models::ModsMetadataStore =
        serde_json::from_slice(&fs::read(from.join("meta.json"))?)?;
    let mut current = s.load_mods_meta(id);
    current
        .items
        .retain(|_, m| m.content_kind != crate::models::ContentKind::Mod);
    current.items.extend(
        meta.items
            .into_iter()
            .filter(|(_, m)| m.content_kind == crate::models::ContentKind::Mod),
    );
    if keep_current {
        checkpoint(s, id)?;
    }
    let previous = tempfile::tempdir_in(s.instance_dir(id))?;
    let old = previous.path().join("old");
    fs::rename(&target, &old)?;
    let placed = fs::rename(next.path(), &target);
    if let Err(e) = placed.and_then(|_| {
        s.save_mods_meta(id, &current)
            .map_err(std::io::Error::other)
    }) {
        if target.exists() {
            let _ = fs::rename(&target, next.path().join("failed"));
        }
        if fs::rename(old, target).is_err() {
            anyhow::bail!("Копия сохранена в {}", previous.keep().display())
        }
        return Err(e.into());
    }
    Ok(())
}

pub fn duplicate(store: &Storage, id: &str, name: &str, skip: &[String]) -> Result<crate::models::Instance> {
    let mut inst = store.load_instance(id)?;
    let source = store.instance_dir(id);
    let tmp = tempfile::tempdir_in(store.instances_dir())?;
    let files = tree(&source)?
        .into_iter()
        .filter(|f| {
            ![
                "logs",
                "natives",
                "crash-reports",
                "instance.json",
                "launches.txt",
            ]
            .iter()
            .any(|p| f.starts_with(p))
                && !skip.iter().any(|p| f.starts_with(p))
        })
        .collect::<Vec<_>>();
    copy_tree(&source, tmp.path(), &files)?;
    inst.id = uuid::Uuid::new_v4().to_string();
    inst.name = name.trim().to_owned();
    inst.last_played = None;
    inst.created_at = chrono::Utc::now().timestamp();
    inst.play_time_secs = 0;
    inst.is_running = false;
    if let Some(path) = &inst.icon_path {
        if let Ok(rel) = Path::new(path).strip_prefix(&source) {
            inst.icon_path = Some(
                store
                    .instance_dir(&inst.id)
                    .join(rel)
                    .to_string_lossy()
                    .to_string(),
            )
        }
    }
    fs::write(
        tmp.path().join("instance.json"),
        serde_json::to_vec_pretty(&inst)?,
    )?;
    fs::rename(tmp.path(), store.instance_dir(&inst.id))?;
    crate::game_options::prepare(store, &inst)?;
    store.load_instance(&inst.id)
}
fn configs(dir: &Path) -> Result<Vec<PathBuf>> {
    if !dir.try_exists()? {
        return Ok(vec![]);
    }
    Ok(tree(dir)?
        .into_iter()
        .filter(|p| {
            matches!(
                p.extension().and_then(|v| v.to_str()),
                Some("json" | "toml" | "properties")
            )
        })
        .collect())
}
fn listing(dir: &Path) -> Result<Vec<Value>> {
    let mut worlds = vec![];
    if !dir.is_dir() || dir.is_symlink() {
        return Ok(worlds);
    }
    for item in fs::read_dir(dir)? {
        let item = item?;
        let p = item.path();
        let data = p.join("level.dat");
        if !item.file_type()?.is_dir() || !data.is_file() || data.is_symlink() {
            continue;
        }
        let files = tree(&p)?;
        let size: u64 = files
            .iter()
            .map(|f| fs::metadata(p.join(f)).map_or(0, |m| m.len()))
            .sum();
        let icon = p.join("icon.png");
        let image = if icon.is_file() && fs::metadata(&icon)?.len() < 1024 * 1024 {
            Some(format!(
                "data:image/png;base64,{}",
                base64::engine::general_purpose::STANDARD.encode(fs::read(icon)?)
            ))
        } else {
            None
        };
        worlds.push(json!({"name":item.file_name().to_string_lossy(),"size":size,"image":image,"date":fs::metadata(data)?.modified()?.duration_since(std::time::UNIX_EPOCH)?.as_millis()}));
    }
    Ok(worlds)
}

fn perform(
    s: &Storage,
    id: &str,
    action: &str,
    name: &str,
    value: Option<String>,
) -> Result<Value> {
    let inst = s.load_instance(id)?;
    let dir = s.instance_dir(id);
    let config = dir.join("config");
    let bin = s.base_dir.join("trash").join(id);
    match action {
        "shader" => {
            use std::io::Read;
            ensure!(
                valid(name)
                    && name
                        .trim_end_matches(".disabled")
                        .to_lowercase()
                        .ends_with(".zip")
            );
            let path = dir.join("shaderpacks").join(name);
            ensure!(fs::symlink_metadata(&path)?.is_file());
            let mut archive = zip::ZipArchive::new(fs::File::open(path)?)?;
            let preview = archive
                .file_names()
                .find(|f| {
                    matches!(
                        f.to_ascii_lowercase().as_str(),
                        "preview.png" | "screenshot.png" | "pack.png" | "shaders/preview.png"
                    )
                })
                .map(str::to_owned);
            if let Some(key) = preview {
                let mut bytes = Vec::new();
                archive
                    .by_name(&key)?
                    .take(4 * 1024 * 1024 + 1)
                    .read_to_end(&mut bytes)?;
                ensure!(bytes.len() <= 4 * 1024 * 1024);
                return Ok(json!(format!(
                    "data:image/png;base64,{}",
                    base64::engine::general_purpose::STANDARD.encode(bytes)
                )));
            }
            Ok(Value::Null)
        }
        "stats" => Ok(json!(fs::read_to_string(dir.join("launches.txt"))
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or_default())),
        "worlds" => Ok(json!(listing(&dir.join("saves"))?)),
        "history" => Ok(json!(crate::workshop::copies(&history(s, id))?)),
        "undo" => Ok(json!(undo(s, id)?)),
        "rollback" => {
            rollback(s, id, name)?;
            Ok(Value::Null)
        }
        "trash" => {
            fs::create_dir_all(&bin)?;
            Ok(json!(tree(&bin)?))
        }
        "recover" => {
            ensure!(
                valid(name) && !bin.is_symlink() && fs::symlink_metadata(bin.join(name))?.is_file()
            );
            let original = name.split_once('_').context("Неверное имя")?.1;
            ensure!(valid(original));
            let target = dir.join("mods").join(original);
            ensure!(!target.try_exists()?, "Такой файл уже существует");
            checkpoint(s, id)?;
            fs::rename(bin.join(name), target)?;
            Ok(Value::Null)
        }
        "configs" => Ok(json!(configs(&config)?)),
        "read" | "write" => {
            let rel = configs(&config)?
                .into_iter()
                .find(|p| p.to_str() == Some(name))
                .context("Файл не найден")?;
            let file = config.join(rel);
            ensure!(
                fs::metadata(&file)?.len() <= 1024 * 1024,
                "Файл больше 1 МБ"
            );
            if action == "read" {
                return Ok(json!(fs::read_to_string(file)?));
            }
            let text = value.context("Нет текста")?;
            ensure!(text.len() <= 1024 * 1024);
            if name.ends_with(".json") {
                serde_json::from_str::<Value>(&text)?;
            }
            let backup = file.with_extension(format!(
                "{}.slate-backup",
                file.extension().unwrap().to_string_lossy()
            ));
            ensure!(!backup.is_symlink());
            fs::copy(&file, backup)?;
            let tmp = tempfile::NamedTempFile::new_in(file.parent().unwrap())?;
            fs::write(tmp.path(), text)?;
            tmp.persist(file)?;
            Ok(Value::Null)
        }
        "memory" => {
            let mut sys = sysinfo::System::new();
            sys.refresh_memory();
            let total = sys.total_memory() / 1048576;
            let free = sys.available_memory() / 1048576;
            let need = if inst.mod_count > 180 {
                8192
            } else if inst.mod_count > 80 {
                6144
            } else if inst.mod_count > 20 {
                4096
            } else {
                3072
            };
            let mb = need.min(total / 2).min(free.saturating_sub(1024)).max(1024) / 256 * 256;
            Ok(json!({"mb":mb,"available":free,"total":total}))
        }
        "setMemory" => {
            let mut updated = inst;
            let mb = name.parse::<u32>()?;
            ensure!((1024..=8192).contains(&mb));
            updated.memory_mb = mb;
            s.save_instance(&updated)?;
            Ok(Value::Null)
        }
        "cleanup" => {
            let mut freed = 0;
            let cache = s.cache_dir();
            if cache.is_dir() {
                for f in tree(&cache)? {
                    let p = cache.join(f);
                    let m = fs::metadata(&p)?;
                    if m.modified()?.elapsed().unwrap_or_default() > Duration::from_secs(30 * 86400)
                    {
                        fs::remove_file(p)?;
                        freed += m.len();
                    }
                }
            }
            Ok(json!(freed))
        }
        _ => anyhow::bail!("Неизвестная команда"),
    }
}
// Global preference: no instance lock, inventory scan or backup required.
#[tauri::command]
pub async fn auto_cleanup(state: State<'_, AppState>, enabled: Option<bool>) -> Result<bool, String> {
    let path = state.storage.base_dir.join("autoclean");
    if path.is_symlink() {
        return Err("Недопустимый путь настройки автоочистки".into());
    }
    match enabled {
        Some(true) => fs::write(&path, "1").map_err(|e| e.to_string())?,
        Some(false) => match fs::remove_file(&path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.to_string()),
            _ => {}
        },
        None => {}
    }
    path.try_exists().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn maintenance(
    state: State<'_, AppState>,
    instance_id: String,
    action: String,
    name: Option<String>,
    value: Option<String>,
) -> Result<Value, String> {
    let _guard = crate::workshop::lock(&instance_id)?;
    if matches!(
        action.as_str(),
        "write" | "recover" | "rollback" | "undo" | "setMemory" | "cleanup"
    ) && state.running.lock().await.contains_key(&instance_id)
    {
        return Err("Закройте игру".into());
    }
    let store = state.storage.clone();
    tokio::task::spawn_blocking(move || {
        perform(
            &store,
            &instance_id,
            &action,
            &name.unwrap_or_default(),
            value,
        )
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| format!("{e:#}"))
}

pub fn auto_clean(s: &Storage) -> Result<()> {
    if !s.base_dir.join("autoclean").is_file() {
        return Ok(());
    }
    let old = |p: &Path, days: u64| {
        fs::metadata(p)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|d| d > Duration::from_secs(days * 86400))
    };
    let cache = s.cache_dir();
    if cache.is_dir() {
        for f in tree(&cache)? {
            let p = cache.join(f);
            if old(&p, 30) {
                let _ = fs::remove_file(p);
            }
        }
    }
    let instances = s.load_instances();
    let cfg = s.load_config();
    for major in [8, 17, 21, 25] {
        let dir = s.runtimes_dir().join(format!("temurin-{major}"));
        let marker = dir.join(".slate-managed");
        if !marker.is_file()
            || !old(&marker, 90)
            || dir.is_symlink()
            || s.runtimes_dir().is_symlink()
        {
            continue;
        }
        let pinned = |path: Option<&str>| {
            path.is_some_and(|p| {
                p.to_lowercase()
                    .starts_with(&dir.to_string_lossy().to_lowercase())
            })
        };
        if pinned(cfg.default_java_path.as_deref())
            || instances.iter().any(|i| {
                pinned(i.java_path.as_deref())
                    || crate::java::required_java_major(&i.mc_version, None) == major
                    || (major == 25 && i.mc_version.starts_with("26."))
            })
        {
            continue;
        }
        if tree(&dir).is_ok() {
            let _ = fs::remove_dir_all(dir);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
fn undo_steps_back_through_mod_changes() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let s = Storage { base_dir: tmp.path().to_path_buf() };
    let mods = s.instance_dir("a").join("mods");
    fs::create_dir_all(&mods)?;
    fs::create_dir_all(history(&s, "a"))?;
    fs::write(mods.join("a.jar"), "a")?;
    fs::write(mods.join("b.jar"), "b")?;
    checkpoint(&s, "a")?;
    fs::remove_file(mods.join("a.jar"))?;
    std::thread::sleep(std::time::Duration::from_millis(5));
    checkpoint(&s, "a")?;
    fs::rename(mods.join("b.jar"), mods.join("b.jar.disabled"))?;
    assert!(undo(&s, "a")?);
    assert!(mods.join("b.jar").exists() && !mods.join("a.jar").exists());
    assert!(undo(&s, "a")?);
    assert!(mods.join("a.jar").exists());
    assert!(!undo(&s, "a")?);
    Ok(())
}
#[test]
    fn restores_mods_and_copies_worlds() -> Result<()> {
        let t = tempfile::tempdir()?;
        let s = Storage {
            base_dir: t.path().into(),
        };
        s.ensure_dirs()?;
        let inst = serde_json::from_value(
            json!({"id":"a","name":"A","mcVersion":"1.21","loader":"fabric","memoryMb":4096,"jvmArgs":"","windowWidth":800,"windowHeight":600,"createdAt":0,"playTimeSecs":0}),
        )?;
        s.save_instance(&inst)?;
        let dir = s.instance_dir("a");
        fs::write(dir.join("mods/a.jar"), b"one")?;
        fs::write(dir.join("saves/a.dat"), b"world")?;
        checkpoint(&s, "a")?;
        let first = crate::workshop::copies(&history(&s, "a"))?[0].clone();
        fs::write(dir.join("mods/a.jar"), b"changed")?;
        std::thread::sleep(Duration::from_millis(5));
        rollback(&s, "a", &first)?;
        assert_eq!(fs::read(dir.join("mods/a.jar"))?, b"one");
        let new = duplicate(&s, "a", "B", &[])?;
        assert_eq!(
            fs::read(s.instance_dir(&new.id).join("saves/a.dat"))?,
            b"world"
        );
        fs::write(dir.join("config/sample.json"), b"{}")?;
        assert!(perform(&s, "a", "write", "sample.json", Some("bad".into())).is_err());
        assert_eq!(fs::read(dir.join("config/sample.json"))?, b"{}");
        Ok(())
    }
}
