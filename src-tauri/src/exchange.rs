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
fn compare(local: &Pack, other: &Pack) -> Value {
    let mut differences = vec![];
    if (local.mc.as_str(), &local.loader, &local.version)
        != (other.mc.as_str(), &other.loader, &other.version)
    {
        differences.push(format!(
            "Нужна версия {} · {} {}",
            other.mc,
            other.loader.as_str(),
            other.version.as_deref().unwrap_or_default()
        ));
    }
    for (h, n) in &other.mods {
        if !local.mods.contains_key(h) {
            let side = other
                .sides
                .get(h)
                .map(String::as_str)
                .unwrap_or("Сторона неизвестна");
            differences.push(format!("Отсутствует: {n} · {side}"))
        }
    }
    for (h, n) in &local.mods {
        if !other.mods.contains_key(h) {
            differences.push(format!("Лишний: {n}"))
        }
    }
    json!({"changes":differences,"name":other.name,"count":other.mods.len()})
}
async fn import(state: &AppState, p: Pack) -> Result<Instance> {
    let mut jobs = vec![];
    for hashes in p.mods.keys().collect::<Vec<_>>().chunks(100) {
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
    Ok(inst)
}
#[tauri::command]
pub async fn exchange(
    state: tauri::State<'_, AppState>,
    instance_id: String,
    action: String,
    code: Option<String>,
    required: Option<Vec<String>>,
) -> Result<Value, String> {
    let _guard = crate::workshop::lock(&instance_id)?;
    async {
        if action == "import" {
            return Ok::<_, anyhow::Error>(json!(
                import(&state, decode(&code.unwrap_or_default())?).await?
            ));
        }
        let store = state.storage.clone();
        let mut p = tokio::task::spawn_blocking(move || scan(&store, &instance_id)).await??;
        if let Some(files) = required {
            for (h, n) in &p.mods {
                if files.contains(n) {
                    p.sides.insert(h.clone(), "Обязательный для сервера".into());
                }
            }
        }
        if action == "copy" {
            return Ok(json!(format!(
                "SLATE-PACK-{}",
                B64.encode(serde_json::to_vec(&p)?)
            )));
        }
        Ok(compare(&p, &decode(&code.unwrap_or_default())?))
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

#[test]
fn compares_mod_hashes_independent_of_filename() -> Result<()> {
    let raw = json!({"name":"Test","mc":"1.21","loader":"fabric","memory":2048,"mods":{"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa":"a.jar"}});
    let code = format!("SLATE-PACK-{}", B64.encode(raw.to_string()));
    let mut other = decode(&code)?;
    let local = decode(&code)?;
    *other.mods.values_mut().next().unwrap() = "b.jar".into();
    assert_eq!(compare(&local, &other)["changes"], json!([]));
    other.mods.clear();
    assert_eq!(
        compare(&local, &other)["changes"].as_array().unwrap().len(),
        1
    );
    Ok(())
}
