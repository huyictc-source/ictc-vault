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

pub(crate) fn upsert_entry_inner(
    state: &AppState,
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
        let is_create = generated_new_id || !s.db.entry_exists(&entry.id)?;
        s.db.upsert_entry(&s.dek, &entry)?;
        let (event_type, detail) = if is_create {
            (
                "create_entry",
                format!("Tạo bản ghi ({})", entry.category.as_str()),
            )
        } else {
            (
                "update_entry",
                format!("Cập nhật bản ghi ({})", entry.category.as_str()),
            )
        };
        s.db.record_audit(event_type, Some(&entry.id), &detail)?;
        Ok(())
    })?;

    Ok(entry)
}

#[tauri::command]
pub fn upsert_entry(
    state: State<'_, AppState>,
    entry: VaultEntry,
) -> Result<VaultEntry, VaultError> {
    upsert_entry_inner(&state, entry)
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

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::commands::vault_cmd::create_vault_inner;
    use crate::models::{EntryCategory, EntryData, EntryPayload};

    struct TempVaultPath {
        path: PathBuf,
    }

    impl TempVaultPath {
        fn new(prefix: &str) -> Self {
            let mut path = std::env::temp_dir();
            path.push(format!("{prefix}_{}.ictcvault", Uuid::new_v4()));
            Self { path }
        }
    }

    impl Drop for TempVaultPath {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.path);
            let _ = std::fs::remove_file(format!("{}-wal", self.path.display()));
            let _ = std::fs::remove_file(format!("{}-shm", self.path.display()));
        }
    }

    #[test]
    fn test_upsert_entry_audit_does_not_leak_plaintext_title() {
        let tmp = TempVaultPath::new("test_entry_audit_privacy");
        let state = AppState::new();
        create_vault_inner(
            &state,
            tmp.path.to_string_lossy().into_owned(),
            "AuditPrivacyPass!2026".into(),
            None,
        )
        .expect("create_vault_inner");

        let secret_title = "TOP_SECRET_MINISTRY_ROOT_TITLE_9988";
        let entry = VaultEntry {
            id: String::new(),
            category: EntryCategory::GovAccount,
            payload: EntryPayload {
                title: secret_title.into(),
                favorite: false,
                tags: vec![],
                expires_at: None,
                notes: String::new(),
                data: EntryData::GovAccount {
                    system_type: "DVC".into(),
                    url: "https://dvc.gov.vn".into(),
                    username: "admin".into(),
                    password: "secret".into(),
                    totp_secret: None,
                    unit_role: String::new(),
                },
            },
            created_at: 0,
            updated_at: 0,
            deleted_at: None,
        };

        let created = upsert_entry_inner(&state, entry).expect("create entry");
        let mut updated_entry = created.clone();
        updated_entry.payload.title = "UPDATED_SECRET_TITLE_7766".into();
        upsert_entry_inner(&state, updated_entry).expect("update entry");

        let events = state
            .with_session(|s| s.db.list_audit_events(10))
            .expect("list_audit_events");
        let create_evt = events
            .iter()
            .find(|e| e.event_type == "create_entry")
            .expect("create_entry event");
        let update_evt = events
            .iter()
            .find(|e| e.event_type == "update_entry")
            .expect("update_entry event");

        assert_eq!(create_evt.detail, "Tạo bản ghi (gov_account)");
        assert_eq!(update_evt.detail, "Cập nhật bản ghi (gov_account)");
        assert!(!create_evt.detail.contains(secret_title));
        assert!(!update_evt.detail.contains("UPDATED_SECRET_TITLE_7766"));
    }
}
