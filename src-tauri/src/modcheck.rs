//! Reads mod ids and required dependencies, and switches sets of mods for the culprit search.
use crate::{commands::AppState, models::ContentKind, storage::Storage};
use serde::Serialize;
use std::{collections::HashSet, fs, io::{Cursor, Read, Seek}, path::Path};
use tauri::State;

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ModInfo {
    file_name: String,
    enabled: bool,
    /// Ids declared by the jar itself.
    ids: Vec<String>,
    /// Ids it makes available, including nested jars.
    provides: Vec<String>,
    requires: Vec<String>,
}

fn text<R: Read + Seek>(zip: &mut zip::ZipArchive<R>, name: &str) -> Option<String> {
    let mut out = String::new();
    zip.by_name(name).ok()?.take(1 << 20).read_to_string(&mut out).ok()?;
    Some(out)
}

fn parse_toml(src: &str, info: &mut ModInfo) {
    let (mut section, mut dep, mut required) = (String::new(), None::<String>, false);
    // The trailing header flushes the last dependency block.
    for line in src.lines().chain(["[end]"]) {
        let line = line.split('#').next().unwrap_or("").trim();
        if line.starts_with('[') {
            if let Some(id) = dep.take() {
                if required { info.requires.push(id); }
            }
            section = line.to_string();
            required = false;
        } else if let Some((key, value)) = line.split_once('=') {
            let (key, value) = (key.trim(), value.trim().trim_matches(['"', '\'']));
            if section.starts_with("[[mods") && key == "modId" {
                info.ids.push(value.to_string());
            } else if section.starts_with("[[dependencies") {
                match key {
                    "modId" => dep = Some(value.to_string()),
                    "mandatory" => required |= value == "true",
                    "type" => required |= value.eq_ignore_ascii_case("required"),
                    _ => {}
                }
            }
        }
    }
}

fn scan<R: Read + Seek>(reader: R, depth: u8) -> ModInfo {
    let mut info = ModInfo::default();
    let Ok(mut zip) = zip::ZipArchive::new(reader) else { return info };
    if let Some(json) = text(&mut zip, "fabric.mod.json").and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok()) {
        info.ids.extend(json["id"].as_str().map(str::to_string));
        info.provides.extend(json["provides"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(str::to_string)));
        info.requires.extend(json["depends"].as_object().into_iter().flatten().map(|(k, _)| k.clone()));
    } else if let Some(toml) = text(&mut zip, "META-INF/neoforge.mods.toml").or_else(|| text(&mut zip, "META-INF/mods.toml")) {
        parse_toml(&toml, &mut info);
    }
    info.provides.extend(info.ids.clone());
    if depth < 3 {
        let nested: Vec<String> = zip.file_names()
            .filter(|n| n.ends_with(".jar") && (n.starts_with("META-INF/jarjar/") || n.starts_with("META-INF/jars/")))
            .map(str::to_string).collect();
        for name in nested {
            let mut bytes = Vec::new();
            let Ok(entry) = zip.by_name(&name) else { continue };
            if entry.take(64 << 20).read_to_end(&mut bytes).is_ok() {
                info.provides.extend(scan(Cursor::new(bytes), depth + 1).provides);
            }
        }
    }
    info
}

fn mods(dir: &Path) -> Vec<ModInfo> {
    let mut out = Vec::new();
    for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let lower = name.to_lowercase();
        let enabled = lower.ends_with(".jar");
        if !enabled && !lower.ends_with(".jar.disabled") { continue; }
        let Ok(file) = fs::File::open(entry.path()) else { continue };
        out.push(ModInfo { file_name: name, enabled, ..scan(file, 0) });
    }
    out.sort_by(|a, b| a.file_name.cmp(&b.file_name));
    out
}

#[tauri::command]
pub async fn mod_graph(state: State<'_, AppState>, instance_id: String) -> Result<Vec<ModInfo>, String> {
    let dir = state.storage.instance_dir(&instance_id).join("mods");
    tokio::task::spawn_blocking(move || mods(&dir)).await.map_err(|e| e.to_string())
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        let target = to.join(entry.file_name());
        if kind.is_dir() { copy_dir(&entry.path(), &target)?; }
        else if kind.is_file() { fs::copy(entry.path(), target)?; }
    }
    Ok(())
}

const KEEP_BACKUPS: usize = 3;

fn backup_root(storage: &Storage, id: &str) -> std::path::PathBuf {
    storage.base_dir.join("world-backups").join(id)
}

/// Finished backups, newest first.
fn backups(root: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(root).into_iter().flatten().flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .map(|e| e.file_name().to_string_lossy().to_string())
        .filter(|n| !n.ends_with(".partial"))
        .collect();
    names.sort_by(|a, b| b.cmp(a));
    names
}

fn prune(root: &Path) {
    for old in backups(root).into_iter().skip(KEEP_BACKUPS) {
        let _ = fs::remove_dir_all(root.join(old));
    }
}

/// Copies the worlds without pruning, so a restore never deletes its own source.
fn copy_saves(storage: &Storage, id: &str) -> std::io::Result<()> {
    let saves = storage.instance_dir(id).join("saves");
    if !saves.is_dir() { return Ok(()); }
    let root = backup_root(storage, id);
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S%.3f").to_string();
    let partial = root.join(format!("{stamp}.partial"));
    copy_dir(&saves, &partial)?;
    fs::rename(partial, root.join(stamp))
}

fn backup_saves(storage: &Storage, id: &str) -> std::io::Result<()> {
    copy_saves(storage, id)?;
    prune(&backup_root(storage, id));
    Ok(())
}

fn restore(storage: &Storage, id: &str, name: &str) -> anyhow::Result<()> {
    let root = backup_root(storage, id);
    anyhow::ensure!(backups(&root).iter().any(|n| n == name), "Копия не найдена");
    copy_saves(storage, id)?;
    let dir = storage.instance_dir(id);
    let saves = dir.join("saves");
    let next = tempfile::tempdir_in(&dir)?;
    copy_dir(&root.join(name), &next.path().join("saves"))?;
    let old = next.path().join("old");
    if saves.exists() { fs::rename(&saves, &old)?; }
    if let Err(e) = fs::rename(next.path().join("saves"), &saves) {
        let _ = fs::rename(&old, &saves);
        return Err(e.into());
    }
    prune(&root);
    Ok(())
}

#[tauri::command]
pub fn world_backups(state: State<'_, AppState>, instance_id: String) -> Vec<String> {
    backups(&backup_root(&state.storage, &instance_id))
}

/// Without a name creates a backup, with a name restores it.
#[tauri::command]
pub async fn world_backup(state: State<'_, AppState>, instance_id: String, restore_name: Option<String>) -> Result<(), String> {
    if state.running.lock().await.contains_key(&instance_id) {
        return Err("Закройте игру".into());
    }
    let _guard = crate::workshop::lock(&instance_id)?;
    let storage = state.storage.clone();
    tokio::task::spawn_blocking(move || match restore_name {
        Some(name) => restore(&storage, &instance_id, &name),
        None => backup_saves(&storage, &instance_id).map_err(Into::into),
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| format!("{e:#}"))
}

/// The newest crash report written since the last launch.
#[tauri::command]
pub fn crash_report(state: State<'_, AppState>, instance_id: String) -> Option<String> {
    let dir = state.storage.instance_dir(&instance_id);
    let launched = fs::metadata(dir.join("launches.txt")).ok()?.modified().ok()?;
    let (_, path) = fs::read_dir(dir.join("crash-reports")).ok()?.flatten()
        .filter(|e| e.path().extension().is_some_and(|x| x == "txt"))
        .filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path())))
        .filter(|(time, _)| *time >= launched)
        .max()?;
    let mut bytes = Vec::new();
    fs::File::open(path).ok()?.take(512 * 1024).read_to_end(&mut bytes).ok()?;
    Some(String::from_utf8_lossy(&bytes).into_owned())
}

/// Enables exactly the listed mods (names without ".disabled"); all others are disabled.
#[tauri::command]
pub async fn set_enabled_mods(state: State<'_, AppState>, instance_id: String, enabled: Vec<String>, backup_worlds: bool) -> Result<(), String> {
    if state.running.lock().await.contains_key(&instance_id) {
        return Err("Закройте игру".into());
    }
    if backup_worlds {
        backup_saves(&state.storage, &instance_id).map_err(|e| format!("Не удалось скопировать миры: {e}"))?;
    }
    // One history checkpoint for the whole switch, not one per file.
    let _guard = crate::maintenance::before_mod_change(&state, &instance_id).await?;
    let wanted: HashSet<String> = enabled.into_iter().collect();
    let dir = state.storage.instance_dir(&instance_id).join(ContentKind::Mod.folder_name());
    for m in mods(&dir) {
        let base = m.file_name.strip_suffix(".disabled").unwrap_or(&m.file_name);
        if m.enabled != wanted.contains(base) {
            crate::mods::toggle_installed_content(&state.storage, &instance_id, ContentKind::Mod, &m.file_name)
                .map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn restores_worlds_and_keeps_three_backups() {
        let tmp = tempfile::tempdir().unwrap();
        let storage = Storage { base_dir: tmp.path().to_path_buf() };
        let world = storage.instance_dir("a").join("saves").join("level");
        fs::create_dir_all(storage.instance_dir("a").join("saves")).unwrap();
        fs::write(&world, "old").unwrap();
        backup_saves(&storage, "a").unwrap();
        let first = backups(&backup_root(&storage, "a"))[0].clone();
        for _ in 0..3 {
            std::thread::sleep(std::time::Duration::from_millis(5));
            fs::write(&world, "new").unwrap();
            if backups(&backup_root(&storage, "a")).len() < 3 { backup_saves(&storage, "a").unwrap(); }
        }
        restore(&storage, "a", &first).unwrap();
        assert_eq!(fs::read_to_string(&world).unwrap(), "old");
        assert_eq!(backups(&backup_root(&storage, "a")).len(), 3);
    }
    #[test]
    fn reads_required_dependencies() {
        let mut info = ModInfo::default();
        parse_toml("[[mods]]\nmodId=\"a\" # x\n[[dependencies.a]]\nmodId=\"b\"\nmandatory=true\n[[dependencies.a]]\nmodId=\"c\"\ntype=\"optional\"\n[[dependencies.a]]\nmodId=\"d\"\ntype=\"required\"", &mut info);
        assert_eq!(info.ids, ["a"]);
        assert_eq!(info.requires, ["b", "d"]);
    }
}
