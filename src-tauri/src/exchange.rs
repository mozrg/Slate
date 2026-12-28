use crate::{
    commands::AppState,
    models::*,
    mods::extra::{commit, Pending},
    storage::Storage,
};
use anyhow::{ensure, Context, Result};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD as B64, Engine};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha1::{Digest, Sha1};
use std::{collections::BTreeMap, fs};

#[derive(Serialize, Deserialize)]
struct Pack {
    name: String,
    mc: String,
    loader: ModLoader,
    version: Option<String>,
    mods: BTreeMap<String, String>,
    #[serde(default)]
    sides: BTreeMap<String, String>,
    memory: u32,
    #[serde(default)]
    resolution: Option<(u32, u32)>,
}
fn fabric_side(path: &std::path::Path) -> Option<String> {
    use std::io::Read;
    let mut zip = zip::ZipArchive::new(fs::File::open(path).ok()?).ok()?;
    let data: Value =
        serde_json::from_reader(zip.by_name("fabric.mod.json").ok()?.take(1024 * 1024)).ok()?;
    match data["environment"].as_str()? {
        "client" => Some("Клиентский".into()),
        "server" => Some("Только сервер".into()),
        _ => None,
    }
}
fn scan(s: &Storage, id: &str) -> Result<Pack> {
    let i = s.load_instance(id)?;
    let mut mods = BTreeMap::new();
    let mut sides = BTreeMap::new();
    let folder = s.instance_dir(id).join("mods");
    if folder.is_dir() {
        for f in fs::read_dir(folder)? {
            let f = f?;
            let name = f.file_name().to_string_lossy().to_string();
            if !f.file_type()?.is_file() || !name.to_lowercase().ends_with(".jar") {
                continue;
            }
            let mut sha = Sha1::new();
            std::io::copy(&mut fs::File::open(f.path())?, &mut sha)?;
            let hash = format!("{:x}", sha.finalize());
            if let Some(side) = fabric_side(&f.path()) {
                sides.insert(hash.clone(), side);
            }
            let prev = mods.insert(hash, name);
            ensure!(
                prev.is_none(),
                "В сборке повторяются одинаковые файлы модов"
            )
        }
    }
    Ok(Pack {
        sides,
        name: i.name,
        mc: i.mc_version,
        loader: i.loader,
        version: i.loader_version,
        mods,
        memory: i.memory_mb,
        resolution: Some((i.window_width, i.window_height)),
    })
}
fn decode(code: &str) -> Result<Pack> {
    ensure!(code.len() < 300000, "Слишком длинный код");
    let p: Pack = serde_json::from_slice(
        &B64.decode(
            code.trim()
                .strip_prefix("SLATE-PACK-")
                .context("Вставьте код SLATE-PACK-…")?,
        )?,
    )?;
    let valid = |v: &str| {
        crate::workshop::valid(v)
            && v.len() <= 96
            && v.bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"._-+".contains(&c))
    };
    ensure!(
        valid(&p.mc)
            && p.version.as_deref().is_none_or(valid)
            && p.mods.len() <= 1500
            && p.mods
                .keys()
                .all(|h| h.len() == 40 && h.bytes().all(|c| c.is_ascii_hexdigit())),
        "Некорректный код сборки"
    );
    Ok(p)
}
fn compatible(local: &Pack, other: &Pack) -> bool {
    (&local.mc, &local.loader, &local.version) == (&other.mc, &other.loader, &other.version)
}
fn revision(local: &Pack) -> String {
    format!(
        "{:x}",
        Sha1::digest(serde_json::to_vec(&local.mods).unwrap_or_default())
    )
}
fn compare(local: &Pack, other: &Pack) -> Value {
    let mut differences = vec![];
    if !compatible(local, other) {
        differences.push(json!({
            "kind": "version",
            "version": format!("{} · {} {}", other.mc, other.loader.as_str(),
                               other.version.as_deref().unwrap_or_default()).trim_end(),
        }));
    }
    for (h, n) in &other.mods {
        if !local.mods.contains_key(h) {
            // Existing invitation codes contain the original Russian side labels.
            differences.push(json!({"kind": "missing", "name": n, "side": other.sides.get(h)}));
        }
    }
    for (h, n) in &local.mods {
        if !other.mods.contains_key(h) {
            differences.push(json!({"kind": "extra", "name": n}));
        }
    }
    json!({"changes":differences,"name":other.name,"count":other.mods.len(),
        "compatible":compatible(local,other),"revision":revision(local)})
}
async fn downloads(state: &AppState, p: &Pack, local: Option<&Pack>) -> Result<Vec<Pending>> {
    let mut jobs = vec![];
    for hashes in p
        .mods
        .keys()
        .filter(|h| local.is_none_or(|l| !l.mods.contains_key(*h)))
        .collect::<Vec<_>>()
        .chunks(100)
    {
        let versions = state
            .client
            .post("https://api.modrinth.com/v2/version_files")
            .json(&json!({"algorithm":"sha1","hashes":hashes}))
            .send()
            .await?
            .error_for_status()?
            .json::<Value>()
            .await?;
        for hash in hashes {
            let v = &versions[hash.as_str()];
            let file = v["files"]
                .as_array()
                .and_then(|files| {
                    files
                        .iter()
                        .find(|f| f["hashes"]["sha1"].as_str() == Some(hash.as_str()))
                })
                .with_context(|| {
                    format!(
                        "{} не найден на Modrinth. Попросите друга отправить .mrpack",
                        p.mods[*hash]
                    )
                })?;
            let name = file["filename"].as_str().context("Нет имени файла")?;
            let url = file["url"].as_str().context("Нет ссылки")?;
            ensure!(
                name.to_lowercase().ends_with(".jar")
                    && url.starts_with("https://cdn.modrinth.com/")
            );
            jobs.push(Pending {
                previous: None,
                sha: (*hash).clone(),
                url: url.into(),
                meta: InstalledModMeta {
                    file_name: name.into(),
                    project_id: v["project_id"].as_str().map(String::from),
                    version_id: v["id"].as_str().map(String::from),
                    name: v["name"].as_str().unwrap_or(name).into(),
                    version: v["version_number"].as_str().unwrap_or_default().into(),
                    author: None,
                    icon_url: None,
                    source: ModSource::Modrinth,
                    content_kind: ContentKind::Mod,
                    installed_at: chrono::Utc::now().timestamp(),
                },
            });
        }
    }
    Ok(jobs)
}
async fn sync(
    state: &AppState,
    id: &str,
    local: &Pack,
    other: &Pack,
    expected: Option<String>,
) -> Result<()> {
    ensure!(
        compatible(local, other),
        "Версия игры или загрузчик отличаются. Создайте отдельную сборку."
    );
    ensure!(
        expected == Some(revision(local)),
        "Состав модов изменился. Сравните сборки ещё раз."
    );
    let old = local
        .mods
        .iter()
        .filter(|(h, _)| !other.mods.contains_key(*h))
        .map(|(_, n)| n.clone())
        .collect();
    let jobs = downloads(state, other, Some(local)).await?;
    crate::mods::extra::replace_files(
        &state.client,
        &state.storage,
        id,
        &ContentKind::Mod,
        jobs,
        old,
    )
    .await?;
    Ok(())
}
async fn import(state: &AppState, p: Pack) -> Result<Instance> {
    let jobs = downloads(state, &p, None).await?;
    let id = uuid::Uuid::new_v4().to_string();
    let inst = Instance {
        id: id.clone(),
        name: p.name.chars().take(64).collect(),
        mc_version: p.mc,
        loader: p.loader,
        loader_version: p.version,
        memory_mb: p.memory.clamp(1024, 16384),
        java_path: None,
        jvm_args: state.storage.load_config().default_jvm_args,
        window_width: p.resolution.map_or(1280, |v| v.0.clamp(480, 7680)),
        window_height: p.resolution.map_or(720, |v| v.1.clamp(320, 4320)),
        created_at: chrono::Utc::now().timestamp(),
        last_played: None,
        play_time_secs: 0,
        accent_color: None,
        icon_path: None,
        icon_data_url: None,
        notes: String::new(),
        mod_count: jobs.len(),
        is_running: false,
    };
    let tmp = tempfile::tempdir_in(&state.storage.base_dir)?;
    let staging = Storage {
        base_dir: tmp.path().into(),
    };
    staging.save_instance(&inst)?;
    commit(&state.client, &staging, &id, &ContentKind::Mod, jobs).await?;
    fs::rename(staging.instance_dir(&id), state.storage.instance_dir(&id))?;
    crate::game_options::prepare(&state.storage, &inst)?;
    Ok(inst)
}
fn encode(pack: &Pack) -> Result<String> {
    let code = format!("SLATE-PACK-{}", B64.encode(serde_json::to_vec(pack)?));
    ensure!(
        code.len() < 300000,
        "Слишком большой список модов для комнаты"
    );
    Ok(code)
}

// Poll inexpensive file metadata while hosting. Hash jars again only after a change.
#[tauri::command]
pub async fn refresh_room_pack(
    state: tauri::State<'_, AppState>,
    instance_id: String,
    key: String,
    previous: Option<String>,
    required: Vec<String>,
) -> Result<String, String> {
    let _guard = crate::workshop::lock(&instance_id)?;
    let store = state.storage.clone();
    let (stamp, code) = tokio::task::spawn_blocking(move || -> Result<_> {
        let dir = store.instance_dir(&instance_id);
        let mut files = vec![dir.join("instance.json")];
        if dir.join("mods").is_dir() {
            for entry in fs::read_dir(dir.join("mods"))? {
                let path = entry?.path();
                if path
                    .extension()
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("jar"))
                {
                    files.push(path);
                }
            }
        }
        files.sort();
        let mut digest = Sha1::new();
        digest.update(serde_json::to_vec(&required)?);
        for path in files {
            let m = path.metadata()?;
            digest.update(path.as_os_str().as_encoded_bytes());
            digest.update(m.len().to_le_bytes());
            digest.update(
                m.modified()?
                    .duration_since(std::time::UNIX_EPOCH)?
                    .as_nanos()
                    .to_le_bytes(),
            );
        }
        let stamp = format!("{:x}", digest.finalize());
        if previous.as_ref() == Some(&stamp) {
            return Ok((stamp, None));
        }
        let mut pack = scan(&store, &instance_id)?;
        mark_required(&mut pack, &required);
        Ok((stamp, Some(encode(&pack)?)))
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())?;
    if let Some(code) = code {
        state.coop.update_pack(&key, code).await;
    }
    Ok(stamp)
}

fn mark_required(p: &mut Pack, files: &[String]) {
    for (h, n) in &p.mods {
        if files.contains(n) {
            p.sides.insert(h.clone(), "Обязательный для сервера".into());
        }
    }
}

#[tauri::command]
pub async fn exchange(
    state: tauri::State<'_, AppState>,
    instance_id: String,
    action: String,
    code: Option<String>,
    required: Option<Vec<String>>,
    expected: Option<String>,
) -> Result<Value, String> {
    let _guard = if action == "sync" {
        crate::maintenance::before_mod_change(&state, &instance_id).await?
    } else {
        crate::workshop::lock(&instance_id)?
    };
    async {
        if action == "import" {
            return Ok::<_, anyhow::Error>(json!(
                import(&state, decode(&code.unwrap_or_default())?).await?
            ));
        }
        let store = state.storage.clone();
        let id = instance_id.clone();
        let mut p = tokio::task::spawn_blocking(move || scan(&store, &id)).await??;
        if let Some(files) = required {
            mark_required(&mut p, &files);
        }
        if action == "copy" {
            return Ok(json!(encode(&p)?));
        }
        let other = decode(&code.unwrap_or_default())?;
        if action == "sync" {
            sync(&state, &instance_id, &p, &other, expected).await?;
            return Ok(Value::Null);
        }
        Ok(compare(&p, &other))
    }
    .await
    .map_err(|e| format!("{e:#}"))
}
#[test]
fn rejects_bad_code() {
    assert!(decode("SLATE-abc").is_err());
    let raw = json!({"name":"Test","mc":"../bad","loader":"forge","memory":2048,"mods":{}});
    assert!(decode(&format!("SLATE-PACK-{}", B64.encode(raw.to_string()))).is_err());
}

#[tokio::test]
async fn sync_keeps_preferences_worlds_and_disabled_mods() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let storage = Storage {
        base_dir: tmp.path().into(),
    };
    let instance: Instance = serde_json::from_value(json!({
        "id":"a","name":"Личная","mcVersion":"1.21","loader":"fabric","memoryMb":4096,
        "jvmArgs":"-Dcustom=true","windowWidth":900,"windowHeight":600,"createdAt":0,"playTimeSecs":9
    }))?;
    storage.save_instance(&instance)?;
    let dir = storage.instance_dir("a");
    for path in [
        "mods/old.jar",
        "mods/keep.jar",
        "mods/off.jar.disabled",
        "config/local.toml",
        "options.txt",
        "saves/test/level.dat",
    ] {
        let file = dir.join(path);
        fs::create_dir_all(file.parent().unwrap())?;
        fs::write(file, path)?;
    }
    let state = AppState {
        storage: std::sync::Arc::new(storage),
        client: reqwest::Client::new(),
        running: Default::default(),
        coop: std::sync::Arc::new(crate::multiplayer::CoopManager::new()),
    };
    let local = scan(&state.storage, "a")?;
    let mut remote = scan(&state.storage, "a")?;
    remote.mods.retain(|_, name| name != "old.jar");
    remote.memory = 8192;
    remote.name = "Другая".into();
    assert!(sync(&state, "a", &local, &remote, None).await.is_err());
    assert!(dir.join("mods/old.jar").exists());
    let _guard = crate::maintenance::before_mod_change(&state, "a")
        .await
        .map_err(anyhow::Error::msg)?;
    sync(&state, "a", &local, &remote, Some(revision(&local))).await?;
    assert!(!dir.join("mods/old.jar").exists());
    assert_eq!(scan(&state.storage, "a")?.mods, remote.mods);
    for path in [
        "mods/keep.jar",
        "mods/off.jar.disabled",
        "config/local.toml",
        "options.txt",
        "saves/test/level.dat",
    ] {
        assert_eq!(fs::read_to_string(dir.join(path))?, path);
    }
    let after = state.storage.load_instance("a")?;
    assert_eq!(after.name, instance.name);
    assert_eq!(after.memory_mb, 4096);
    assert_eq!(after.jvm_args, instance.jvm_args);
    Ok(())
}

#[test]
fn compares_mod_hashes_independent_of_filename() -> Result<()> {
    let raw = json!({"name":"Test","mc":"1.21","loader":"fabric","memory":2048,"mods":{"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa":"a.jar"}});
    let code = format!("SLATE-PACK-{}", B64.encode(raw.to_string()));
    let mut other = decode(&code)?;
    let local = decode(&code)?;
    *other.mods.values_mut().next().unwrap() = "b.jar".into();
    assert_eq!(compare(&local, &other)["changes"], json!([]));
    let mut empty = decode(&code)?;
    empty.mods.clear();
    assert_eq!(
        compare(&empty, &other)["changes"],
        json!([{"kind": "missing", "name": "b.jar", "side": null}])
    );
    other.mods.clear();
    assert_eq!(
        compare(&local, &other)["changes"],
        json!([{"kind": "extra", "name": "a.jar"}])
    );
    Ok(())
}
