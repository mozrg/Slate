use std::path::Path;
use crate::commands::AppState;
use anyhow::{ensure, Context, Result};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD as B64, Engine};
#[cfg(test)]
use iroh::endpoint::presets::Minimal as Network;
#[cfg(not(test))]
use iroh::endpoint::presets::N0 as Network;
use iroh::{Endpoint, EndpointAddr};
use serde_json::{json, Value};
use std::{collections::HashMap, sync::Arc, time::Duration};
use tauri::{Manager, AppHandle, Emitter};
use tokio::{sync::Mutex, time::timeout};
const ALPN: &[u8] = b"slate-friends/2";
type Contacts = Arc<Mutex<HashMap<String, EndpointAddr>>>;
#[derive(Default)]
pub struct Social {
    endpoint: Mutex<Option<Endpoint>>,
    contacts: Contacts,
}
fn decode(code: &str) -> Result<EndpointAddr> {
    ensure!(code.len() < 8192);
    Ok(serde_json::from_slice(
        &B64.decode(
            code.trim()
                .strip_prefix("SLATE-ID-")
                .context("Вставьте код друга SLATE-ID-…")?,
        )?,
    )?)
}
type StatusFn = Arc<dyn Fn() -> std::pin::Pin<Box<dyn std::future::Future<Output = Value> + Send>> + Send + Sync>;

fn secret(dir: &Path) -> Result<iroh::SecretKey> {
    let path = dir.join("friend.key");
    if let Some(bytes) = std::fs::read(&path).ok().and_then(|b| <[u8; 32]>::try_from(b).ok()) {
        return Ok(iroh::SecretKey::from_bytes(&bytes));
    }
    let key = iroh::SecretKey::generate();
    std::fs::write(path, key.to_bytes())?;
    Ok(key)
}

impl Social {
    /// Loads the saved friends once, so codes only need to be exchanged a single time.
    async fn load(&self, dir: &Path) {
        let mut contacts = self.contacts.lock().await;
        if contacts.is_empty() {
            if let Ok(saved) = std::fs::read(dir.join("friends.json")).map_err(anyhow::Error::from)
                .and_then(|b| serde_json::from_slice(&b).map_err(Into::into)) {
                *contacts = saved;
            }
        }
    }
    async fn save(&self, dir: &Path) -> Result<()> {
        let contacts = self.contacts.lock().await;
        std::fs::write(dir.join("friends.json"), serde_json::to_vec(&*contacts)?)?;
        Ok(())
    }
    async fn start(&self, dir: &Path, invite: Arc<dyn Fn(Value) + Send + Sync>, status: StatusFn) -> Result<Endpoint> {
        let mut guard = self.endpoint.lock().await;
        if let Some(ep) = guard.as_ref() {
            return Ok(ep.clone());
        }
        let ep = Endpoint::builder(Network)
            .secret_key(secret(dir)?)
            .alpns(vec![ALPN.to_vec()])
            .bind()
            .await?;
        #[cfg(not(test))]
        let _ = timeout(Duration::from_secs(3), ep.online()).await;
        *guard = Some(ep.clone());
        let listener = ep.clone();
        let contacts = self.contacts.clone();
        tokio::spawn(async move {
            while let Some(incoming) = listener.accept().await {
                let contacts = contacts.clone();
                let invite = invite.clone();
                let status = status.clone();
                tokio::spawn(async move {
                    let _ = timeout(Duration::from_secs(12), async move {
                        let conn = incoming.await?;
                        let remote = conn.remote_id();
                        let Some(name) = contacts
                            .lock()
                            .await
                            .iter()
                            .find(|(_, a)| a.id == remote)
                            .map(|p| p.0.clone())
                        else {
                            return Ok::<(), anyhow::Error>(());
                        };
                        let (mut tx, mut rx) = conn.accept_bi().await?;
                        let msg = rx.read_to_end(16384).await?;
                        if msg != b"ping" {
                            let code = String::from_utf8(msg)?;
                            ensure!(
                                code.starts_with("SLATE-") && !code.contains(char::is_whitespace)
                            );
                            invite(json!({"name":name,"code":code}));
                        }
                        tx.write_all(&serde_json::to_vec(&status().await)?).await?;
                        tx.finish()?;
                        let _ = tx.stopped().await;
                        Ok(())
                    })
                    .await;
                });
            }
        });
        Ok(ep)
    }
}
#[tauri::command]
pub async fn social(
    app: AppHandle,
    service: tauri::State<'_, Social>,
    state: tauri::State<'_, AppState>,
    action: String,
    name: Option<String>,
    code: Option<String>,
) -> Result<Value, String> {
    let name = name.unwrap_or_default();
    let dir = state.storage.base_dir.clone();
    async {
        service.load(&dir).await;
        if action == "stop" {
            let ep = service.endpoint.lock().await.take();
            if let Some(ep) = ep {
                ep.close().await
            }
            return Ok(Value::Null);
        }
        if action == "remove" {
            service.contacts.lock().await.remove(&name);
            service.save(&dir).await?;
            return Ok(Value::Null);
        }
        if action == "list" {
            return Ok(json!(service
                .contacts
                .lock()
                .await
                .keys()
                .cloned()
                .collect::<Vec<_>>()));
        }
        let handle = app.clone();
        let status: StatusFn = Arc::new(move || {
            let app = handle.clone();
            Box::pin(async move {
                let state = app.state::<AppState>();
                let room = state.coop.status().await;
                if room.mode == "host" {
                    return json!({"state":"hosting","detail":room.room_name,"code":room.invite_code});
                }
                let playing = state.running.lock().await.keys().next().cloned();
                match playing.and_then(|id| state.storage.load_instance(&id).ok()) {
                    Some(instance) => json!({"state":"playing","detail":instance.name}),
                    None => json!({"state":"online"}),
                }
            })
        });
        let ep = service
            .start(&dir, Arc::new(move |payload| {
                let _ = app.emit("friend-invite", payload);
            }), status)
            .await?;
        if action == "copy" {
            return Ok(json!(format!(
                "SLATE-ID-{}",
                B64.encode(serde_json::to_vec(&ep.addr())?)
            )));
        }
        if action == "link" {
            let peer = decode(&code.unwrap_or_default())?;
            ensure!(
                peer.id != ep.id() && !name.trim().is_empty(),
                "Укажите имя и код другого игрока"
            );
            let mut contacts = service.contacts.lock().await;
            contacts.retain(|_, a| a.id != peer.id);
            contacts.insert(name, peer);
            drop(contacts);
            service.save(&dir).await?;
            return Ok(Value::Null);
        }
        let target = service
            .contacts
            .lock()
            .await
            .get(&name)
            .cloned()
            .context("Обменяйтесь кодами друзей")?;
        let msg = if action == "invite" {
            let status = state.coop.status().await;
            ensure!(status.mode == "host", "Сначала откройте комнату");
            status.invite_code.context("Нет кода комнаты")?
        } else {
            "ping".to_owned()
        };
        deliver(&ep, target, &msg).await
    }
    .await
    .map_err(|e| format!("{e:#}"))
}
async fn deliver(ep: &Endpoint, target: EndpointAddr, msg: &str) -> Result<Value> {
    timeout(Duration::from_secs(8), async {
        let conn = ep.connect(target, ALPN).await?;
        let (mut tx, mut rx) = conn.open_bi().await?;
        tx.write_all(msg.as_bytes()).await?;
        tx.finish()?;
        Ok::<_, anyhow::Error>(serde_json::from_slice::<Value>(&rx.read_to_end(8192).await?)?)
    })
    .await
    .context("Друг не в сети")?
}
#[tokio::test]
async fn local_friend_presence_and_invitation() -> Result<()> {
    let receiver = Social::default();
    let (sender, mut inbox) = tokio::sync::mpsc::unbounded_channel();
    let dir = tempfile::tempdir()?;
    let status: StatusFn = Arc::new(|| Box::pin(async { json!({"state":"online"}) }));
    let first = receiver
        .start(dir.path(), Arc::new(move |payload| {
            let _ = sender.send(payload);
        }), status)
        .await?;
    assert_eq!(secret(dir.path())?.public(), first.id());
    let second = Endpoint::bind(Network).await?;
    receiver
        .contacts
        .lock()
        .await
        .insert("Test".into(), second.addr());
    let addr = decode(&format!(
        "SLATE-ID-{}",
        B64.encode(serde_json::to_vec(&first.addr())?)
    ))?;
    assert_eq!(deliver(&second, addr.clone(), "ping").await?["state"], "online");
    assert!(inbox.try_recv().is_err());
    deliver(&second, addr, "SLATE-test").await?;
    assert_eq!(
        inbox.try_recv()?,
        json!({"name":"Test","code":"SLATE-test"})
    );
    first.close().await;
    second.close().await;
    Ok(())
}
