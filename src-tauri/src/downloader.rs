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
use tokio::io::AsyncWriteExt;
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
        .timeout(Duration::from_secs(300))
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

/// Report both the chunk length and bytes written in this attempt.
/// A retry starts at zero, even when the previous stream was partially written.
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

    let mut last_err = None;
    for attempt in 0..3 {
        wait_for_resume().await;
        let res = client.get(url).send().await;
        match res {
            Ok(resp) if resp.status().is_success() => {
                let tmp_path =
                    dest.with_extension(format!("part.{}", uuid::Uuid::new_v4().simple()));
                let mut file = fs::File::create(&tmp_path).await?;
                let mut stream = resp.bytes_stream();
                let mut hasher = Sha1::new();
                let mut written = 0u64;

                let mut stream_err = None;
                while let Some(chunk_res) = stream.next().await {
                    match chunk_res {
                        Ok(chunk) => {
                            wait_for_resume().await;
                            if MOD_QUEUE.try_with(|v| *v).unwrap_or_default() {
                                MOD_BYTES.fetch_add(chunk.len() as u64, TransferOrder::Relaxed);
                            }
                            if expected_sha1.is_some() {
                                hasher.update(&chunk);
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

                if let Some(e) = stream_err {
                    let _ = fs::remove_file(&tmp_path).await;
                    last_err = Some(e);
                    tokio::time::sleep(Duration::from_millis(300 * (attempt + 1) as u64)).await;
                    continue;
                }

                file.flush().await?;
                drop(file);

                if let Some(expected) = expected_sha1 {
                    let actual = hex::encode(hasher.finalize());
                    if !actual.eq_ignore_ascii_case(expected) {
                        let _ = fs::remove_file(&tmp_path).await;
                        last_err = Some(anyhow!(
                            "SHA-1 mismatch for {}: expected {}, got {}",
                            url,
                            expected,
                            actual
                        ));
                        tokio::time::sleep(Duration::from_millis(300 * (attempt + 1) as u64)).await;
                        continue;
                    }
                }

                if dest.exists() {
                    let _ = fs::remove_file(dest).await;
                }
                fs::rename(&tmp_path, dest).await?;
                return Ok(written);
            }
            Ok(resp) => {
                last_err = Some(anyhow!("HTTP {} for {}", resp.status(), url));
            }
            Err(e) => {
                last_err = Some(anyhow!("Request failed for {}: {}", url, e));
            }
        }
        tokio::time::sleep(Duration::from_millis(350 * (attempt + 1) as u64)).await;
    }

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
