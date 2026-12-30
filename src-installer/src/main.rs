#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const VERSION: &str = env!("CARGO_PKG_VERSION");
const RELEASE_LATEST_URL: &str =
    "https://github.com/mozrg/Slate/releases/latest/download/Slate-Portable-x64.exe";

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct SetupContext {
    mode: String,
    version: String,
    default_dir: String,
    data_dir: String,
    existing_install: bool,
    has_local_payload: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct InstallRequest {
    install_dir: String,
    desktop_shortcut: bool,
    start_menu_shortcut: bool,
    launch_after: bool,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ProgressEvent {
    stage: String,
    percent: u8,
    downloaded_bytes: u64,
    total_bytes: u64,
    speed_bps: u64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct InstallResult {
    installed_exe: String,
    install_dir: String,
}

fn default_install_dir() -> PathBuf {
    if let Some(local) = dirs::data_local_dir() {
        return local.join("Slate");
    }
    PathBuf::from(r"C:\Slate")
}

fn default_data_dir() -> PathBuf {
    if let Some(roaming) = dirs::config_dir() {
        return roaming.join("SlateLauncher");
    }
    PathBuf::from(r"C:\SlateLauncher")
}

fn find_local_payload() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    let candidates = [
        dir.join("Slate-Portable-x64.exe"),
        dir.join("slate-launcher.exe"),
        dir.join("..")
            .join("..")
            .join("..")
            .join("src-tauri")
            .join("target")
            .join("release")
            .join("slate-launcher.exe"),
    ];
    for c in candidates {
        if c.is_file() {
            if let Ok(meta) = std::fs::metadata(&c) {
                if meta.len() > 1_000_000 {
                    return Some(c);
                }
            }
        }
    }
    None
}

fn is_uninstall_mode() -> bool {
    std::env::args().any(|a| a.eq_ignore_ascii_case("--uninstall") || a.eq_ignore_ascii_case("/uninstall"))
}

fn run_hidden(program: &str, args: &[&str]) -> std::io::Result<std::process::Output> {
    let mut cmd = Command::new(program);
    cmd.args(args);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd.output()
}

fn stop_running_slate() {
    let _ = run_hidden("taskkill.exe", &["/F", "/IM", "Slate.exe"]);
    let _ = run_hidden("taskkill.exe", &["/F", "/IM", "slate-launcher.exe"]);
}

fn ps_escape(s: &str) -> String {
    s.replace('\'', "''")
}

fn create_windows_shortcuts(
    exe_path: &Path,
    uninstall_path: &Path,
    desktop: bool,
    start_menu: bool,
) -> Result<(), String> {
    let exe_s = ps_escape(&exe_path.to_string_lossy());
    let work_s = ps_escape(
        &exe_path
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .to_string_lossy(),
    );
    let uninst_s = ps_escape(&uninstall_path.to_string_lossy());

    let mut script = String::from("$ws = New-Object -ComObject WScript.Shell\n");
    if desktop {
        script.push_str(&format!(
            "$desk = [Environment]::GetFolderPath('Desktop')\n\
             $lnk = $ws.CreateShortcut((Join-Path $desk 'Slate.lnk'))\n\
             $lnk.TargetPath = '{exe_s}'\n\
             $lnk.WorkingDirectory = '{work_s}'\n\
             $lnk.IconLocation = '{exe_s},0'\n\
             $lnk.Description = 'Slate Minecraft Launcher'\n\
             $lnk.Save()\n"
        ));
    }
    if start_menu {
        script.push_str(&format!(
            "$prog = Join-Path ([Environment]::GetFolderPath('Programs')) 'Slate'\n\
             New-Item -ItemType Directory -Force -Path $prog | Out-Null\n\
             $s1 = $ws.CreateShortcut((Join-Path $prog 'Slate.lnk'))\n\
             $s1.TargetPath = '{exe_s}'\n\
             $s1.WorkingDirectory = '{work_s}'\n\
             $s1.IconLocation = '{exe_s},0'\n\
             $s1.Description = 'Slate Minecraft Launcher'\n\
             $s1.Save()\n\
             $s2 = $ws.CreateShortcut((Join-Path $prog 'Удалить Slate.lnk'))\n\
             $s2.TargetPath = '{uninst_s}'\n\
             $s2.Arguments = '--uninstall'\n\
             $s2.WorkingDirectory = '{work_s}'\n\
             $s2.IconLocation = '{exe_s},0'\n\
             $s2.Save()\n"
        ));
    }

    if desktop || start_menu {
        let out = run_hidden(
            "powershell.exe",
            &[
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                &script,
            ],
        )
        .map_err(|e| format!("Shortcut script error: {e}"))?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
        }
    }
    Ok(())
}

fn remove_windows_shortcuts() {
    let script = "\
        $desk = [Environment]::GetFolderPath('Desktop')\n\
        Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $desk 'Slate.lnk')\n\
        $prog = Join-Path ([Environment]::GetFolderPath('Programs')) 'Slate'\n\
        Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $prog\n";
    let _ = run_hidden(
        "powershell.exe",
        &[
            "-NoProfile",
            "-NonInteractive",
            "-WindowStyle",
            "Hidden",
            "-Command",
            script,
        ],
    );
}

fn register_uninstall_entry(
    install_dir: &Path,
    exe_path: &Path,
    uninstall_path: &Path,
    size_bytes: u64,
) {
    let key = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Slate";
    let dir_s = install_dir.to_string_lossy().to_string();
    let icon_s = format!("{},0", exe_path.to_string_lossy());
    let uninst_cmd = format!("\"{}\" --uninstall", uninstall_path.to_string_lossy());
    let size_kb = ((size_bytes / 1024).max(1024)).to_string();

    let entries: &[(&str, &str, &str)] = &[
        ("DisplayName", "REG_SZ", "Slate"),
        ("DisplayVersion", "REG_SZ", VERSION),
        ("Publisher", "REG_SZ", "Slate"),
        ("InstallLocation", "REG_SZ", &dir_s),
        ("DisplayIcon", "REG_SZ", &icon_s),
        ("UninstallString", "REG_SZ", &uninst_cmd),
        ("URLInfoAbout", "REG_SZ", "https://github.com/mozrg/Slate"),
        ("NoModify", "REG_DWORD", "1"),
        ("NoRepair", "REG_DWORD", "1"),
        ("EstimatedSize", "REG_DWORD", &size_kb),
    ];

    for (name, kind, val) in entries {
        let _ = run_hidden(
            "reg.exe",
            &["add", key, "/v", name, "/t", kind, "/d", val, "/f"],
        );
    }
}

fn remove_uninstall_entry() {
    let key = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Slate";
    let _ = run_hidden("reg.exe", &["delete", key, "/f"]);
}

fn emit_progress(
    app: &AppHandle,
    stage: &str,
    percent: u8,
    downloaded_bytes: u64,
    total_bytes: u64,
    speed_bps: u64,
) {
    let _ = app.emit(
        "install-progress",
        ProgressEvent {
            stage: stage.to_string(),
            percent,
            downloaded_bytes,
            total_bytes,
            speed_bps,
        },
    );
}

#[tauri::command]
fn win_minimize(window: tauri::WebviewWindow) {
    let _ = window.minimize();
}

#[tauri::command]
fn win_close(window: tauri::WebviewWindow) {
    let _ = window.close();
}

#[tauri::command]
fn get_setup_context() -> SetupContext {
    let uninstall = is_uninstall_mode();
    let def_dir = if uninstall {
        std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.to_path_buf()))
            .unwrap_or_else(default_install_dir)
    } else {
        default_install_dir()
    };
    let existing = def_dir.join("Slate.exe").is_file();

    SetupContext {
        mode: if uninstall {
            "uninstall".to_string()
        } else {
            "install".to_string()
        },
        version: VERSION.to_string(),
        default_dir: def_dir.to_string_lossy().to_string(),
        data_dir: default_data_dir().to_string_lossy().to_string(),
        existing_install: existing,
        has_local_payload: find_local_payload().is_some(),
    }
}

#[tauri::command]
async fn pick_install_dir(current: String) -> Option<String> {
    let mut dialog = rfd::AsyncFileDialog::new().set_title("Slate");
    let p = PathBuf::from(&current);
    if p.exists() {
        dialog = dialog.set_directory(&p);
    } else if let Some(parent) = p.parent() {
        if parent.exists() {
            dialog = dialog.set_directory(parent);
        }
    }
    dialog
        .pick_folder()
        .await
        .map(|h| h.path().to_string_lossy().to_string())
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

async fn download_resumable(
    client: &reqwest::Client,
    url: &str,
    dest: &Path,
    mut on_progress: impl FnMut(u64, u64, u64),
) -> Result<u64, String> {
    const MAX_ATTEMPTS: usize = 16;
    const MAX_STALLS: usize = 4;

    let mut downloaded: u64 = 0;
    let mut expected_total: Option<u64> = None;
    let mut validator: Option<String> = None;
    let mut stalls = 0usize;
    let mut last_err: Option<String> = None;
    let started = Instant::now();
    let mut last_emit = Instant::now();

    for _attempt in 0..MAX_ATTEMPTS {
        let before = downloaded;
        let mut req = client
            .get(url)
            .header(reqwest::header::ACCEPT_ENCODING, "identity");
        if downloaded > 0 {
            req = req.header(reqwest::header::RANGE, format!("bytes={downloaded}-"));
            if let Some(ref v) = validator {
                req = req.header(reqwest::header::IF_RANGE, v);
            }
        }

        let res = req.send().await;
        let mut complete = false;
        let mut reset_file = false;

        match res {
            Ok(resp) if resp.status() == reqwest::StatusCode::PARTIAL_CONTENT && downloaded > 0 => {
                let cr = resp
                    .headers()
                    .get(reqwest::header::CONTENT_RANGE)
                    .and_then(|v| v.to_str().ok())
                    .and_then(parse_content_range);
                match cr {
                    Some((start, total))
                        if start == downloaded
                            && expected_total.is_none_or(|exp| total.is_none_or(|t| t == exp)) =>
                    {
                        if let Some(t) = total {
                            expected_total = Some(t);
                        }
                        if validator.is_none() {
                            validator = strong_if_range(&resp);
                        }
                        let chunk_expected = resp.content_length();
                        let mut writer = tokio::fs::OpenOptions::new()
                            .write(true)
                            .open(dest)
                            .await
                            .map_err(|e| format!("Не удалось открыть временный файл: {e}"))?;
                        writer
                            .set_len(downloaded)
                            .await
                            .map_err(|e| format!("Ошибка записи на диск: {e}"))?;
                        writer
                            .seek(std::io::SeekFrom::Start(downloaded))
                            .await
                            .map_err(|e| format!("Ошибка записи на диск: {e}"))?;

                        let mut stream = resp.bytes_stream();
                        let mut stream_err = None;
                        while let Some(chunk_res) = stream.next().await {
                            match chunk_res {
                                Ok(chunk) => {
                                    if let Err(e) = writer.write_all(&chunk).await {
                                        stream_err = Some(format!("Ошибка записи на диск: {e}"));
                                        break;
                                    }
                                    downloaded += chunk.len() as u64;
                                    if last_emit.elapsed() >= Duration::from_millis(90) {
                                        last_emit = Instant::now();
                                        let elapsed = started.elapsed().as_secs_f64().max(0.05);
                                        let speed = (downloaded as f64 / elapsed) as u64;
                                        on_progress(downloaded, expected_total.unwrap_or(0), speed);
                                    }
                                }
                                Err(e) => {
                                    stream_err = Some(format!("Ошибка потока загрузки: {e}"));
                                    break;
                                }
                            }
                        }
                        let _ = writer.flush().await;
                        drop(writer);

                        let chunk_written = downloaded - before;
                        if let Some(e) = stream_err {
                            last_err = Some(e);
                        } else if chunk_expected.is_some_and(|exp| chunk_written < exp) {
                            last_err = Some("Поток загрузки оборвался раньше времени".to_string());
                        } else if let Some(total) = expected_total {
                            if downloaded < total {
                                last_err = Some("Загрузка прервалась до конца файла".to_string());
                            } else if downloaded > total {
                                last_err = Some("Некорректный размер загруженного файла".to_string());
                                reset_file = true;
                            } else {
                                complete = true;
                            }
                        } else {
                            complete = true;
                        }
                    }
                    _ => {
                        last_err = Some("Сервер вернул некорректный диапазон байтов".to_string());
                        reset_file = true;
                    }
                }
            }
            Ok(resp) if resp.status() == reqwest::StatusCode::RANGE_NOT_SATISFIABLE && downloaded > 0 => {
                let total = resp
                    .headers()
                    .get(reqwest::header::CONTENT_RANGE)
                    .and_then(|v| v.to_str().ok())
                    .and_then(parse_unsatisfied_range_total);
                if total == Some(downloaded) {
                    expected_total = total;
                    complete = true;
                } else {
                    last_err = Some("Сервер загрузки вернул HTTP 416".to_string());
                    reset_file = true;
                }
            }
            Ok(resp) if resp.status().is_success() && resp.status() != reqwest::StatusCode::PARTIAL_CONTENT => {
                expected_total = resp.content_length();
                validator = strong_if_range(&resp);
                downloaded = 0;
                let mut writer = tokio::fs::File::create(dest)
                    .await
                    .map_err(|e| format!("Не удалось создать файл: {e}"))?;
                let mut stream = resp.bytes_stream();
                let mut stream_err = None;
                while let Some(chunk_res) = stream.next().await {
                    match chunk_res {
                        Ok(chunk) => {
                            if let Err(e) = writer.write_all(&chunk).await {
                                stream_err = Some(format!("Ошибка записи на диск: {e}"));
                                break;
                            }
                            downloaded += chunk.len() as u64;
                            if last_emit.elapsed() >= Duration::from_millis(90) {
                                last_emit = Instant::now();
                                let elapsed = started.elapsed().as_secs_f64().max(0.05);
                                let speed = (downloaded as f64 / elapsed) as u64;
                                on_progress(downloaded, expected_total.unwrap_or(0), speed);
                            }
                        }
                        Err(e) => {
                            stream_err = Some(format!("Ошибка потока загрузки: {e}"));
                            break;
                        }
                    }
                }
                let _ = writer.flush().await;
                drop(writer);

                if let Some(e) = stream_err {
                    last_err = Some(e);
                } else if let Some(total) = expected_total {
                    if downloaded < total {
                        last_err = Some("Загрузка прервалась до конца файла".to_string());
                    } else if downloaded > total {
                        last_err = Some("Некорректный размер загруженного файла".to_string());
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
                last_err = Some(format!("Сервер загрузки вернул HTTP {}", status.as_u16()));
                let non_retryable = status.is_client_error()
                    && status != reqwest::StatusCode::REQUEST_TIMEOUT
                    && status != reqwest::StatusCode::TOO_MANY_REQUESTS;
                if non_retryable && downloaded > 0 {
                    reset_file = true;
                } else if non_retryable {
                    break;
                }
            }
            Err(e) => {
                last_err = Some(format!("Ошибка сети при загрузке Slate: {e}"));
            }
        }

        if complete {
            let elapsed = started.elapsed().as_secs_f64().max(0.05);
            let speed = (downloaded as f64 / elapsed) as u64;
            on_progress(downloaded, expected_total.unwrap_or(downloaded), speed);
            return Ok(downloaded);
        }

        if reset_file {
            let _ = tokio::fs::remove_file(dest).await;
            downloaded = 0;
            expected_total = None;
            validator = None;
            stalls += 1;
        } else if downloaded > before {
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

    let _ = tokio::fs::remove_file(dest).await;
    Err(last_err.unwrap_or_else(|| "Не удалось загрузить Slate".to_string()))
}

#[tauri::command]
async fn start_install(app: AppHandle, req: InstallRequest) -> Result<InstallResult, String> {
    let install_dir = PathBuf::from(req.install_dir.trim());
    if install_dir.as_os_str().is_empty() {
        return Err("Укажите папку установки".to_string());
    }

    emit_progress(&app, "prepare", 4, 0, 0, 0);
    stop_running_slate();
    tokio::time::sleep(Duration::from_millis(250)).await;

    std::fs::create_dir_all(&install_dir)
        .map_err(|e| format!("Не удалось создать папку установки: {e}"))?;

    let target_exe = install_dir.join("Slate.exe");
    let temp_exe = install_dir.join("Slate.exe.part");

    let final_size: u64;

    if let Some(local_src) = find_local_payload() {
        // Fast local copy with progress
        let total = std::fs::metadata(&local_src).map(|m| m.len()).unwrap_or(0);
        emit_progress(&app, "copy", 12, 0, total, 0);

        let mut reader = tokio::fs::File::open(&local_src)
            .await
            .map_err(|e| format!("Не удалось открыть локальный файл: {e}"))?;
        let mut writer = tokio::fs::File::create(&temp_exe)
            .await
            .map_err(|e| format!("Не удалось создать файл: {e}"))?;

        let mut buf = vec![0u8; 256 * 1024];
        let mut copied: u64 = 0;
        let started = Instant::now();
        loop {
            let n = tokio::io::AsyncReadExt::read(&mut reader, &mut buf)
                .await
                .map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            writer
                .write_all(&buf[..n])
                .await
                .map_err(|e| e.to_string())?;
            copied += n as u64;
            let elapsed = started.elapsed().as_secs_f64().max(0.05);
            let speed = (copied as f64 / elapsed) as u64;
            let pct = if total > 0 {
                12 + ((copied * 72) / total).min(72) as u8
            } else {
                55
            };
            emit_progress(&app, "copy", pct, copied, total, speed);
        }
        writer.flush().await.map_err(|e| e.to_string())?;
        drop(writer);
        final_size = copied;
    } else {
        // Stream latest Slate binary directly from GitHub Releases with HTTP Range resume
        emit_progress(&app, "download", 8, 0, 0, 0);
        let client = reqwest::Client::builder()
            .user_agent(format!("SlateSetup/{VERSION}"))
            .connect_timeout(Duration::from_secs(15))
            .read_timeout(Duration::from_secs(30))
            .tcp_keepalive(Duration::from_secs(15))
            .build()
            .map_err(|e| e.to_string())?;

        let tag_url = format!(
            "https://github.com/mozrg/Slate/releases/download/v{VERSION}/Slate-Portable-x64.exe"
        );
        let report = |downloaded: u64, total: u64, speed: u64| {
            let pct = if total > 0 {
                10 + ((downloaded * 74) / total).min(74) as u8
            } else {
                45
            };
            emit_progress(&app, "download", pct, downloaded, total, speed);
        };
        let downloaded = match download_resumable(&client, &tag_url, &temp_exe, report).await {
            Ok(size) => size,
            Err(_) => download_resumable(&client, RELEASE_LATEST_URL, &temp_exe, report).await?,
        };

        let mut magic = [0u8; 2];
        let valid_magic = match tokio::fs::File::open(&temp_exe).await {
            Ok(mut f) => f.read_exact(&mut magic).await.is_ok() && &magic == b"MZ",
            Err(_) => false,
        };
        if downloaded < 1_000_000 || !valid_magic {
            let _ = std::fs::remove_file(&temp_exe);
            return Err("Загруженный файл повреждён или не является приложением Windows".to_string());
        }
        final_size = downloaded;
    }

    // Replace target executable atomically
    if target_exe.exists() {
        let _ = std::fs::remove_file(&target_exe);
    }
    std::fs::rename(&temp_exe, &target_exe)
        .map_err(|e| format!("Не удалось сохранить Slate.exe: {e}"))?;

    // Copy self as Uninstall.exe inside install_dir
    emit_progress(&app, "shortcuts", 88, final_size, final_size, 0);
    let uninstall_exe = install_dir.join("Uninstall.exe");
    if let Ok(cur_exe) = std::env::current_exe() {
        let same = cur_exe
            .canonicalize()
            .ok()
            .zip(uninstall_exe.canonicalize().ok())
            .map(|(a, b)| a == b)
            .unwrap_or(false);
        if !same {
            let _ = std::fs::copy(&cur_exe, &uninstall_exe);
        }
    }

    // Shortcuts & Windows Apps registry
    create_windows_shortcuts(
        &target_exe,
        &uninstall_exe,
        req.desktop_shortcut,
        req.start_menu_shortcut,
    )?;
    emit_progress(&app, "register", 95, final_size, final_size, 0);
    register_uninstall_entry(&install_dir, &target_exe, &uninstall_exe, final_size);

    emit_progress(&app, "done", 100, final_size, final_size, 0);

    if req.launch_after {
        let _ = Command::new(&target_exe)
            .current_dir(&install_dir)
            .spawn();
    }

    Ok(InstallResult {
        installed_exe: target_exe.to_string_lossy().to_string(),
        install_dir: install_dir.to_string_lossy().to_string(),
    })
}

#[tauri::command]
fn launch_installed(app: AppHandle, install_dir: String) -> Result<(), String> {
    let dir = PathBuf::from(&install_dir);
    let exe = dir.join("Slate.exe");
    Command::new(&exe)
        .current_dir(&dir)
        .spawn()
        .map_err(|e| format!("Не удалось запустить Slate: {e}"))?;
    app.exit(0);
    Ok(())
}

#[tauri::command]
async fn start_uninstall(
    app: AppHandle,
    install_dir: String,
    remove_user_data: bool,
) -> Result<(), String> {
    emit_progress(&app, "prepare", 15, 0, 0, 0);
    stop_running_slate();
    tokio::time::sleep(Duration::from_millis(250)).await;

    emit_progress(&app, "shortcuts", 45, 0, 0, 0);
    remove_windows_shortcuts();
    remove_uninstall_entry();

    emit_progress(&app, "remove", 75, 0, 0, 0);
    let dir = PathBuf::from(&install_dir);
    let _ = std::fs::remove_file(dir.join("Slate.exe"));

    if remove_user_data {
        let data = default_data_dir();
        if data.exists() {
            let _ = std::fs::remove_dir_all(&data);
        }
    }

    // Schedule clean removal of Uninstall.exe and install_dir right after exit
    let dir_str = dir.to_string_lossy().to_string();
    let cleanup_cmd = format!("ping 127.0.0.1 -n 3 > NUL & rmdir /S /Q \"{}\"", dir_str);
    let mut cmd = Command::new("cmd.exe");
    cmd.args(["/C", &cleanup_cmd]);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let _ = cmd.spawn();

    emit_progress(&app, "done", 100, 0, 0, 0);
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            win_minimize,
            win_close,
            get_setup_context,
            pick_install_dir,
            start_install,
            launch_installed,
            start_uninstall,
        ])
        .run(tauri::generate_context!())
        .expect("Failed to launch Slate Setup");
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::TcpListener;

    #[tokio::test]
    async fn installer_resumes_interrupted_download() {
        let mut payload = vec![0u8; 96 * 1024];
        payload[0] = b'M';
        payload[1] = b'Z';
        for (i, b) in payload.iter_mut().enumerate().skip(2) {
            *b = (i * 29 % 251) as u8;
        }

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let data = payload.clone();
        let server = tokio::spawn(async move {
            let mut requests = 0usize;
            while let Ok((mut sock, _)) = listener.accept().await {
                requests += 1;
                let mut buf = Vec::new();
                let mut tmp = [0u8; 1024];
                loop {
                    let n = sock.read(&mut tmp).await.unwrap_or(0);
                    if n == 0 {
                        break;
                    }
                    buf.extend_from_slice(&tmp[..n]);
                    if buf.windows(4).any(|w| w == b"\r\n\r\n") {
                        break;
                    }
                }
                let req = String::from_utf8_lossy(&buf);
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
                let chunk_end = (start + 20 * 1024).min(data.len());
                let header = if start == 0 {
                    format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nETag: \"setup\"\r\nConnection: close\r\n\r\n",
                        data.len()
                    )
                } else {
                    format!(
                        "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {}-{}/{}\r\nETag: \"setup\"\r\nConnection: close\r\n\r\n",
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

        let dest = std::env::temp_dir().join(format!("slate-setup-test-{}.part", std::process::id()));
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(10))
            .read_timeout(Duration::from_secs(10))
            .build()
            .unwrap();
        let size = download_resumable(&client, &format!("http://{addr}/Slate.exe"), &dest, |_, _, _| {})
            .await
            .unwrap();
        let count = server.await.unwrap();
        assert!(count >= 5);
        assert_eq!(size, payload.len() as u64);
        assert_eq!(std::fs::read(&dest).unwrap(), payload);
        let _ = std::fs::remove_file(&dest);
    }
}
