use crate::models::CoopStatus;
use anyhow::{anyhow, Context, Result};
use base64::Engine;
use iroh::{endpoint::presets, Endpoint, EndpointAddr};
use serde::{Deserialize, Serialize};
use std::net::SocketAddr;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;
use tokio::net::{TcpListener, TcpStream, UdpSocket};
use tokio::sync::{oneshot, Mutex};

const SLATE_COOP_ALPN: &[u8] = b"slate-mc-coop/1";

#[derive(Serialize, Deserialize)]
struct InvitePayload {
    addr: EndpointAddr,
    room_name: String,
}

struct ActiveSession {
    status: CoopStatus,
    stop_tx: Option<oneshot::Sender<()>>,
    peers: Arc<AtomicUsize>,
    streams: Arc<AtomicUsize>,
    bytes_sent: Arc<AtomicU64>,
    bytes_recv: Arc<AtomicU64>,
}

pub struct CoopManager {
    session: Mutex<Option<ActiveSession>>,
}

impl CoopManager {
    pub fn new() -> Self {
        Self {
            session: Mutex::new(None),
        }
    }

    pub async fn status(&self) -> CoopStatus {
        let guard = self.session.lock().await;
        if let Some(ref s) = *guard {
            let mut st = s.status.clone();
            st.connected_peers = s.peers.load(Ordering::Relaxed);
            st.active_streams = s.streams.load(Ordering::Relaxed);
            st.bytes_sent = s.bytes_sent.load(Ordering::Relaxed);
            st.bytes_received = s.bytes_recv.load(Ordering::Relaxed);
            st
        } else {
            CoopStatus::default()
        }
    }

    pub async fn stop(&self, app: &AppHandle) -> CoopStatus {
        let mut guard = self.session.lock().await;
        if let Some(mut s) = guard.take() {
            if let Some(tx) = s.stop_tx.take() {
                let _ = tx.send(());
            }
        }
        let idle = CoopStatus::default();
        let _ = app.emit("coop-status", &idle);
        idle
    }

    /// Host a local Minecraft LAN / server port over iroh P2P QUIC (with automatic relay fallback).
    pub async fn start_host(
        &self,
        app: AppHandle,
        target_port: u16,
        room_name: String,
    ) -> Result<CoopStatus> {
        if target_port == 0 {
            return Err(anyhow!("Enter a valid local Minecraft port"));
        }
        self.stop(&app).await;

        let clean_name = if room_name.trim().is_empty() {
            "Slate World".to_string()
        } else {
            room_name.trim().to_string()
        };

        let endpoint = Endpoint::builder(presets::N0)
            .alpns(vec![SLATE_COOP_ALPN.to_vec()])
            .bind()
            .await
            .context("Failed to start P2P endpoint")?;

        // Give iroh up to 4s to register with its home relay so NAT traversal works reliably
        let _ = tokio::time::timeout(Duration::from_secs(4), endpoint.online()).await;

        let addr = endpoint.addr();
        let relay_url = addr.relay_urls().next().map(|u| u.to_string());

        let payload = InvitePayload {
            addr,
            room_name: clean_name.clone(),
        };
        let encoded = base64::engine::general_purpose::URL_SAFE_NO_PAD
            .encode(serde_json::to_vec(&payload)?);
        let invite_code = format!("SLATE-{}", encoded);

        let peers = Arc::new(AtomicUsize::new(0));
        let streams = Arc::new(AtomicUsize::new(0));
        let bytes_sent = Arc::new(AtomicU64::new(0));
        let bytes_recv = Arc::new(AtomicU64::new(0));
        let (stop_tx, mut stop_rx) = oneshot::channel::<()>();

        let status = CoopStatus {
            mode: "host".to_string(),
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
        };

        {
            let mut guard = self.session.lock().await;
            *guard = Some(ActiveSession {
                status: status.clone(),
                stop_tx: Some(stop_tx),
                peers: peers.clone(),
                streams: streams.clone(),
                bytes_sent: bytes_sent.clone(),
                bytes_recv: bytes_recv.clone(),
            });
        }

        let _ = app.emit("coop-status", &status);

        // Background accept loop
        let status_base = status.clone();
        let app_bg = app.clone();
        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = &mut stop_rx => {
                        endpoint.close().await;
                        break;
                    }
                    incoming = endpoint.accept() => {
                        let Some(incoming) = incoming else { break };
                        let peers_c = peers.clone();
                        let streams_c = streams.clone();
                        let sent_c = bytes_sent.clone();
                        let recv_c = bytes_recv.clone();
                        let app_c = app_bg.clone();
                        let st_c = status_base.clone();

                        tokio::spawn(async move {
                            let Ok(conn) = incoming.await else { return };

                            peers_c.fetch_add(1, Ordering::Relaxed);
                            emit_live_status(&app_c, &st_c, &peers_c, &streams_c, &sent_c, &recv_c);

                            while let Ok((mut quic_send, mut quic_recv)) = conn.accept_bi().await {
                                let streams_s = streams_c.clone();
                                let sent_s = sent_c.clone();
                                let recv_s = recv_c.clone();
                                let app_s = app_c.clone();
                                let st_s = st_c.clone();
                                let peers_s = peers_c.clone();

                                tokio::spawn(async move {
                                    // Consume 1-byte stream wake handshake
                                    let mut wake = [0u8; 1];
                                    if quic_recv.read_exact(&mut wake).await.is_err() {
                                        return;
                                    }
                                    let Ok(tcp) = TcpStream::connect(("127.0.0.1", target_port)).await else {
                                        let _ = quic_send.finish();
                                        return;
                                    };
                                    let _ = tcp.set_nodelay(true);

                                    streams_s.fetch_add(1, Ordering::Relaxed);
                                    emit_live_status(&app_s, &st_s, &peers_s, &streams_s, &sent_s, &recv_s);

                                    let (mut tcp_r, mut tcp_w) = tcp.into_split();
                                    let sent_a = sent_s.clone();
                                    let recv_a = recv_s.clone();

                                    let t1 = tokio::spawn(async move {
                                        if let Ok(n) = tokio::io::copy(&mut quic_recv, &mut tcp_w).await {
                                            recv_a.fetch_add(n, Ordering::Relaxed);
                                        }
                                        let _ = tcp_w.shutdown().await;
                                    });
                                    let t2 = tokio::spawn(async move {
                                        if let Ok(n) = tokio::io::copy(&mut tcp_r, &mut quic_send).await {
                                            sent_a.fetch_add(n, Ordering::Relaxed);
                                        }
                                        let _ = quic_send.finish();
                                    });
                                    let _ = tokio::join!(t1, t2);

                                    streams_s.fetch_sub(1, Ordering::Relaxed);
                                    emit_live_status(&app_s, &st_s, &peers_s, &streams_s, &sent_s, &recv_s);
                                });
                            }

                            peers_c.fetch_sub(1, Ordering::Relaxed);
                            emit_live_status(&app_c, &st_c, &peers_c, &streams_c, &sent_c, &recv_c);
                        });
                    }
                }
            }
        });

        Ok(status)
    }

    /// Join a friend's room by invite code, bind a local TCP proxy, and announce it to Minecraft's LAN list.
    pub async fn join_room(&self, app: AppHandle, invite_code: String) -> Result<CoopStatus> {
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

        self.stop(&app).await;

        let endpoint = Endpoint::bind(presets::N0)
            .await
            .context("Failed to initialize P2P client")?;
        let _ = tokio::time::timeout(Duration::from_secs(3), endpoint.online()).await;

        let conn = tokio::time::timeout(
            Duration::from_secs(15),
            endpoint.connect(payload.addr.clone(), SLATE_COOP_ALPN),
        )
        .await
        .map_err(|_| anyhow!("Timed out connecting to host — check that the host room is active"))??;

        let listener = TcpListener::bind("127.0.0.1:0").await?;
        let local_port = listener.local_addr()?.port();
        let relay_url = payload.addr.relay_urls().next().map(|u| u.to_string());

        let peers = Arc::new(AtomicUsize::new(1));
        let streams = Arc::new(AtomicUsize::new(0));
        let bytes_sent = Arc::new(AtomicU64::new(0));
        let bytes_recv = Arc::new(AtomicU64::new(0));
        let (stop_tx, mut stop_rx) = oneshot::channel::<()>();

        let status = CoopStatus {
            mode: "guest".to_string(),
            room_name: payload.room_name.clone(),
            invite_code: Some(clean.to_string()),
            local_port: Some(local_port),
            target_port: None,
            connected_peers: 1,
            active_streams: 0,
            bytes_sent: 0,
            bytes_received: 0,
            relay_url,
            lan_broadcasting: true,
        };

        {
            let mut guard = self.session.lock().await;
            *guard = Some(ActiveSession {
                status: status.clone(),
                stop_tx: Some(stop_tx),
                peers: peers.clone(),
                streams: streams.clone(),
                bytes_sent: bytes_sent.clone(),
                bytes_recv: bytes_recv.clone(),
            });
        }

        let _ = app.emit("coop-status", &status);

        // Spawn Minecraft LAN Multicast Announcer (224.0.2.60:4445)
        let motd_packet = format!("[MOTD]Slate · {}[/MOTD][AD]{}[/AD]", payload.room_name, local_port);
        let (lan_stop_tx, mut lan_stop_rx) = oneshot::channel::<()>();
        tokio::spawn(async move {
            let Ok(sock) = UdpSocket::bind("0.0.0.0:0").await else {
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
        let status_base = status.clone();
        let app_bg = app.clone();
        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = &mut stop_rx => {
                        let _ = lan_stop_tx.send(());
                        conn.close(0u32.into(), b"stopped");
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
                        let peers_s = peers.clone();
                        let app_s = app_bg.clone();
                        let st_s = status_base.clone();

                        tokio::spawn(async move {
                            let Ok((mut quic_send, mut quic_recv)) = conn_c.open_bi().await else {
                                return;
                            };
                            // Send 1-byte wake byte so host accept_bi fires immediately
                            if quic_send.write_all(&[1u8]).await.is_err() {
                                return;
                            }

                            streams_s.fetch_add(1, Ordering::Relaxed);
                            emit_live_status(&app_s, &st_s, &peers_s, &streams_s, &sent_s, &recv_s);

                            let (mut tcp_r, mut tcp_w) = tcp.into_split();
                            let sent_a = sent_s.clone();
                            let recv_a = recv_s.clone();

                            let t1 = tokio::spawn(async move {
                                if let Ok(n) = tokio::io::copy(&mut tcp_r, &mut quic_send).await {
                                    sent_a.fetch_add(n, Ordering::Relaxed);
                                }
                                let _ = quic_send.finish();
                            });
                            let t2 = tokio::spawn(async move {
                                if let Ok(n) = tokio::io::copy(&mut quic_recv, &mut tcp_w).await {
                                    recv_a.fetch_add(n, Ordering::Relaxed);
                                }
                                let _ = tcp_w.shutdown().await;
                            });
                            let _ = tokio::join!(t1, t2);

                            streams_s.fetch_sub(1, Ordering::Relaxed);
                            emit_live_status(&app_s, &st_s, &peers_s, &streams_s, &sent_s, &recv_s);
                        });
                    }
                }
            }
        });

        Ok(status)
    }
}

fn emit_live_status(
    app: &AppHandle,
    base: &CoopStatus,
    peers: &Arc<AtomicUsize>,
    streams: &Arc<AtomicUsize>,
    sent: &Arc<AtomicU64>,
    recv: &Arc<AtomicU64>,
) {
    let mut st = base.clone();
    st.connected_peers = peers.load(Ordering::Relaxed);
    st.active_streams = streams.load(Ordering::Relaxed);
    st.bytes_sent = sent.load(Ordering::Relaxed);
    st.bytes_received = recv.load(Ordering::Relaxed);
    let _ = app.emit("coop-status", st);
}
