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

#[cfg(test)]
use presets::Minimal as Network;
#[cfg(not(test))]
use presets::N0 as Network;

pub struct StatusSink(Arc<dyn Fn(&CoopStatus) + Send + Sync>);

impl From<AppHandle> for StatusSink {
    fn from(app: AppHandle) -> Self {
        Self(Arc::new(move |status| {
            let _ = app.emit("coop-status", status);
        }))
    }
}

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

impl ActiveSession {
    fn snapshot(&self) -> CoopStatus {
        let mut st = self.status.clone();
        st.connected_peers = self.peers.load(Ordering::Relaxed);
        st.active_streams = self.streams.load(Ordering::Relaxed);
        st.bytes_sent = self.bytes_sent.load(Ordering::Relaxed);
        st.bytes_received = self.bytes_recv.load(Ordering::Relaxed);
        st
    }
}

pub struct CoopManager {
    session: Arc<Mutex<Option<ActiveSession>>>,
}

impl CoopManager {
    pub fn new() -> Self {
        Self {
            session: Arc::new(Mutex::new(None)),
        }
    }

    pub async fn status(&self) -> CoopStatus {
        let guard = self.session.lock().await;
        guard
            .as_ref()
            .map(ActiveSession::snapshot)
            .unwrap_or_default()
    }

    pub async fn stop(&self, app: &StatusSink) -> CoopStatus {
        let mut guard = self.session.lock().await;
        if let Some(mut s) = guard.take() {
            if let Some(tx) = s.stop_tx.take() {
                let _ = tx.send(());
            }
        }
        let idle = CoopStatus::default();
        (app.0)(&idle);
        idle
    }

    /// Host a local Minecraft LAN / server port over iroh P2P QUIC (with automatic relay fallback).
    pub async fn start_host(
        &self,
        app: StatusSink,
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

        let endpoint = Endpoint::builder(Network)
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

        (app.0)(&status);

        let sessions = self.session.clone();
        // Background accept loop
        let mut ticker = tokio::time::interval(Duration::from_millis(500));
        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = ticker.tick() => {
                        let guard = sessions.lock().await;
                        if let Some(s) = guard.as_ref().filter(|s| Arc::ptr_eq(&s.peers, &peers)) {
                            (app.0)(&s.snapshot());
                        }
                    }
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

                        tokio::spawn(async move {
                            let Ok(conn) = incoming.await else { return };

                            peers_c.fetch_add(1, Ordering::Relaxed);

                            while let Ok((mut quic_send, mut quic_recv)) = conn.accept_bi().await {
                                let streams_s = streams_c.clone();
                                let sent_s = sent_c.clone();
                                let recv_s = recv_c.clone();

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
                                });
                            }

                            peers_c.fetch_sub(1, Ordering::Relaxed);
                        });
                    }
                }
            }
        });

        Ok(status)
    }

    /// Join a friend's room by invite code, bind a local TCP proxy, and announce it to Minecraft's LAN list.
    pub async fn join_room(&self, app: StatusSink, invite_code: String) -> Result<CoopStatus> {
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

        let endpoint = Endpoint::bind(Network)
            .await
            .context("Failed to initialize P2P client")?;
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
        let sessions = self.session.clone();
        let mut ticker = tokio::time::interval(Duration::from_millis(500));
        tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = ticker.tick() => {
                        let guard = sessions.lock().await;
                        if let Some(s) = guard.as_ref().filter(|s| Arc::ptr_eq(&s.peers, &peers)) {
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
                        if guard.as_ref().is_some_and(|s| Arc::ptr_eq(&s.peers, &peers)) {
                            guard.take();
                            (app.0)(&CoopStatus::default());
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
                            let Ok((mut quic_send, mut quic_recv)) = conn_c.open_bi().await else {
                                return;
                            };
                            // Send 1-byte wake byte so host accept_bi fires immediately
                            if quic_send.write_all(&[1u8]).await.is_err() {
                                return;
                            }

                            streams_s.fetch_add(1, Ordering::Relaxed);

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
                        });
                    }
                }
            }
        });

        Ok(status)
    }
}

#[tokio::test]
async fn local_room_round_trip_and_host_disconnect() {
    use tokio::io::AsyncReadExt;
    let sink = || StatusSink(Arc::new(|_| {}));
    tokio::time::timeout(Duration::from_secs(20), async {
        let game = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let host = CoopManager::new();
        let guest = CoopManager::new();
        let room = host
            .start_host(sink(), game.local_addr().unwrap().port(), "Мир".into())
            .await
            .unwrap();
        let joined = guest
            .join_room(sink(), room.invite_code.unwrap())
            .await
            .unwrap();
        assert_eq!(joined.room_name, "Мир");
        let port = joined.local_port.unwrap();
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
        host.stop(&sink()).await;
        while guest.status().await.mode != "idle" {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    })
    .await
    .expect("local room timed out");
}
