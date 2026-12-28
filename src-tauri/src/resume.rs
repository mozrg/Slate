use crate::{commands::AppState, servers, workshop};
use anyhow::{ensure, Context, Result};
use serde::Serialize;
use serde_json::Value;
use std::{fs, path::Path};

const LOG: &str = "slate-quick-play.json";

#[derive(Serialize, Debug, PartialEq)]
pub struct Destination {
    pub name: String,
    pub server: Option<String>,
    #[serde(skip)]
    world: Option<String>,
}

fn modern(version: &str) -> bool {
    let mut parts = version
        .split('.')
        .map(|s| s.split(['-', '_']).next()?.parse::<u32>().ok());
    (
        parts.next().flatten().unwrap_or(0),
        parts.next().flatten().unwrap_or(0),
    ) >= (1, 20)
}

fn server(address: &str) -> Option<Destination> {
    let (host, port) = servers::address(address).ok()?;
    let address = format!("{host}:{port}");
    Some(Destination {
        name: address.clone(),
        server: Some(address),
        world: None,
    })
}

// The game writes Quick Play when a world is joined, including joins through its own menus.
fn last(dir: &Path, version: &str) -> Option<Destination> {
    if !modern(version) {
        let path = dir.join("logs/latest.log");
        if fs::metadata(&path).ok()?.len() > 16 * 1024 * 1024 {
            return None;
        }
        let log = fs::read_to_string(path).ok()?;
        for line in log.lines().rev() {
            if line.contains("Starting integrated minecraft server") {
                return None;
            }
            if let Some((prefix, address)) = line.split_once("]: Connecting to ") {
                if prefix.contains("Client thread/INFO") || prefix.contains("Render thread/INFO") {
                    return server(&address.replace(", ", ":"));
                }
            }
        }
        return None;
    }
    let path = dir.join(LOG);
    if fs::metadata(&path).ok()?.len() > 1024 * 1024 {
        return None;
    }
    let data: Value = serde_json::from_slice(&fs::read(path).ok()?).ok()?;
    let entry = if let Some(entries) = data.as_array() {
        entries
            .iter()
            .max_by_key(|v| v["lastPlayedTime"].to_string())?
    } else {
        &data
    };
    let world = entry
        .get("world")
        .or_else(|| entry.get("quickPlayWorld"))
        .unwrap_or(entry);
    let id = world
        .get("id")
        .or_else(|| world.get("identifier"))?
        .as_str()?;
    match world["type"].as_str()?.to_ascii_lowercase().as_str() {
        "singleplayer" => {
            if !workshop::valid(id)
                || id.starts_with('-')
                || !dir.join("saves").join(id).join("level.dat").is_file()
            {
                return None;
            }
            Some(Destination {
                name: world["name"].as_str().unwrap_or(id).to_owned(),
                server: None,
                world: Some(id.to_owned()),
            })
        }
        "multiplayer" => {
            if let Some(port) = world
                .get("port")
                .and_then(Value::as_u64)
                .filter(|_| !id.contains(':'))
            {
                return server(&format!("{id}:{port}"));
            }
            server(id)
        }
        _ => None,
    }
}

#[tauri::command]
pub fn last_destination(
    state: tauri::State<'_, AppState>,
    instance_id: String,
) -> Option<Destination> {
    if !workshop::valid(&instance_id) {
        return None;
    }
    let i = state.storage.load_instance(&instance_id).ok()?;
    last(&state.storage.instance_dir(&instance_id), &i.mc_version)
}

pub fn arguments(
    args: &mut Vec<String>,
    dir: &Path,
    version: &str,
    address: Option<String>,
    resume: bool,
) -> Result<()> {
    let quick = modern(version);
    if quick {
        args.extend(["--quickPlayPath".into(), LOG.into()]);
    }
    let target = if resume {
        let dest = last(dir, version).context("Последний мир или сервер больше недоступен")?;
        if let Some(world) = dest.world {
            ensure!(quick);
            args.extend(["--quickPlaySingleplayer".into(), world]);
        }
        dest.server
    } else {
        address
    };
    if let Some(address) = target {
        let (host, port) = servers::address(&address)?;
        if quick {
            args.extend(["--quickPlayMultiplayer".into(), format!("{host}:{port}")]);
        } else {
            args.extend([
                "--server".into(),
                host.to_string(),
                "--port".into(),
                port.to_string(),
            ]);
        }
    }
    Ok(())
}

#[test]
fn resumes_latest_valid_world_or_server() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let dir = tmp.path();
    fs::create_dir_all(dir.join("saves/Мой мир"))?;
    fs::write(dir.join("saves/Мой мир/level.dat"), [])?;
    fs::write(
        dir.join(LOG),
        r#"[{"world":{"type":"singleplayer","id":"Мой мир"},"lastPlayedTime":"2026-03-01"},{"world":{"type":"multiplayer","id":"example.org:5555"},"lastPlayedTime":"2026-02-01"}]"#,
    )?;
    let mut args = vec![];
    arguments(&mut args, dir, "1.20.1", None, true)?;
    assert_eq!(
        args,
        ["--quickPlayPath", LOG, "--quickPlaySingleplayer", "Мой мир"]
    );
    fs::remove_file(dir.join("saves/Мой мир/level.dat"))?;
    assert!(last(dir, "1.20.1").is_none());
    fs::write(
        dir.join(LOG),
        r#"[{"world":{"type":"multiplayer","id":"example.org:5555"}}]"#,
    )?;
    args.clear();
    arguments(&mut args, dir, "26.2", None, true)?;
    assert_eq!(&args[2..], ["--quickPlayMultiplayer", "example.org:5555"]);
    args.clear();
    arguments(
        &mut args,
        dir,
        "1.19.4",
        Some("localhost:1234".into()),
        false,
    )?;
    assert_eq!(args, ["--server", "localhost", "--port", "1234"]);
    Ok(())
}
