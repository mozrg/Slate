//! Independent, per-room peer identity. Chat does not depend on a running game or host.
use super::multiplayer::Network;
use anyhow::{ensure, Context, Result};
use futures_util::future::join_all;
use iroh::{Endpoint, EndpointAddr};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, VecDeque},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};
use tokio::time::timeout;

const ALPN: &[u8] = b"slate-room-chat/1";
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Contact {
    pub name: String,
    pub addr: EndpointAddr,
}
#[derive(Default)]
struct State {
    known: BTreeMap<String, Contact>,
    seen: BTreeMap<String, Instant>,
    messages: VecDeque<Value>,
    sequence: u64,
}
impl State {
    fn push(&mut self, from: &str, text: &str, mine: bool) {
        self.sequence += 1;
        if self.messages.len() >= 100 {
            self.messages.pop_front();
        }
        self.messages.push_back(json!({"id":self.sequence,"name":from,"text":text,"mine":mine,"time":chrono::Utc::now().timestamp()}));
    }
}
#[derive(Clone)]
pub struct NetworkRoom {
    pub key: String,
    ep: Endpoint,
    path: PathBuf,
    state: Arc<Mutex<State>>,
}
impl NetworkRoom {
    pub async fn open(dir: &Path, key: &str) -> Result<Self> {
        ensure!(key.len() == 64 && key.bytes().all(|c| c.is_ascii_hexdigit()));
        let folder = dir.join("networks").join(key);
        std::fs::create_dir_all(&folder)?;
        let ep = Endpoint::builder(Network)
            .secret_key(crate::friends::secret(&folder)?)
            .alpns(vec![ALPN.to_vec()])
            .bind()
            .await?;
        let path = folder.join("members.json");
        let known = std::fs::read(&path)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default();
        let state = Arc::new(Mutex::new(State {
            known,
            ..Default::default()
        }));
        let listener = ep.clone();
        let shared = state.clone();
        tokio::spawn(async move {
            while let Some(incoming) = listener.accept().await {
                let state = shared.clone();
                tokio::spawn(async move {
                    let _ = timeout(Duration::from_secs(8), async {
                        let conn = incoming.await?;
                        let id = conn.remote_id().to_string();
                        ensure!(state.lock().unwrap().known.contains_key(&id));
                        let (mut tx, mut rx) = conn.accept_bi().await?;
                        let data = String::from_utf8(rx.read_to_end(2048).await?)?;
                        {
                            let mut s = state.lock().unwrap();
                            let name = s.known.get(&id).context("unknown member")?.name.clone();
                            s.seen.insert(id, Instant::now());
                            if !data.is_empty() {
                                s.push(&name, &data, false);
                            }
                        }
                        tx.write_all(b"ok").await?;
                        tx.finish()?;
                        let _ = tx.stopped().await;
                        Ok::<_, anyhow::Error>(())
                    })
                    .await;
                });
            }
        });
        Ok(Self {
            key: key.to_owned(),
            ep,
            path,
            state,
        })
    }
    pub fn addr(&self) -> EndpointAddr {
        #[cfg(test)]
        {
            self.ep.addr()
        }
        #[cfg(not(test))]
        {
            EndpointAddr::new(self.ep.id())
        }
    }
    pub async fn close(self) {
        self.ep.close().await;
    }
    pub fn learn(&self, contacts: Vec<Contact>) -> Result<()> {
        let mut s = self.state.lock().unwrap();
        let mut changed = false;
        for c in contacts.into_iter().take(16) {
            let id = c.addr.id.to_string();
            if c.addr.id == self.ep.id() || c.name.len() > 128 || s.known.get(&id) == Some(&c) {
                continue;
            }
            if s.known.len() >= 64 && !s.known.contains_key(&id) {
                continue;
            }
            s.known.insert(id, c);
            changed = true;
        }
        if changed {
            crate::storage::atomic_write(&self.path, &serde_json::to_vec(&s.known)?)?;
        }
        Ok(())
    }
    pub fn snapshot(&self) -> Value {
        let s = self.state.lock().unwrap();
        let members = s
            .known
            .iter()
            .map(|(id, c)| {
                json!({"id":id,"name":c.name,
            "online":s.seen.get(id).is_some_and(|t|t.elapsed()<Duration::from_secs(22))})
            })
            .collect::<Vec<_>>();
        json!({"key":self.key,"members":members,"messages":s.messages})
    }
    pub async fn broadcast(&self, text: &str) -> Result<()> {
        ensure!(text.len() <= 2048);
        let peers = self
            .state
            .lock()
            .unwrap()
            .known
            .values()
            .cloned()
            .collect::<Vec<_>>();
        let results = join_all(peers.into_iter().map(|peer| async move {
            let id = peer.addr.id.to_string();
            let reply = timeout(Duration::from_secs(6), async {
                #[cfg(test)]
                let dest = peer.addr;
                #[cfg(not(test))]
                let dest = peer.addr.id;
                let conn = self.ep.connect(dest, ALPN).await?;
                let (mut tx, mut rx) = conn.open_bi().await?;
                tx.write_all(text.as_bytes()).await?;
                tx.finish()?;
                ensure!(rx.read_to_end(2).await? == b"ok");
                Ok::<_, anyhow::Error>(())
            })
            .await;
            if matches!(reply, Ok(Ok(()))) {
                self.state.lock().unwrap().seen.insert(id, Instant::now());
                true
            } else {
                false
            }
        }))
        .await;
        if !text.is_empty() {
            ensure!(results.contains(&true), "Нет участников в сети");
            self.state.lock().unwrap().push("", text, true);
        }
        Ok(())
    }
}

#[tauri::command]
pub async fn room_network(
    state: tauri::State<'_, crate::commands::AppState>,
    key: String,
    action: String,
    text: Option<String>,
) -> Result<Value, String> {
    async {
        let coop = &state.coop;
        if action == "offline" {
            coop.disconnect_network(&key).await;
            return Ok::<_, anyhow::Error>(Value::Null);
        }
        let network = coop
            .network_for(&key, action == "resume")
            .await?
            .context("Сеть недоступна")?;
        if action != "resume" {
            network.learn(coop.contacts(&key).await)?;
        }
        if action == "send" {
            let text = text.context("empty")?;
            ensure!(!text.trim().is_empty());
            network.broadcast(text.trim()).await?;
        } else if action == "ping" {
            network.broadcast("").await?;
        }
        Ok(network.snapshot())
    }
    .await
    .map_err(|e| e.to_string())
}
