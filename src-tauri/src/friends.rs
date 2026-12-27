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
use tauri::{AppHandle, Emitter};
use tokio::{sync::Mutex, time::timeout};
const ALPN: &[u8] = b"slate-friends/1";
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
impl Social {
    async fn start(&self, invite: Arc<dyn Fn(Value) + Send + Sync>) -> Result<Endpoint> {
        let mut guard = self.endpoint.lock().await;
        if let Some(ep) = guard.as_ref() {
            return Ok(ep.clone());
        }
        let ep = Endpoint::builder(Network)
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
                        tx.write_all(b"online").await?;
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
    async {
        if action == "stop" {
            let ep = service.endpoint.lock().await.take();
            service.contacts.lock().await.clear();
            if let Some(ep) = ep {
                ep.close().await
            }
            return Ok(Value::Null);
        }
        if action == "remove" {
            service.contacts.lock().await.remove(&name);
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
        let ep = service
            .start(Arc::new(move |payload| {
                let _ = app.emit("friend-invite", payload);
            }))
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
        ensure!(rx.read_to_end(16).await? == b"online");
        Ok::<_, anyhow::Error>(json!(true))
    })
    .await
    .context("Друг не в сети")?
}
#[tokio::test]
async fn local_friend_presence_and_invitation() -> Result<()> {
    let receiver = Social::default();
    let (sender, mut inbox) = tokio::sync::mpsc::unbounded_channel();
    let first = receiver
        .start(Arc::new(move |payload| {
            let _ = sender.send(payload);
        }))
        .await?;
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
    assert_eq!(deliver(&second, addr.clone(), "ping").await?, json!(true));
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
