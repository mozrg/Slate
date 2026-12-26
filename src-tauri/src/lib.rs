mod auth;
mod commands;
mod downloader;
mod import;
mod java;
mod launcher;
mod loaders;
mod models;
mod mods;
mod mojang;
mod storage;
mod updater;

use commands::AppState;
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::Mutex;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let storage = Arc::new(storage::Storage::new().expect("Failed to initialize Slate storage"));
    let client = downloader::build_http_client().expect("Failed to initialize HTTP client");
    let running = Arc::new(Mutex::new(HashMap::new()));

    let state = AppState {
        storage,
        client,
        running,
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(state)
        .invoke_handler(tauri::generate_handler![
            commands::get_system_info,
            commands::get_config,
            commands::save_config,
            commands::list_accounts,
            commands::add_offline_account,
            commands::remove_account,
            commands::set_active_account,
            commands::login_microsoft_webview,
            commands::start_microsoft_login,
            commands::poll_microsoft_login,
            commands::list_instances,
            commands::create_instance,
            commands::update_instance,
            commands::delete_instance,
            commands::duplicate_instance,
            commands::open_folder,
            commands::list_minecraft_versions,
            commands::list_loader_versions,
            commands::detect_java_runtimes,
            commands::download_java_runtime,
            commands::launch_instance,
            commands::stop_instance,
            commands::search_mods,
            commands::get_mod_versions,
            commands::install_mod,
            commands::install_modpack,
            commands::list_installed_content,
            commands::toggle_installed_content,
            commands::delete_installed_content,
            commands::import_local_files,
            commands::inspect_url_source,
            commands::install_from_url,
            commands::get_app_version,
            commands::check_for_updates,
            commands::download_and_install_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Slate launcher");
}
