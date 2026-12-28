use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::crypto::SecretKey;
use crate::error::VaultError;
use crate::models::VaultMetaInfo;
use crate::storage::VaultDb;

pub mod attachment_cmd;
pub mod entry_cmd;
pub mod health_cmd;
pub mod system_cmd;
pub mod vault_cmd;

pub struct UnlockedSession {
    pub db: VaultDb,
    pub dek: SecretKey,
    pub vault_path: PathBuf,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultStatus {
    pub unlocked: bool,
    pub vault_path: Option<String>,
    pub meta: Option<VaultMetaInfo>,
    pub screen_capture_guard: bool,
}

pub struct AppState {
    session: Mutex<Option<UnlockedSession>>,
    screen_capture_guard: Mutex<bool>,
}

impl Default for AppState {
    fn default() -> Self {
        Self::new()
    }
}

impl AppState {
    pub fn new() -> Self {
        Self {
            session: Mutex::new(None),
            screen_capture_guard: Mutex::new(true),
        }
    }

    pub fn is_unlocked(&self) -> bool {
        self.session
            .lock()
            .map(|guard| guard.is_some())
            .unwrap_or(false)
    }

    pub fn lock(&self) {
        // Recover from a poisoned mutex so `UnlockedSession` (and its `SecretKey` via ZeroizeOnDrop)
        // is always dropped and zeroized even if another thread panicked while holding the lock.
        let mut guard = self.session.lock().unwrap_or_else(|e| e.into_inner());
        let _ = guard.take();
    }

    pub fn set_session(&self, session: UnlockedSession) -> Result<(), VaultError> {
        let mut guard = self
            .session
            .lock()
            .map_err(|_| VaultError::OsError("Lỗi khóa trạng thái phiên két sắt".into()))?;
        *guard = Some(session);
        Ok(())
    }

    pub fn with_session<T, F>(&self, f: F) -> Result<T, VaultError>
    where
        F: FnOnce(&UnlockedSession) -> Result<T, VaultError>,
    {
        let guard = self
            .session
            .lock()
            .map_err(|_| VaultError::OsError("Lỗi khóa trạng thái phiên két sắt".into()))?;
        let session = guard.as_ref().ok_or(VaultError::VaultLocked)?;
        f(session)
    }

    pub fn screen_capture_guard(&self) -> bool {
        self.screen_capture_guard
            .lock()
            .map(|g| *g)
            .unwrap_or(true)
    }

    pub fn set_screen_capture_guard_flag(&self, enabled: bool) {
        if let Ok(mut guard) = self.screen_capture_guard.lock() {
            *guard = enabled;
        }
    }

    pub fn status(&self) -> Result<VaultStatus, VaultError> {
        let guard = self
            .session
            .lock()
            .map_err(|_| VaultError::OsError("Lỗi khóa trạng thái phiên két sắt".into()))?;
        let screen_capture_guard = self.screen_capture_guard();

        match guard.as_ref() {
            Some(session) => {
                let meta = session.db.meta_info()?;
                Ok(VaultStatus {
                    unlocked: true,
                    vault_path: Some(session.vault_path.to_string_lossy().into_owned()),
                    meta: Some(meta),
                    screen_capture_guard,
                })
            }
            None => Ok(VaultStatus {
                unlocked: false,
                vault_path: None,
                meta: None,
                screen_capture_guard,
            }),
        }
    }
}
