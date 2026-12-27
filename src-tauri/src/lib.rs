mod commands;
mod dev_config;
mod discord_rpc;
mod launcher;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let _ = crate::launcher::ensure_loki(app.handle());
            crate::discord_rpc::init();
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::fetch_config,
            dev_config::fetch_dev_config,
            commands::restart_launcher,
            commands::fetch_riv_coins,
            commands::drasl_login,
            commands::fetch_account_stats,
            commands::fetch_play_time,
            commands::download_file,
            commands::toggle_download_pause,
            commands::cancel_download,
            commands::get_instances_dir,
            commands::set_instances_dir,
            commands::open_path,
            commands::delete_file,
            commands::extract_zip,
            commands::extract_addon,
            commands::get_addon_mods,
            commands::set_addon_mod_enabled,
            commands::delete_instance,
            commands::backup_instance,
            commands::list_instance_entries,
            commands::backup_selected,
            commands::restore_backup,
            commands::get_installed_version,
            commands::set_installed_version,
            commands::get_all_installed_versions,
            commands::get_launcher_dir,
            commands::get_launcher_version,
            commands::get_total_memory_mb,
            commands::get_total_memory_mb,
            commands::install_launcher_update,
            commands::get_instance_info,
            commands::load_settings,
            commands::save_settings,
            commands::authenticate,
            commands::refresh_account,
            commands::upload_skin,
            commands::upload_cape,
            commands::fetch_player_textures,
            commands::apply_quickskin_skin,
            commands::import_official_skin,
            commands::launch_minecraft,
            commands::ping_server,
            commands::open_external,
            commands::open_instance_folder,
            commands::open_launcher_folder,
            commands::set_discord_presence,
            commands::clear_discord_presence,
            commands::get_cached_video,
            commands::prefetch_assets,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
