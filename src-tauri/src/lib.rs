pub mod crypto;
pub mod error;
pub mod models;
pub mod security;
pub mod storage;

pub use error::VaultError;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .run(tauri::generate_context!())
        .expect("error while running ICTC Vault");
}
