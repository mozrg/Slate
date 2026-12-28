use crate::downloader::{download_batch, DownloadItem};
use crate::java::{discover_java_runtimes, required_java_major, select_best_java};
use crate::loaders::resolve_loader_profile;
use crate::models::{
    Account, AccountKind, AppConfig, DownloadProgressEvent, GameLogEvent, GameStatusEvent,
    Instance, LanPortEvent, ModLoader,
};
use crate::mojang::{
    collect_arguments, extract_native_jars, fetch_vanilla_profile, resolve_asset_downloads,
    resolve_library_downloads, VersionProfile,
};
use crate::skins;
use crate::storage::Storage;
use anyhow::{anyhow, Context, Result};
use chrono::Local;
use regex::Regex;
use reqwest::Client;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Arc;
use std::time::Instant;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::Mutex;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub struct RunningProcess {
    pub started_at: Instant,
    pub kill_tx: Option<tokio::sync::oneshot::Sender<()>>,
}

pub type RunningMap = Arc<Mutex<HashMap<String, RunningProcess>>>;

#[allow(clippy::too_many_arguments)]
pub async fn launch_instance(
    app: AppHandle,
    client: Client,
    storage: Arc<Storage>,
    running: RunningMap,
    config: AppConfig,
    mut instance: Instance,
    account: Account,
    server: Option<String>,
    mode: Option<String>,
) -> Result<u32> {
    {
        let map = running.lock().await;
        if map.contains_key(&instance.id) {
            return Err(anyhow!("Instance is already running"));
        }
    }

    let inst_id = instance.id.clone();
    emit_status(&app, &inst_id, "preparing", None, None, Some("Resolving version profile".into()));

    emit_stage(&app, &inst_id, 0);
    // 1. Fetch Vanilla version profile
    let vanilla_profile = fetch_vanilla_profile(&client, &storage, &instance.mc_version).await?;

    emit_stage(&app, &inst_id, 1);
    // 2. Select appropriate Java runtime
    let req_java = required_java_major(
        &instance.mc_version,
        vanilla_profile.java_version.as_ref().map(|j| j.major_version),
    );
    let mut runtimes = discover_java_runtimes(&storage);
    let preferred = instance
        .java_path
        .as_deref()
        .or(config.default_java_path.as_deref());
    // In auto mode, download the exact Java version instead of silently using a newer one.
    if preferred.map_or(true, |p| p.trim().is_empty()) && !runtimes.iter().any(|r| r.major_version == req_java) {
        emit_log(&app, &inst_id, "INFO", format!("Java {req_java} не найдена, скачиваю Eclipse Temurin {req_java}"));
        match crate::java::download_temurin_jre(&app, &client, &storage, req_java).await {
            Ok(_) => runtimes = discover_java_runtimes(&storage),
            Err(e) => emit_log(&app, &inst_id, "WARN", format!("Не удалось скачать Java {req_java}: {e}")),
        }
    }
    let chosen_java = select_best_java(&runtimes, req_java, preferred).ok_or_else(|| {
        anyhow!(
            "Java {} not found. Download Eclipse Temurin {} in Settings.",
            req_java,
            req_java
        )
    })?;
    let java_path = PathBuf::from(&chosen_java.path);
    let managed=storage.runtimes_dir().join(format!("temurin-{}",chosen_java.major_version));
    let marker=managed.join(".slate-managed");
    if java_path.starts_with(&managed) && marker.is_file() && !marker.is_symlink() {
        let _=std::fs::write(marker,"1");
    }

    emit_stage(&app, &inst_id, 2);
    // 3. Ensure vanilla client JAR is downloaded BEFORE running Forge/NeoForge patchers
    let vanilla_client_path = storage
        .versions_dir()
        .join(&instance.mc_version)
        .join(format!("{}.jar", instance.mc_version));

    if let Some(ref dls) = vanilla_profile.downloads {
        if let Some(ref client_art) = dls.client {
            download_batch(
                &app,
                &client,
                &format!("client-{}", inst_id),
                Some(inst_id.clone()),
                "Minecraft Client",
                vec![DownloadItem {
                    url: client_art.url.clone(),
                    path: vanilla_client_path.clone(),
                    sha1: client_art.sha1.clone(),
                    size: client_art.size,
                }],
                config.max_concurrent_downloads,
            )
            .await?;
        }
    }

    // 4. Resolve Mod Loader profile (if not Vanilla)
    let safe=mode.as_deref()==Some("safe");
    let loader_profile: Option<VersionProfile> = if !safe && instance.loader != ModLoader::Vanilla {
        let loader_ver = instance.loader_version.clone().ok_or_else(|| {
            anyhow!(
                "Loader version not configured for {:?}",
                instance.loader
            )
        })?;
        resolve_loader_profile(
            &app,
            &client,
            &storage,
            &inst_id,
            &instance.mc_version,
            &instance.loader,
            &loader_ver,
            &java_path,
        )
        .await?
    } else {
        None
    };

    emit_stage(&app, &inst_id, 3);
    // 5. Collect libraries (loader libraries override vanilla on same group:artifact)
    let mut all_downloads: Vec<DownloadItem> = Vec::new();

    let (vanilla_lib_dls, vanilla_cp, mut native_jars) =
        resolve_library_downloads(&storage, &vanilla_profile.libraries);
    all_downloads.extend(vanilla_lib_dls);

    let mut loader_cp: Vec<(String, PathBuf)> = Vec::new();
    if let Some(ref lp) = loader_profile {
        let (l_dls, l_cp, l_natives) = resolve_library_downloads(&storage, &lp.libraries);
        all_downloads.extend(l_dls);
        loader_cp = l_cp;
        native_jars.extend(l_natives);
    }

    // Download libraries & client in parallel
    download_batch(
        &app,
        &client,
        &format!("libs-{}", inst_id),
        Some(inst_id.clone()),
        "Libraries & Client",
        all_downloads,
        config.max_concurrent_downloads,
    )
    .await?;

    // 5. Resolve & download assets in parallel
    let asset_index_id = vanilla_profile
        .asset_index
        .as_ref()
        .map(|a| a.id.clone())
        .or_else(|| vanilla_profile.assets.clone())
        .unwrap_or_else(|| "legacy".to_string());

    if let Some(ref asset_index) = vanilla_profile.asset_index {
        let asset_dls = resolve_asset_downloads(&client, &storage, asset_index).await?;
        download_batch(
            &app,
            &client,
            &format!("assets-{}", inst_id),
            Some(inst_id.clone()),
            "Game Assets",
            asset_dls,
            config.max_concurrent_downloads,
        )
        .await?;
    }

    emit_stage(&app, &inst_id, 4);
    // 6. Extract native libraries (and prepare modern MC 26.x native workdirs)
    if mode.as_deref()==Some("repair") {
        emit_status(&app, &inst_id, "stopped", None, None, None);
        return Ok(0);
    }
    let inst_dir = if safe { storage.base_dir.join("diagnostics").join(&inst_id) }
        else { storage.instance_dir(&inst_id) };
    if !safe {
        if let Err(error) = crate::game_options::prepare(&storage, &instance) {
            let warning = match config.language.as_str() {
                "en" => "Could not apply shared settings. Starting Minecraft anyway",
                "uk" => "Не вдалося застосувати спільні налаштування. Продовжую запуск Minecraft",
                "de" => "Gemeinsame Einstellungen konnten nicht übernommen werden. Minecraft startet trotzdem",
                _ => "Не удалось применить общие настройки. Продолжаю запуск Minecraft",
            };
            emit_log(&app, &inst_id, "WARN", format!("{warning}. {error:#}"));
        }
    }
    let natives_dir = inst_dir.join("natives");
    let _ = std::fs::create_dir_all(natives_dir.join("java"));
    let _ = std::fs::create_dir_all(natives_dir.join("jna"));
    let _ = std::fs::create_dir_all(natives_dir.join("lwjgl"));
    let _ = std::fs::create_dir_all(natives_dir.join("netty"));
    let native_jars_clone = native_jars.clone();
    let natives_dir_clone = natives_dir.clone();
    tokio::task::spawn_blocking(move || -> Result<()> {
        extract_native_jars(&native_jars_clone, &natives_dir_clone)?;
        extract_native_jars(&native_jars_clone, &natives_dir_clone.join("java"))?;
        Ok(())
    })
    .await??;

    // 7. Build deduplicated classpath (loader entries first so newer versions win)
    let mut seen_keys: HashSet<String> = HashSet::new();
    let mut cp_paths: Vec<PathBuf> = Vec::new();
    let mut has_patched_mc_client = false;

    for (key, path) in loader_cp.into_iter().chain(vanilla_cp.into_iter()) {
        if seen_keys.insert(key.clone()) && path.exists() {
            if key == "net.minecraftforge:forge:client"
                || key == "net.neoforged:neoforge:client"
            {
                has_patched_mc_client = true;
            }
            cp_paths.push(path);
        }
    }
    if !has_patched_mc_client && vanilla_client_path.exists() {
        cp_paths.push(vanilla_client_path.clone());
    }

    let cp_sep = if cfg!(target_os = "windows") { ";" } else { ":" };
    let classpath_str = cp_paths
        .iter()
        .map(|p| p.to_string_lossy().to_string())
        .collect::<Vec<_>>()
        .join(cp_sep);

    // 8. Assemble JVM & Game arguments
    let main_class = loader_profile
        .as_ref()
        .and_then(|l| l.main_class.clone())
        .or_else(|| vanilla_profile.main_class.clone())
        .ok_or_else(|| anyhow!("Missing mainClass in version profile"))?;

    let version_name = loader_profile
        .as_ref()
        .map(|l| l.id.clone())
        .unwrap_or_else(|| vanilla_profile.id.clone());

    let custom_res = instance.window_width > 0 && instance.window_height > 0;
    let mut vars: HashMap<&str, String> = HashMap::new();
    vars.insert("${auth_player_name}", account.username.clone());
    vars.insert("${version_name}", version_name.clone());
    vars.insert("${game_directory}", inst_dir.to_string_lossy().to_string());
    vars.insert(
        "${assets_root}",
        storage.assets_dir().to_string_lossy().to_string(),
    );
    vars.insert("${assets_index_name}", asset_index_id);
    vars.insert("${auth_uuid}", account.uuid.replace('-', ""));
    vars.insert(
        "${auth_access_token}",
        account
            .access_token
            .clone()
            .unwrap_or_else(|| "0".to_string()),
    );
    vars.insert(
        "${user_type}",
        match account.kind {
            AccountKind::Microsoft => "msa".to_string(),
            AccountKind::Offline => "legacy".to_string(),
        },
    );
    vars.insert(
        "${version_type}",
        vanilla_profile
            .version_type
            .clone()
            .unwrap_or_else(|| "release".to_string()),
    );
    vars.insert(
        "${natives_directory}",
        natives_dir.to_string_lossy().to_string(),
    );
    vars.insert("${launcher_name}", "Slate".to_string());
    vars.insert("${launcher_version}", crate::updater::CURRENT_VERSION.to_string());
    vars.insert("${classpath}", classpath_str.clone());
    vars.insert("${classpath_separator}", cp_sep.to_string());
    vars.insert(
        "${library_directory}",
        storage.libraries_dir().to_string_lossy().to_string(),
    );
    vars.insert("${resolution_width}", instance.window_width.to_string());
    vars.insert("${resolution_height}", instance.window_height.to_string());
    vars.insert("${user_properties}", "{}".to_string());
    vars.insert("${clientid}", "slate".to_string());
    vars.insert("${auth_xuid}", "0".to_string());

    let mut jvm_args: Vec<String> = Vec::new();
    jvm_args.push(format!("-Xmx{}M", instance.memory_mb.max(512)));
    jvm_args.push(format!("-Xms{}M", (instance.memory_mb / 4).clamp(256, 1024)));

    // Custom user JVM args
    let raw_custom_jvm = if !instance.jvm_args.trim().is_empty() {
        instance.jvm_args.as_str()
    } else {
        config.default_jvm_args.as_str()
    };
    for part in raw_custom_jvm.split_whitespace() {
        jvm_args.push(part.to_string());
    }

    // Vanilla JVM args (or fallback for legacy < 1.13)
    if let Some(ref args) = vanilla_profile.arguments {
        for raw in collect_arguments(&args.jvm, custom_res) {
            jvm_args.push(substitute_vars(&raw, &vars));
        }
    } else {
        jvm_args.push(format!(
            "-Djava.library.path={}",
            natives_dir.to_string_lossy()
        ));
        jvm_args.push("-cp".to_string());
        jvm_args.push(classpath_str.clone());
    }

    // Loader JVM args
    if let Some(ref lp) = loader_profile {
        if let Some(ref args) = lp.arguments {
            for raw in collect_arguments(&args.jvm, custom_res) {
                jvm_args.push(substitute_vars(&raw, &vars));
            }
        }
    }

    // Forge/NeoForge expect the client JAR to be named after the loader version.
    // Ours is <mc_version>.jar, so add it to ignoreList to avoid a duplicate "minecraft" module.
    if let Some(name) = vanilla_client_path.file_name().and_then(|n| n.to_str()) {
        for arg in jvm_args.iter_mut().filter(|a| a.starts_with("-DignoreList=")) {
            arg.push(',');
            arg.push_str(name);
        }
    }

    // Optional local Yggdrasil skin server + authlib-injector for offline accounts with custom skin/cape
    let mut yggdrasil_stop: Option<tokio::sync::oneshot::Sender<()>> = None;
    if account.kind == AccountKind::Offline
        && (account.skin_path.is_some() || account.cape_path.is_some())
    {
        match skins::ensure_authlib_injector(&client, &storage).await {
            Ok(agent_jar) => {
                if let Ok((skin_port, stop_tx)) =
                    skins::start_local_yggdrasil_server(account.clone()).await
                {
                    jvm_args.push(format!(
                        "-javaagent:{}=http://127.0.0.1:{}",
                        agent_jar.to_string_lossy(),
                        skin_port
                    ));
                    jvm_args.push("-Dauthlibinjector.side=client".to_string());
                    yggdrasil_stop = Some(stop_tx);
                    emit_log(
                        &app,
                        &inst_id,
                        "INFO",
                        format!("Slate local skin server active on 127.0.0.1:{}", skin_port),
                    );
                }
            }
            Err(e) => {
                emit_log(
                    &app,
                    &inst_id,
                    "WARN",
                    format!("Custom offline skin server skipped: {}", e),
                );
            }
        }
    }

    // Ensure classpath is present if not supplied by profile arguments
    if !jvm_args.iter().any(|a| a == "-cp" || a == "-classpath") {
        jvm_args.push("-cp".to_string());
        jvm_args.push(classpath_str);
    }

    // Game args
    let mut game_args: Vec<String> = Vec::new();
    if let Some(ref args) = vanilla_profile.arguments {
        for raw in collect_arguments(&args.game, custom_res) {
            game_args.push(substitute_vars(&raw, &vars));
        }
    } else if let Some(ref legacy) = vanilla_profile.minecraft_arguments {
        for part in legacy.split_whitespace() {
            game_args.push(substitute_vars(part, &vars));
        }
    }

    if let Some(ref lp) = loader_profile {
        if let Some(ref args) = lp.arguments {
            for raw in collect_arguments(&args.game, custom_res) {
                game_args.push(substitute_vars(&raw, &vars));
            }
        }
    }

    crate::resume::arguments(&mut game_args, &inst_dir, &instance.mc_version, server, mode.as_deref() == Some("resume"))?;

    emit_stage(&app, &inst_id, 5);
    // 9. Spawn Minecraft process!
    let mut cmd = Command::new(&java_path);
    cmd.env_remove("CURSEFORGE_API_KEY").current_dir(&inst_dir)
        .args(&jvm_args)
        .arg(&main_class)
        .args(&game_args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);

    emit_log(
        &app,
        &inst_id,
        "INFO",
        format!(
            "Launching {} ({} · {}) with Java {} ({} MB RAM)",
            instance.name,
            instance.mc_version,
            instance.loader.as_str(),
            chosen_java.version,
            instance.memory_mb
        ),
    );

    let mut child = cmd
        .spawn()
        .with_context(|| format!("Failed to launch Java at {}", java_path.display()))?;
    let pid = child.id().unwrap_or(0);

    let stats=storage.instance_dir(&inst_id).join("launches.txt");
    let count=std::fs::read_to_string(&stats).ok().and_then(|v|v.parse::<u64>().ok()).unwrap_or_default();
    if !stats.is_symlink(){let _=std::fs::write(stats,count.saturating_add(1).to_string());}
    // Update last_played
    instance.last_played = Some(chrono::Utc::now().timestamp());
    let _ = storage.save_instance(&instance);

    let _ = app.emit(
        "download-progress",
        DownloadProgressEvent {
            task_id: format!("launch-{}", inst_id),
            instance_id: Some(inst_id.clone()),
            stage: "Launched".to_string(),
            completed_files: 1,
            total_files: 1,
            downloaded_bytes: 0,
            total_bytes: 0,
            speed_bytes_per_sec: 0,
            active_threads: 0,
            message: format!("PID {}", pid),
            done: true,
        },
    );

    emit_status(&app, &inst_id, "running", Some(pid), None, None);

    let (kill_tx, mut kill_rx) = tokio::sync::oneshot::channel::<()>();
    {
        let mut map = running.lock().await;
        map.insert(
            inst_id.clone(),
            RunningProcess {
                started_at: Instant::now(),
                kill_tx: Some(kill_tx),
            },
        );
    }

    let secrets: Vec<_> = [account.access_token, account.refresh_token]
        .into_iter().flatten().filter(|v| !v.is_empty()).collect();
    // Stream stdout + auto-detect Minecraft LAN port for built-in P2P multiplayer
    if let Some(stdout) = child.stdout.take() {
        let secrets = secrets.clone();
        let app_out = app.clone();
        let id_out = inst_id.clone();
        tokio::spawn(async move {
            let lan_re = Regex::new(
                r"(?i)(?:Local game hosted on port|Локальная игра запущена на порту|Started serving on|Listening on port)\s+(\d{2,5})"
            ).ok();
            let mut reader = BufReader::new(stdout).lines();
            while let Ok(Some(mut line)) = reader.next_line().await {
                for token in &secrets { line = line.replace(token, "[скрыто]"); }
                if let Some(ref re) = lan_re {
                    if let Some(caps) = re.captures(&line) {
                        if let Some(port) = caps.get(1).and_then(|m| m.as_str().parse::<u16>().ok()) {
                            let _ = app_out.emit(
                                "lan-port-detected",
                                LanPortEvent {
                                    instance_id: id_out.clone(),
                                    port,
                                },
                            );
                        }
                    }
                }
                let level = detect_log_level(&line);
                emit_log(&app_out, &id_out, level, line);
            }
        });
    }

    // Stream stderr
    if let Some(stderr) = child.stderr.take() {
        let app_err = app.clone();
        let id_err = inst_id.clone();
        tokio::spawn(async move {
            let mut reader = BufReader::new(stderr).lines();
            while let Ok(Some(mut line)) = reader.next_line().await {
                for token in &secrets { line = line.replace(token, "[скрыто]"); }
                let level = if line.contains("WARN") { "WARN" } else { "ERROR" };
                emit_log(&app_err, &id_err, level, line);
            }
        });
    }

    #[cfg(windows)]
    let discord=crate::presence::watch(storage.base_dir.join("discord.enabled"),instance.name.clone(),instance.mc_version.clone());
    // Monitor process lifecycle
    let running_clone = running.clone();
    let storage_clone = storage.clone();
    let app_watch = app.clone();
    let watch_id = inst_id.clone();

    tokio::spawn(async move {
        let exit_code = tokio::select! {
            status = child.wait() => {
                status.ok().and_then(|s| s.code()).unwrap_or(-1)
            }
            _ = &mut kill_rx => {
                let _ = child.kill().await;
                let _ = child.wait().await;
                0
            }
        };

        #[cfg(windows)]
        if let Some(task)=discord {task.abort();}
        if let Some(tx) = yggdrasil_stop {
            let _ = tx.send(());
        }

        let elapsed_secs = {
            let mut map = running_clone.lock().await;
            map.remove(&watch_id)
                .map(|p| p.started_at.elapsed().as_secs())
                .unwrap_or(0)
        };

        if let Ok(mut inst) = storage_clone.load_instance(&watch_id) {
            inst.play_time_secs = inst.play_time_secs.saturating_add(elapsed_secs);
            let _ = storage_clone.save_instance(&inst);
        }

        let status_str = if exit_code == 0 { "stopped" } else { "crashed" };
        emit_log(
            &app_watch,
            &watch_id,
            if exit_code == 0 { "INFO" } else { "ERROR" },
            format!("Game process exited with code {}", exit_code),
        );
        emit_status(
            &app_watch,
            &watch_id,
            status_str,
            None,
            Some(exit_code),
            None,
        );
    });

    Ok(pid)
}

pub async fn stop_instance(running: &RunningMap, instance_id: &str) -> Result<()> {
    let mut map = running.lock().await;
    if let Some(proc) = map.get_mut(instance_id) {
        if let Some(tx) = proc.kill_tx.take() {
            let _ = tx.send(());
        }
        Ok(())
    } else {
        Err(anyhow!("Instance is not running"))
    }
}

fn substitute_vars(input: &str, vars: &HashMap<&str, String>) -> String {
    let mut out = input.to_string();
    for (k, v) in vars {
        if out.contains(k) {
            out = out.replace(k, v);
        }
    }
    out
}

fn detect_log_level(line: &str) -> &'static str {
    if line.contains("/ERROR]") || line.contains("Exception") || line.contains("FATAL") {
        "ERROR"
    } else if line.contains("/WARN]") || line.contains("WARNING") {
        "WARN"
    } else if line.contains("/DEBUG]") {
        "DEBUG"
    } else {
        "INFO"
    }
}

fn emit_stage(app: &AppHandle, instance_id: &str, stage: u8) {
    let _ = app.emit("launch-stage", serde_json::json!({ "instanceId": instance_id, "stage": stage }));
}

fn emit_log(app: &AppHandle, instance_id: &str, level: &str, line: String) {
    let ts = Local::now().format("%H:%M:%S").to_string();
    let _ = app.emit(
        "game-log",
        GameLogEvent {
            instance_id: instance_id.to_string(),
            timestamp: ts,
            level: level.to_string(),
            line,
        },
    );
}

fn emit_status(
    app: &AppHandle,
    instance_id: &str,
    status: &str,
    pid: Option<u32>,
    exit_code: Option<i32>,
    message: Option<String>,
) {
    let _ = app.emit(
        "game-status",
        GameStatusEvent {
            instance_id: instance_id.to_string(),
            status: status.to_string(),
            pid,
            exit_code,
            message,
        },
    );
}
