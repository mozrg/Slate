use crate::{commands::AppState, models::ModLoader, storage::Storage};
use anyhow::{ensure, Context, Result};
use base64::Engine;
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::{LazyLock, Mutex},
};
use tauri::State;
use walkdir::WalkDir;

static BUSY: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Default::default);
pub struct Guard(String);
impl Drop for Guard {
    fn drop(&mut self) {
        BUSY.lock().unwrap().remove(&self.0);
    }
}
pub fn valid(name: &str) -> bool {
    !name.is_empty()
        && !name.ends_with(['.', ' '])
        && !name.contains(['/', '\\', ':', '\0'])
        && name != ".."
        && name != "."
}
pub fn lock(id: &str) -> Result<Guard, String> {
    if !valid(id) || !BUSY.lock().unwrap().insert(id.to_owned()) {
        return Err("Сборка занята. Повторите позже.".into());
    }
    Ok(Guard(id.to_owned()))
}
pub async fn protect(state: &AppState, id: &str) -> Result<Guard, String> {
    let guard = lock(id)?;
    if state.running.lock().await.contains_key(id) {
        return Err("Сначала закройте игру в этой сборке".into());
    }
    let store = state.storage.clone();
    let id = id.to_owned();
    tokio::task::spawn_blocking(move || {
        store.load_instance(&id)?;
        snapshot(
            &store.instance_dir(&id).join("saves"),
            &store.base_dir.join("backups").join(id),
        )
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| format!("Ошибка резервной копии: {e:#}"))?;
    Ok(guard)
}
pub(crate) fn tree(dir: &Path) -> Result<Vec<PathBuf>> {
    let mut files = vec![];
    for entry in WalkDir::new(dir).follow_root_links(false) {
        let entry = entry?;
        ensure!(
            !entry.path_is_symlink() && (entry.file_type().is_file() || entry.file_type().is_dir()),
            "Ссылка в папке {}",
            entry.path().display()
        );
        if entry.file_type().is_file() {
            files.push(entry.path().strip_prefix(dir)?.to_owned());
        }
    }
    files.sort();
    Ok(files)
}
pub(crate) fn copies(root: &Path) -> Result<Vec<String>> {
    fs::create_dir_all(root)?;
    let mut list = vec![];
    for item in fs::read_dir(root)? {
        let item = item?;
        let name = item.file_name().to_string_lossy().into_owned();
        if item.file_type()?.is_dir()
            && name.len() == 17
            && name.bytes().all(|v| v.is_ascii_digit())
        {
            list.push(name)
        }
    }
    list.sort_by(|a, b| b.cmp(a));
    Ok(list)
}
pub(crate) fn copy_tree(from: &Path, to: &Path, files: &[PathBuf]) -> Result<()> {
    for file in files {
        let target = to.join(file);
        fs::create_dir_all(target.parent().unwrap())?;
        fs::copy(from.join(file), target)?;
    }
    Ok(())
}
fn snapshot(saves: &Path, root: &Path) -> Result<()> {
    if !saves.try_exists()? {
        return Ok(());
    }
    let files = tree(saves)?;
    if files.is_empty() {
        return Ok(());
    }
    let list = copies(root)?;
    if let Some(last) = list.first() {
        let old = root.join(last);
        if files == tree(&old)?
            && files.iter().all(|f| {
                let (Ok(a), Ok(b)) = (fs::metadata(saves.join(f)), fs::metadata(old.join(f)))
                else {
                    return false;
                };
                a.len() == b.len()
                    && a.modified()
                        .ok()
                        .is_some_and(|t| Some(t) == b.modified().ok())
            })
        {
            return Ok(());
        }
    }
    let tmp = tempfile::tempdir_in(root)?;
    copy_tree(saves, tmp.path(), &files)?;
    fs::rename(
        tmp.path(),
        root.join(chrono::Utc::now().format("%Y%m%d%H%M%S%3f").to_string()),
    )?;
    for old in list.iter().skip(4) {
        fs::remove_dir_all(root.join(old))?;
    }
    Ok(())
}
fn restore(saves: &Path, root: &Path, name: &str) -> Result<()> {
    ensure!(copies(root)?.iter().any(|n| n == name), "Копия не найдена");
    let source = root.join(name);
    let files = tree(&source)?;
    ensure!(!files.is_empty(), "Пустая копия");
    let tmp = tempfile::tempdir_in(saves.parent().unwrap())?;
    let next = tmp.path().join("next");
    copy_tree(&source, &next, &files)?;
    snapshot(saves, root)?;
    let old = tmp.path().join("old");
    let exists = saves.try_exists()?;
    if exists {
        fs::rename(saves, &old)?;
    }
    if let Err(e) = fs::rename(next, saves) {
        if exists && fs::rename(&old, saves).is_err() {
            let keep = tmp.keep();
            anyhow::bail!("Исходные миры сохранены в {}", keep.display());
        }
        return Err(e.into());
    }
    Ok(())
}

fn export(store: &Storage, id: &str) -> Result<Value> {
    let inst = store.load_instance(id)?;
    let mut deps = json!({"minecraft":inst.mc_version});
    if inst.loader != ModLoader::Vanilla {
        let name = match inst.loader {
            ModLoader::Fabric => "fabric-loader",
            ModLoader::Quilt => "quilt-loader",
            _ => inst.loader.as_str(),
        };
        deps[name] = json!(inst
            .loader_version
            .filter(|v| !v.is_empty())
            .context("Запустите сборку для определения версии загрузчика")?);
    }
    let Some(mut out) = rfd::FileDialog::new()
        .add_filter("Modrinth", &["mrpack"])
        .set_file_name("Slate.mrpack")
        .save_file()
    else {
        return Ok(Value::Null);
    };
    if out.extension().and_then(|v| v.to_str()) != Some("mrpack") {
        out.set_extension("mrpack");
        ensure!(!out.exists(), "Файл уже существует");
    }
    write_pack(&store.instance_dir(id), &out, &inst.name, deps)?;
    Ok(json!(out))
}

fn write_pack(instance: &Path, out: &Path, title: &str, deps: Value) -> Result<()> {
    let tmp = tempfile::NamedTempFile::new_in(out.parent().unwrap())?;
    let mut zip = zip::ZipWriter::new(tmp.as_file());
    let opts =
        zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    zip.start_file("modrinth.index.json", opts)?;
    zip.write_all(&serde_json::to_vec(&json!({"formatVersion":1,"game":"minecraft","versionId":"1.0.0","name":title,"dependencies":deps,"files":[]}))?)?;
    for dir in ["mods", "resourcepacks", "shaderpacks"] {
        let path = instance.join(dir);
        if !path.try_exists()? {
            continue;
        }
        for rel in tree(&path)? {
            if rel.components().count() != 1
                || !matches!(
                    rel.extension().and_then(|e| e.to_str()),
                    Some("jar" | "zip")
                )
            {
                continue;
            }
            zip.start_file(format!("overrides/{dir}/{}", rel.display()), opts)?;
            std::io::copy(&mut fs::File::open(path.join(rel))?, &mut zip)?;
        }
    }
    zip.finish()?.sync_all()?;
    tmp.persist(out)?;
    Ok(())
}

#[tauri::command]
pub async fn instance_tool(
    state: State<'_, AppState>,
    instance_id: String,
    action: String,
    name: Option<String>,
) -> Result<Value, String> {
    let id = instance_id;
    if !valid(&id) {
        return Err("Недопустимый ID".into());
    }
    let _guard = if action == "image" {
        None
    } else {
        Some(lock(&id)?)
    };
    let storage = state.storage.clone();
    if action == "restore" && state.running.lock().await.contains_key(&id) {
        return Err("Закройте игру перед восстановлением".into());
    }
    tokio::task::spawn_blocking(move || -> Result<Value> {
        storage.load_instance(&id)?;
        let dir = storage.instance_dir(&id);
        let root = storage.base_dir.join("backups").join(&id);
        let shots = dir.join("screenshots");
        let file = name.unwrap_or_default();
        match action.as_str() {
            "backups" => Ok(json!(copies(&root)?)),
            "restore" => {
                restore(&dir.join("saves"), &root, &file)?;
                Ok(json!(copies(&root)?))
            }
            "export" => export(&storage, &id),
            "gallery" => {
                let mut list = vec![];
                if shots.try_exists()? {
                    for p in tree(&shots)? {
                        if p.components().count() == 1
                            && p.extension().is_some_and(|e| e.eq_ignore_ascii_case("png"))
                        {
                            list.push(p)
                        }
                    }
                }
                list.reverse();
                Ok(json!(list))
            }
            "image" => {
                ensure!(
                    valid(&file) && file.to_lowercase().ends_with(".png") && !shots.is_symlink(),
                    "Неверное имя"
                );
                let path = shots.join(file);
                let meta = fs::symlink_metadata(&path)?;
                ensure!(
                    meta.is_file() && meta.len() <= 32 * 1024 * 1024,
                    "Недоступный снимок"
                );
                Ok(json!(format!(
                    "data:image/png;base64,{}",
                    base64::engine::general_purpose::STANDARD.encode(fs::read(path)?)
                )))
            }
            _ => anyhow::bail!("Неизвестная операция"),
        }
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| format!("{e:#}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pack_contains_only_selected_content() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let root = tmp.path();
        for path in [
            "mods/test.jar",
            "mods/off.jar.disabled",
            "mods/secret.json",
            "saves/world.dat",
            "shaderpacks/shader.zip",
        ] {
            let file = root.join(path);
            fs::create_dir_all(file.parent().unwrap())?;
            fs::write(file, b"fixture")?;
        }
        let out = root.join("test.mrpack");
        write_pack(root, &out, "Test", json!({"minecraft":"1.21.1"}))?;
        let mut archive = zip::ZipArchive::new(fs::File::open(out)?)?;
        assert_eq!(archive.len(), 3);
        assert!(archive.by_name("overrides/mods/test.jar").is_ok());
        assert!(archive.by_name("overrides/shaderpacks/shader.zip").is_ok());
        let index: Value = serde_json::from_reader(archive.by_name("modrinth.index.json")?)?;
        assert_eq!(index["dependencies"]["minecraft"], "1.21.1");
        Ok(())
    }
    #[test]
    fn roundtrip() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let saves = tmp.path().join("saves");
        let root = tmp.path().join("b");
        fs::create_dir_all(saves.join("world"))?;
        let f = saves.join("world/level.dat");
        fs::write(&f, "A")?;
        snapshot(&saves, &root)?;
        let first = copies(&root)?[0].clone();
        fs::write(&f, "BB")?;
        std::thread::sleep(std::time::Duration::from_millis(5));
        assert!(restore(&saves, &root, "..").is_err());
        restore(&saves, &root, &first)?;
        assert_eq!(fs::read_to_string(f)?, "A");
        assert_eq!(copies(&root)?.len(), 2);
        Ok(())
    }
}
