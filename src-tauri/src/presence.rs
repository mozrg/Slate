#[cfg(windows)]
mod rpc {
    use anyhow::{ensure, Context, Result};
    use serde_json::{json, Value};
    use tokio::{
        io::{AsyncReadExt, AsyncWriteExt},
        net::windows::named_pipe::{ClientOptions, NamedPipeClient},
    };
    async fn send(client: &mut NamedPipeClient, op: u32, body: Value) -> Result<()> {
        let data = serde_json::to_vec(&body)?;
        let mut packet = Vec::with_capacity(data.len() + 8);
        packet.extend(op.to_le_bytes());
        packet.extend((data.len() as u32).to_le_bytes());
        packet.extend(data);
        client.write_all(&packet).await?;
        Ok(())
    }
    async fn receive(client: &mut NamedPipeClient) -> Result<(u32, Value)> {
        let op = client.read_u32_le().await?;
        let len = client.read_u32_le().await?;
        ensure!(len < 1024 * 1024, "Discord frame too large");
        let mut bytes = vec![0; len as usize];
        client.read_exact(&mut bytes).await?;
        Ok((op, serde_json::from_slice(&bytes)?))
    }
    pub async fn show(id: &str, title: &str, version: &str, started: i64) -> Result<()> {
        let mut client = (0..10)
            .find_map(|index| {
                ClientOptions::new()
                    .open(format!(r"\\.\pipe\discord-ipc-{index}"))
                    .ok()
            })
            .context("Discord не запущен")?;
        send(&mut client, 0, json!({"v":1,"client_id":id})).await?;
        let (op, ready) = receive(&mut client).await?;
        ensure!(op == 1 && ready["evt"] == "READY");
        send(&mut client,1,json!({"cmd":"SET_ACTIVITY","nonce":uuid::Uuid::new_v4().to_string(),
        "args":{"pid":std::process::id(),"activity":{"details":title,"state":format!("Minecraft {version}"),"timestamps":{"start":started}}}})).await?;
        loop {
            let (op, body) = receive(&mut client).await?;
            if op == 3 {
                send(&mut client, 4, body).await?;
                continue;
            }
            if op == 2 || body["evt"] == "ERROR" {
                break;
            }
        }
        Ok(())
    }
}
pub fn app_id() -> Option<&'static str> {
    option_env!("SLATE_DISCORD_ID")
        .filter(|s| s.len() >= 15 && s.bytes().all(|c| c.is_ascii_digit()))
}
#[tauri::command]
pub fn discord(
    state: tauri::State<'_, crate::commands::AppState>,
    enabled: Option<bool>,
) -> Result<serde_json::Value, String> {
    let flag = state.storage.base_dir.join("discord.enabled");
    if let Some(value) = enabled {
        if value && app_id().is_none() {
            return Err("У сборки Slate нет Discord Application ID".into());
        }
        if flag.is_symlink() {
            return Err("Недоступный файл настроек".into());
        }
        if value {
            std::fs::write(&flag, "1").map_err(|e| e.to_string())?
        } else if flag.exists() {
            std::fs::remove_file(&flag).map_err(|e| e.to_string())?
        }
    }
    Ok(serde_json::json!({"available":app_id().is_some(),"enabled":flag.is_file()}))
}
#[cfg(windows)]
pub fn watch(
    flag: std::path::PathBuf,
    title: String,
    version: String,
) -> Option<tokio::task::JoinHandle<()>> {
    let id = app_id()?;
    Some(tokio::spawn(async move {
        let started = chrono::Utc::now().timestamp();
        let title = title.chars().take(50).collect::<String>();
        loop {
            if flag.is_file() {
                let task = rpc::show(id, &title, &version, started);
                tokio::pin!(task);
                loop {
                    tokio::select! {
                      _=&mut task=>break,
                      _=tokio::time::sleep(std::time::Duration::from_secs(2))=>if !flag.is_file(){break}
                    }
                }
            }
            tokio::time::sleep(std::time::Duration::from_secs(10)).await;
        }
    }))
}
