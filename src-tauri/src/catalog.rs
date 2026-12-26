use tauri::{
    webview::DownloadEvent, AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder,
};

fn supported(path: &std::path::Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|ext| {
            ["jar", "mrpack", "zip"]
                .iter()
                .any(|e| ext.eq_ignore_ascii_case(e))
        })
}

#[tauri::command]
pub async fn open_catalog(
    app: AppHandle,
    site: String,
    query: String,
    kind: String,
) -> Result<(), String> {
    let q = urlencoding::encode(query.trim());
    let category = match kind.as_str() {
        "shader" => "shaders",
        "resourcepack" => "texture-packs",
        "modpack" => "modpacks",
        _ => "mc-mods",
    };
    let (title, domain, address) = match site.as_str() {
        "curseforge" => ("CurseForge", "curseforge.com", format!("https://www.curseforge.com/minecraft/search?class={category}&search={q}&page=1&pageSize=20")),
        "planet" => ("Planet Minecraft", "planetminecraft.com", format!("https://www.planetminecraft.com/resources/?keywords={q}")),
        _ => return Err("Unknown catalog".into()),
    };
    let url = address.parse().map_err(|_| "Invalid catalog URL")?;
    if let Some(window) = app.get_webview_window(&site) {
        window.navigate(url).map_err(|e| e.to_string())?;
        let _ = window.unminimize();
        return window.set_focus().map_err(|e| e.to_string());
    }
    let main = app.get_webview_window("main").ok_or("Missing launcher")?;
    WebviewWindowBuilder::new(&app, &site, WebviewUrl::External(url))
        .title(format!("Slate · {title}"))
        .inner_size(1080., 740.)
        .on_navigation(move |url| {
            url.scheme() == "https"
                && url.host_str().is_some_and(|h| {
                    h == domain
                        || h.ends_with(&format!(".{domain}"))
                        || (domain == "curseforge.com" && h.ends_with(".forgecdn.net"))
                })
        })
        .on_download(move |_, event| {
            match event {
                DownloadEvent::Requested {
                    destination, url, ..
                } => {
                    if url.scheme() != "https" || !supported(destination) {
                        let _ = main.emit(
                            "catalog-error",
                            "Only .jar, .zip and .mrpack files are supported",
                        );
                        let _ = main.set_focus();
                        return false;
                    }
                    // Preserve the original name while keeping each download separate.
                    let Some(name) = destination.file_name().map(|n| n.to_owned()) else {
                        return false;
                    };
                    let Some(root) = dirs::download_dir() else {
                        return false;
                    };
                    let dir = root.join("Slate").join(uuid::Uuid::new_v4().to_string());
                    if std::fs::create_dir_all(&dir).is_err() {
                        return false;
                    }
                    *destination = dir.join(name);
                }
                DownloadEvent::Finished { path, success, .. } => {
                    let _ = main.unminimize();
                    let _ = main.set_focus();
                    if let Some(path) = path.filter(|p| success && supported(p) && p.is_file()) {
                        let _ = main.emit("catalog-download", path);
                    } else {
                        let _ = main.emit("catalog-error", "Download failed");
                    }
                }
                _ => {}
            }
            true
        })
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[test]
fn filters_catalog_downloads() {
    assert!(supported(std::path::Path::new("pack.MRPACK")));
    assert!(!supported(std::path::Path::new("pack.jar.exe")));
}
