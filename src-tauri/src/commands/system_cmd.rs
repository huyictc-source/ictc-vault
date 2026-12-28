use std::fs;
use std::path::{Path, PathBuf};

use tauri::{Manager, State};
use zeroize::Zeroize;

use crate::commands::AppState;
use crate::error::VaultError;
use crate::security::{
    apply_screen_capture_guard, copy_protected_secret, DEFAULT_CLEAR_AFTER_SECS,
    MAX_CLEAR_AFTER_SECS, MIN_CLEAR_AFTER_SECS,
};
use crate::storage::{create_verified_backup, import_browser_csv, BackupResult, ImportSummary};

pub const MAX_CSV_IMPORT_BYTES: u64 = 20 * 1024 * 1024;

pub(crate) fn clamp_clear_after_secs(clear_after_secs: Option<u64>) -> u64 {
    clear_after_secs
        .unwrap_or(DEFAULT_CLEAR_AFTER_SECS)
        .clamp(MIN_CLEAR_AFTER_SECS, MAX_CLEAR_AFTER_SECS)
}

fn normalize_path_for_compare(path: &Path) -> PathBuf {
    if let Ok(canon) = fs::canonicalize(path) {
        return canon;
    }
    if let (Some(parent), Some(name)) = (path.parent(), path.file_name()) {
        let resolved_parent = if parent.as_os_str().is_empty() {
            std::env::current_dir()
                .ok()
                .and_then(|d| fs::canonicalize(d).ok())
        } else {
            fs::canonicalize(parent).ok()
        };
        if let Some(canon_parent) = resolved_parent {
            return canon_parent.join(name);
        }
    }
    path.to_path_buf()
}

fn paths_refer_to_same_file(a: &Path, b: &Path) -> bool {
    let norm_a = normalize_path_for_compare(a);
    let norm_b = normalize_path_for_compare(b);
    #[cfg(windows)]
    {
        let normalize_win = |p: &Path| {
            let s = p.to_string_lossy().replace('/', "\\");
            s.strip_prefix(r"\\?\")
                .unwrap_or(&s)
                .to_ascii_lowercase()
        };
        normalize_win(&norm_a) == normalize_win(&norm_b)
    }
    #[cfg(not(windows))]
    {
        norm_a == norm_b
    }
}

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

    let timeout = clamp_clear_after_secs(clear_after_secs);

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

pub(crate) fn create_backup_inner(
    state: &AppState,
    dest_path: String,
) -> Result<BackupResult, VaultError> {
    let trimmed = dest_path.trim();
    if trimmed.is_empty() {
        return Err(VaultError::InvalidInput(
            "Đường dẫn tệp sao lưu không được để trống".into(),
        ));
    }
    let dest = Path::new(trimmed);
    state.with_session(|s| {
        if paths_refer_to_same_file(dest, &s.vault_path) {
            return Err(VaultError::InvalidInput(
                "Không thể sao lưu ghi đè trực tiếp lên tệp két sắt đang mở".into(),
            ));
        }
        create_verified_backup(&s.db, dest)
    })
}

#[tauri::command]
pub fn create_backup_cmd(
    state: State<'_, AppState>,
    dest_path: String,
) -> Result<BackupResult, VaultError> {
    create_backup_inner(&state, dest_path)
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

    let metadata = fs::metadata(trimmed)
        .map_err(|e| VaultError::StorageError(format!("Không thể đọc thông tin tệp CSV: {e}")))?;
    if !metadata.is_file() {
        return Err(VaultError::InvalidInput(
            "Đường dẫn nhập CSV phải là một tệp hợp lệ".into(),
        ));
    }
    if metadata.len() > MAX_CSV_IMPORT_BYTES {
        return Err(VaultError::InvalidInput(
            "Tệp CSV vượt quá giới hạn tối đa 20 MiB".into(),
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

    #[test]
    fn test_create_backup_rejects_self_overwrite() {
        use uuid::Uuid;

        use crate::commands::vault_cmd::create_vault_inner;

        let mut vault_path = std::env::temp_dir();
        vault_path.push(format!("test_self_backup_{}.ictcvault", Uuid::new_v4()));
        let path_str = vault_path.to_string_lossy().into_owned();

        let state = AppState::new();
        create_vault_inner(&state, path_str.clone(), "SelfBackupPass!2026".into(), None)
            .expect("create_vault_inner");

        let err = create_backup_inner(&state, path_str);
        assert!(
            matches!(err, Err(VaultError::InvalidInput(_))),
            "Expected InvalidInput when backing up over active vault path, got: {err:?}"
        );

        state.lock();
        let _ = fs::remove_file(&vault_path);
        let _ = fs::remove_file(format!("{}-wal", vault_path.display()));
        let _ = fs::remove_file(format!("{}-shm", vault_path.display()));
    }

    #[test]
    fn test_clamp_clear_after_secs_bounds() {
        assert_eq!(clamp_clear_after_secs(None), DEFAULT_CLEAR_AFTER_SECS);
        assert_eq!(clamp_clear_after_secs(Some(0)), MIN_CLEAR_AFTER_SECS);
        assert_eq!(clamp_clear_after_secs(Some(3)), MIN_CLEAR_AFTER_SECS);
        assert_eq!(clamp_clear_after_secs(Some(45)), 45);
        assert_eq!(clamp_clear_after_secs(Some(999)), MAX_CLEAR_AFTER_SECS);
    }
}
