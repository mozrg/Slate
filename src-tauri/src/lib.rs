mod watch;
mod resume;
mod game_options;
mod friends;
mod presence;
mod exchange;
mod maintenance;
mod curse;
mod workshop;
mod servers;
mod auth;
mod commands;
mod downloader;
mod import;
mod java;
mod launcher;
mod loaders;
mod models;
mod modcheck;
mod shortcut;
mod mod_icon;
mod mods;
mod mojang;
mod multiplayer;
mod network;
mod skins;
mod storage;
mod updater;

use commands::AppState;
use multiplayer::CoopManager;
use std::collections::HashMap;
use std::sync::Arc;
use tauri::{Emitter, Manager};
use tokio::sync::Mutex;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(shortcut::LaunchRequest::new(std::env::args()))
        .plugin(tauri_plugin_single_instance::init(|app, args, _| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
            if app.state::<shortcut::LaunchRequest>().receive(args.into_iter()) {
                let _ = app.emit("launch-request", ());
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .manage(friends::Social::default())
        .manage(multiplayer::transfer::Transfer::default())
        .setup(|app| {
            // Only the primary process may touch the launcher's shared files.
            #[cfg(windows)]
            updater::cleanup_helper();
            let storage = Arc::new(storage::Storage::new()?);
            let _ = maintenance::auto_clean(&storage);
            let network_dir = storage.base_dir.clone();
            app.manage(AppState {
                storage,
                client: downloader::build_http_client()?,
                running: Arc::new(Mutex::new(HashMap::new())),
                coop: Arc::new(CoopManager::with_dir(network_dir)),
            });
            // Safety fallback: reveal window even if WebView2 fires rAF slowly
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(450)).await;
                if let Some(win) = handle.get_webview_window("main") {
                    if !win.is_visible().unwrap_or(true) {
                        let _ = win.show();
                        let _ = win.set_focus();
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::show_main_window,
            resume::last_destination,
            game_options::game_options,
            commands::get_system_info,
            commands::get_config,
            commands::save_config,
            commands::pick_import_files,
            commands::pick_png_file,
            commands::pick_image_file,
            commands::list_accounts,
            commands::add_offline_account,
            commands::remove_account,
            commands::set_active_account,
            commands::login_microsoft_webview,
            commands::set_account_skin_file,
            commands::set_account_skin_username,
            commands::set_account_skin_model,
            commands::set_account_cape_file,
            commands::clear_account_cosmetics,
            commands::list_instances,
            commands::create_instance,
            commands::update_instance,
            commands::set_instance_icon,
            commands::delete_instance,
            commands::duplicate_instance,
            commands::open_folder,
            commands::list_minecraft_versions,
            commands::list_loader_versions,
            commands::detect_java_runtimes,
            commands::download_java_runtime,
            modcheck::mod_graph,
            shortcut::create_shortcut,
            shortcut::take_launch_request,
            curse::curseforge_description,
            modcheck::set_enabled_mods,
            modcheck::world_backups,
            modcheck::world_backup,
            modcheck::crash_report,
            commands::launch_instance,
            workshop::instance_tool,
            maintenance::auto_cleanup,
            maintenance::maintenance,
            exchange::exchange,
            presence::discord,
            friends::social,
            mods::extra::fix_dependencies,
            downloader::mod_transfer,
            downloader::pause_batch,
            commands::change_mods,
            watch::observe_mods,
            multiplayer::room_preview,
            multiplayer::transfer::share_pack,
            multiplayer::transfer::download_pack,
            multiplayer::transfer::stop_pack,
            multiplayer::coop_port,
            multiplayer::coop_set_skin,
            multiplayer::coop_skins,
            network::room_network,
            servers::server_status,
            commands::stop_instance,
            commands::search_mods,
            commands::get_mod_versions,
            commands::install_mod,
            mods::extra::mod_updates,
            commands::install_modpack,
            commands::list_installed_content,
            mod_icon::installed_icon,
            commands::toggle_installed_content,
            commands::delete_installed_content,
            commands::inspect_local_files,
            commands::execute_import_plan,
            commands::inspect_url_source,
            commands::install_from_url,
            commands::coop_get_statuses,
            commands::coop_start_host,
            commands::coop_join_room,
            commands::coop_stop,
            commands::coop_delete_room,
            exchange::refresh_room_pack,
            commands::coop_player,
            commands::get_app_version,
            commands::check_for_updates,
            commands::download_and_install_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Slate launcher");
}
