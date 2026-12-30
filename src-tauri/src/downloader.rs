use crate::models::DownloadProgressEvent;
use anyhow::{anyhow, Context, Result};
use futures_util::StreamExt;
use reqwest::Client;
use sha1::{Digest, Sha1};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::fs;
use tokio::io::{AsyncSeekExt, AsyncWriteExt};
use tokio::sync::Semaphore;

#[derive(Debug, Clone)]
pub struct DownloadItem {
    pub url: String,
    pub path: PathBuf,
    pub sha1: Option<String>,
    pub size: u64,
}

pub fn build_http_client() -> Result<Client> {
    Client::builder()
        .user_agent(format!("SlateLauncher/{} (https://github.com/mozrg/Slate)", crate::updater::CURRENT_VERSION))
        .pool_max_idle_per_host(32)
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(30))
        .tcp_keepalive(Duration::from_secs(15))
        .build()
        .context("Failed to initialize HTTP client")
}

pub fn verify_sha1_sync(path: &Path, expected_sha1: &str) -> bool {
    let Ok(mut file) = std::fs::File::open(path) else {
        return false;
    };
    let mut hasher = Sha1::new();
    let mut buf = [0u8; 65536];
    loop {
        match std::io::Read::read(&mut file, &mut buf) {
            Ok(0) => break,
            Ok(n) => hasher.update(&buf[..n]),
            Err(_) => return false,
        }
    }
    let actual = hex::encode(hasher.finalize());
    actual.eq_ignore_ascii_case(expected_sha1)
}

pub async fn file_needs_download(item: &DownloadItem) -> bool {
    if !item.path.exists() {
        return true;
    }
    if let Some(ref expected) = item.sha1 {
        let path = item.path.clone();
        let expected = expected.clone();
        let valid = tokio::task::spawn_blocking(move || verify_sha1_sync(&path, &expected))
            .await
            .unwrap_or(false);
        return !valid;
    }
    if item.size > 0 {
        if let Ok(meta) = fs::metadata(&item.path).await {
            return meta.len() != item.size;
        }
    }
    false
}

pub async fn download_single_file(
    client: &Client,
    url: &str,
    dest: &Path,
    expected_sha1: Option<&str>,
    on_bytes: Option<Arc<dyn Fn(u64) + Send + Sync>>,
) -> Result<u64> {
    download_with_progress(client, url, dest, expected_sha1, move |delta, _| {
        if let Some(cb) = &on_bytes {
            cb(delta);
        }
    })
    .await
}

use std::sync::atomic::{AtomicBool, Ordering as TransferOrder};
static MOD_BYTES: AtomicU64 = AtomicU64::new(0);
static MOD_PAUSED: AtomicBool = AtomicBool::new(false);
tokio::task_local! {pub static MOD_QUEUE: bool;}
tokio::task_local! {static BATCH_PAUSED: Arc<AtomicBool>;}
type Pauses = std::collections::HashMap<String, Arc<AtomicBool>>;
static PAUSES: std::sync::LazyLock<std::sync::Mutex<Pauses>> =
    std::sync::LazyLock::new(Default::default);
#[tauri::command]
pub fn pause_batch(task_id: String, paused: bool) -> bool {
    if let Some(flag) = PAUSES.lock().unwrap().get(&task_id) {
        flag.store(paused, Ordering::Relaxed);
        return true;
    }
    false
}
async fn wait_for_resume() {
    while BATCH_PAUSED
        .try_with(|v| v.load(Ordering::Relaxed))
        .unwrap_or(false)
        || (MOD_QUEUE.try_with(|v| *v).unwrap_or_default() && MOD_PAUSED.load(Ordering::Relaxed))
    {
        tokio::time::sleep(Duration::from_millis(120)).await;
    }
}
#[tauri::command]
pub fn mod_transfer(paused: Option<bool>) -> u64 {
    if let Some(value) = paused {
        MOD_PAUSED.store(value, TransferOrder::Relaxed);
    }
    MOD_BYTES.load(TransferOrder::Relaxed)
}

fn parse_content_range(header: &str) -> Option<(u64, Option<u64>)> {
    let rest = header.trim();
    if rest.len() < 6 || !rest[..6].eq_ignore_ascii_case("bytes ") {
        return None;
    }
    let (range, total) = rest[6..].trim().split_once('/')?;
    let (start, end) = range.split_once('-')?;
    let start: u64 = start.trim().parse().ok()?;
    let end: u64 = end.trim().parse().ok()?;
    if start > end {
        return None;
    }
    let total = match total.trim() {
        "*" => None,
        s => {
            let t: u64 = s.parse().ok()?;
            if end >= t {
                return None;
            }
            Some(t)
        }
    };
    Some((start, total))
}

fn parse_unsatisfied_range_total(header: &str) -> Option<u64> {
    let rest = header.trim();
    if rest.len() < 6 || !rest[..6].eq_ignore_ascii_case("bytes ") {
        return None;
    }
    rest[6..].trim().strip_prefix("*/")?.trim().parse().ok()
}

fn strong_if_range(resp: &reqwest::Response) -> Option<String> {
    if let Some(etag) = resp
        .headers()
        .get(reqwest::header::ETAG)
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.starts_with("W/"))
    {
        return Some(etag.to_owned());
    }
    resp.headers()
        .get(reqwest::header::LAST_MODIFIED)
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

/// Report both the chunk length and total bytes written so far.
/// Resumes interrupted streams via HTTP Range when the server supports it.
pub async fn download_with_progress(
    client: &Client,
    url: &str,
    dest: &Path,
    expected_sha1: Option<&str>,
    mut progress: impl FnMut(u64, u64) + Send,
) -> Result<u64> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).await?;
    }

    const MAX_ATTEMPTS: usize = 16;
    const MAX_STALLS: usize = 4;

    let tmp_path = dest.with_extension(format!("part.{}", uuid::Uuid::new_v4().simple()));
    let mut written = 0u64;
    let mut expected_total: Option<u64> = None;
    let mut validator: Option<String> = None;
    let mut stalls = 0usize;
    let mut last_err = None;

    for _attempt in 0..MAX_ATTEMPTS {
        wait_for_resume().await;
        let before = written;
        let mut req = client
            .get(url)
            .header(reqwest::header::ACCEPT_ENCODING, "identity");
        if written > 0 {
            req = req.header(reqwest::header::RANGE, format!("bytes={written}-"));
            if let Some(ref v) = validator {
                req = req.header(reqwest::header::IF_RANGE, v);
            }
        }

        let res = req.send().await;
        let mut complete = false;
        let mut reset_file = false;

        match res {
            Ok(resp) if resp.status() == reqwest::StatusCode::PARTIAL_CONTENT && written > 0 => {
                let cr = resp
                    .headers()
                    .get(reqwest::header::CONTENT_RANGE)
                    .and_then(|v| v.to_str().ok())
                    .and_then(parse_content_range);
                match cr {
                    Some((start, total))
                        if start == written
                            && expected_total.is_none_or(|exp| total.is_none_or(|t| t == exp)) =>
                    {
                        if let Some(t) = total {
                            expected_total = Some(t);
                        }
                        if validator.is_none() {
                            validator = strong_if_range(&resp);
                        }
                        let chunk_expected = resp.content_length();
                        let mut file = fs::OpenOptions::new()
                            .write(true)
                            .open(&tmp_path)
                            .await?;
                        file.set_len(written).await?;
                        file.seek(std::io::SeekFrom::Start(written)).await?;

                        let mut stream = resp.bytes_stream();
                        let mut stream_err = None;
                        while let Some(chunk_res) = stream.next().await {
                            match chunk_res {
                                Ok(chunk) => {
                                    wait_for_resume().await;
                                    if MOD_QUEUE.try_with(|v| *v).unwrap_or_default() {
                                        MOD_BYTES.fetch_add(chunk.len() as u64, TransferOrder::Relaxed);
                                    }
                                    if let Err(e) = file.write_all(&chunk).await {
                                        stream_err = Some(anyhow!("Write error: {}", e));
                                        break;
                                    }
                                    let len = chunk.len() as u64;
                                    written += len;
                                    progress(len, written);
                                }
                                Err(e) => {
                                    stream_err = Some(anyhow!("Stream error: {}", e));
                                    break;
                                }
                            }
                        }
                        let _ = file.flush().await;
                        drop(file);

                        let chunk_written = written - before;
                        if let Some(e) = stream_err {
                            last_err = Some(e);
                        } else if chunk_expected.is_some_and(|exp| chunk_written < exp) {
                            last_err = Some(anyhow!(
                                "Incomplete chunk for {} ({} / {} bytes)",
                                url,
                                chunk_written,
                                chunk_expected.unwrap_or(0)
                            ));
                        } else if let Some(total) = expected_total {
                            if written < total {
                                last_err = Some(anyhow!(
                                    "Incomplete stream for {} ({} / {} bytes)",
                                    url,
                                    written,
                                    total
                                ));
                            } else if written > total {
                                last_err = Some(anyhow!(
                                    "Oversized stream for {} ({} / {} bytes)",
                                    url,
                                    written,
                                    total
                                ));
                                reset_file = true;
                            } else {
                                complete = true;
                            }
                        } else {
                            complete = true;
                        }
                    }
                    _ => {
                        last_err = Some(anyhow!("Invalid Content-Range for {}", url));
                        reset_file = true;
                    }
                }
            }
            Ok(resp) if resp.status() == reqwest::StatusCode::RANGE_NOT_SATISFIABLE && written > 0 => {
                let total = resp
                    .headers()
                    .get(reqwest::header::CONTENT_RANGE)
                    .and_then(|v| v.to_str().ok())
                    .and_then(parse_unsatisfied_range_total);
                if total == Some(written) {
                    expected_total = total;
                    complete = true;
                } else {
                    last_err = Some(anyhow!("HTTP 416 for {}", url));
                    reset_file = true;
                }
            }
            Ok(resp) if resp.status().is_success() && resp.status() != reqwest::StatusCode::PARTIAL_CONTENT => {
                expected_total = resp.content_length();
                validator = strong_if_range(&resp);
                written = 0;
                let mut file = fs::File::create(&tmp_path).await?;
                let mut stream = resp.bytes_stream();
                let mut stream_err = None;
                while let Some(chunk_res) = stream.next().await {
                    match chunk_res {
                        Ok(chunk) => {
                            wait_for_resume().await;
                            if MOD_QUEUE.try_with(|v| *v).unwrap_or_default() {
                                MOD_BYTES.fetch_add(chunk.len() as u64, TransferOrder::Relaxed);
                            }
                            if let Err(e) = file.write_all(&chunk).await {
                                stream_err = Some(anyhow!("Write error: {}", e));
                                break;
                            }
                            let len = chunk.len() as u64;
                            written += len;
                            progress(len, written);
                        }
                        Err(e) => {
                            stream_err = Some(anyhow!("Stream error: {}", e));
                            break;
                        }
                    }
                }
                let _ = file.flush().await;
                drop(file);

                if let Some(e) = stream_err {
                    last_err = Some(e);
                } else if let Some(total) = expected_total {
                    if written < total {
                        last_err = Some(anyhow!(
                            "Incomplete stream for {} ({} / {} bytes)",
                            url,
                            written,
                            total
                        ));
                    } else if written > total {
                        last_err = Some(anyhow!(
                            "Oversized stream for {} ({} / {} bytes)",
                            url,
                            written,
                            total
                        ));
                        reset_file = true;
                    } else {
                        complete = true;
                    }
                } else {
                    complete = true;
                }
            }
            Ok(resp) => {
                let status = resp.status();
                last_err = Some(anyhow!("HTTP {} for {}", status, url));
                let non_retryable = status.is_client_error()
                    && status != reqwest::StatusCode::REQUEST_TIMEOUT
                    && status != reqwest::StatusCode::TOO_MANY_REQUESTS;
                if non_retryable && written > 0 {
                    // Some proxies reject Range/If-Range with 400/403; retry cleanly from byte 0.
                    reset_file = true;
                } else if non_retryable {
                    break;
                }
            }
            Err(e) => {
                last_err = Some(anyhow!("Request failed for {}: {}", url, e));
            }
        }

        if complete {
            if let Some(expected) = expected_sha1 {
                let path = tmp_path.clone();
                let exp = expected.to_owned();
                let valid = tokio::task::spawn_blocking(move || verify_sha1_sync(&path, &exp))
                    .await
                    .unwrap_or(false);
                if !valid {
                    last_err = Some(anyhow!("SHA-1 mismatch for {}", url));
                    reset_file = true;
                }
            }
            if !reset_file {
                if dest.exists() {
                    let _ = fs::remove_file(dest).await;
                }
                fs::rename(&tmp_path, dest).await?;
                return Ok(written);
            }
        }

        if reset_file {
            let _ = fs::remove_file(&tmp_path).await;
            written = 0;
            expected_total = None;
            validator = None;
            stalls += 1;
        } else if written > before {
            stalls = 0;
        } else {
            stalls += 1;
        }

        if stalls >= MAX_STALLS {
            break;
        }
        let delay_ms = if stalls == 0 {
            350
        } else {
            (400 * stalls as u64).min(2500)
        };
        tokio::time::sleep(Duration::from_millis(delay_ms)).await;
    }

    let _ = fs::remove_file(&tmp_path).await;
    Err(last_err.unwrap_or_else(|| anyhow!("Failed to download {}", url)))
}

pub async fn download_batch(
    app: &AppHandle,
    client: &Client,
    task_id: &str,
    instance_id: Option<String>,
    stage: &str,
    items: Vec<DownloadItem>,
    concurrency: usize,
) -> Result<()> {
    let concurrency = concurrency.clamp(4, 48);

    // Filter out already valid files concurrently in chunks
    let mut pending = Vec::new();
    let check_sem = Arc::new(Semaphore::new(32));
    let mut check_handles = Vec::with_capacity(items.len());

    for item in items {
        let sem = check_sem.clone();
        check_handles.push(tokio::spawn(async move {
            let _permit = sem.acquire_owned().await.ok();
            if file_needs_download(&item).await {
                Some(item)
            } else {
                None
            }
        }));
    }

    for h in check_handles {
        if let Ok(Some(item)) = h.await {
            pending.push(item);
        }
    }

    if pending.is_empty() {
        return Ok(());
    }

    let pause = Arc::new(AtomicBool::new(false));
    PAUSES
        .lock()
        .unwrap()
        .insert(task_id.to_owned(), pause.clone());
    let total_files = pending.len();
    let total_bytes: u64 = pending.iter().map(|i| i.size).sum();
    let completed = Arc::new(AtomicUsize::new(0));
    let downloaded_bytes = Arc::new(AtomicU64::new(0));
    let active_threads = Arc::new(AtomicUsize::new(0));
    let sem = Arc::new(Semaphore::new(concurrency));
    let start = Instant::now();

    // Background telemetry reporter throttled to 70ms
    let stop_flag = Arc::new(AtomicUsize::new(0));
    let reporter_stop = stop_flag.clone();
    let reporter_completed = completed.clone();
    let reporter_bytes = downloaded_bytes.clone();
    let reporter_active = active_threads.clone();
    let reporter_app = app.clone();
    let reporter_task = task_id.to_string();
    let reporter_instance = instance_id.clone();
    let reporter_stage = stage.to_string();

    let reporter = tokio::spawn(async move {
        let mut last_bytes = 0u64;
        let mut last_tick = Instant::now();
        let mut smooth_speed = 0u64;
        loop {
            tokio::time::sleep(Duration::from_millis(80)).await;
            let now = Instant::now();
            let cur_bytes = reporter_bytes.load(Ordering::Relaxed);
            let dt = now.duration_since(last_tick).as_secs_f64().max(0.01);
            let inst_speed = ((cur_bytes.saturating_sub(last_bytes)) as f64 / dt) as u64;
            smooth_speed = if smooth_speed == 0 {
                inst_speed
            } else {
                (smooth_speed * 3 + inst_speed) / 4
            };
            last_bytes = cur_bytes;
            last_tick = now;

            let ev = DownloadProgressEvent {
                task_id: reporter_task.clone(),
                instance_id: reporter_instance.clone(),
                stage: reporter_stage.clone(),
                completed_files: reporter_completed.load(Ordering::Relaxed),
                total_files,
                downloaded_bytes: cur_bytes,
                total_bytes: total_bytes.max(cur_bytes),
                speed_bytes_per_sec: smooth_speed,
                active_threads: reporter_active.load(Ordering::Relaxed),
                message: format!(
                    "{} / {}",
                    reporter_completed.load(Ordering::Relaxed),
                    total_files
                ),
                done: false,
            };
            let _ = reporter_app.emit("download-progress", ev);

            if reporter_stop.load(Ordering::Relaxed) == 1 {
                break;
            }
        }
    });

    let mut handles = Vec::with_capacity(pending.len());
    for item in pending {
        let sem = sem.clone();
        let client = client.clone();
        let completed = completed.clone();
        let downloaded_bytes = downloaded_bytes.clone();
        let active_threads = active_threads.clone();

        let flag = pause.clone();
        handles.push(tokio::spawn(BATCH_PAUSED.scope(flag, async move {
            let _permit = sem.acquire_owned().await?;
            active_threads.fetch_add(1, Ordering::Relaxed);
            let bytes_counter = downloaded_bytes.clone();
            let cb: Arc<dyn Fn(u64) + Send + Sync> = Arc::new(move |n| {
                bytes_counter.fetch_add(n, Ordering::Relaxed);
            });
            let result = download_single_file(
                &client,
                &item.url,
                &item.path,
                item.sha1.as_deref(),
                Some(cb),
            )
            .await;
            active_threads.fetch_sub(1, Ordering::Relaxed);
            if result.is_ok() {
                completed.fetch_add(1, Ordering::Relaxed);
            }
            result
        })));
    }

    let mut first_error = None;
    for h in handles {
        match h.await {
            Ok(Ok(_)) => {}
            Ok(Err(e)) => {
                if first_error.is_none() {
                    first_error = Some(e);
                }
            }
            Err(e) => {
                if first_error.is_none() {
                    first_error = Some(anyhow!("Download worker panicked: {}", e));
                }
            }
        }
    }

    PAUSES.lock().unwrap().remove(task_id);
    stop_flag.store(1, Ordering::Relaxed);
    let _ = reporter.await;

    let elapsed = start.elapsed().as_secs_f64().max(0.01);
    let final_bytes = downloaded_bytes.load(Ordering::Relaxed);
    let _ = app.emit(
        "download-progress",
        DownloadProgressEvent {
            task_id: task_id.to_string(),
            instance_id,
            stage: stage.to_string(),
            completed_files: completed.load(Ordering::Relaxed),
            total_files,
            downloaded_bytes: final_bytes,
            total_bytes: total_bytes.max(final_bytes),
            speed_bytes_per_sec: (final_bytes as f64 / elapsed) as u64,
            active_threads: 0,
            message: format!("{} / {}", completed.load(Ordering::Relaxed), total_files),
            done: first_error.is_none(),
        },
    );

    if let Some(err) = first_error {
        return Err(err);
    }

    Ok(())
}

#[tokio::test]
async fn pause_is_scoped_to_one_batch() {
    let flag = Arc::new(AtomicBool::new(false));
    PAUSES.lock().unwrap().insert("test".into(), flag.clone());
    assert!(pause_batch("test".into(), true));
    assert!(!pause_batch("missing".into(), true));
    BATCH_PAUSED
        .scope(flag, async {
            assert!(
                tokio::time::timeout(Duration::from_millis(20), wait_for_resume())
                    .await
                    .is_err()
            );
            assert!(pause_batch("test".into(), false));
            tokio::time::timeout(Duration::from_secs(1), wait_for_resume())
                .await
                .unwrap();
        })
        .await;
    PAUSES.lock().unwrap().remove("test");
}

#[cfg(test)]
mod resume_tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[test]
    fn parses_content_range_headers() {
        assert_eq!(parse_content_range("bytes 100-199/200"), Some((100, Some(200))));
        assert_eq!(parse_content_range("BYTES 0-0/1"), Some((0, Some(1))));
        assert_eq!(parse_content_range("bytes 50-99/*"), Some((50, None)));
        assert_eq!(parse_content_range("bytes 100-99/200"), None);
        assert_eq!(parse_content_range("bytes 100-200/200"), None);
        assert_eq!(parse_unsatisfied_range_total("bytes */256"), Some(256));
        assert_eq!(parse_unsatisfied_range_total("bytes 0-10/256"), None);
    }

    async fn read_request_headers(stream: &mut tokio::net::TcpStream) -> String {
        let mut buf = Vec::new();
        let mut tmp = [0u8; 1024];
        loop {
            let n = stream.read(&mut tmp).await.unwrap_or(0);
            if n == 0 {
                break;
            }
            buf.extend_from_slice(&tmp[..n]);
            if buf.windows(4).any(|w| w == b"\r\n\r\n") {
                break;
            }
        }
        String::from_utf8_lossy(&buf).into_owned()
    }

    #[tokio::test]
    async fn resumes_after_repeated_stream_drops_and_verifies_sha1() {
        let payload: Vec<u8> = (0..131_072usize).map(|i| (i * 31 % 251) as u8).collect();
        let expected_sha1 = hex::encode(Sha1::digest(&payload));
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let data = payload.clone();
        let server = tokio::spawn(async move {
            let mut requests = 0usize;
            while let Ok((mut sock, _)) = listener.accept().await {
                requests += 1;
                let req = read_request_headers(&mut sock).await;
                let lower = req.to_ascii_lowercase();
                assert!(lower.contains("accept-encoding: identity"));

                let start = req
                    .lines()
                    .find_map(|line| {
                        let (k, v) = line.split_once(':')?;
                        if k.eq_ignore_ascii_case("range") {
                            v.trim().strip_prefix("bytes=")?.strip_suffix('-')?.parse::<usize>().ok()
                        } else {
                            None
                        }
                    })
                    .unwrap_or(0);

                if start > 0 {
                    assert!(req.lines().any(|l| {
                        l.split_once(':').is_some_and(|(k, v)| {
                            k.eq_ignore_ascii_case("if-range") && v.trim() == "\"v1\""
                        })
                    }));
                }

                // Cut each response after 24 KiB to force >5 mid-stream EOFs.
                let chunk_end = (start + 24 * 1024).min(data.len());
                let header = if start == 0 {
                    format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nETag: \"v1\"\r\nConnection: close\r\n\r\n",
                        data.len()
                    )
                } else {
                    format!(
                        "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {}-{}/{}\r\nETag: \"v1\"\r\nConnection: close\r\n\r\n",
                        data.len() - start,
                        start,
                        data.len() - 1,
                        data.len()
                    )
                };
                let _ = sock.write_all(header.as_bytes()).await;
                let _ = sock.write_all(&data[start..chunk_end]).await;
                let _ = sock.flush().await;
                drop(sock);
                if chunk_end == data.len() {
                    break;
                }
            }
            requests
        });

        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("payload.bin");
        let client = build_http_client().unwrap();
        let mut peaks = Vec::new();
        let size = download_with_progress(
            &client,
            &format!("http://{addr}/payload.bin"),
            &dest,
            Some(&expected_sha1),
            |_, cur| peaks.push(cur),
        )
        .await
        .unwrap();

        let total_requests = server.await.unwrap();
        assert!(total_requests >= 6);
        assert_eq!(size, payload.len() as u64);
        assert_eq!(std::fs::read(&dest).unwrap(), payload);
        assert!(peaks.windows(2).all(|w| w[0] <= w[1]));
    }

    #[tokio::test]
    async fn restarts_when_server_ignores_range_with_200_ok() {
        let payload: Vec<u8> = (0..40_000usize).map(|i| (i * 17 % 253) as u8).collect();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        let data = payload.clone();
        let server = tokio::spawn(async move {
            for attempt in 0..2 {
                let (mut sock, _) = listener.accept().await.unwrap();
                let _ = read_request_headers(&mut sock).await;
                let header = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    data.len()
                );
                let _ = sock.write_all(header.as_bytes()).await;
                if attempt == 0 {
                    // Truncate first response; second response sends full 200 OK.
                    let _ = sock.write_all(&data[..10_000]).await;
                } else {
                    let _ = sock.write_all(&data).await;
                }
                let _ = sock.flush().await;
            }
        });

        let dir = tempfile::tempdir().unwrap();
        let dest = dir.path().join("full.bin");
        let client = build_http_client().unwrap();
        let size = download_with_progress(
            &client,
            &format!("http://{addr}/full.bin"),
            &dest,
            None,
            |_, _| {},
        )
        .await
        .unwrap();
        server.await.unwrap();
        assert_eq!(size, payload.len() as u64);
        assert_eq!(std::fs::read(&dest).unwrap(), payload);
    }
}
