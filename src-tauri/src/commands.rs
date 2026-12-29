use crate::auth;
use crate::import;
use crate::java;
use crate::launcher::{self, RunningMap};
use crate::loaders;
use crate::models::*;
use crate::mods;
use crate::mojang;
use crate::multiplayer::CoopManager;
use crate::skins;
use crate::storage::Storage;
use crate::updater;
use reqwest::Client;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use sysinfo::System;
use tauri::{AppHandle, State};

pub struct AppState {
    pub storage: Arc<Storage>,
    pub client: Client,
    pub running: RunningMap,
    pub coop: Arc<CoopManager>,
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

// ── File / Image Pickers ─────────────────────────────────────────────────────

#[tauri::command]
pub async fn pick_import_files() -> Vec<String> {
    tokio::task::spawn_blocking(|| {
        rfd::FileDialog::new()
            .add_filter("Minecraft Content", &["zip", "mrpack", "jar"])
            .pick_files()
            .unwrap_or_default()
            .into_iter()
            .map(|p| p.to_string_lossy().to_string())
            .collect()
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
pub async fn pick_png_file() -> Option<String> {
    tokio::task::spawn_blocking(|| {
        rfd::FileDialog::new()
            .add_filter("PNG Image", &["png"])
            .pick_file()
            .map(|p| p.to_string_lossy().to_string())
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
pub async fn pick_image_file() -> Option<String> {
    tokio::task::spawn_blocking(|| {
        rfd::FileDialog::new()
            .add_filter("Image", &["png", "jpg", "jpeg", "webp"])
            .pick_file()
            .map(|p| p.to_string_lossy().to_string())
    })
    .await
    .ok()
    .flatten()
}

// ── Accounts & Skins ─────────────────────────────────────────────────────────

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
pub async fn set_account_skin_file(
    state: State<'_, AppState>,
    account_id: String,
    file_path: String,
    model: String,
) -> Result<PublicAccount, String> {
    let mut accounts = state.storage.load_accounts();
    let acc = accounts
        .iter_mut()
        .find(|a| a.id == account_id)
        .ok_or_else(|| "Account not found".to_string())?;
    skins::set_skin_from_file(&state.client, &state.storage, acc, Path::new(&file_path), &model)
        .await
        .map_err(map_err)?;
    let out = PublicAccount::from(&*acc);
    state.storage.save_accounts(&accounts).map_err(map_err)?;
    Ok(out)
}

#[tauri::command]
pub async fn set_account_skin_username(
    state: State<'_, AppState>,
    account_id: String,
    target_username: String,
) -> Result<PublicAccount, String> {
    let mut accounts = state.storage.load_accounts();
    let acc = accounts
        .iter_mut()
        .find(|a| a.id == account_id)
        .ok_or_else(|| "Account not found".to_string())?;
    skins::set_skin_from_username(&state.client, &state.storage, acc, &target_username)
        .await
        .map_err(map_err)?;
    let out = PublicAccount::from(&*acc);
    state.storage.save_accounts(&accounts).map_err(map_err)?;
    Ok(out)
}

#[tauri::command]
pub fn set_account_skin_model(
    state: State<'_, AppState>,
    account_id: String,
    model: String,
) -> Result<PublicAccount, String> {
    let mut accounts = state.storage.load_accounts();
    let acc = accounts
        .iter_mut()
        .find(|a| a.id == account_id)
        .ok_or_else(|| "Account not found".to_string())?;
    acc.skin_model = if model == "slim" { "slim" } else { "classic" }.to_string();
    let out = PublicAccount::from(&*acc);
    state.storage.save_accounts(&accounts).map_err(map_err)?;
    Ok(out)
}

#[tauri::command]
pub fn set_account_cape_file(
    state: State<'_, AppState>,
    account_id: String,
    file_path: String,
) -> Result<PublicAccount, String> {
    let mut accounts = state.storage.load_accounts();
    let acc = accounts
        .iter_mut()
        .find(|a| a.id == account_id)
        .ok_or_else(|| "Account not found".to_string())?;
    skins::set_cape_from_file(&state.storage, acc, Path::new(&file_path)).map_err(map_err)?;
    let out = PublicAccount::from(&*acc);
    state.storage.save_accounts(&accounts).map_err(map_err)?;
    Ok(out)
}

#[tauri::command]
pub fn clear_account_cosmetics(
    state: State<'_, AppState>,
    account_id: String,
    clear_skin: bool,
    clear_cape: bool,
) -> Result<PublicAccount, String> {
    let mut accounts = state.storage.load_accounts();
    let acc = accounts
        .iter_mut()
        .find(|a| a.id == account_id)
        .ok_or_else(|| "Account not found".to_string())?;
    if clear_skin {
        if let Some(ref p) = acc.skin_path {
            let _ = std::fs::remove_file(p);
        }
        acc.skin_path = None;
    }
    if clear_cape {
        if let Some(ref p) = acc.cape_path {
            let _ = std::fs::remove_file(p);
        }
        acc.cape_path = None;
    }
    let out = PublicAccount::from(&*acc);
    state.storage.save_accounts(&accounts).map_err(map_err)?;
    Ok(out)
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
        accent_color: req.accent_color,
        icon_path: None,
        icon_data_url: None,
        notes: req.notes.unwrap_or_default(),
        mod_count: 0,
        is_running: false,
    };
    state.storage.save_instance(&instance).map_err(map_err)?;
    crate::game_options::prepare(&state.storage, &instance).map_err(map_err)?;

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
    inst.accent_color = req.accent_color.filter(|s| !s.trim().is_empty());
    inst.notes = req.notes;
    state.storage.save_instance(&inst).map_err(map_err)?;
    state.storage.load_instance(&req.id).map_err(map_err)
}

#[tauri::command]
pub fn set_instance_icon(
    state: State<'_, AppState>,
    instance_id: String,
    file_path: Option<String>,
) -> Result<Instance, String> {
    let mut inst = state.storage.load_instance(&instance_id).map_err(map_err)?;
    if let Some(src) = file_path {
        let ext = Path::new(&src)
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("png");
        let dest = state
            .storage
            .instance_dir(&instance_id)
            .join(format!("icon.{}", ext));
        std::fs::copy(&src, &dest).map_err(|e| e.to_string())?;
        inst.icon_path = Some(dest.to_string_lossy().to_string());
    } else {
        if let Some(ref p) = inst.icon_path {
            let _ = std::fs::remove_file(p);
        }
        inst.icon_path = None;
    }
    state.storage.save_instance(&inst).map_err(map_err)?;
    state.storage.load_instance(&instance_id).map_err(map_err)
}

#[tauri::command]
pub async fn delete_instance(
    state: State<'_, AppState>,
    instance_id: String,
) -> Result<(), String> {
    let _guard = crate::workshop::lock(&instance_id)?;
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
pub async fn duplicate_instance(
    state: State<'_, AppState>, instance_id: String, new_name: String, skip: Option<Vec<String>>,
) -> Result<Instance,String> {
    let _guard=crate::workshop::lock(&instance_id)?;
    if state.running.lock().await.contains_key(&instance_id){return Err("Сначала закройте игру".into())}
    let store=state.storage.clone();
    tokio::task::spawn_blocking(move||crate::maintenance::duplicate(&store,&instance_id,&new_name,&skip.unwrap_or_default()))
        .await.map_err(|e|e.to_string())?.map_err(map_err)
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
            } else if let Some(id) = other.strip_prefix("crash:") {
                state.storage.instance_dir(id).join("crash-reports")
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
    loaders::fetch_loader_versions(&state.client, &state.storage, &loader, &mc_version)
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
    server: Option<String>,
    mode: Option<String>,
) -> Result<u32, String> {
    let _guard = crate::workshop::protect(&state, &instance_id).await?;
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
        server,
        mode,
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

// ── Mods & Content Hub (Modrinth + GitHub — zero API keys!) ──────────────────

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
        ModSource::CurseForge => crate::curse::search(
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
        ModSource::Github => mods::search_github_mods(
            &state.client,
            &query,
            &content_kind,
            loader.as_ref(),
            &sort,
            offset,
            limit,
        )
        .await
        .map_err(map_err),
        _ => Err("Source not supported".into()),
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
        ModSource::CurseForge => crate::curse::versions(
            &project_id,
            mc_version.as_deref(),
            loader.as_ref(),
        )
        .await
        .map_err(map_err),
        ModSource::Modrinth => mods::get_modrinth_versions(
            &state.client,
            &project_id,
            mc_version.as_deref(),
            loader.as_ref(),
        )
        .await
        .map_err(map_err),
        ModSource::Github => mods::get_github_versions(&state.client, &project_id)
            .await
            .map_err(map_err),
        _ => Ok(Vec::new()),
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
    let _guard = if content_kind == ContentKind::Mod {
        crate::maintenance::before_mod_change(&state, &instance_id).await?
    } else {
        crate::workshop::protect(&state, &instance_id).await?
    };
    crate::downloader::MOD_QUEUE.scope(true, async {
    match source {
        ModSource::CurseForge => crate::curse::install(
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
        ModSource::Github => mods::install_github_mod(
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
        _ => Err("Source not supported".into()),
    }
    }).await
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
pub async fn list_installed_content(
    state: State<'_, AppState>,
    instance_id: String,
    content_kind: ContentKind,
) -> Result<Vec<InstalledMod>, String> {
    let storage=state.storage.clone();
    tokio::task::spawn_blocking(move||mods::list_installed_content(&storage,&instance_id,content_kind))
        .await.map_err(|e|e.to_string())?.map_err(map_err)
}

#[tauri::command]
pub async fn change_mods(state:State<'_,AppState>, instance_id:String, files:Vec<String>, remove:bool)->Result<Vec<String>,String>{
    let guard=crate::maintenance::before_mod_change(&state,&instance_id).await?;
    let storage=state.storage.clone();
    tokio::task::spawn_blocking(move||{
        let _guard=guard;
        files.into_iter().filter_map(|file|{
            if !file.trim_end_matches(".disabled").to_lowercase().ends_with(".jar"){return Some(file)}
            let result=if remove {mods::delete_installed_content(&storage,&instance_id,ContentKind::Mod,&file)}
                else {mods::toggle_installed_content(&storage,&instance_id,ContentKind::Mod,&file).map(drop)};
            result.err().map(|e|format!("{file}: {e}"))
        }).collect()
    }).await.map_err(|e|e.to_string())
}

#[tauri::command]
pub async fn toggle_installed_content(
    state: State<'_, AppState>,
    instance_id: String,
    content_kind: ContentKind,
    file_name: String,
) -> Result<String, String> {
    let _guard = if content_kind == ContentKind::Mod {
        crate::maintenance::before_mod_change(&state, &instance_id).await?
    } else {
        crate::workshop::protect(&state, &instance_id).await?
    };
    mods::toggle_installed_content(&state.storage, &instance_id, content_kind, &file_name)
        .map_err(map_err)
}

#[tauri::command]
pub async fn delete_installed_content(
    state: State<'_, AppState>,
    instance_id: String,
    content_kind: ContentKind,
    file_name: String,
) -> Result<(), String> {
    let _guard = if content_kind == ContentKind::Mod {
        crate::maintenance::before_mod_change(&state, &instance_id).await?
    } else {
        crate::workshop::protect(&state, &instance_id).await?
    };
    mods::delete_installed_content(&state.storage, &instance_id, content_kind, &file_name)
        .map_err(map_err)
}

// ── Smart Drag-and-Drop Inspector & Add-by-URL Import ────────────────────────

#[tauri::command]
pub async fn inspect_local_files(paths: Vec<String>) -> Result<Vec<InspectedFile>, String> {
    tokio::task::spawn_blocking(move || import::inspect_local_files(paths))
        .await
        .map_err(|e| e.to_string())?
        .map_err(map_err)
}

#[tauri::command]
pub async fn execute_import_plan(
    app: AppHandle,
    state: State<'_, AppState>,
    req: ImportExecuteRequest,
) -> Result<ImportResult, String> {
    let _guard = match req.target_instance_id.as_deref() {
        Some(id) => Some(crate::maintenance::before_mod_change(&state, id).await?),
        None => None,
    };
    let cfg = state.storage.load_config();
    import::execute_import_plan(&app, &state.client, &state.storage, &cfg, req)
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

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn install_from_url(
    app: AppHandle,
    state: State<'_, AppState>,
    instance_id: Option<String>,
    url: String,
    asset_url: Option<String>,
    mode: Option<String>,
    new_instance_name: Option<String>,
    mc_version: Option<String>,
    loader: Option<ModLoader>,
    loader_version: Option<String>,
) -> Result<ImportResult, String> {
    let _guard = match instance_id.as_deref() {
        Some(id) => Some(crate::maintenance::before_mod_change(&state, id).await?),
        None => None,
    };
    let cfg = state.storage.load_config();
    import::install_from_url(
        &app,
        &state.client,
        &state.storage,
        &cfg,
        instance_id.as_deref(),
        &url,
        asset_url.as_deref(),
        mode.as_deref(),
        new_instance_name,
        mc_version,
        loader,
        loader_version,
    )
    .await
    .map_err(map_err)
}

// ── Built-in P2P Multiplayer (iroh) ──────────────────────────────────────────

#[tauri::command]
pub async fn coop_get_statuses(state: State<'_, AppState>) -> Result<Vec<CoopStatus>, String> {
    Ok(state.coop.statuses().await)
}

#[tauri::command]
pub async fn coop_start_host(
    app: AppHandle,
    state: State<'_, AppState>,
    target_port: u16,
    room_name: String,
    player_name: String,
    max_players: usize,
    approval: bool,
    pack: Option<String>,
    room_id: Option<String>,
) -> Result<CoopStatus, String> {
    let key=if let Some(id)=room_id {
        let room=uuid::Uuid::parse_str(&id).map_err(|e|e.to_string())?;
        let dir=state.storage.base_dir.join("rooms").join(room.to_string());
        std::fs::create_dir_all(&dir).map_err(|e|e.to_string())?;
        Some(crate::friends::secret(&dir).map_err(map_err)?)
    }else{None};
    state
        .coop
        .start_host(app.into(), target_port, room_name, player_name, max_players, approval, pack,key)
        .await
        .map_err(map_err)
}

#[tauri::command]
pub async fn coop_join_room(
    app: AppHandle,
    state: State<'_, AppState>,
    invite_code: String,
    player_name: String,
) -> Result<CoopStatus, String> {
    state
        .coop
        .join_room(app.into(), invite_code, player_name)
        .await
        .map_err(map_err)
}

#[tauri::command]
pub async fn coop_player(state: State<'_, AppState>, key: String,
    id: u64, accept: bool) -> Result<(), String> {
    state.coop.player(&key, id, accept).await.map_err(map_err)
}

#[tauri::command]
pub async fn coop_delete_room(app: AppHandle, state: State<'_, AppState>, room_id: String) -> Result<(), String> {
    let id = uuid::Uuid::parse_str(&room_id).map_err(|e|e.to_string())?;
    let dir = state.storage.base_dir.join("rooms").join(id.to_string());
    let path = dir.join("friend.key");
    if path.exists() {
        let key = crate::friends::secret(&dir).map_err(map_err)?;
        std::fs::remove_file(path).map_err(|e| e.to_string())?;
        state.coop.delete_room(&app.into(), &key.public().to_string()).await;
        let _ = std::fs::remove_dir(dir);
    }
    Ok(())
}

#[tauri::command]
pub async fn coop_stop(app: AppHandle, state: State<'_, AppState>, key: Option<String>) -> Result<(), String> {
    match key {
        Some(key) => state.coop.stop_room(&app.into(), &key).await,
        None => { state.coop.stop(&app.into()).await; }
    }
    Ok(())
}

// ── GitHub Releases Auto-Updater ─────────────────────────────────────────────

#[tauri::command]
pub fn show_main_window(window: tauri::WebviewWindow) {
    let _ = window.show();
    let _ = window.set_focus();
}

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
    version: String,
) -> Result<(), String> {
    updater::download_and_install_update(&app, &state.client, &version)
        .await
        .map_err(map_err)
}
