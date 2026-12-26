use crate::auth;
use crate::import;
use crate::java;
use crate::launcher::{self, RunningMap};
use crate::loaders;
use crate::models::*;
use crate::mods;
use crate::mojang;
use crate::storage::Storage;
use crate::updater;
use reqwest::Client;
use std::path::PathBuf;
use std::sync::Arc;
use sysinfo::System;
use tauri::{AppHandle, State};

pub struct AppState {
    pub storage: Arc<Storage>,
    pub client: Client,
    pub running: RunningMap,
}

fn map_err(e: anyhow::Error) -> String {
    format!("{:#}", e)
}

#[tauri::command]
pub fn get_system_info(state: State<'_, AppState>) -> SystemInfo {
    let mut sys = System::new();
    sys.refresh_memory();
    let total_mb = sys.total_memory() / (1024 * 1024);
    let avail_mb = sys.available_memory() / (1024 * 1024);
    let dot_mc = dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".minecraft");
    SystemInfo {
        total_memory_mb: total_mb,
        available_memory_mb: avail_mb,
        cpu_count: std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(4),
        os: std::env::consts::OS.to_string(),
        data_dir: state.storage.base_dir.to_string_lossy().to_string(),
        dot_minecraft_exists: dot_mc.exists(),
        dot_minecraft_path: dot_mc.to_string_lossy().to_string(),
    }
}

#[tauri::command]
pub fn get_config(state: State<'_, AppState>) -> AppConfig {
    state.storage.load_config()
}

#[tauri::command]
pub fn save_config(state: State<'_, AppState>, config: AppConfig) -> Result<AppConfig, String> {
    state.storage.save_config(&config).map_err(map_err)?;
    Ok(state.storage.load_config())
}

// ── Accounts ─────────────────────────────────────────────────────────────────

#[tauri::command]
pub fn list_accounts(state: State<'_, AppState>) -> Vec<PublicAccount> {
    state
        .storage
        .load_accounts()
        .iter()
        .map(PublicAccount::from)
        .collect()
}

#[tauri::command]
pub fn add_offline_account(
    state: State<'_, AppState>,
    username: String,
) -> Result<PublicAccount, String> {
    let account = auth::create_offline_account(&username).map_err(map_err)?;
    let mut accounts = state.storage.load_accounts();
    // Avoid exact duplicate offline username
    if let Some(existing) = accounts
        .iter()
        .find(|a| a.kind == AccountKind::Offline && a.username.eq_ignore_ascii_case(&account.username))
    {
        return Ok(PublicAccount::from(existing));
    }
    let pub_acc = PublicAccount::from(&account);
    accounts.push(account.clone());
    state.storage.save_accounts(&accounts).map_err(map_err)?;

    let mut cfg = state.storage.load_config();
    cfg.active_account_id = Some(account.id);
    let _ = state.storage.save_config(&cfg);

    Ok(pub_acc)
}

#[tauri::command]
pub fn remove_account(state: State<'_, AppState>, account_id: String) -> Result<(), String> {
    let mut accounts = state.storage.load_accounts();
    accounts.retain(|a| a.id != account_id);
    state.storage.save_accounts(&accounts).map_err(map_err)?;

    let mut cfg = state.storage.load_config();
    if cfg.active_account_id.as_deref() == Some(&account_id) {
        cfg.active_account_id = accounts.first().map(|a| a.id.clone());
        let _ = state.storage.save_config(&cfg);
    }
    Ok(())
}

#[tauri::command]
pub fn set_active_account(state: State<'_, AppState>, account_id: String) -> Result<(), String> {
    let mut cfg = state.storage.load_config();
    cfg.active_account_id = Some(account_id);
    state.storage.save_config(&cfg).map_err(map_err)
}

#[tauri::command]
pub async fn login_microsoft_webview(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<PublicAccount, String> {
    let account = auth::login_microsoft_webview(&app, &state.client)
        .await
        .map_err(map_err)?;

    let mut accounts = state.storage.load_accounts();
    accounts.retain(|a| !(a.kind == AccountKind::Microsoft && a.uuid == account.uuid));
    let pub_acc = PublicAccount::from(&account);
    let id = account.id.clone();
    accounts.push(account);
    state.storage.save_accounts(&accounts).map_err(map_err)?;

    let mut cfg = state.storage.load_config();
    cfg.active_account_id = Some(id);
    let _ = state.storage.save_config(&cfg);

    Ok(pub_acc)
}

#[tauri::command]
pub async fn start_microsoft_login(
    state: State<'_, AppState>,
) -> Result<DeviceCodePrompt, String> {
    let cfg = state.storage.load_config();
    auth::start_microsoft_device_auth(&state.client, &cfg.microsoft_client_id)
        .await
        .map_err(map_err)
}

#[tauri::command]
pub async fn poll_microsoft_login(
    state: State<'_, AppState>,
    device_code: String,
) -> Result<Option<PublicAccount>, String> {
    let cfg = state.storage.load_config();
    let res = auth::poll_microsoft_device_auth(&state.client, &cfg.microsoft_client_id, &device_code)
        .await
        .map_err(map_err)?;

    if let Some(account) = res {
        let mut accounts = state.storage.load_accounts();
        accounts.retain(|a| !(a.kind == AccountKind::Microsoft && a.uuid == account.uuid));
        let pub_acc = PublicAccount::from(&account);
        let id = account.id.clone();
        accounts.push(account);
        state.storage.save_accounts(&accounts).map_err(map_err)?;

        let mut cfg = state.storage.load_config();
        cfg.active_account_id = Some(id);
        let _ = state.storage.save_config(&cfg);

        return Ok(Some(pub_acc));
    }

    Ok(None)
}

// ── Instances ────────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn list_instances(state: State<'_, AppState>) -> Result<Vec<Instance>, String> {
    let mut list = state.storage.load_instances();
    let running = state.running.lock().await;
    for inst in &mut list {
        inst.is_running = running.contains_key(&inst.id);
    }
    Ok(list)
}

#[tauri::command]
pub fn create_instance(
    state: State<'_, AppState>,
    req: CreateInstanceRequest,
) -> Result<Instance, String> {
    let clean_name = req.name.trim();
    if clean_name.is_empty() {
        return Err("Instance name cannot be empty".into());
    }
    let cfg = state.storage.load_config();
    let instance = Instance {
        id: uuid::Uuid::new_v4().to_string(),
        name: clean_name.to_string(),
        mc_version: req.mc_version,
        loader: req.loader,
        loader_version: req.loader_version,
        memory_mb: req.memory_mb.unwrap_or(cfg.default_memory_mb),
        java_path: None,
        jvm_args: cfg.default_jvm_args.clone(),
        window_width: 1280,
        window_height: 720,
        created_at: chrono::Utc::now().timestamp(),
        last_played: None,
        play_time_secs: 0,
        mod_count: 0,
        is_running: false,
    };
    state.storage.save_instance(&instance).map_err(map_err)?;

    let mut cfg = state.storage.load_config();
    cfg.active_instance_id = Some(instance.id.clone());
    let _ = state.storage.save_config(&cfg);

    Ok(instance)
}

#[tauri::command]
pub fn update_instance(
    state: State<'_, AppState>,
    req: UpdateInstanceRequest,
) -> Result<Instance, String> {
    let mut inst = state.storage.load_instance(&req.id).map_err(map_err)?;
    inst.name = req.name.trim().to_string();
    inst.memory_mb = req.memory_mb.max(512);
    inst.java_path = req.java_path.filter(|s| !s.trim().is_empty());
    inst.jvm_args = req.jvm_args;
    inst.window_width = req.window_width;
    inst.window_height = req.window_height;
    state.storage.save_instance(&inst).map_err(map_err)?;
    Ok(inst)
}

#[tauri::command]
pub async fn delete_instance(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<(), String> {
    {
        let running = state.running.lock().await;
        if running.contains_key(&instance_id) {
            return Err("Stop the running instance before deleting it".into());
        }
    }
    state
        .storage
        .delete_instance(&instance_id)
        .map_err(map_err)?;
    let mut cfg = state.storage.load_config();
    if cfg.active_instance_id.as_deref() == Some(&instance_id) {
        cfg.active_instance_id = state
            .storage
            .load_instances()
            .first()
            .map(|i| i.id.clone());
        let _ = state.storage.save_config(&cfg);
    }
    Ok(())
}

#[tauri::command]
pub fn duplicate_instance(
    state: State<'_, AppState>,
    instance_id: String,
    new_name: String,
) -> Result<Instance, String> {
    let mut orig = state.storage.load_instance(&instance_id).map_err(map_err)?;
    let src_dir = state.storage.instance_dir(&instance_id);
    orig.id = uuid::Uuid::new_v4().to_string();
    orig.name = new_name.trim().to_string();
    orig.created_at = chrono::Utc::now().timestamp();
    orig.last_played = None;
    orig.play_time_secs = 0;
    state.storage.save_instance(&orig).map_err(map_err)?;

    let dst_dir = state.storage.instance_dir(&orig.id);
    for sub in ["mods", "config", "resourcepacks", "shaderpacks"] {
        let s = src_dir.join(sub);
        let d = dst_dir.join(sub);
        if s.exists() {
            let _ = copy_dir_recursive(&s, &d);
        }
    }
    let meta = state.storage.load_mods_meta(&instance_id);
    let _ = state.storage.save_mods_meta(&orig.id, &meta);

    state.storage.load_instance(&orig.id).map_err(map_err)
}

fn copy_dir_recursive(src: &std::path::Path, dst: &std::path::Path) -> std::io::Result<()> {
    std::fs::create_dir_all(dst)?;
    for entry in std::fs::read_dir(src)?.flatten() {
        let path = entry.path();
        let target = dst.join(entry.file_name());
        if path.is_dir() {
            copy_dir_recursive(&path, &target)?;
        } else {
            std::fs::copy(&path, &target)?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn open_folder(state: State<'_, AppState>, target: String) -> Result<(), String> {
    let path = match target.as_str() {
        "data" => state.storage.base_dir.clone(),
        "dot_minecraft" => dirs::data_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join(".minecraft"),
        other => {
            if let Some(id) = other.strip_prefix("instance:") {
                state.storage.instance_dir(id)
            } else if let Some(id) = other.strip_prefix("mods:") {
                state.storage.instance_dir(id).join("mods")
            } else {
                PathBuf::from(other)
            }
        }
    };
    if !path.exists() {
        let _ = std::fs::create_dir_all(&path);
    }
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

// ── Versions, Loaders, Java ──────────────────────────────────────────────────

#[tauri::command]
pub async fn list_minecraft_versions(
    state: State<'_, AppState>,
    include_snapshots: bool,
) -> Result<Vec<MinecraftVersionSummary>, String> {
    mojang::fetch_version_manifest(&state.client, &state.storage, include_snapshots)
        .await
        .map_err(map_err)
}

#[tauri::command]
pub async fn list_loader_versions(
    state: State<'_, AppState>,
    loader: ModLoader,
    mc_version: String,
) -> Result<Vec<LoaderVersionOption>, String> {
    loaders::fetch_loader_versions(&state.client, &loader, &mc_version)
        .await
        .map_err(map_err)
}

#[tauri::command]
pub fn detect_java_runtimes(state: State<'_, AppState>) -> Vec<JavaRuntime> {
    java::discover_java_runtimes(&state.storage)
}

#[tauri::command]
pub async fn download_java_runtime(
    app: AppHandle,
    state: State<'_, AppState>,
    major: u32,
) -> Result<JavaRuntime, String> {
    java::download_temurin_jre(&app, &state.client, &state.storage, major)
        .await
        .map_err(map_err)
}

// ── Launch & Stop ────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn launch_instance(
    app: AppHandle,
    state: State<'_, AppState>,
    instance_id: String,
    account_id: Option<String>,
) -> Result<u32, String> {
    let cfg = state.storage.load_config();
    let instance = state.storage.load_instance(&instance_id).map_err(map_err)?;

    let accounts = state.storage.load_accounts();
    let chosen_acc_id = account_id.or_else(|| cfg.active_account_id.clone());
    let mut account = chosen_acc_id
        .as_deref()
        .and_then(|id| accounts.iter().find(|a| a.id == id))
        .or_else(|| accounts.first())
        .cloned()
        .ok_or_else(|| "Create an offline or Microsoft account first".to_string())?;

    if account.kind == AccountKind::Microsoft {
        account = auth::refresh_microsoft_account(&state.client, &cfg.microsoft_client_id, &account)
            .await
            .map_err(map_err)?;
        let mut updated = accounts;
        if let Some(slot) = updated.iter_mut().find(|a| a.id == account.id) {
            *slot = account.clone();
        }
        let _ = state.storage.save_accounts(&updated);
    }

    launcher::launch_instance(
        app,
        state.client.clone(),
        state.storage.clone(),
        state.running.clone(),
        cfg,
        instance,
        account,
    )
    .await
    .map_err(map_err)
}

#[tauri::command]
pub async fn stop_instance(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<(), String> {
    launcher::stop_instance(&state.running, &instance_id)
        .await
        .map_err(map_err)
}

// ── Mods & Content Hub ───────────────────────────────────────────────────────

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn search_mods(
    state: State<'_, AppState>,
    source: ModSource,
    query: String,
    content_kind: ContentKind,
    mc_version: Option<String>,
    loader: Option<ModLoader>,
    sort: String,
    offset: u32,
    limit: u32,
) -> Result<ModSearchResponse, String> {
    match source {
        ModSource::Modrinth => mods::search_modrinth(
            &state.client,
            &query,
            &content_kind,
            mc_version.as_deref(),
            loader.as_ref(),
            &sort,
            offset,
            limit,
        )
        .await
        .map_err(map_err),
        ModSource::CurseForge => {
            let cfg = state.storage.load_config();
            mods::search_curseforge(
                &state.client,
                &cfg.curseforge_api_key,
                &query,
                &content_kind,
                mc_version.as_deref(),
                loader.as_ref(),
                &sort,
                offset,
                limit,
            )
            .await
            .map_err(map_err)
        }
        ModSource::Local => Err("Local search not supported".into()),
    }
}

#[tauri::command]
pub async fn get_mod_versions(
    state: State<'_, AppState>,
    source: ModSource,
    project_id: String,
    mc_version: Option<String>,
    loader: Option<ModLoader>,
) -> Result<Vec<ModVersionFile>, String> {
    match source {
        ModSource::Modrinth => mods::get_modrinth_versions(
            &state.client,
            &project_id,
            mc_version.as_deref(),
            loader.as_ref(),
        )
        .await
        .map_err(map_err),
        ModSource::CurseForge => {
            let cfg = state.storage.load_config();
            mods::get_curseforge_versions(
                &state.client,
                &cfg.curseforge_api_key,
                &project_id,
                mc_version.as_deref(),
                loader.as_ref(),
            )
            .await
            .map_err(map_err)
        }
        ModSource::Local => Ok(Vec::new()),
    }
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn install_mod(
    state: State<'_, AppState>,
    source: ModSource,
    instance_id: String,
    project_id: String,
    version_id: Option<String>,
    content_kind: ContentKind,
    title_hint: Option<String>,
    author_hint: Option<String>,
    icon_hint: Option<String>,
) -> Result<ModInstallResult, String> {
    match source {
        ModSource::Modrinth => mods::install_modrinth_mod(
            &state.client,
            &state.storage,
            &instance_id,
            &project_id,
            version_id.as_deref(),
            content_kind,
            title_hint,
            author_hint,
            icon_hint,
        )
        .await
        .map_err(map_err),
        ModSource::CurseForge => {
            let cfg = state.storage.load_config();
            mods::install_curseforge_mod(
                &state.client,
                &cfg.curseforge_api_key,
                &state.storage,
                &instance_id,
                &project_id,
                version_id.as_deref(),
                content_kind,
                title_hint,
                author_hint,
                icon_hint,
            )
            .await
            .map_err(map_err)
        }
        ModSource::Local => Err("Cannot install local source".into()),
    }
}

#[tauri::command]
pub async fn install_modpack(
    app: AppHandle,
    state: State<'_, AppState>,
    project_id: String,
    version_id: Option<String>,
) -> Result<Instance, String> {
    let cfg = state.storage.load_config();
    mods::install_modrinth_modpack(
        &app,
        &state.client,
        &state.storage,
        &project_id,
        version_id.as_deref(),
        cfg.default_memory_mb,
        &cfg.default_jvm_args,
        cfg.max_concurrent_downloads,
    )
    .await
    .map_err(map_err)
}

#[tauri::command]
pub fn list_installed_content(
    state: State<'_, AppState>,
    instance_id: String,
    content_kind: ContentKind,
) -> Result<Vec<InstalledMod>, String> {
    mods::list_installed_content(&state.storage, &instance_id, content_kind).map_err(map_err)
}

#[tauri::command]
pub fn toggle_installed_content(
    state: State<'_, AppState>,
    instance_id: String,
    content_kind: ContentKind,
    file_name: String,
) -> Result<String, String> {
    mods::toggle_installed_content(&state.storage, &instance_id, content_kind, &file_name)
        .map_err(map_err)
}

#[tauri::command]
pub fn delete_installed_content(
    state: State<'_, AppState>,
    instance_id: String,
    content_kind: ContentKind,
    file_name: String,
) -> Result<(), String> {
    mods::delete_installed_content(&state.storage, &instance_id, content_kind, &file_name)
        .map_err(map_err)
}

// ── Drag-and-Drop & Add-by-URL Import ────────────────────────────────────────

#[tauri::command]
pub async fn import_local_files(
    app: AppHandle,
    state: State<'_, AppState>,
    instance_id: Option<String>,
    paths: Vec<String>,
    preferred_kind: Option<ContentKind>,
) -> Result<ImportResult, String> {
    let cfg = state.storage.load_config();
    import::import_local_files(
        &app,
        &state.client,
        &state.storage,
        &cfg,
        instance_id.as_deref(),
        paths,
        preferred_kind,
    )
    .await
    .map_err(map_err)
}

#[tauri::command]
pub async fn inspect_url_source(
    state: State<'_, AppState>,
    url: String,
) -> Result<UrlInspectResult, String> {
    import::inspect_url_source(&state.client, &url)
        .await
        .map_err(map_err)
}

#[tauri::command]
pub async fn install_from_url(
    app: AppHandle,
    state: State<'_, AppState>,
    instance_id: Option<String>,
    url: String,
    asset_url: Option<String>,
    preferred_kind: Option<ContentKind>,
) -> Result<ImportResult, String> {
    let cfg = state.storage.load_config();
    import::install_from_url(
        &app,
        &state.client,
        &state.storage,
        &cfg,
        instance_id.as_deref(),
        &url,
        asset_url.as_deref(),
        preferred_kind,
    )
    .await
    .map_err(map_err)
}

// ── GitHub Releases Auto-Updater ─────────────────────────────────────────────

#[tauri::command]
pub fn get_app_version() -> String {
    updater::CURRENT_VERSION.to_string()
}

#[tauri::command]
pub async fn check_for_updates(state: State<'_, AppState>) -> Result<UpdateInfo, String> {
    updater::check_for_updates(&state.client)
        .await
        .map_err(map_err)
}

#[tauri::command]
pub async fn download_and_install_update(
    app: AppHandle,
    state: State<'_, AppState>,
    download_url: String,
    asset_name: String,
    expected_size: u64,
) -> Result<(), String> {
    updater::download_and_install_update(
        &app,
        &state.client,
        &state.storage,
        &download_url,
        &asset_name,
        expected_size,
    )
    .await
    .map_err(map_err)
}
