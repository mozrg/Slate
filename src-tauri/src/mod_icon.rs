use crate::{commands::AppState, workshop::valid};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde_json::Value;
use std::{fs, io::Read, path::Path};
use zip::ZipArchive;

fn lookup(path: &Path) -> Option<String> {
    let mut jar = ZipArchive::new(fs::File::open(path).ok()?).ok()?;
    let mut names = Vec::new();
    for file in [
        "fabric.mod.json",
        "quilt.mod.json",
        "META-INF/neoforge.mods.toml",
        "META-INF/mods.toml",
        "mcmod.info",
    ] {
        let Ok(entry) = jar.by_name(file) else {
            continue;
        };
        let mut text = String::new();
        if entry.take(512 * 1024).read_to_string(&mut text).is_err() {
            continue;
        }
        if file.ends_with(".toml") {
            for line in text.lines() {
                if let Some((key, value)) = line.split_once('=') {
                    if key.trim() == "logoFile" {
                        names.push(
                            value
                                .split('#')
                                .next()?
                                .trim()
                                .trim_matches(['"', '\''])
                                .to_owned(),
                        );
                    }
                }
            }
        } else if let Ok(doc) = serde_json::from_str::<Value>(&text) {
            for key in [
                "/icon",
                "/quilt_loader/metadata/icon",
                "/0/logoFile",
                "/logoFile",
            ] {
                if let Some(icon) = doc.pointer(key) {
                    if let Some(name) = icon.as_str() {
                        names.push(name.to_owned())
                    }
                    if let Some(sizes) = icon.as_object() {
                        let mut sizes: Vec<_> = sizes.iter().collect();
                        sizes.sort_by_key(|(size, _)| {
                            size.parse::<u32>().unwrap_or_default().abs_diff(64)
                        });
                        names.extend(
                            sizes
                                .into_iter()
                                .filter_map(|(_, n)| n.as_str().map(str::to_owned)),
                        );
                    }
                }
            }
        }
    }
    names.extend(["icon.png".to_string(), "logo.png".to_string()]);
    // Read only entries in this archive. Never resolve a metadata path on disk.
    for name in names.into_iter().take(32) {
        let Ok(file) = jar.by_name(name.trim_start_matches('/')) else {
            continue;
        };
        if file.size() > 524288 {
            continue;
        }
        let mut bytes = Vec::new();
        if file.take(524289).read_to_end(&mut bytes).is_err() || bytes.len() > 524288 {
            continue;
        }
        let fmt = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
            "png"
        } else if bytes.starts_with(&[255, 216, 255]) {
            "jpeg"
        } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
            "webp"
        } else if bytes.starts_with(b"GIF8") {
            "gif"
        } else {
            continue;
        };
        return Some(format!(
            "data:image/{fmt};base64,{}",
            STANDARD.encode(bytes)
        ));
    }
    None
}

#[tauri::command]
pub async fn installed_icon(
    state: tauri::State<'_, AppState>,
    instance_id: String,
    file_name: String,
) -> Result<Option<String>, String> {
    if !valid(&instance_id)
        || !valid(&file_name)
        || !file_name
            .to_lowercase()
            .trim_end_matches(".disabled")
            .ends_with(".jar")
    {
        return Ok(None);
    }
    let path = state
        .storage
        .instance_dir(&instance_id)
        .join("mods")
        .join(file_name);
    tokio::task::spawn_blocking(move || {
        if !fs::symlink_metadata(&path).ok()?.is_file() {
            return None;
        }
        lookup(&path)
    })
    .await
    .map_err(|err| err.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    #[test]
    fn resolves_loader_icon_formats() {
        for (meta, body) in [
            ("fabric.mod.json", r#"{"icon":{"64":"assets/m.png"}}"#),
            (
                "quilt.mod.json",
                r#"{"quilt_loader":{"metadata":{"icon":"assets/m.png"}}}"#,
            ),
            (
                "META-INF/neoforge.mods.toml",
                r#"logoFile = "assets/m.png" # Logo"#,
            ),
            ("mcmod.info", r#"[{"logoFile":"assets/m.png"}]"#),
        ] {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("pack.jar.disabled");
            let mut jar = zip::ZipWriter::new(fs::File::create(&path).unwrap());
            for (name, data) in [
                (meta, body.as_bytes()),
                ("assets/m.png", b"\x89PNG\r\n\x1a\n".as_slice()),
            ] {
                jar.start_file(name, zip::write::SimpleFileOptions::default())
                    .unwrap();
                jar.write_all(data).unwrap();
            }
            jar.finish().unwrap();
            assert!(lookup(&path).unwrap().starts_with("data:image/png;base64,"));
        }
    }
}
