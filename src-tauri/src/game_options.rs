use crate::{commands::AppState, models::Instance, storage::Storage, workshop};
use anyhow::{ensure, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    io::Write,
    path::Path,
};

type Options = BTreeMap<String, String>;
type Backup = BTreeMap<String, Option<String>>;
#[derive(Default, Serialize, Deserialize)]
pub struct Profile {
    current: bool,
    future: bool,
    values: Options,
    #[serde(default)]
    existing: BTreeSet<String>,
}
impl Profile {
    fn applies(&self, id: &str) -> bool {
        if self.existing.contains(id) {
            self.current
        } else {
            self.future
        }
    }
    fn check(&self) -> Result<()> {
        ensure!(self.values.len() <= 10000);
        for (k, v) in &self.values {
            ensure!(
                editable(k) && v.len() <= 65536 && !v.contains(['\n', '\r', '\0']),
                "Недопустимый параметр {k}"
            );
        }
        Ok(())
    }
}
fn editable(key: &str) -> bool {
    !key.is_empty()
        && key.len() <= 512
        && !key.contains([':', '\n', '\r', '\0'])
        && !matches!(
            key,
            "version"
                | "lastServer"
                | "tutorialStep"
                | "joinedFirstServer"
                | "onboardAccessibility"
                | "skipMultiplayerWarning"
                | "skipRealms32bitWarning"
                | "seenCredits"
        )
}
fn read(path: &Path) -> Result<String> {
    if !path.try_exists()? {
        return Ok(String::new());
    }
    let info = fs::symlink_metadata(path)?;
    ensure!(
        info.is_file() && info.len() <= 4 * 1024 * 1024,
        "Не удалось прочитать {}",
        path.display()
    );
    Ok(fs::read_to_string(path)?)
}
fn write(path: &Path, bytes: &[u8]) -> Result<()> {
    ensure!(
        bytes.len() <= 4 * 1024 * 1024,
        "Файл настроек слишком большой"
    );
    let dir = path.parent().context("Нет каталога настроек")?;
    fs::create_dir_all(dir)?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir)?;
    tmp.write_all(bytes)?;
    tmp.persist(path)?;
    Ok(())
}
fn load(s: &Storage) -> Result<Profile> {
    let raw = read(&s.base_dir.join("game-options.json"))?;
    if raw.is_empty() {
        return Ok(Profile::default());
    }
    let p: Profile = serde_json::from_str(&raw)?;
    p.check()?;
    Ok(p)
}
fn parse(input: &str) -> Options {
    input
        .lines()
        .filter_map(|line| line.split_once(':'))
        .filter(|(k, _)| editable(k))
        .map(|(k, v)| (k.to_owned(), v.to_owned()))
        .collect()
}
fn merge(input: &str, changes: &Backup) -> String {
    let mut missing = changes.clone();
    let mut lines = vec![];
    for line in input.lines() {
        if let Some((key, _)) = line.split_once(':') {
            if changes.contains_key(key) {
                if let Some(Some(value)) = missing.remove(key) {
                    lines.push(format!("{key}:{value}"))
                }
                continue;
            }
        }
        lines.push(line.to_string());
    }
    for (key, value) in missing {
        if let Some(value) = value {
            lines.push(format!("{key}:{value}"))
        }
    }
    if lines.is_empty() {
        return String::new();
    }
    let end = if input.contains("\r\n") { "\r\n" } else { "\n" };
    lines.join(end) + end
}
fn legacy(version: &str) -> bool {
    version
        .strip_prefix("1.")
        .and_then(|v| v.split('.').next()?.parse::<u32>().ok())
        .is_some_and(|v| v < 13)
}
// Translate the common controls between LWJGL 2 (through 1.12) and GLFW.
fn binding(value: &str, old: bool) -> Option<String> {
    let numeric = value.parse::<i32>().ok();
    if numeric.is_some() == old {
        return Some(value.to_owned());
    }
    if old && value.starts_with("key.mouse.") {
        return Some(
            match value.strip_prefix("key.mouse.")? {
                "left" => -100,
                "right" => -99,
                "middle" => -98,
                n => n.parse::<i32>().ok().filter(|v| (4..=8).contains(v))? - 101,
            }
            .to_string(),
        );
    }
    if let Some(n @ -100..=-93) = numeric {
        let button = match n {
            -100 => "left".into(),
            -99 => "right".into(),
            -98 => "middle".into(),
            _ => (n + 101).to_string(),
        };
        return Some(format!("key.mouse.{button}"));
    }
    let rows = [
        (0,"unknown escape 1 2 3 4 5 6 7 8 9 0 minus equal backspace tab"),
        (16,"q w e r t y u i o p left.bracket right.bracket enter left.control"),
        (30,"a s d f g h j k l semicolon apostrophe grave.accent left.shift backslash"),
        (44,"z x c v b n m comma period slash right.shift keypad.multiply left.alt space caps.lock"),
        (59,"f1 f2 f3 f4 f5 f6 f7 f8 f9 f10 num.lock scroll.lock"),
        (71,"keypad.7 keypad.8 keypad.9 keypad.subtract keypad.4 keypad.5 keypad.6 keypad.add keypad.1 keypad.2 keypad.3 keypad.0 keypad.decimal"),
        (87,"f11 f12"),(156,"keypad.enter right.control"),(181,"keypad.divide"),
        (184,"right.alt"),(199,"home up page.up"),(203,"left"),(205,"right"),
        (207,"end down page.down insert delete")
    ];
    for (start, row) in rows {
        for (index, key) in row.split_whitespace().enumerate() {
            let code = start + index as i32;
            if old && value.strip_prefix("key.keyboard.") == Some(key) {
                return Some(code.to_string());
            }
            if numeric == Some(code) {
                return Some(format!("key.keyboard.{key}"));
            }
        }
    }
    None
}
fn apply(s: &Storage, i: &Instance, p: &Profile, restore: bool) -> Result<bool> {
    ensure!(workshop::valid(&i.id));
    if !restore && (!p.applies(&i.id) || p.values.is_empty()) {
        return Ok(false);
    }
    let backup = s
        .base_dir
        .join("game-options-backups")
        .join(format!("{}.json", i.id));
    if restore && !backup.try_exists()? {
        return Ok(false);
    }
    let dir = s.instance_dir(&i.id);
    ensure!(fs::symlink_metadata(&dir)?.is_dir());
    let path = dir.join("options.txt");
    let input = read(&path).with_context(|| path.display().to_string())?;
    let before = parse(&input);
    let mut original: Backup = if backup.try_exists()? {
        serde_json::from_str(&read(&backup)?).with_context(|| backup.display().to_string())?
    } else {
        Backup::new()
    };
    let mut changes = Backup::new();
    if restore {
        changes = original;
    } else {
        for (k, v) in &p.values {
            let converted;
            let v = if k.starts_with("key_") {
                let Some(binding) = binding(v, legacy(&i.mc_version)) else {
                    continue;
                };
                converted = binding;
                &converted
            } else {
                v
            };
            if before.get(k) == Some(v) {
                continue;
            }
            original
                .entry(k.clone())
                .or_insert_with(|| before.get(k).cloned());
            changes.insert(k.clone(), Some(v.clone()));
        }
        if changes.is_empty() {
            return Ok(false);
        }
        if !legacy(&i.mc_version) && !input.lines().any(|v| v.starts_with("version:")) {
            original.insert("version".into(), None);
        }
        write(&backup, &serde_json::to_vec(&original)?)?;
    }
    let mut output = merge(&input, &changes);
    if restore && changes.contains_key("version") && !input.lines().any(|v| v == "version:1519") {
        changes.remove("version");
        output = merge(&input, &changes);
    }
    // Without a data version Minecraft can migrate modern bindings as numeric LWJGL 2 codes.
    if !restore && !legacy(&i.mc_version) && !input.lines().any(|v| v.starts_with("version:")) {
        output.insert_str(0, "version:1519\n");
    }
    if restore && output.is_empty() && changes.contains_key("version") && path.is_file() {
        fs::remove_file(&path)?;
    } else {
        write(&path, output.as_bytes())?;
    }
    if restore {
        fs::remove_file(backup)?;
    }
    Ok(true)
}
pub fn prepare(s: &Storage, i: &Instance) -> Result<()> {
    apply(s, i, &load(s)?, false)?;
    Ok(())
}

#[tauri::command]
pub async fn game_options(
    state: tauri::State<'_, AppState>,
    action: String,
    instance_id: Option<String>,
    profile: Option<Profile>,
) -> Result<Value, String> {
    let s = state.storage.clone();
    let running = state.running.clone();
    let _guard = workshop::lock("slate-game-options")?;
    tokio::task::spawn_blocking(move || -> Result<Value> {
        if action == "source" {
            let id = instance_id.context("Выберите сборку")?;
            ensure!(workshop::valid(&id));
            let path = s.instance_dir(&id).join("options.txt");
            let options = parse(&read(&path)?);
            ensure!(
                !options.is_empty(),
                "Сначала запустите эту сборку, измените настройки в игре и закройте Minecraft."
            );
            return Ok(json!(options));
        }
        let old = load(&s)?;
        if action == "get" {
            return Ok(json!(old));
        }
        let restore = action == "restore";
        ensure!(restore || action == "save");
        let instances = s.load_instances();
        let mut next = if restore {
            Profile {
                current: false,
                future: false,
                ..old
            }
        } else {
            let mut next = profile.context("Нет настроек")?;
            next.check()?;
            next.existing = if next.future && old.future && !next.current && !old.current {
                old.existing
            } else {
                instances.iter().map(|i| i.id.clone()).collect()
            };
            next
        };
        if restore {
            next.existing.clear();
        }
        write(
            &s.base_dir.join("game-options.json"),
            &serde_json::to_vec(&next)?,
        )?;
        let mut count = 0;
        let mut skipped = vec![];
        for i in instances {
            if !restore && !next.applies(&i.id) {
                continue;
            }
            let Ok(_lock) = workshop::lock(&i.id) else {
                skipped.push(format!("{} — занята", i.name));
                continue;
            };
            if running.blocking_lock().contains_key(&i.id) {
                skipped.push(format!("{} — запущена", i.name));
                continue;
            }
            match apply(&s, &i, &next, restore) {
                Ok(true) => count += 1,
                Ok(false) => {}
                Err(e) => skipped.push(format!("{} — {e}", i.name)),
            }
        }
        Ok(json!({"count":count,"skipped":skipped,"profile":next}))
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| e.to_string())
}

#[test]
fn corrupt_options_or_backup_leave_the_instance_untouched() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let s = Storage { base_dir: tmp.path().into() };
    let instance: Instance = serde_json::from_value(json!({
        "id":"test","name":"Test","mcVersion":"1.21","loader":"fabric","memoryMb":4096,
        "jvmArgs":"","windowWidth":900,"windowHeight":600,"createdAt":0,"playTimeSecs":0
    }))?;
    s.save_instance(&instance)?;
    let path = s.instance_dir("test").join("options.txt");
    let backup = s.base_dir.join("game-options-backups/test.json");
    write(&s.base_dir.join("game-options.json"),
          br#"{"current":true,"future":true,"values":{"renderDistance":"14"}}"#)?;
    fs::write(&path, [0xff])?;
    assert!(prepare(&s, &instance).is_err());
    assert_eq!(fs::read(&path)?, [0xff]);
    assert!(!backup.exists());
    fs::write(&path, "renderDistance:8\n")?;
    write(&backup, b"{bad")?;
    assert!(prepare(&s, &instance).is_err());
    assert_eq!(read(&path)?, "renderDistance:8\n");
    assert_eq!(read(&backup)?, "{bad");
    Ok(())
}

#[test]
fn keyboard_formats_and_mouse_buttons() {
    for (legacy, modern) in [
        ("17", "key.keyboard.w"),
        ("42", "key.keyboard.left.shift"),
        ("-99", "key.mouse.right"),
        ("-97", "key.mouse.4"),
        ("57", "key.keyboard.space"),
    ] {
        assert_eq!(binding(legacy, false).as_deref(), Some(modern));
        assert_eq!(binding(modern, true).as_deref(), Some(legacy));
    }
}

#[test]
fn shared_options_preserve_version_mod_keys_and_local_edits() -> Result<()> {
    let tmp = tempfile::tempdir()?;
    let s = Storage {
        base_dir: tmp.path().into(),
    };
    let i: Instance = serde_json::from_value(
        json!({"id":"world","name":"A","mcVersion":"1.21","loader":"fabric","memoryMb":4096,
    "jvmArgs":"","windowWidth":900,"windowHeight":600,"createdAt":0,"playTimeSecs":9}),
    )?;
    s.save_instance(&i)?;
    let path = s.instance_dir("world").join("options.txt");
    let input = "version:3953\r\nkey_key.forward:key.keyboard.w\r\nmod:abc:def\r\n";
    fs::write(&path, input)?;
    let mut p = Profile {
        future: true,
        ..Profile::default()
    };
    p.existing.insert(i.id.clone());
    p.values
        .insert("key_key.forward".into(), "key.keyboard.e".into());
    p.values.insert("renderDistance".into(), "14".into());
    assert!(!apply(&s, &i, &p, false)?);
    p.current = true;
    assert!(apply(&s, &i, &p, false)?);
    assert!(!apply(&s, &i, &p, false)?);
    assert_eq!(
        read(&path)?,
        "version:3953\r\nkey_key.forward:key.keyboard.e\r\nmod:abc:def\r\nrenderDistance:14\r\n"
    );
    fs::OpenOptions::new()
        .append(true)
        .open(&path)?
        .write_all(b"other:true\r\n")?;
    apply(&s, &i, &p, true)?;
    assert_eq!(read(&path)?, input.to_owned() + "other:true\r\n");
    let mut created = i.clone();
    created.id = "future".into();
    s.save_instance(&created)?;
    p.current = false;
    write(
        &s.base_dir.join("game-options.json"),
        &serde_json::to_vec(&p)?,
    )?;
    prepare(&s, &created)?;
    let fresh = s.instance_dir("future").join("options.txt");
    assert_eq!(parse(&read(&fresh)?)["renderDistance"], "14");
    apply(&s, &created, &p, true)?;
    assert!(!fresh.exists());
    p.values.insert("version".into(), "1".into());
    assert!(p.check().is_err());
    Ok(())
}
