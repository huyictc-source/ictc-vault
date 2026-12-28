use std::fs;
use std::path::{Path, PathBuf};

use rand::rngs::OsRng;
use rand::RngCore;
use tauri::State;
use zeroize::Zeroize;

use crate::commands::{AppState, UnlockedSession, VaultStatus};
use crate::error::VaultError;
use crate::security::clear_clipboard_if_matching_last;
use crate::storage::VaultDb;

fn read_optional_keyfile(keyfile_path: Option<String>) -> Result<Option<Vec<u8>>, VaultError> {
    match keyfile_path {
        Some(raw) if !raw.trim().is_empty() => {
            let trimmed = raw.trim();
            let bytes = fs::read(trimmed).map_err(|e| {
                VaultError::StorageError(format!("Không thể đọc tệp khóa (keyfile): {e}"))
            })?;
            if bytes.is_empty() {
                return Err(VaultError::InvalidInput(
                    "Tệp khóa (keyfile) không được rỗng".into(),
                ));
            }
            Ok(Some(bytes))
        }
        _ => Ok(None),
    }
}

pub(crate) fn create_vault_inner(
    state: &AppState,
    path: String,
    mut password: String,
    keyfile_path: Option<String>,
) -> Result<VaultStatus, VaultError> {
    let trimmed_path = path.trim();
    if trimmed_path.is_empty() {
        password.zeroize();
        return Err(VaultError::InvalidInput(
            "Đường dẫn tệp két sắt không được để trống".into(),
        ));
    }

    let mut keyfile_bytes = match read_optional_keyfile(keyfile_path) {
        Ok(b) => b,
        Err(err) => {
            password.zeroize();
            return Err(err);
        }
    };

    let vault_path = PathBuf::from(trimmed_path);
    let create_res = VaultDb::create_new(&vault_path, &password, keyfile_bytes.as_deref());

    password.zeroize();
    if let Some(ref mut kf) = keyfile_bytes {
        kf.zeroize();
    }

    let (db, dek) = create_res?;
    state.set_session(UnlockedSession {
        db,
        dek,
        vault_path,
    })?;
    state.status()
}

pub(crate) fn unlock_vault_inner(
    state: &AppState,
    path: String,
    mut password: String,
    keyfile_path: Option<String>,
) -> Result<VaultStatus, VaultError> {
    let trimmed_path = path.trim();
    if trimmed_path.is_empty() {
        password.zeroize();
        return Err(VaultError::InvalidInput(
            "Đường dẫn tệp két sắt không được để trống".into(),
        ));
    }

    let mut keyfile_bytes = match read_optional_keyfile(keyfile_path) {
        Ok(b) => b,
        Err(err) => {
            password.zeroize();
            return Err(err);
        }
    };

    let vault_path = PathBuf::from(trimmed_path);
    let unlock_res = VaultDb::open_and_unlock(&vault_path, &password, keyfile_bytes.as_deref());

    password.zeroize();
    if let Some(ref mut kf) = keyfile_bytes {
        kf.zeroize();
    }

    let (db, dek) = unlock_res?;
    state.set_session(UnlockedSession {
        db,
        dek,
        vault_path,
    })?;
    state.status()
}

#[tauri::command]
pub fn vault_status(state: State<'_, AppState>) -> Result<VaultStatus, VaultError> {
    state.status()
}

#[tauri::command]
pub fn create_vault(
    state: State<'_, AppState>,
    path: String,
    password: String,
    keyfile_path: Option<String>,
) -> Result<VaultStatus, VaultError> {
    create_vault_inner(&state, path, password, keyfile_path)
}

#[tauri::command]
pub fn generate_keyfile(dest_path: String) -> Result<String, VaultError> {
    let trimmed = dest_path.trim();
    if trimmed.is_empty() {
        return Err(VaultError::InvalidInput(
            "Đường dẫn lưu tệp khóa không được để trống".into(),
        ));
    }
    let path = Path::new(trimmed);
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| {
                VaultError::StorageError(format!("Không thể tạo thư mục lưu tệp khóa: {e}"))
            })?;
        }
    }

    let mut key_bytes = [0u8; 32];
    OsRng.fill_bytes(&mut key_bytes);
    let write_res = fs::write(path, key_bytes);
    key_bytes.zeroize();

    write_res
        .map_err(|e| VaultError::StorageError(format!("Không thể ghi tệp khóa mới: {e}")))?;

    Ok(trimmed.to_string())
}

#[tauri::command]
pub fn unlock_vault(
    state: State<'_, AppState>,
    path: String,
    password: String,
    keyfile_path: Option<String>,
) -> Result<VaultStatus, VaultError> {
    unlock_vault_inner(&state, path, password, keyfile_path)
}

#[tauri::command]
pub fn lock_vault(state: State<'_, AppState>) -> Result<VaultStatus, VaultError> {
    let _ = state.with_session(|s| s.db.record_audit("vault_locked", None, "Khóa két sắt"));
    clear_clipboard_if_matching_last();
    state.lock();
    state.status()
}

pub(crate) fn change_master_password_inner(
    state: &AppState,
    mut new_password: String,
    new_keyfile_path: Option<String>,
) -> Result<VaultStatus, VaultError> {
    if !state.is_unlocked() {
        new_password.zeroize();
        return Err(VaultError::VaultLocked);
    }

    let mut keyfile_bytes = match read_optional_keyfile(new_keyfile_path) {
        Ok(b) => b,
        Err(err) => {
            new_password.zeroize();
            return Err(err);
        }
    };

    let res = state.with_session(|s| {
        s.db.change_master_password(&s.dek, &new_password, keyfile_bytes.as_deref())
    });

    new_password.zeroize();
    if let Some(ref mut kf) = keyfile_bytes {
        kf.zeroize();
    }

    res?;
    state.status()
}

#[tauri::command]
pub fn change_master_password(
    state: State<'_, AppState>,
    new_password: String,
    new_keyfile_path: Option<String>,
) -> Result<VaultStatus, VaultError> {
    change_master_password_inner(&state, new_password, new_keyfile_path)
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use uuid::Uuid;

    use super::*;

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
    fn test_locked_state_rejects_operations() {
        let tmp = TempVaultPath::new("test_locked_state");
        let state = AppState::new();
        assert!(!state.is_unlocked());

        let status = create_vault_inner(
            &state,
            tmp.path.to_string_lossy().into_owned(),
            "MasterPass!LockTest2026".into(),
            None,
        )
        .expect("create_vault_inner should succeed");

        assert!(status.unlocked);
        assert!(state.is_unlocked());

        state.lock();
        assert!(!state.is_unlocked());

        let res = state.with_session(|s| s.db.list_entries(&s.dek, false));
        assert!(
            matches!(res, Err(VaultError::VaultLocked)),
            "Expected Err(VaultError::VaultLocked) after lock, got: {res:?}"
        );
    }

    #[test]
    fn test_change_master_password_rejects_locked_before_disk_io() {
        let state = AppState::new();
        let res = change_master_password_inner(
            &state,
            "NewPass!2026".into(),
            Some("Z:/nonexistent/path/missing.key".into()),
        );
        assert!(
            matches!(res, Err(VaultError::VaultLocked)),
            "Expected VaultLocked before reading keyfile from disk, got: {res:?}"
        );
    }
}
