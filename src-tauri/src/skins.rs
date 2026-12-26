use crate::downloader::download_single_file;
use crate::models::{Account, AccountKind};
use crate::storage::Storage;
use anyhow::{anyhow, Context, Result};
use base64::Engine;
use reqwest::Client;
use serde::Deserialize;
use serde_json::json;
use std::path::{Path, PathBuf};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;

const AUTHLIB_LATEST_URL: &str = "https://authlib-injector.yushi.moe/artifact/latest.json";

#[derive(Deserialize)]
struct AuthlibMeta {
    download_url: String,
}

#[derive(Deserialize)]
struct AshconUser {
    textures: Option<AshconTextures>,
}

#[derive(Deserialize)]
struct AshconTextures {
    slim: Option<bool>,
    skin: Option<AshconSkin>,
}

#[derive(Deserialize)]
struct AshconSkin {
    url: String,
}

pub fn skins_dir(storage: &Storage) -> PathBuf {
    let dir = storage.base_dir.join("skins");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

pub async fn set_skin_from_file(
    client: &Client,
    storage: &Storage,
    account: &mut Account,
    src_path: &Path,
    model: &str,
) -> Result<()> {
    let bytes = std::fs::read(src_path)
        .with_context(|| format!("Failed to read skin image {}", src_path.display()))?;
    if bytes.len() < 8 || &bytes[0..8] != b"\x89PNG\r\n\x1a\n" {
        return Err(anyhow!("Skin file must be a valid PNG image"));
    }

    let clean_model = if model == "slim" { "slim" } else { "classic" };
    let dest = skins_dir(storage).join(format!("{}.png", account.id));
    std::fs::write(&dest, &bytes)?;
    account.skin_path = Some(dest.to_string_lossy().to_string());
    account.skin_model = clean_model.to_string();

    // If Microsoft account, also upload skin directly to Minecraft Services so it updates officially!
    if account.kind == AccountKind::Microsoft {
        if let Some(ref token) = account.access_token {
            let part = reqwest::multipart::Part::bytes(bytes)
                .file_name("skin.png")
                .mime_str("image/png")?;
            let form = reqwest::multipart::Form::new()
                .text("variant", clean_model.to_string())
                .part("file", part);
            let resp = client
                .post("https://api.minecraftservices.com/minecraft/profile/skins")
                .bearer_auth(token)
                .multipart(form)
                .send()
                .await;
            if let Ok(r) = resp {
                if !r.status().is_success() {
                    let msg = r.text().await.unwrap_or_default();
                    return Err(anyhow!("Saved locally, but Mojang upload returned: {}", msg));
                }
            }
        }
    }

    Ok(())
}

pub async fn set_skin_from_username(
    client: &Client,
    storage: &Storage,
    account: &mut Account,
    target_username: &str,
) -> Result<()> {
    let clean = target_username.trim();
    if clean.is_empty() {
        return Err(anyhow!("Enter a Minecraft username"));
    }

    let url = format!(
        "https://api.ashcon.app/mojang/v2/user/{}",
        urlencoding::encode(clean)
    );
    let resp = client.get(&url).send().await?;
    if !resp.status().is_success() {
        return Err(anyhow!("Minecraft player '{}' not found", clean));
    }
    let user: AshconUser = resp.json().await?;
    let textures = user
        .textures
        .ok_or_else(|| anyhow!("No skin textures found for '{}'", clean))?;
    let skin = textures
        .skin
        .ok_or_else(|| anyhow!("Player '{}' has no custom skin", clean))?;
    let model = if textures.slim.unwrap_or(false) {
        "slim"
    } else {
        "classic"
    };

    let tmp_png = storage
        .cache_dir()
        .join(format!("skin-fetch-{}.png", uuid::Uuid::new_v4().simple()));
    download_single_file(client, &skin.url, &tmp_png, None, None).await?;
    let res = set_skin_from_file(client, storage, account, &tmp_png, model).await;
    let _ = std::fs::remove_file(&tmp_png);
    account.skin_url = Some(skin.url);
    res
}

pub fn set_cape_from_file(
    storage: &Storage,
    account: &mut Account,
    src_path: &Path,
) -> Result<()> {
    let bytes = std::fs::read(src_path)?;
    if bytes.len() < 8 || &bytes[0..8] != b"\x89PNG\r\n\x1a\n" {
        return Err(anyhow!("Cape file must be a valid PNG image"));
    }
    let dest = skins_dir(storage).join(format!("{}-cape.png", account.id));
    std::fs::write(&dest, &bytes)?;
    account.cape_path = Some(dest.to_string_lossy().to_string());
    Ok(())
}

pub async fn ensure_authlib_injector(client: &Client, storage: &Storage) -> Result<PathBuf> {
    let jar_path = storage.cache_dir().join("authlib-injector.jar");
    if jar_path.exists() && std::fs::metadata(&jar_path).map(|m| m.len() > 10_000).unwrap_or(false) {
        return Ok(jar_path);
    }
    let meta: AuthlibMeta = client
        .get(AUTHLIB_LATEST_URL)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    download_single_file(client, &meta.download_url, &jar_path, None, None).await?;
    Ok(jar_path)
}

/// Starts a lightweight local Yggdrasil HTTP server serving the offline account's
/// custom skin & cape PNG so authlib-injector applies them immediately inside Minecraft.
pub async fn start_local_yggdrasil_server(
    account: Account,
) -> Result<(u16, oneshot::Sender<()>)> {
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let port = listener.local_addr()?.port();
    let (stop_tx, mut stop_rx) = oneshot::channel::<()>();

    let skin_bytes = account
        .skin_path
        .as_deref()
        .and_then(|p| std::fs::read(p).ok());
    let cape_bytes = account
        .cape_path
        .as_deref()
        .and_then(|p| std::fs::read(p).ok());

    let uuid_nodash = account.uuid.replace('-', "");
    let username = account.username.clone();
    let is_slim = account.skin_model == "slim";

    let mut textures_obj = serde_json::Map::new();
    if skin_bytes.is_some() {
        let mut skin_entry = serde_json::Map::new();
        skin_entry.insert(
            "url".to_string(),
            json!(format!("http://127.0.0.1:{}/textures/skin.png", port)),
        );
        if is_slim {
            skin_entry.insert("metadata".to_string(), json!({ "model": "slim" }));
        }
        textures_obj.insert("SKIN".to_string(), serde_json::Value::Object(skin_entry));
    }
    if cape_bytes.is_some() {
        textures_obj.insert(
            "CAPE".to_string(),
            json!({ "url": format!("http://127.0.0.1:{}/textures/cape.png", port) }),
        );
    }

    let textures_payload = json!({
        "timestamp": chrono::Utc::now().timestamp_millis(),
        "profileId": uuid_nodash,
        "profileName": username,
        "textures": textures_obj
    });
    let textures_b64 = base64::engine::general_purpose::STANDARD
        .encode(serde_json::to_string(&textures_payload)?.as_bytes());

    let profile_json = serde_json::to_string(&json!({
        "id": uuid_nodash,
        "name": username,
        "properties": [
            {
                "name": "textures",
                "value": textures_b64
            }
        ]
    }))?;

    let meta_json = serde_json::to_string(&json!({
        "meta": {
            "serverName": "Slate Local Skin Server",
            "implementationName": "slate-yggdrasil",
            "implementationVersion": "0.3.0"
        },
        "skinDomains": ["127.0.0.1", "localhost"],
        "signaturePublickey": ""
    }))?;

    let profiles_lookup_json = serde_json::to_string(&json!([
        { "id": uuid_nodash, "name": username }
    ]))?;

    tokio::spawn(async move {
        loop {
            tokio::select! {
                _ = &mut stop_rx => break,
                accepted = listener.accept() => {
                    let Ok((mut stream, _)) = accepted else { continue };
                    let meta = meta_json.clone();
                    let profile = profile_json.clone();
                    let lookup = profiles_lookup_json.clone();
                    let skin = skin_bytes.clone();
                    let cape = cape_bytes.clone();

                    tokio::spawn(async move {
                        let mut buf = [0u8; 4096];
                        let Ok(n) = stream.read(&mut buf).await else { return };
                        if n == 0 { return; }
                        let req = String::from_utf8_lossy(&buf[..n]);
                        let first_line = req.lines().next().unwrap_or("");
                        let mut parts = first_line.split_whitespace();
                        let method = parts.next().unwrap_or("GET");
                        let raw_path = parts.next().unwrap_or("/");
                        let path = raw_path.split('?').next().unwrap_or("/");

                        let (status, content_type, body): (&str, &str, Vec<u8>) = match (method, path) {
                            ("GET", "/") => ("200 OK", "application/json", meta.into_bytes()),
                            ("GET", "/textures/skin.png") => {
                                if let Some(b) = skin {
                                    ("200 OK", "image/png", b)
                                } else {
                                    ("404 Not Found", "text/plain", b"not found".to_vec())
                                }
                            }
                            ("GET", "/textures/cape.png") => {
                                if let Some(b) = cape {
                                    ("200 OK", "image/png", b)
                                } else {
                                    ("404 Not Found", "text/plain", b"not found".to_vec())
                                }
                            }
                            ("GET", p) if p.contains("/session/minecraft/profile/") => {
                                ("200 OK", "application/json", profile.into_bytes())
                            }
                            ("POST", p) if p.contains("/profiles/minecraft") => {
                                ("200 OK", "application/json", lookup.into_bytes())
                            }
                            ("GET", p) if p.contains("/session/minecraft/hasJoined") => {
                                ("200 OK", "application/json", profile.into_bytes())
                            }
                            _ => ("204 No Content", "application/json", Vec::new()),
                        };

                        let header = format!(
                            "HTTP/1.1 {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            status,
                            content_type,
                            body.len()
                        );
                        let _ = stream.write_all(header.as_bytes()).await;
                        let _ = stream.write_all(&body).await;
                    });
                }
            }
        }
    });

    Ok((port, stop_tx))
}
