//! Direct room transfers. Only approved members may request numbered files
//! from a frozen snapshot. A peer never chooses a source path on the host.
#[cfg(test)]
mod tests;
use super::{CoopManager, Room};
use crate::{
    commands::AppState,
    models::{Instance, ModLoader},
    storage::Storage,
};
use anyhow::{ensure, Context, Result};
use iroh::endpoint::{Connection, RecvStream, SendStream};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::{AppHandle, Emitter, State};
use tokio::{
    io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt},
    time::{timeout, Instant},
};
use walkdir::WalkDir;

pub(super) const REQUEST: u8 = 4;
const MAX_MANIFEST: usize = 8 * 1024 * 1024;
const MAX_SIZE: u64 = 32 * 1024 * 1024 * 1024;
const ROOTS: [&str; 7] = [
    "mods",
    "resourcepacks",
    "shaderpacks",
    "config",
    "defaultconfigs",
    "kubejs",
    "scripts",
];
const CHUNK: usize = 64 * 1024;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Offer {
    pub revision: String,
    pub name: String,
    pub mc: String,
    pub loader: ModLoader,
    pub version: Option<String>,
    pub bytes: u64,
    pub files: usize,
    pub mods: usize,
    pub resources: usize,
    pub shaders: usize,
    pub settings: bool,
    pub limit: u32,
}
#[derive(Serialize, Deserialize)]
struct Entry {
    path: String,
    size: u64,
    sha: String,
}
#[derive(Serialize, Deserialize)]
struct Manifest {
    name: String,
    mc: String,
    loader: ModLoader,
    version: Option<String>,
    entries: Vec<Entry>,
    limit: u32,
}

fn digest(bytes: &[u8]) -> String {
    hex::encode(Sha256::digest(bytes))
}
fn valid_segment(s: &str) -> bool {
    let base = s
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    !s.is_empty()
        && s.len() <= 240
        && !s.starts_with('.')
        && !s.ends_with(['.', ' '])
        && !s
            .chars()
            .any(|c| c.is_control() || r#"\/:*?"<>|"#.contains(c))
        && !matches!(
            base.as_str(),
            "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
        )
        && !((base.starts_with("COM") || base.starts_with("LPT"))
            && base.chars().count() == 4
            && base.ends_with([
                '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '¹', '²', '³',
            ]))
}
fn allowed(path: &str, settings: bool) -> bool {
    let Some((root, rest)) = path.split_once('/') else {
        return false;
    };
    if path.len() > 700 || !path.split('/').all(valid_segment) {
        return false;
    }
    let lower = rest.to_lowercase();
    let ext = lower.rsplit('.').next().unwrap_or("");
    if root == "mods" {
        return !rest.contains('/')
            && (lower.ends_with(".jar") || lower.ends_with(".jar.disabled"));
    }
    if !ROOTS.contains(&root) || (!settings && !matches!(root, "resourcepacks" | "shaderpacks")) {
        return false;
    }
    if [
        "password",
        "credential",
        "token",
        "account",
        "secret",
        "apikey",
        "api_key",
        "session",
        "authme",
        "login",
        "cookie",
        "webhook",
        "private_key",
        "servers.dat",
        "options.txt",
        "chat_history",
        "logs/",
        "cache/",
        "saves/",
    ]
    .iter()
    .any(|p| lower.contains(p))
    {
        return false;
    }
    match root {
        "resourcepacks" | "shaderpacks" => !matches!(
            ext,
            "exe"
                | "dll"
                | "cmd"
                | "ps1"
                | "lnk"
                | "bat"
                | "msi"
                | "vbs"
                | "com"
                | "jar"
                | "scr"
                | "url"
                | "key"
                | "pem"
        ),
        "scripts" | "kubejs" => matches!(
            ext,
            "js" | "zs"
                | "json"
                | "json5"
                | "snbt"
                | "txt"
                | "png"
                | "ogg"
                | "mcmeta"
                | "mcfunction"
                | "nbt"
                | "properties"
        ),
        _ => matches!(
            ext,
            "json"
                | "json5"
                | "jsonc"
                | "toml"
                | "cfg"
                | "conf"
                | "properties"
                | "yml"
                | "yaml"
                | "xml"
                | "ini"
                | "snbt"
                | "txt"
                | "dat"
                | "hocon"
                | "js"
                | "zs"
                | "png"
        ),
    }
}
fn regular(path: &Path) -> bool {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return false;
    };
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return false;
        }
    }
    !meta.is_symlink() && (meta.is_file() || meta.is_dir())
}
fn check_version(s: &str) -> bool {
    s.len() <= 96
        && valid_segment(s)
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"._-+".contains(&c))
}
impl Manifest {
    fn offer(&self, revision: String) -> Result<Offer> {
        ensure!(check_version(&self.mc) && self.version.as_deref().is_none_or(check_version));
        ensure!(
            !self.name.trim().is_empty()
                && self.name.chars().count() <= 64
                && !self.name.chars().any(char::is_control)
        );
        ensure!(self.entries.len() <= 30000);
        let mut seen = HashSet::new();
        let mut bytes = 0;
        let mut mods = 0;
        let mut resources = HashSet::new();
        let mut shaders = HashSet::new();
        let mut settings = false;
        for e in &self.entries {
            ensure!(
                allowed(&e.path, true) && seen.insert(e.path.to_lowercase()),
                "Недопустимый путь в сборке"
            );
            ensure!(
                e.size <= MAX_SIZE
                    && e.sha.len() == 64
                    && e.sha.bytes().all(|c| c.is_ascii_hexdigit())
            );
            bytes += e.size;
            ensure!(bytes <= MAX_SIZE);
            let (folder, file) = e.path.split_once('/').unwrap();
            let first = file.split('/').next().unwrap();
            match folder {
                "mods" => {
                    if file.to_lowercase().ends_with(".jar") {
                        mods += 1
                    }
                }
                "resourcepacks" => {
                    resources.insert(first);
                }
                "shaderpacks" => {
                    shaders.insert(first);
                }
                _ => settings = true,
            }
        }
        Ok(Offer {
            revision,
            name: self.name.clone(),
            mc: self.mc.clone(),
            loader: self.loader.clone(),
            version: self.version.clone(),
            bytes,
            files: self.entries.len(),
            mods,
            resources: resources.len(),
            shaders: shaders.len(),
            settings,
            limit: self.limit,
        })
    }
}

pub(super) struct Share {
    pub offer: Offer,
    manifest: Vec<u8>,
    entries: Vec<Entry>,
    dir: tempfile::TempDir,
    next: tokio::sync::Mutex<Instant>,
}
fn snapshot(store: &Storage, id: &str, settings: bool, limit: u32) -> Result<Share> {
    let _guard = crate::workshop::lock(id).map_err(anyhow::Error::msg)?;
    let base = store.instance_dir(id);
    ensure!(regular(&base));
    let inst = store.load_instance(id)?;
    let dir = tempfile::Builder::new()
        .prefix("slate-share-")
        .tempdir_in(&store.base_dir)?;
    let mut entries = Vec::new();
    let mut total = 0;
    let mut buf = vec![0; CHUNK];
    for root in ROOTS {
        let folder = base.join(root);
        if !regular(&folder)
            || !folder.is_dir()
            || (!settings && !matches!(root, "mods" | "shaderpacks" | "resourcepacks"))
        {
            continue;
        }
        for item in WalkDir::new(&folder)
            .sort_by_file_name()
            .into_iter()
            .filter_entry(|e| regular(e.path()))
        {
            let item = item?;
            if !item.file_type().is_file() {
                continue;
            }
            let path = item
                .path()
                .strip_prefix(&base)?
                .to_str()
                .context("Имя файла не поддерживается")?
                .replace('\\', "/");
            if !allowed(&path, settings) {
                continue;
            }
            ensure!(entries.len() < 30000, "Слишком много файлов");
            let mut src = fs::File::open(item.path())?;
            let mut out = fs::File::create(dir.path().join(entries.len().to_string()))?;
            let mut hash = Sha256::new();
            let mut size = 0;
            loop {
                let n = src.read(&mut buf)?;
                if n == 0 {
                    break;
                }
                size += n as u64;
                total += n as u64;
                ensure!(total <= MAX_SIZE, "Сборка больше 32 ГБ");
                hash.update(&buf[..n]);
                out.write_all(&buf[..n])?;
            }
            entries.push(Entry {
                path,
                size,
                sha: hex::encode(hash.finalize()),
            });
        }
    }
    let m = Manifest {
        name: inst.name.chars().take(64).collect(),
        mc: inst.mc_version,
        loader: inst.loader,
        version: inst.loader_version,
        entries,
        limit,
    };
    let manifest = serde_json::to_vec(&m)?;
    ensure!(manifest.len() <= MAX_MANIFEST);
    let offer = m.offer(digest(&manifest))?;
    Ok(Share {
        offer,
        manifest,
        entries: m.entries,
        dir,
        next: tokio::sync::Mutex::new(Instant::now()),
    })
}
fn permitted(room: &Mutex<Room>, id: u64) -> Result<Arc<Share>> {
    let r = room.lock().unwrap();
    ensure!(r.members.get(&id).is_some_and(|m| !m.info.pending));
    r.share.clone().context("Раздача остановлена")
}
pub(super) async fn serve(
    room: Arc<Mutex<Room>>,
    id: u64,
    mut tx: SendStream,
    mut rx: RecvStream,
) -> Result<()> {
    let share = permitted(&room, id)?;
    tx.write_u32(share.manifest.len() as u32).await?;
    tx.write_all(&share.manifest).await?;
    let mut buf = vec![0; CHUNK];
    let mut next_index = 0;
    loop {
        let count = timeout(Duration::from_secs(180), rx.read_u32()).await?? as usize;
        if count == 0 {
            break;
        }
        ensure!(count <= 128 && count + next_index <= share.entries.len());
        for _ in 0..count {
            let index = timeout(Duration::from_secs(30), rx.read_u32()).await?? as usize;
            let offset = timeout(Duration::from_secs(30), rx.read_u64()).await??;
            ensure!(index >= next_index && index < share.entries.len());
            next_index = index + 1;
            let entry = &share.entries[index];
            ensure!(offset <= entry.size);
            let mut file = tokio::fs::File::open(share.dir.path().join(index.to_string())).await?;
            file.seek(std::io::SeekFrom::Start(offset)).await?;
            loop {
                let n = file.read(&mut buf).await?;
                if n == 0 {
                    break;
                }
                if share.offer.limit > 0 {
                    let mut next = share.next.lock().await;
                    tokio::time::sleep_until(*next).await;
                    *next = Instant::now()
                        + Duration::from_secs_f64(
                            n as f64 / (share.offer.limit as f64 * 1024. * 1024.),
                        );
                }
                ensure!(Arc::ptr_eq(&share, &permitted(&room, id)?));
                timeout(Duration::from_secs(30), tx.write_all(&buf[..n])).await??;
            }
        }
    }
    tx.finish()?;
    Ok(())
}

async fn verified(path: &Path, e: &Entry) -> Result<bool> {
    if !regular(path) || fs::metadata(path)?.len() != e.size {
        return Ok(false);
    }
    let mut file = tokio::fs::File::open(path).await?;
    let mut hash = Sha256::new();
    let mut buf = vec![0; CHUNK];
    loop {
        let n = file.read(&mut buf).await?;
        if n == 0 {
            break;
        }
        hash.update(&buf[..n]);
    }
    Ok(hex::encode(hash.finalize()) == e.sha)
}
fn cache_dir(store: &Storage, key: &str) -> Result<PathBuf> {
    ensure!(key.len() == 64 && key.bytes().all(|c| c.is_ascii_hexdigit()));
    Ok(store.base_dir.join("pack-incoming").join(key))
}
fn part(dir: &Path, e: &Entry) -> PathBuf {
    dir.join(format!("{}-{}", digest(e.path.as_bytes()), e.sha))
}
fn local_source(base: &Path, e: &Entry) -> Option<PathBuf> {
    let mut file = base.to_owned();
    if !regular(&file) {
        return None;
    }
    for part in e.path.split('/') {
        file.push(part);
        if !regular(&file) {
            return None;
        }
    }
    Some(file)
}
#[derive(Clone, Serialize)]
struct Progress<'a> {
    key: &'a str,
    done: u64,
    total: u64,
    speed: u64,
    file: &'a str,
}
async fn receive(
    conn: &Connection,
    store: &Storage,
    key: &str,
    offer: &Offer,
    progress: impl Fn(Progress<'_>),
) -> Result<Instance> {
    let dir = cache_dir(store, key)?;
    let (mut tx, mut rx) = timeout(Duration::from_secs(15), conn.open_bi()).await??;
    tx.write_all(&[REQUEST]).await?;
    let len = timeout(Duration::from_secs(20), rx.read_u32()).await?? as usize;
    ensure!(len <= MAX_MANIFEST);
    let mut raw = vec![0; len];
    timeout(Duration::from_secs(60), rx.read_exact(&mut raw)).await??;
    ensure!(
        digest(&raw) == offer.revision,
        "Сборка изменилась. Обновите список."
    );
    let manifest: Manifest = serde_json::from_slice(&raw)?;
    ensure!(
        &manifest.offer(digest(&raw))? == offer,
        "Данные сборки изменились"
    );
    fs::create_dir_all(&dir)?;
    ensure!(regular(&dir));
    let last = dir.with_extension("last");
    let previous = fs::read_to_string(&last)
        .ok()
        .filter(|s| uuid::Uuid::parse_str(s).is_ok())
        .map(|s| store.instance_dir(&s));
    let mut done = 0;
    let mut received = 0u64;
    let mut tick = Instant::now();
    let mut buf = vec![0; CHUNK];
    for (batch, entries) in manifest.entries.chunks(128).enumerate() {
        let mut needed = Vec::new();
        for (i, e) in entries.iter().enumerate() {
            let path = part(&dir, e);
            ensure!(!path.exists() || regular(&path));
            if !path.exists() {
                if let Some(src) = previous.as_ref().and_then(|b| local_source(b, e)) {
                    if fs::metadata(&src).is_ok_and(|m| m.len() == e.size) {
                        tokio::fs::copy(src, &path).await?;
                    }
                }
            }
            let mut offset = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
            if path.exists() && offset >= e.size {
                if verified(&path, e).await? {
                    done += e.size;
                    if tick.elapsed() >= Duration::from_millis(250) {
                        progress(Progress {
                            key,
                            done,
                            total: offer.bytes,
                            speed: 0,
                            file: &e.path,
                        });
                        received = 0;
                        tick = Instant::now();
                    }
                    continue;
                }
                fs::remove_file(&path)?;
                offset = 0;
            }
            done += offset;
            needed.push((batch * 128 + i, e, path, offset));
        }
        if needed.is_empty() {
            continue;
        }
        tx.write_u32(needed.len() as u32).await?;
        for (index, _, _, offset) in &needed {
            tx.write_u32(*index as u32).await?;
            tx.write_u64(*offset).await?;
        }
        for (_, e, path, offset) in needed {
            let mut file = tokio::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(&path)
                .await?;
            let mut left = e.size - offset;
            while left > 0 {
                let n = buf.len().min(left as usize);
                timeout(Duration::from_secs(45), rx.read_exact(&mut buf[..n])).await??;
                file.write_all(&buf[..n]).await?;
                left -= n as u64;
                done += n as u64;
                received += n as u64;
                if tick.elapsed() >= Duration::from_millis(250) {
                    progress(Progress {
                        key,
                        done,
                        total: offer.bytes,
                        speed: (received as f64 / tick.elapsed().as_secs_f64()) as u64,
                        file: &e.path,
                    });
                    received = 0;
                    tick = Instant::now();
                }
            }
            file.flush().await?;
            drop(file);
            if !verified(&path, e).await? {
                fs::remove_file(path)?;
                anyhow::bail!(
                    "Не совпадает SHA-256 файла {}. Повторите скачивание.",
                    e.path
                );
            }
        }
    }
    tx.write_u32(0).await?;
    tx.finish()?;
    progress(Progress {
        key,
        done,
        total: offer.bytes,
        speed: 0,
        file: "",
    });
    let cfg = store.load_config();
    let inst = Instance {
        id: uuid::Uuid::new_v4().to_string(),
        name: manifest.name,
        mc_version: manifest.mc,
        loader: manifest.loader,
        loader_version: manifest.version,
        memory_mb: cfg.default_memory_mb,
        java_path: None,
        jvm_args: cfg.default_jvm_args,
        window_width: 1280,
        window_height: 720,
        created_at: chrono::Utc::now().timestamp(),
        last_played: None,
        play_time_secs: 0,
        accent_color: None,
        icon_path: None,
        icon_data_url: None,
        notes: String::new(),
        mod_count: offer.mods,
        is_running: false,
    };
    let tmp = tempfile::tempdir_in(&store.base_dir)?;
    let staging = Storage {
        base_dir: tmp.path().into(),
    };
    staging.save_instance(&inst)?;
    for e in &manifest.entries {
        let dst = staging.instance_dir(&inst.id).join(&e.path);
        fs::create_dir_all(dst.parent().unwrap())?;
        ensure!(!dst.exists());
        let src = part(&dir, e);
        if fs::hard_link(&src, &dst).is_err() {
            tokio::fs::copy(src, dst).await?;
        }
    }
    crate::game_options::prepare(&staging, &inst)?;
    fs::rename(staging.instance_dir(&inst.id), store.instance_dir(&inst.id))?;
    let _ = fs::write(last, &inst.id);
    let _ = fs::remove_dir_all(&dir);
    Ok(inst)
}

impl CoopManager {
    async fn host_room(&self, key: &str) -> Result<Arc<Mutex<Room>>> {
        let sessions = self.session.lock().await;
        let s = sessions
            .as_ref()
            .filter(|s| s.status.mode == "host" && s.status.room_key.as_deref() == Some(key))
            .context("Комната не открыта")?;
        Ok(s.room.clone())
    }
    async fn download_source(&self, key: &str, revision: &str) -> Result<(Connection, Offer)> {
        let sessions = self.session.lock().await;
        let s = sessions
            .as_ref()
            .filter(|s| s.status.mode == "guest" && s.status.room_key.as_deref() == Some(key))
            .context("Сеть недоступна")?;
        let offer = s
            .snapshot()
            .offer
            .filter(|o| o.revision == revision)
            .context("Раздача изменилась")?;
        Ok((s.connection.clone().context("Сеть недоступна")?, offer))
    }
}
#[tauri::command]
pub async fn share_pack(
    state: State<'_, AppState>,
    key: String,
    instance_id: Option<String>,
    settings: bool,
    limit: u32,
) -> Result<(), String> {
    async {
        let room = state.coop.host_room(&key).await?;
        let next = if let Some(id) = instance_id {
            let store = state.storage.clone();
            let share = tokio::task::spawn_blocking(move || snapshot(&store, &id, settings, limit))
                .await??;
            ensure!(Arc::ptr_eq(&room, &state.coop.host_room(&key).await?));
            Some(Arc::new(share))
        } else {
            None
        };
        let old = std::mem::replace(&mut room.lock().unwrap().share, next);
        tokio::task::spawn_blocking(move || drop(old));
        Ok::<_, anyhow::Error>(())
    }
    .await
    .map_err(|e| format!("{e:#}"))
}

#[derive(Default)]
pub struct Transfer(Mutex<Option<(String, tokio::sync::watch::Sender<bool>)>>);
#[tauri::command]
pub async fn download_pack(
    app: AppHandle,
    state: State<'_, AppState>,
    transfer: State<'_, Transfer>,
    key: String,
    revision: String,
) -> Result<Option<Instance>, String> {
    async {
        let (conn, offer) = state.coop.download_source(&key, &revision).await?;
        let (tx, mut stop) = tokio::sync::watch::channel(false);
        {
            let mut active = transfer.0.lock().unwrap();
            ensure!(active.is_none(), "Загрузка уже идёт");
            *active = Some((key.clone(), tx));
        }
        let report = |p: Progress<'_>| {
            let _ = app.emit("pack-progress", p);
        };
        let result = tokio::select! {
            biased;
            _=stop.changed()=>Ok(None),
            result=receive(&conn,&state.storage,&key,&offer,report)=>result.map(Some),
        };
        let mut active = transfer.0.lock().unwrap();
        active.take();
        if *stop.borrow() && !matches!(&result, Ok(Some(_))) {
            let _ = fs::remove_dir_all(cache_dir(&state.storage, &key)?);
        }
        result
    }
    .await
    .map_err(|e: anyhow::Error| format!("{e:#}"))
}
#[tauri::command]
pub fn stop_pack(
    state: State<'_, AppState>,
    transfer: State<'_, Transfer>,
    key: String,
    cancel: bool,
) -> Result<(), String> {
    let active = transfer.0.lock().unwrap();
    if let Some((_, tx)) = active.as_ref().filter(|(k, _)| k == &key) {
        let _ = tx.send(cancel);
    } else if cancel {
        let dir = cache_dir(&state.storage, &key).map_err(|e| e.to_string())?;
        if dir.exists() {
            fs::remove_dir_all(dir).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}
