use std::fs;
use std::path::Path;

use tauri::{Manager, State};
use zeroize::Zeroize;

use crate::commands::AppState;
use crate::error::VaultError;
use crate::security::{
    apply_screen_capture_guard, copy_protected_secret, DEFAULT_CLEAR_AFTER_SECS,
};
use crate::storage::{create_verified_backup, import_browser_csv, BackupResult, ImportSummary};

#[tauri::command]
pub fn copy_secret_with_autoclear(
    state: State<'_, AppState>,
    mut secret: String,
    entry_id: Option<String>,
    field_label: String,
    clear_after_secs: Option<u64>,
) -> Result<u64, VaultError> {
    if secret.is_empty() {
        return Err(VaultError::InvalidInput(
            "Không có dữ liệu bí mật để sao chép".into(),
        ));
    }

    let timeout = clear_after_secs.unwrap_or(DEFAULT_CLEAR_AFTER_SECS);

    // Ensure the vault is unlocked and log the copy event before touching clipboard.
    let audit_res = state.with_session(|s| {
        s.db.record_audit(
            "copy_secret",
            entry_id.as_deref(),
            &format!("Sao chép trường bí mật: {field_label}"),
        )
    });
    if let Err(err) = audit_res {
        secret.zeroize();
        return Err(err);
    }

    let copy_res = copy_protected_secret(&secret, timeout);
    secret.zeroize();
    copy_res
}

#[tauri::command]
pub fn set_screen_capture_guard(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<bool, VaultError> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| VaultError::OsError("Không tìm thấy cửa sổ chính của ứng dụng".into()))?;
    apply_screen_capture_guard(&window, enabled)?;
    state.set_screen_capture_guard_flag(enabled);
    Ok(enabled)
}

#[tauri::command]
pub fn create_backup_cmd(
    state: State<'_, AppState>,
    dest_path: String,
) -> Result<BackupResult, VaultError> {
    let trimmed = dest_path.trim();
    if trimmed.is_empty() {
        return Err(VaultError::InvalidInput(
            "Đường dẫn tệp sao lưu không được để trống".into(),
        ));
    }
    state.with_session(|s| create_verified_backup(&s.db, Path::new(trimmed)))
}

pub(crate) fn import_csv_from_path_inner(
    state: &AppState,
    csv_path: String,
) -> Result<ImportSummary, VaultError> {
    if !state.is_unlocked() {
        return Err(VaultError::VaultLocked);
    }

    let trimmed = csv_path.trim();
    if trimmed.is_empty() {
        return Err(VaultError::InvalidInput(
            "Đường dẫn tệp CSV không được để trống".into(),
        ));
    }

    let mut bytes = fs::read(trimmed)
        .map_err(|e| VaultError::StorageError(format!("Không thể đọc tệp CSV: {e}")))?;
    let res = state.with_session(|s| import_browser_csv(&s.db, &s.dek, &bytes));
    bytes.zeroize();
    res
}

#[tauri::command]
pub fn import_csv_from_path(
    state: State<'_, AppState>,
    csv_path: String,
) -> Result<ImportSummary, VaultError> {
    import_csv_from_path_inner(&state, csv_path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_import_csv_rejects_locked_before_disk_io() {
        let state = AppState::new();
        let res = import_csv_from_path_inner(&state, "Z:/nonexistent/path/passwords.csv".into());
        assert!(
            matches!(res, Err(VaultError::VaultLocked)),
            "Expected VaultLocked before reading CSV from disk, got: {res:?}"
        );
    }
}
