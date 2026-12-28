pub mod commands;
pub mod crypto;
pub mod error;
pub mod models;
pub mod security;
pub mod storage;

pub use error::VaultError;

use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(commands::AppState::new())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let applied = app
                .get_webview_window("main")
                .is_some_and(|window| security::apply_screen_capture_guard(&window, true).is_ok());
            app.state::<commands::AppState>()
                .set_screen_capture_guard_flag(applied);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::vault_cmd::vault_status,
            commands::vault_cmd::create_vault,
            commands::vault_cmd::generate_keyfile,
            commands::vault_cmd::unlock_vault,
            commands::vault_cmd::lock_vault,
            commands::vault_cmd::change_master_password,
            commands::entry_cmd::list_entries,
            commands::entry_cmd::upsert_entry,
            commands::entry_cmd::soft_delete_entry,
            commands::entry_cmd::restore_entry,
            commands::entry_cmd::purge_entry,
            commands::entry_cmd::generate_password_cmd,
            commands::entry_cmd::generate_pin_cmd,
            commands::entry_cmd::generate_api_token_cmd,
            commands::entry_cmd::generate_totp_cmd,
            commands::attachment_cmd::list_attachments_cmd,
            commands::attachment_cmd::add_attachment_from_path,
            commands::attachment_cmd::export_attachment_to_path,
            commands::attachment_cmd::delete_attachment_cmd,
            commands::health_cmd::get_health_report,
            commands::health_cmd::get_audit_logs,
            commands::system_cmd::copy_secret_with_autoclear,
            commands::system_cmd::set_screen_capture_guard,
            commands::system_cmd::create_backup_cmd,
            commands::system_cmd::import_csv_from_path,
        ])
        .run(tauri::generate_context!())
        .expect("error while running ICTC Vault");
}
