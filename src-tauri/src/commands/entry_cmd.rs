use chrono::Utc;
use tauri::State;
use uuid::Uuid;
use zeroize::Zeroize;

use crate::commands::AppState;
use crate::crypto::{generate_api_token, generate_password, generate_pin, PasswordGenOptions};
use crate::error::VaultError;
use crate::models::VaultEntry;
use crate::security::{generate_totp_code, TotpCode};

#[tauri::command]
pub fn list_entries(
    state: State<'_, AppState>,
    include_deleted: bool,
) -> Result<Vec<VaultEntry>, VaultError> {
    state.with_session(|s| s.db.list_entries(&s.dek, include_deleted))
}

#[tauri::command]
pub fn upsert_entry(
    state: State<'_, AppState>,
    mut entry: VaultEntry,
) -> Result<VaultEntry, VaultError> {
    let now = Utc::now().timestamp();
    let generated_new_id = entry.id.trim().is_empty();
    if generated_new_id {
        entry.id = Uuid::new_v4().to_string();
        entry.created_at = now;
    } else if entry.created_at == 0 {
        entry.created_at = now;
    }
    entry.updated_at = now;

    state.with_session(|s| {
        let is_create = generated_new_id || s.db.get_entry(&s.dek, &entry.id).is_err();
        s.db.upsert_entry(&s.dek, &entry)?;
        let (event_type, detail) = if is_create {
            ("create_entry", format!("Tạo bản ghi: {}", entry.payload.title))
        } else {
            (
                "update_entry",
                format!("Cập nhật bản ghi: {}", entry.payload.title),
            )
        };
        s.db.record_audit(event_type, Some(&entry.id), &detail)?;
        Ok(())
    })?;

    Ok(entry)
}

#[tauri::command]
pub fn soft_delete_entry(state: State<'_, AppState>, id: String) -> Result<(), VaultError> {
    state.with_session(|s| {
        s.db.soft_delete_entry(&id)?;
        s.db.record_audit("soft_delete_entry", Some(&id), "Chuyển bản ghi vào thùng rác")
    })
}

#[tauri::command]
pub fn restore_entry(state: State<'_, AppState>, id: String) -> Result<(), VaultError> {
    state.with_session(|s| {
        s.db.restore_entry(&id)?;
        s.db.record_audit("restore_entry", Some(&id), "Khôi phục bản ghi từ thùng rác")
    })
}

#[tauri::command]
pub fn purge_entry(state: State<'_, AppState>, id: String) -> Result<(), VaultError> {
    state.with_session(|s| {
        s.db.purge_entry(&id)?;
        s.db.record_audit("purge_entry", Some(&id), "Xóa vĩnh viễn bản ghi")
    })
}

#[tauri::command]
pub fn generate_password_cmd(opts: PasswordGenOptions) -> Result<String, VaultError> {
    generate_password(&opts)
}

#[tauri::command]
pub fn generate_pin_cmd(length: usize) -> Result<String, VaultError> {
    generate_pin(length)
}

#[tauri::command]
pub fn generate_api_token_cmd(byte_len: usize) -> Result<String, VaultError> {
    generate_api_token(byte_len)
}

#[tauri::command]
pub fn generate_totp_cmd(mut secret: String) -> Result<TotpCode, VaultError> {
    let now = u64::try_from(Utc::now().timestamp().max(0)).unwrap_or(0);
    let res = generate_totp_code(&secret, now);
    secret.zeroize();
    res
}
