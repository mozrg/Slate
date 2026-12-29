use tokio::io::AsyncReadExt as _;
use crate::models::CoopStatus;
use anyhow::{anyhow, Context, Result};
use base64::Engine;
use iroh::{endpoint::presets, Endpoint, EndpointAddr};
use crate::models::PlayerInfo;
use serde::{Deserialize, Serialize};
use std::net::SocketAddr;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;
use tokio::net::{TcpListener, TcpStream, UdpSocket};
use tokio::sync::{oneshot, Mutex};

#[cfg(test)]
pub(crate) use presets::Minimal as Network;
#[cfg(not(test))]
pub(crate) use presets::N0 as Network;

pub struct StatusSink(Arc<dyn Fn(&CoopStatus) + Send + Sync>);

impl From<AppHandle> for StatusSink {
    fn from(app: AppHandle) -> Self {
        Self(Arc::new(move |status| {
            let _ = app.emit("coop-status", status);
        }))
    }
}

const SLATE_COOP_ALPN: &[u8] = b"slate-mc-coop/2";

#[derive(Serialize, Deserialize)]
struct InvitePayload {
    addr: EndpointAddr,
    room_name: String,
}

use crate::network::{Contact,NetworkRoom};
#[tauri::command]
pub async fn coop_port(state: tauri::State<'_,crate::commands::AppState>, key:String, port:u16) -> Result<CoopStatus,String> {
    state.coop.change_port(&key,port).await.map_err(|e|e.to_string())
}

#[tauri::command]
pub async fn coop_set_skin(state: tauri::State<'_,crate::commands::AppState>, skin:Option<String>) -> Result<(),String> {
    state.coop.set_skin(skin).await;
    Ok(())
}
#[tauri::command]
pub async fn coop_skins(state: tauri::State<'_,crate::commands::AppState>) -> Result<Skins,String> {
    Ok(state.coop.skins().await)
}

pub mod transfer;
const DATA: u8 = 1;
const CONTROL: u8 = 2;
const PREVIEW: u8 = 3;

#[tauri::command]
pub async fn room_preview(code:String)->Result<Option<String>,String>{
    tokio::time::timeout(Duration::from_secs(12), async {
        anyhow::ensure!(code.len()<16384);
        let b64=code.trim().strip_prefix("SLATE-").context("Проверьте код приглашения")?;
        let payload:InvitePayload=serde_json::from_slice(&base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(b64)?)?;
        let endpoint=Endpoint::bind(Network).await?;
        let conn=endpoint.connect(payload.addr,SLATE_COOP_ALPN).await?;
        let (mut tx,mut rx)=conn.open_bi().await?;
        tx.write_all(&[PREVIEW]).await?;
        tx.finish()?;
        Ok::<Option<String>,anyhow::Error>(serde_json::from_slice(&rx.read_to_end(310000).await?)?)
    }).await.map_err(|_|"Комната не ответила".to_string())?.map_err(|e|e.to_string())
}


struct Member {
    addr: Option<EndpointAddr>,
    info: PlayerInfo,
    conn: Option<iroh::endpoint::Connection>,
    skin: Option<String>,
}

/// Skins come from other players, so only small PNG data URLs are accepted.
fn valid_skin(skin: &str) -> bool {
    skin.len() <= 16_000 && skin.starts_with("data:image/png;base64,")
}
fn skin_hash(skin: &str) -> String {
    use sha2::{Digest, Sha256};
    hex::encode(&Sha256::digest(skin.as_bytes())[..8])
}

#[derive(Default)]
struct Room {
    share: Option<Arc<transfer::Share>>,
    network: Option<NetworkRoom>,
    port: u16,
    approved_dir: Option<std::path::PathBuf>,
    name: String,
    members: std::collections::BTreeMap<u64, Member>,
    next_id: u64,
    max: usize,
    approval: bool,
    pack: Option<String>,
    last_bytes: (u64, u64),
    speed: (u64, u64),
}

impl Room {
    fn add(&mut self, name: &str, host: bool, pending: bool, conn: Option<iroh::endpoint::Connection>) -> u64 {
        self.next_id += 1;
        let name: String = name.chars().filter(|c| !c.is_control()).take(32).collect();
        let info = PlayerInfo { id: self.next_id, name, host, pending, joined_at: chrono::Utc::now().timestamp(), ping: None, direct: None, skin: None };
        self.members.insert(self.next_id, Member { info, conn, addr:None, skin:None });
        self.next_id
    }
    fn set_skin(&mut self, id: u64, skin: Option<String>) {
        if let Some(m) = self.members.get_mut(&id) {
            m.skin = skin.filter(|s| valid_skin(s));
            m.info.skin = m.skin.as_deref().map(skin_hash);
        }
    }
    fn skins(&self) -> Skins {
        self.members.values().filter_map(|m| Some((m.info.skin.clone()?, m.skin.clone()?))).collect()
    }
    fn contacts(&self) -> Vec<Contact> {
        let live_host = self.network.as_ref().map(NetworkRoom::addr);
        self.members.values().filter(|m| !m.info.pending).filter_map(|m| {
            let addr = if m.info.host { live_host.clone().or_else(|| m.addr.clone()) } else { m.addr.clone() }?;
            Some(Contact { name: m.info.name.clone(), addr })
        }).collect()
    }
    fn players(&self) -> Vec<PlayerInfo> {
        self.members.values().map(|m| {
            let mut p = m.info.clone();
            if let Some(conn) = &m.conn {
                if let Some(path) = conn.paths().iter().find(|path| path.is_selected()) {
                    p.ping = Some(path.rtt().as_millis() as u32);
                    p.direct = Some(!path.is_relay());
                }
            }
            p
        }).collect()
    }
}

type Skins = std::collections::BTreeMap<String, String>;

#[derive(Serialize, Deserialize)]
struct Hello {
    #[serde(default)]
    addr: Option<EndpointAddr>,
    name: String,
    #[serde(default)]
    skin: Option<String>,
}

#[derive(Serialize, Deserialize)]
struct RoomUpdate {
    #[serde(default)]
    skins: Skins,
    #[serde(default)]
    offer: Option<transfer::Offer>,
    #[serde(default)]
    contacts: Vec<Contact>,
    #[serde(default)]
    game_port: Option<u16>,
    #[serde(default)]
    self_id: Option<u64>,
    #[serde(default)]
    name: Option<String>,
    players: Vec<PlayerInfo>,
    max: usize,
    pack: Option<String>,
}

async fn read_line<R: tokio::io::AsyncRead + Unpin>(reader: &mut R) -> Result<String> {
    let mut line = Vec::new();
    loop {
        let byte = reader.read_u8().await?;
        if byte == b'\n' { break; }
        line.push(byte);
        anyhow::ensure!(line.len() < 320000, "message too long");
    }
    Ok(String::from_utf8(line)?)
}

/// Like `tokio::io::copy`, but counts while the connection is still open.
async fn pump<R, W>(mut from: R, to: &mut W, total: Arc<AtomicU64>)
where R: tokio::io::AsyncRead + Unpin, W: tokio::io::AsyncWrite + Unpin {
    let mut buf = vec![0u8; 16 * 1024];
    while let Ok(n) = from.read(&mut buf).await {
        if n == 0 || to.write_all(&buf[..n]).await.is_err() { break; }
        total.fetch_add(n as u64, Ordering::Relaxed);
    }
}

/// Host side of one guest: registration, roster updates and game streams.
async fn serve_guest(conn: iroh::endpoint::Connection, room: Arc<std::sync::Mutex<Room>>,
    streams: Arc<AtomicUsize>, sent: Arc<AtomicU64>, received: Arc<AtomicU64>) {
    let hello = tokio::time::timeout(Duration::from_secs(10), async {
        let (mut send, mut recv) = conn.accept_bi().await?;
        let request=recv.read_u8().await?;
        if request==PREVIEW {
            let bytes=serde_json::to_vec(&room.lock().unwrap().pack)?;
            send.write_all(&bytes).await?;
            send.finish()?;
            let _=send.stopped().await;
            anyhow::bail!("preview complete")
        }
        anyhow::ensure!(request == CONTROL, "control stream expected");
        let hello: Hello = serde_json::from_str(&read_line(&mut recv).await?)?;
        Ok::<_, anyhow::Error>((send, hello))
    }).await;
    let Ok(Ok((mut control, hello))) = hello else { return };
    let (id, learn) = {
        let mut r = room.lock().unwrap();
        // The host occupies one place too.
        if r.members.len() >= r.max {
            (None, None)
        } else {
            let pending = r.approval && !r.approved_dir.as_ref()
                .is_some_and(|dir|dir.join(conn.remote_id().to_string()).is_file());
            let id = r.add(&hello.name, false, pending, Some(conn.clone()));
            r.members.get_mut(&id).unwrap().addr=hello.addr;
            r.set_skin(id, hello.skin);
            let learn = (!pending).then(|| r.network.clone().map(|net| (net, r.contacts()))).flatten();
            (Some(id), learn)
        }
    };
    if let Some((net, contacts)) = learn {
        let _ = net.learn(contacts);
    }
    let Some(id) = id else {
        conn.close(2u32.into(), "В комнате нет мест".as_bytes());
        return;
    };
    let updates = {
        let room = room.clone();
        tokio::spawn(async move {
            let mut sent = std::collections::HashSet::new();
            loop {
                let line = {
                    let r = room.lock().unwrap();
                    let contacts = if r.members.get(&id).is_some_and(|m| !m.info.pending) { r.contacts() } else { vec![] };
                    let offer = r.members.get(&id).filter(|m|!m.info.pending)
                        .and_then(|_| r.share.as_ref()).map(|s|s.offer.clone());
                    // A few at a time keeps each line well below the reader's limit.
                    let skins: Skins = if r.members.get(&id).is_some_and(|m| !m.info.pending) {
                        r.skins().into_iter().filter(|(hash, _)| !sent.contains(hash)).take(4).collect()
                    } else { Skins::new() };
                    sent.extend(skins.keys().cloned());
                    let update = RoomUpdate { skins, offer, contacts, game_port:Some(r.port), self_id: Some(id), name: Some(r.name.clone()), players: r.players(), max: r.max, pack: r.pack.clone() };
                    serde_json::to_string(&update).unwrap_or_default() + "\n"
                };
                if control.write_all(line.as_bytes()).await.is_err() { break; }
                tokio::time::sleep(Duration::from_secs(1)).await;
            }
        })
    };
    let transfers=Arc::new(tokio::sync::Semaphore::new(1));
    while let Ok((mut quic_send, mut quic_recv)) = conn.accept_bi().await {
        let room = room.clone();
        let transfers=transfers.clone();
        let (streams, sent, received) = (streams.clone(), sent.clone(), received.clone());
        tokio::spawn(async move {
            match tokio::time::timeout(Duration::from_secs(10),quic_recv.read_u8()).await {
                Ok(Ok(transfer::REQUEST)) => {
                    let Ok(Ok(_permit))=tokio::time::timeout(Duration::from_secs(3),transfers.acquire()).await else {return};
                    let _=transfer::serve(room,id,quic_send,quic_recv).await;
                    return;
                }
                Ok(Ok(DATA))=>{},
                _=>return
            }
            let target_port={
                let r=room.lock().unwrap();
                if r.port==0 || !r.members.get(&id).is_some_and(|m| !m.info.pending) {return;}
                r.port
            };
            let Ok(tcp) = TcpStream::connect(("127.0.0.1", target_port)).await else {
                let _ = quic_send.finish();
                return;
            };
            let _ = tcp.set_nodelay(true);
            streams.fetch_add(1, Ordering::Relaxed);
            let (tcp_r, mut tcp_w) = tcp.into_split();
            tokio::join!(
                async { pump(quic_recv, &mut tcp_w, received).await; let _ = tcp_w.shutdown().await; },
                async { pump(tcp_r, &mut quic_send, sent).await; let _ = quic_send.finish(); },
            );
            streams.fetch_sub(1, Ordering::Relaxed);
        });
    }
    updates.abort();
    room.lock().unwrap().members.remove(&id);
}

struct ActiveSession {
    connection: Option<iroh::endpoint::Connection>,
    room: Arc<std::sync::Mutex<Room>>,
    roster: Option<Arc<std::sync::Mutex<RoomUpdate>>>,
    status: CoopStatus,
    stop_tx: Option<oneshot::Sender<()>>,
    peers: Arc<AtomicUsize>,
    streams: Arc<AtomicUsize>,
    bytes_sent: Arc<AtomicU64>,
    bytes_recv: Arc<AtomicU64>,
}

impl ActiveSession {
    fn snapshot(&self) -> CoopStatus {
        let mut st = self.status.clone();
        if let Some(roster) = &self.roster {
            let r = roster.lock().unwrap();
            st.offer = r.offer.clone();
            st.players = r.players.clone();
            st.target_port = r.game_port;
            st.self_id = r.self_id;
            if let Some(name) = &r.name { st.room_name = name.clone(); }
            st.max_players = r.max;
            st.pack = r.pack.clone();
            let speed = self.room.lock().unwrap().speed;
            (st.upload_speed, st.download_speed) = speed;
            st.connected_peers = 1;
            st.active_streams = self.streams.load(Ordering::Relaxed);
            st.bytes_sent = self.bytes_sent.load(Ordering::Relaxed);
            st.bytes_received = self.bytes_recv.load(Ordering::Relaxed);
            return st;
        }
        {
            let r = self.room.lock().unwrap();
            st.offer = r.share.as_ref().map(|s|s.offer.clone());
            st.players = r.players();
            st.max_players = r.max;
            st.pack = r.pack.clone();
            st.upload_speed = r.speed.0;
            st.download_speed = r.speed.1;
        }
        st.connected_peers = st.players.iter().filter(|p| !p.host && !p.pending).count();
        st.active_streams = self.streams.load(Ordering::Relaxed);
        st.bytes_sent = self.bytes_sent.load(Ordering::Relaxed);
        st.bytes_received = self.bytes_recv.load(Ordering::Relaxed);
        st
    }
}

type Sessions = std::collections::BTreeMap<String, ActiveSession>;

/// Marks a network as connecting, so that it cannot be opened twice at once.
struct Starting<'a>(&'a std::sync::Mutex<std::collections::HashSet<String>>, String);
impl Drop for Starting<'_> {
    fn drop(&mut self) { self.0.lock().unwrap().remove(&self.1); }
}

/// Every network the player is online in has its own session, keyed by room key.
pub struct CoopManager {
    dir: Option<std::path::PathBuf>,
    networks: Mutex<std::collections::HashMap<String, NetworkRoom>>,
    starting: std::sync::Mutex<std::collections::HashSet<String>>,
    sessions: Arc<Mutex<Sessions>>,
    avatar: std::sync::Mutex<Option<String>>,
}

impl CoopManager {
    pub fn new() -> Self {
        Self {
            dir:None, networks:Default::default(), starting:Default::default(),
            sessions: Default::default(),
            avatar: Default::default(),
        }
    }

    pub fn with_dir(dir:std::path::PathBuf)->Self { Self{dir:Some(dir),..Self::new()} }

    async fn reserve(&self, key: &str) -> Result<Starting<'_>> {
        let sessions = self.sessions.lock().await;
        anyhow::ensure!(!sessions.contains_key(key), "Вы уже в этой сети");
        anyhow::ensure!(self.starting.lock().unwrap().insert(key.to_owned()), "Подключение уже выполняется");
        Ok(Starting(&self.starting, key.to_owned()))
    }

    pub async fn change_port(&self,key:&str,port:u16)->Result<CoopStatus>{
        let mut sessions=self.sessions.lock().await;
        let s=sessions.get_mut(key).filter(|s|s.status.mode=="host").context("Комната не открыта")?;
        s.room.lock().unwrap().port=port;
        s.status.target_port=Some(port);
        Ok(s.snapshot())
    }

    pub async fn network_for(&self,key:&str,start:bool)->Result<Option<NetworkRoom>> {
        let Some(dir)=&self.dir else{return Ok(None)};
        let mut networks=self.networks.lock().await;
        if let Some(network)=networks.get(key){return Ok(Some(network.clone()))}
        if !start{return Ok(None)}
        let network=NetworkRoom::open(dir,key).await?;
        networks.insert(key.to_owned(),network.clone());
        Ok(Some(network))
    }

    pub async fn disconnect_network(&self,key:&str){
        if let Some(old)=self.networks.lock().await.remove(key){tokio::spawn(old.close());}
    }

    pub async fn contacts(&self,key:&str)->Vec<Contact>{
        let sessions=self.sessions.lock().await;
        let Some(s)=sessions.get(key) else{return vec![]};
        if let Some(roster)=&s.roster {return roster.lock().unwrap().contacts.clone()}
        let contacts=s.room.lock().unwrap().contacts();
        contacts
    }

    /// The skin of the active account, shown to other players.
    pub async fn set_skin(&self, skin: Option<String>) {
        *self.avatar.lock().unwrap() = skin.clone();
        for s in self.sessions.lock().await.values().filter(|s| s.status.mode == "host") {
            s.room.lock().unwrap().set_skin(1, skin.clone());
        }
    }

    /// Skins of the players in all current networks, by hash.
    pub async fn skins(&self) -> Skins {
        let mut all = Skins::new();
        for s in self.sessions.lock().await.values() {
            match &s.roster {
                Some(roster) => all.extend(roster.lock().unwrap().skins.clone()),
                None => all.extend(s.room.lock().unwrap().skins()),
            }
        }
        all
    }

    pub async fn statuses(&self) -> Vec<CoopStatus> {
        self.sessions.lock().await.values().map(ActiveSession::snapshot).collect()
    }

    pub async fn player(&self, key: &str, id: u64, accept: bool) -> Result<()> {
        let sessions = self.sessions.lock().await;
        let session = sessions.get(key).filter(|s| s.status.mode == "host").context("Комната не открыта")?;
        let mut room = session.room.lock().unwrap();
        let room_approval = room.approval;
        let approved_dir = room.approved_dir.clone();
        let member = room.members.get_mut(&id).filter(|m| !m.info.host).context("Игрок уже вышел")?;
        if room_approval {
            if let (Some(dir),Some(conn))=(approved_dir,&member.conn){
                let path=dir.join(conn.remote_id().to_string());
                if accept {
                    std::fs::create_dir_all(dir)?;
                    std::fs::write(path,b"approved")?;
                } else if path.exists(){std::fs::remove_file(path)?;}
            }
        }
        let learn = if accept {
            member.info.pending = false;
            room.network.clone().map(|net| (net, room.contacts()))
        } else {
            if let Some(conn) = &member.conn {
                conn.close(1u32.into(), "Хозяин отключил вас от комнаты".as_bytes());
            }
            room.members.remove(&id);
            None
        };
        drop(room);
        if let Some((net, contacts)) = learn {
            let _ = net.learn(contacts);
        }
        Ok(())
    }

    pub async fn update_pack(&self, key: &str, pack: String) {
        if let Some(s) = self.sessions.lock().await.get(key).filter(|s| s.status.mode == "host") {
            s.room.lock().unwrap().pack = Some(pack);
        }
    }

    pub async fn delete_room(&self, app: &StatusSink, key: &str) {
        self.disconnect_network(key).await;
        let mut sessions = self.sessions.lock().await;
        if sessions.get(key).is_some_and(|s| s.status.mode == "host") {
            if let Some(mut s) = sessions.remove(key) {
                for member in s.room.lock().unwrap().members.values() {
                    if let Some(conn) = &member.conn {
                        conn.close(3u32.into(), "Хозяин удалил комнату".as_bytes());
                    }
                }
                if let Some(tx) = s.stop_tx.take() { let _ = tx.send(()); }
            }
            (app.0)(&CoopStatus { room_key: Some(key.to_owned()), ..CoopStatus::default() });
        }
    }

    /// Leaves one network.
    pub async fn stop_room(&self, app: &StatusSink, key: &str) {
        self.disconnect_network(key).await;
        if let Some(mut s) = self.sessions.lock().await.remove(key) {
            if let Some(tx) = s.stop_tx.take() {
                let _ = tx.send(());
            }
        }
        (app.0)(&CoopStatus { room_key: Some(key.to_owned()), ..CoopStatus::default() });
    }

    /// Goes offline everywhere.
    pub async fn stop(&self, app: &StatusSink) -> CoopStatus {
        let keys: Vec<String> = self.sessions.lock().await.keys().cloned().collect();
        for key in keys { self.stop_room(app, &key).await; }
        let networks: Vec<String> = self.networks.lock().await.keys().cloned().collect();
        for key in networks { self.disconnect_network(&key).await; }
        CoopStatus::default()
    }

    /// Host a local Minecraft LAN / server port over iroh P2P QUIC (with automatic relay fallback).
    pub async fn start_host(
        &self,
        app: StatusSink,
        target_port: u16,
        room_name: String,
        player_name: String,
        max_players: usize,
        approval: bool,
        pack: Option<String>,
        key: Option<iroh::SecretKey>,
    ) -> Result<CoopStatus> {
        let key = key.unwrap_or_else(iroh::SecretKey::generate);
        let _starting = self.reserve(&key.public().to_string()).await?;

        let clean_name = if room_name.trim().is_empty() {
            "Slate World".to_string()
        } else {
            room_name.trim().to_string()
        };

        let endpoint = Endpoint::builder(Network)
            .secret_key(key)
            .alpns(vec![SLATE_COOP_ALPN.to_vec()])
            .bind()
            .await
            .context("Failed to start P2P endpoint")?;

        // Give iroh up to 4s to register with its home relay so NAT traversal works reliably
        #[cfg(not(test))]
        let _ = tokio::time::timeout(Duration::from_secs(4), endpoint.online()).await;

        let addr = endpoint.addr();
        let relay_url = addr.relay_urls().next().map(|u| u.to_string());

        let payload = InvitePayload {
            addr,
            room_name: clean_name.clone(),
        };
        let encoded =
            base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(serde_json::to_vec(&payload)?);
        let invite_code = format!("SLATE-{}", encoded);

        let peers = Arc::new(AtomicUsize::new(0));
        let room = Arc::new(std::sync::Mutex::new(Room { port:target_port, name: clean_name.clone(), max: max_players.clamp(2, 16), approval, pack, ..Room::default() }));
        let network = self.network_for(&endpoint.id().to_string(), true).await?;
        let addr = network.as_ref().map(NetworkRoom::addr);
        {
            let mut r=room.lock().unwrap();
            r.network = network;
            r.approved_dir=self.dir.as_ref().map(|d|d.join("networks").join(endpoint.id().to_string()).join("approved"));
            let id=r.add(&player_name,true,false,None);
            r.members.get_mut(&id).unwrap().addr=addr;
            r.set_skin(id, self.avatar.lock().unwrap().clone());
        }
        let streams = Arc::new(AtomicUsize::new(0));
        let bytes_sent = Arc::new(AtomicU64::new(0));
        let bytes_recv = Arc::new(AtomicU64::new(0));
        let (stop_tx, mut stop_rx) = oneshot::channel::<()>();

        let status = CoopStatus {
            mode: "host".to_string(),
            room_key: Some(endpoint.id().to_string()),
            self_id: Some(1),
            room_name: clean_name,
            invite_code: Some(invite_code),
            local_port: None,
            target_port: Some(target_port),
            connected_peers: 0,
            active_streams: 0,
            bytes_sent: 0,
            bytes_received: 0,
            relay_url,
            lan_broadcasting: false,
            ..CoopStatus::default()
        };

        let room_key = endpoint.id().to_string();
        {
            self.sessions.lock().await.insert(room_key.clone(), ActiveSession {
                room: room.clone(),
                connection:None,
                roster: None,
                status: status.clone(),
                stop_tx: Some(stop_tx),
                peers: peers.clone(),
                streams: streams.clone(),
                bytes_sent: bytes_sent.clone(),
                bytes_recv: bytes_recv.clone(),
            });
        }

        let status = self.sessions.lock().await.get(&room_key).context("Комната не открыта")?.snapshot();
        (app.0)(&status);

        let sessions = self.sessions.clone();
        // Background accept loop
        let mut ticker = tokio::time::interval(Duration::from_millis(500));
        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = ticker.tick() => {
                        let guard = sessions.lock().await;
                        if let Some(s) = guard.get(&room_key).filter(|s| Arc::ptr_eq(&s.peers, &peers)) {
                            {
                                let mut r = s.room.lock().unwrap();
                                let now = (s.bytes_sent.load(Ordering::Relaxed), s.bytes_recv.load(Ordering::Relaxed));
                                r.speed = ((now.0 - r.last_bytes.0) * 2, (now.1 - r.last_bytes.1) * 2);
                                r.last_bytes = now;
                            }
                            (app.0)(&s.snapshot());
                        }
                    }
                    _ = &mut stop_rx => {
                        endpoint.close().await;
                        break;
                    }
                    incoming = endpoint.accept() => {
                        let Some(incoming) = incoming else { break };
                        let (room, streams, sent, received) = (room.clone(), streams.clone(), bytes_sent.clone(), bytes_recv.clone());
                        tokio::spawn(async move {
                            if let Ok(conn) = incoming.await {
                                serve_guest(conn, room, streams, sent, received).await;
                            }
                        });
                    }
                }
            }
        });

        Ok(status)
    }

    /// Join a friend's room by invite code, bind a local TCP proxy, and announce it to Minecraft's LAN list.
    pub async fn join_room(&self, app: StatusSink, invite_code: String, player_name: String) -> Result<CoopStatus> {
        let clean = invite_code.trim();
        let b64 = clean
            .strip_prefix("SLATE-")
            .or_else(|| clean.strip_prefix("slate-"))
            .unwrap_or(clean);
        let raw = base64::engine::general_purpose::URL_SAFE_NO_PAD
            .decode(b64)
            .context("Invalid invite code format")?;
        let payload: InvitePayload =
            serde_json::from_slice(&raw).context("Corrupted Slate invite code")?;

        let room_key = payload.addr.id.to_string();
        let _starting = self.reserve(&room_key).await?;

        let mut builder=Endpoint::builder(Network);
        if let Some(dir)=&self.dir {
            let folder=dir.join("networks").join(payload.addr.id.to_string()).join("guest");
            std::fs::create_dir_all(&folder)?;
            builder=builder.secret_key(crate::friends::secret(&folder)?);
        }
        let endpoint=builder.bind().await.context("Failed to initialize P2P client")?;
        #[cfg(not(test))]
        let _ = tokio::time::timeout(Duration::from_secs(3), endpoint.online()).await;

        let conn = tokio::time::timeout(
            Duration::from_secs(15),
            endpoint.connect(payload.addr.clone(), SLATE_COOP_ALPN),
        )
        .await
        .map_err(|_| {
            anyhow!("Timed out connecting to host — check that the host room is active")
        })??;

        let (mut control_send, mut control_recv) = conn.open_bi().await?;
        let network = self.network_for(&payload.addr.id.to_string(), true).await?;
        let addr = network.as_ref().map(NetworkRoom::addr);
        let hello = serde_json::to_string(&Hello { addr, name: player_name, skin: self.avatar.lock().unwrap().clone() })? + "\n";
        control_send.write_all(&[CONTROL]).await?;
        control_send.write_all(hello.as_bytes()).await?;
        // The first roster proves that the host let us in.
        let first = tokio::time::timeout(Duration::from_secs(10), read_line(&mut control_recv)).await;
        let Ok(Ok(first)) = first else {
            return Err(match conn.close_reason() {
                Some(iroh::endpoint::ConnectionError::ApplicationClosed(c)) => anyhow!(String::from_utf8_lossy(&c.reason).into_owned()),
                _ => anyhow!("Комната не ответила. Обновите Slate у обоих игроков"),
            });
        };
        let room = Arc::new(std::sync::Mutex::new(Room::default()));
        let first_update = serde_json::from_str::<RoomUpdate>(&first)?;
        if let Some(net) = &network {
            let _ = net.learn(first_update.contacts.clone());
        }
        let roster = Arc::new(std::sync::Mutex::new(first_update));
        {
            let (roster, mut recv, net) = (roster.clone(), control_recv, network);
            tokio::spawn(async move {
                while let Ok(line) = read_line(&mut recv).await {
                    if let Ok(mut update) = serde_json::from_str::<RoomUpdate>(&line) {
                        if let Some(net) = &net {
                            let _ = net.learn(update.contacts.clone());
                        }
                        let mut roster = roster.lock().unwrap();
                        let mut skins = std::mem::take(&mut roster.skins);
                        skins.append(&mut update.skins);
                        skins.retain(|hash, skin| valid_skin(skin) && update.players.iter().any(|p| p.skin.as_ref() == Some(hash)));
                        update.skins = skins;
                        *roster = update;
                    }
                }
            });
        }

        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let local_port = listener.local_addr()?.port();
        let relay_url = payload.addr.relay_urls().next().map(|u| u.to_string());

        // Minecraft connects to the source IP of LAN announcements. Keep both
        // the announcement and the TCP proxy on loopback.
        let lan_socket = match UdpSocket::bind("127.0.0.1:0").await {
            Ok(sock)
                if socket2::SockRef::from(&sock)
                    .set_multicast_if_v4(&std::net::Ipv4Addr::LOCALHOST)
                    .is_ok() =>
            {
                Some(sock)
            }
            _ => None,
        };
        let peers = Arc::new(AtomicUsize::new(1));
        let streams = Arc::new(AtomicUsize::new(0));
        let bytes_sent = Arc::new(AtomicU64::new(0));
        let bytes_recv = Arc::new(AtomicU64::new(0));
        let (stop_tx, mut stop_rx) = oneshot::channel::<()>();

        let status = CoopStatus {
            mode: "guest".to_string(),
            room_key: Some(payload.addr.id.to_string()),
            room_name: payload.room_name.clone(),
            invite_code: Some(clean.to_string()),
            local_port: Some(local_port),
            target_port: None,
            connected_peers: 1,
            active_streams: 0,
            bytes_sent: 0,
            bytes_received: 0,
            relay_url,
            lan_broadcasting: lan_socket.is_some(),
            ..CoopStatus::default()
        };

        {
            self.sessions.lock().await.insert(room_key.clone(), ActiveSession {
                room: room.clone(),
                connection:Some(conn.clone()),
                roster: Some(roster.clone()),
                status: status.clone(),
                stop_tx: Some(stop_tx),
                peers: peers.clone(),
                streams: streams.clone(),
                bytes_sent: bytes_sent.clone(),
                bytes_recv: bytes_recv.clone(),
            });
        }

        let status = self.sessions.lock().await.get(&room_key).context("Комната не открыта")?.snapshot();
        (app.0)(&status);

        // Spawn Minecraft LAN Multicast Announcer (224.0.2.60:4445)
        let motd_packet = format!(
            "[MOTD]Slate · {}[/MOTD][AD]{}[/AD]",
            payload.room_name, local_port
        );
        let (lan_stop_tx, mut lan_stop_rx) = oneshot::channel::<()>();
        tokio::spawn(async move {
            let Some(sock) = lan_socket else {
                return;
            };
            let target: SocketAddr = "224.0.2.60:4445".parse().unwrap();
            let mut interval = tokio::time::interval(Duration::from_millis(1500));
            loop {
                tokio::select! {
                    _ = &mut lan_stop_rx => break,
                    _ = interval.tick() => {
                        let _ = sock.send_to(motd_packet.as_bytes(), target).await;
                    }
                }
            }
        });

        // Local TCP proxy -> iroh QUIC streams
        let sessions = self.sessions.clone();
        let mut ticker = tokio::time::interval(Duration::from_millis(500));
        tokio::spawn(async move {
            let _control = control_send;
            loop {
                tokio::select! {
                    _ = ticker.tick() => {
                        let guard = sessions.lock().await;
                        if let Some(s) = guard.get(&room_key).filter(|s| Arc::ptr_eq(&s.peers, &peers)) {
                            {
                                let mut r = s.room.lock().unwrap();
                                let now = (s.bytes_sent.load(Ordering::Relaxed), s.bytes_recv.load(Ordering::Relaxed));
                                r.speed = ((now.0 - r.last_bytes.0) * 2, (now.1 - r.last_bytes.1) * 2);
                                r.last_bytes = now;
                            }
                            (app.0)(&s.snapshot());
                        }
                    }
                    _ = &mut stop_rx => {
                        let _ = lan_stop_tx.send(());
                        conn.close(0u32.into(), b"stopped");
                        endpoint.close().await;
                        break;
                    }
                    _ = conn.closed() => {
                        let mut guard = sessions.lock().await;
                        if guard.get(&room_key).is_some_and(|s| Arc::ptr_eq(&s.peers, &peers)) {
                            let deleted_room = match conn.close_reason() {
                                Some(iroh::endpoint::ConnectionError::ApplicationClosed(c)) if c.error_code == 3u32.into() =>
                                    Some(room_key.clone()),
                                _ => None,
                            };
                            let disconnected_room = match conn.close_reason() {
                                Some(iroh::endpoint::ConnectionError::ApplicationClosed(c)) if c.error_code == 1u32.into() =>
                                    Some(room_key.clone()),
                                _ => None,
                            };
                            guard.remove(&room_key);
                            let notice = match conn.close_reason() {
                                Some(iroh::endpoint::ConnectionError::ApplicationClosed(c)) if c.error_code != 0u32.into() =>
                                    Some(String::from_utf8_lossy(&c.reason).into_owned()),
                                _ => Some("Комната закрыта".to_string()),
                            };
                            (app.0)(&CoopStatus { room_key: Some(room_key.clone()), notice, deleted_room, disconnected_room, ..CoopStatus::default() });
                        }
                        drop(guard);
                        let _ = lan_stop_tx.send(());
                        endpoint.close().await;
                        break;
                    }
                    accepted = listener.accept() => {
                        let Ok((tcp, _)) = accepted else { continue };
                        let _ = tcp.set_nodelay(true);
                        let conn_c = conn.clone();
                        let streams_s = streams.clone();
                        let sent_s = bytes_sent.clone();
                        let recv_s = bytes_recv.clone();

                        tokio::spawn(async move {
                            let Ok((mut quic_send, quic_recv)) = conn_c.open_bi().await else {
                                return;
                            };
                            // Send 1-byte wake byte so host accept_bi fires immediately
                            if quic_send.write_all(&[DATA]).await.is_err() {
                                return;
                            }

                            streams_s.fetch_add(1, Ordering::Relaxed);

                            let (tcp_r, mut tcp_w) = tcp.into_split();
                            tokio::join!(
                                async { pump(tcp_r, &mut quic_send, sent_s).await; let _ = quic_send.finish(); },
                                async { pump(quic_recv, &mut tcp_w, recv_s).await; let _ = tcp_w.shutdown().await; },
                            );

                            streams_s.fetch_sub(1, Ordering::Relaxed);
                        });
                    }
                }
            }
        });

        Ok(status)
    }
}

#[tokio::test]
async fn chat_survives_host_disconnect() {
    let sink = || StatusSink(Arc::new(|_| {}));
    let dir = tempfile::tempdir().unwrap();
    let host = CoopManager::with_dir(dir.path().join("host"));
    let first = CoopManager::with_dir(dir.path().join("first"));
    let second = CoopManager::with_dir(dir.path().join("second"));
    let st = host.start_host(sink(),0,"Chat".into(),"H".into(),4,false,None,None).await.unwrap();
    let code = st.invite_code.unwrap();
    let key = st.room_key.unwrap();
    first.join_room(sink(),code.clone(),"A".into()).await.unwrap();
    second.join_room(sink(),code,"B".into()).await.unwrap();
    let a = first.network_for(&key,false).await.unwrap().unwrap();
    let b = second.network_for(&key,false).await.unwrap().unwrap();
    tokio::time::timeout(Duration::from_secs(8),async {
        while first.contacts(&key).await.len()!=3 {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }).await.unwrap();
    a.learn(first.contacts(&key).await).unwrap();
    b.learn(second.contacts(&key).await).unwrap();
    assert_eq!(a.snapshot()["members"].as_array().unwrap().len(),2);
    host.stop(&sink()).await;
    host.disconnect_network(&key).await;
    a.broadcast("Hello").await.unwrap();
    assert_eq!(a.snapshot()["messages"][0]["delivered"], true);
    assert_eq!(b.snapshot()["messages"][0]["text"],"Hello");
    assert_eq!(b.snapshot()["messages"][0]["name"],"A");
    assert_eq!(b.snapshot()["messages"][0]["delivered"], true);
    assert!(a.broadcast(&"x".repeat(2049)).await.is_err());
    first.disconnect_network(&key).await;
    let again=first.network_for(&key,true).await.unwrap().unwrap();
    assert_eq!(a.addr().id,again.addr().id);
    assert_eq!(again.snapshot()["members"].as_array().unwrap().len(),2);
    // Solo host can still write in chat and gets delivered=false when no peers are online.
    let solo = CoopManager::with_dir(dir.path().join("solo"));
    let st = solo.start_host(sink(), 0, "Solo".into(), "S".into(), 4, false, None, None).await.unwrap();
    let solo_net = solo.network_for(st.room_key.as_deref().unwrap(), false).await.unwrap().unwrap();
    solo_net.broadcast("Solo note").await.unwrap();
    let solo_msgs = solo_net.snapshot()["messages"].as_array().unwrap().clone();
    assert_eq!(solo_msgs.len(), 1);
    assert_eq!(solo_msgs[0]["text"], "Solo note");
    assert_eq!(solo_msgs[0]["mine"], true);
    assert_eq!(solo_msgs[0]["delivered"], false);
    solo.stop(&sink()).await;
}

#[tokio::test]
async fn local_room_round_trip_and_host_disconnect() {

    let sink = || StatusSink(Arc::new(|_| {}));
    tokio::time::timeout(Duration::from_secs(20), async {
        let game = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let host = CoopManager::new();
        let guest = CoopManager::new();
        let room = host
            .start_host(sink(), game.local_addr().unwrap().port(), "Мир".into(), "Хост".into(), 4, true, Some("SLATE-PACK-test".into()), None)
            .await
            .unwrap();
        assert_eq!(room_preview(room.invite_code.clone().unwrap()).await.unwrap().as_deref(),Some("SLATE-PACK-test"));
        assert_eq!(only(&host).await.players.len(),1);
        let joined = guest
            .join_room(sink(), room.invite_code.unwrap(), "Гость".into())
            .await
            .unwrap();
        assert_eq!(joined.room_name, "Мир");
        assert_eq!(joined.room_key, room.room_key);
        assert!(joined.players.iter().any(|p| Some(p.id) == joined.self_id && p.pending));
        let port = joined.local_port.unwrap();
        // Approval is on: the guest waits until the host lets them in.
        let waiting = only(&host).await.players;
        assert_eq!(waiting.len(), 2);
        assert!(waiting[1].pending);
        host.player(room.room_key.as_deref().unwrap(), waiting[1].id, true).await.unwrap();
        host.update_pack(room.room_key.as_deref().unwrap(), "updated".into()).await;
        while only(&guest).await.pack.as_deref() != Some("updated") {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
        assert!(!only(&guest).await.players[1].pending);
        assert_eq!(only(&host).await.connected_peers, 1);
        assert!(host.change_port("wrong",9999).await.is_err());
        let game = TcpListener::bind("127.0.0.1:0").await.unwrap();
        host.change_port(room.room_key.as_deref().unwrap(),game.local_addr().unwrap().port()).await.unwrap();
        for _ in 0..2 {
            let mut client = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
            client.write_all(b"ping").await.unwrap();
            let (mut server, _) = game.accept().await.unwrap();
            let mut data = [0; 4];
            server.read_exact(&mut data).await.unwrap();
            assert_eq!(&data, b"ping");
            server.write_all(b"pong").await.unwrap();
            client.read_exact(&mut data).await.unwrap();
            assert_eq!(&data, b"pong");
        }
        let ended = Arc::new(std::sync::Mutex::new(None));
        let capture = ended.clone();
        let other = CoopManager::new();
        let waiting = other.join_room(StatusSink(Arc::new(move |st| {
            *capture.lock().unwrap() = st.disconnected_room.clone();
        })),only(&host).await.invite_code.unwrap(),"C".into()).await.unwrap();
        host.player(room.room_key.as_deref().unwrap(),waiting.self_id.unwrap(),false).await.unwrap();
        while only(&other).await.mode != "idle" {tokio::time::sleep(Duration::from_millis(50)).await;}
        assert_eq!(*ended.lock().unwrap(),room.room_key);
        host.stop(&sink()).await;
        while only(&guest).await.mode != "idle" {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    })
    .await
    .expect("local room timed out");
}

#[tokio::test]
async fn room_reopens_with_previous_invite_and_signals_deletion() {
    let sink = || StatusSink(Arc::new(|_| {}));
    let deleted = Arc::new(std::sync::Mutex::new(None));
    let host = CoopManager::new();
    let guest = CoopManager::new();
    let key = iroh::SecretKey::generate();
    let first = host.start_host(sink(), 25565, "Первое имя".into(), "A".into(), 4, false, None, Some(key.clone())).await.unwrap();
    host.stop(&sink()).await;
    let second = host.start_host(sink(), 25566, "Новое имя".into(), "A".into(), 4, false, None, Some(key)).await.unwrap();
    assert_eq!(first.room_key, second.room_key);
    let mut payload: InvitePayload = serde_json::from_slice(&base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(second.invite_code.unwrap().trim_start_matches("SLATE-")).unwrap()).unwrap();
    // Minimal test endpoints have no relay/discovery, so supply the current local address.
    payload.room_name = first.room_name;
    let code = format!("SLATE-{}", base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(serde_json::to_vec(&payload).unwrap()));
    let record = deleted.clone();
    let joined = guest.join_room(StatusSink(Arc::new(move |st| {
        *record.lock().unwrap() = st.deleted_room.clone();
    })), code, "B".into()).await.unwrap();
    assert_eq!(joined.room_name, "Новое имя");
    host.delete_room(&sink(), second.room_key.as_deref().unwrap()).await;
    tokio::time::timeout(Duration::from_secs(8), async {
        while only(&guest).await.mode != "idle" { tokio::time::sleep(Duration::from_millis(50)).await; }
    }).await.unwrap();
    assert_eq!(*deleted.lock().unwrap(), second.room_key);
}

#[tokio::test]
async fn skins_reach_every_player() {
    let sink = || StatusSink(Arc::new(|_| {}));
    let (host, guest) = (CoopManager::new(), CoopManager::new());
    let skin = |c: &str| format!("data:image/png;base64,{c}");
    host.set_skin(Some(skin("HOST"))).await;
    guest.set_skin(Some(skin("GUEST"))).await;
    let room = host.start_host(sink(), 0, "Skins".into(), "H".into(), 4, false, None, None).await.unwrap();
    guest.join_room(sink(), room.invite_code.unwrap(), "G".into()).await.unwrap();
    tokio::time::sleep(Duration::from_millis(2500)).await;
    for side in [&host, &guest] {
        let all: Vec<String> = side.skins().await.into_values().collect();
        assert!(all.contains(&skin("HOST")) && all.contains(&skin("GUEST")));
        assert!(only(&side).await.players.iter().all(|p| p.skin.is_some()));
    }
    // Anything that is not a small PNG is dropped.
    host.set_skin(Some("https://example.com/skin.png".into())).await;
    assert!(only(&host).await.players.iter().any(|p| p.host && p.skin.is_none()));
    guest.stop(&sink()).await;
    host.stop(&sink()).await;
}

#[cfg(test)]
pub(crate) async fn only(manager: &CoopManager) -> CoopStatus {
    manager.statuses().await.into_iter().next().unwrap_or_default()
}

#[tokio::test]
async fn one_player_is_online_in_several_networks() {
    let sink = || StatusSink(Arc::new(|_| {}));
    let (me, friend) = (CoopManager::new(), CoopManager::new());
    let mine = me.start_host(sink(), 0, "Mine".into(), "Me".into(), 4, false, None, None).await.unwrap();
    let theirs = friend.start_host(sink(), 0, "Theirs".into(), "Friend".into(), 4, false, None, None).await.unwrap();
    me.join_room(sink(), theirs.invite_code.clone().unwrap(), "Me".into()).await.unwrap();
    assert_eq!(me.statuses().await.len(), 2);
    // The same network is not opened twice.
    assert!(me.join_room(sink(), theirs.invite_code.unwrap(), "Me".into()).await.is_err());
    assert!(me.join_room(sink(), mine.invite_code.unwrap(), "Me".into()).await.is_err());
    me.stop_room(&sink(), theirs.room_key.as_deref().unwrap()).await;
    assert_eq!(me.statuses().await.len(), 1);
    me.stop(&sink()).await;
    assert!(me.statuses().await.is_empty());
    friend.stop(&sink()).await;
}
