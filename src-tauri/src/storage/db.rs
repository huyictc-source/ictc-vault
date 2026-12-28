use std::path::Path;

use chrono::Utc;
use rusqlite::{params, Connection, OpenFlags};
use zeroize::Zeroize;

use crate::crypto::{
    decrypt_aead, derive_kek, encrypt_aead, generate_dek, generate_salt, unwrap_dek, wrap_dek,
    KdfParams, SecretKey,
};
use crate::error::VaultError;
use crate::models::{AuditEvent, EntryCategory, EntryPayload, VaultEntry, VaultMetaInfo};

const FORMAT_VERSION: &str = "ICTCV1";

pub struct VaultDb {
    conn: Connection,
}

fn now_epoch_secs() -> i64 {
    Utc::now().timestamp()
}

fn header_aad(params: &KdfParams, keyfile_required: bool) -> String {
    format!(
        "{FORMAT_VERSION}:m={}:t={}:p={}:kf={}",
        params.m_cost, params.t_cost, params.p_cost, keyfile_required as u8
    )
}

fn entry_aad(entry_id: &str) -> String {
    format!("entry:{entry_id}:v1")
}

fn map_sqlite_err(err: rusqlite::Error) -> VaultError {
    VaultError::StorageError(err.to_string())
}

fn configure_pragmas(conn: &Connection) -> Result<(), VaultError> {
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA foreign_keys = ON;
         PRAGMA secure_delete = ON;",
    )
    .map_err(map_sqlite_err)
}

fn init_schema(conn: &Connection) -> Result<(), VaultError> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS vault_meta (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            format_version TEXT NOT NULL,
            m_cost INTEGER NOT NULL,
            t_cost INTEGER NOT NULL,
            p_cost INTEGER NOT NULL,
            salt BLOB NOT NULL,
            wrapped_dek BLOB NOT NULL,
            wrapped_dek_nonce BLOB NOT NULL,
            keyfile_required INTEGER NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS entries (
            id TEXT PRIMARY KEY,
            category TEXT NOT NULL,
            ciphertext BLOB NOT NULL,
            nonce BLOB NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            deleted_at INTEGER
        );

        CREATE TABLE IF NOT EXISTS attachments (
            id TEXT PRIMARY KEY,
            entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
            filename_enc BLOB NOT NULL,
            filename_nonce BLOB NOT NULL,
            mime_enc BLOB NOT NULL,
            mime_nonce BLOB NOT NULL,
            ciphertext BLOB NOT NULL,
            nonce BLOB NOT NULL,
            size_bytes INTEGER NOT NULL,
            sha256_plain TEXT NOT NULL,
            created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS audit_events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            event_type TEXT NOT NULL,
            entry_id TEXT,
            detail TEXT NOT NULL,
            created_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_entries_deleted_at ON entries(deleted_at);
        CREATE INDEX IF NOT EXISTS idx_attachments_entry_id ON attachments(entry_id);
        CREATE INDEX IF NOT EXISTS idx_audit_events_created_at ON audit_events(created_at DESC);",
    )
    .map_err(map_sqlite_err)
}

struct VaultMetaRow {
    format_version: String,
    m_cost: i64,
    t_cost: i64,
    p_cost: i64,
    salt: Vec<u8>,
    wrapped_dek: Vec<u8>,
    wrapped_dek_nonce: Vec<u8>,
    keyfile_required: i64,
}

struct RawEntryRow {
    id: String,
    category: String,
    ciphertext: Vec<u8>,
    nonce: Vec<u8>,
    created_at: i64,
    updated_at: i64,
    deleted_at: Option<i64>,
}

fn decrypt_entry_row(dek: &SecretKey, row: RawEntryRow) -> Result<VaultEntry, VaultError> {
    let nonce_arr: [u8; 12] = row
        .nonce
        .try_into()
        .map_err(|_| VaultError::CryptoError("Độ dài nonce bản ghi không hợp lệ".into()))?;
    let aad = entry_aad(&row.id);
    let mut plaintext = decrypt_aead(dek, &row.ciphertext, &nonce_arr, aad.as_bytes())?;
    let payload_res = serde_json::from_slice::<EntryPayload>(&plaintext);
    plaintext.zeroize();

    let payload = payload_res
        .map_err(|e| VaultError::StorageError(format!("Giải mã JSON bản ghi thất bại: {e}")))?;
    let category = EntryCategory::from_str(&row.category)?;
    if category != payload.data.category() {
        return Err(VaultError::CryptoError(
            "Dữ liệu phân loại bản ghi không khớp".into(),
        ));
    }

    Ok(VaultEntry {
        id: row.id,
        category,
        payload,
        created_at: row.created_at,
        updated_at: row.updated_at,
        deleted_at: row.deleted_at,
    })
}

impl VaultDb {
    pub(crate) fn conn(&self) -> &Connection {
        &self.conn
    }

    pub fn create_new(
        path: &Path,
        password: &str,
        keyfile: Option<&[u8]>,
    ) -> Result<(Self, SecretKey), VaultError> {
        if path.exists() {
            return Err(VaultError::VaultAlreadyExists);
        }
        if password.is_empty() {
            return Err(VaultError::InvalidInput(
                "Mật khẩu chính không được để trống".into(),
            ));
        }

        if let Some(parent) = path.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent).map_err(|e| {
                    VaultError::StorageError(format!("Không thể tạo thư mục lưu két sắt: {e}"))
                })?;
            }
        }

        let conn = Connection::open_with_flags(
            path,
            OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE,
        )
        .map_err(map_sqlite_err)?;

        configure_pragmas(&conn)?;
        init_schema(&conn)?;

        let params = KdfParams::default();
        let salt = generate_salt();
        let dek = generate_dek();
        let keyfile_required = keyfile.is_some();

        let kek = derive_kek(password, keyfile, &salt, &params)?;
        let aad = header_aad(&params, keyfile_required);
        let (wrapped_dek, wrapped_dek_nonce) = wrap_dek(&kek, &dek, aad.as_bytes())?;

        let now = now_epoch_secs();
        conn.execute(
            "INSERT INTO vault_meta (
                id, format_version, m_cost, t_cost, p_cost,
                salt, wrapped_dek, wrapped_dek_nonce,
                keyfile_required, created_at, updated_at
            ) VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            params![
                FORMAT_VERSION,
                i64::from(params.m_cost),
                i64::from(params.t_cost),
                i64::from(params.p_cost),
                salt.as_slice(),
                wrapped_dek.as_slice(),
                wrapped_dek_nonce.as_slice(),
                i64::from(keyfile_required),
                now,
                now,
            ],
        )
        .map_err(map_sqlite_err)?;

        let db = Self { conn };
        db.record_audit("vault_created", None, "Khởi tạo két sắt mới")?;

        Ok((db, dek))
    }

    pub fn open_and_unlock(
        path: &Path,
        password: &str,
        keyfile: Option<&[u8]>,
    ) -> Result<(Self, SecretKey), VaultError> {
        if !path.exists() {
            return Err(VaultError::VaultNotFound);
        }

        let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE)
            .map_err(map_sqlite_err)?;
        configure_pragmas(&conn)?;

        let meta_row = conn
            .query_row(
                "SELECT format_version, m_cost, t_cost, p_cost, salt, wrapped_dek, wrapped_dek_nonce, keyfile_required
                 FROM vault_meta WHERE id = 1",
                [],
                |row| {
                    Ok(VaultMetaRow {
                        format_version: row.get(0)?,
                        m_cost: row.get(1)?,
                        t_cost: row.get(2)?,
                        p_cost: row.get(3)?,
                        salt: row.get(4)?,
                        wrapped_dek: row.get(5)?,
                        wrapped_dek_nonce: row.get(6)?,
                        keyfile_required: row.get(7)?,
                    })
                },
            )
            .map_err(|e| VaultError::StorageError(format!("Không đọc được header két sắt: {e}")))?;

        if meta_row.format_version != FORMAT_VERSION {
            return Err(VaultError::StorageError(format!(
                "Phiên bản định dạng két sắt không được hỗ trợ: {}",
                meta_row.format_version
            )));
        }

        let params = KdfParams {
            m_cost: u32::try_from(meta_row.m_cost)
                .map_err(|_| VaultError::StorageError("Tham số m_cost không hợp lệ".into()))?,
            t_cost: u32::try_from(meta_row.t_cost)
                .map_err(|_| VaultError::StorageError("Tham số t_cost không hợp lệ".into()))?,
            p_cost: u32::try_from(meta_row.p_cost)
                .map_err(|_| VaultError::StorageError("Tham số p_cost không hợp lệ".into()))?,
        };
        params.validate()?;

        let salt: [u8; 32] = meta_row
            .salt
            .try_into()
            .map_err(|_| VaultError::StorageError("Độ dài salt không hợp lệ".into()))?;
        let wrapped_dek_nonce: [u8; 12] = meta_row
            .wrapped_dek_nonce
            .try_into()
            .map_err(|_| VaultError::StorageError("Độ dài nonce DEK không hợp lệ".into()))?;
        let keyfile_required = meta_row.keyfile_required != 0;

        let db = Self { conn };

        if keyfile_required != keyfile.is_some() {
            db.record_audit(
                "unlock_fail",
                None,
                "Thiếu hoặc không khớp yêu cầu tệp khóa (keyfile)",
            )?;
            return Err(VaultError::InvalidCredentials);
        }

        let kek = derive_kek(password, keyfile, &salt, &params)?;
        let aad = header_aad(&params, keyfile_required);

        match unwrap_dek(&kek, &meta_row.wrapped_dek, &wrapped_dek_nonce, aad.as_bytes()) {
            Ok(dek) => {
                db.record_audit("unlock_ok", None, "Mở khóa két sắt thành công")?;
                Ok((db, dek))
            }
            Err(_) => {
                db.record_audit("unlock_fail", None, "Sai mật khẩu chính hoặc tệp khóa")?;
                Err(VaultError::InvalidCredentials)
            }
        }
    }

    pub fn change_master_password(
        &self,
        dek: &SecretKey,
        new_password: &str,
        new_keyfile: Option<&[u8]>,
    ) -> Result<(), VaultError> {
        if new_password.is_empty() {
            return Err(VaultError::InvalidInput(
                "Mật khẩu chính mới không được để trống".into(),
            ));
        }

        let params = KdfParams::default();
        let new_salt = generate_salt();
        let keyfile_required = new_keyfile.is_some();

        let new_kek = derive_kek(new_password, new_keyfile, &new_salt, &params)?;
        let aad = header_aad(&params, keyfile_required);
        let (wrapped_dek, wrapped_dek_nonce) = wrap_dek(&new_kek, dek, aad.as_bytes())?;

        let now = now_epoch_secs();
        let updated = self
            .conn()
            .execute(
                "UPDATE vault_meta
                 SET m_cost = ?1, t_cost = ?2, p_cost = ?3,
                     salt = ?4, wrapped_dek = ?5, wrapped_dek_nonce = ?6,
                     keyfile_required = ?7, updated_at = ?8
                 WHERE id = 1",
                params![
                    i64::from(params.m_cost),
                    i64::from(params.t_cost),
                    i64::from(params.p_cost),
                    new_salt.as_slice(),
                    wrapped_dek.as_slice(),
                    wrapped_dek_nonce.as_slice(),
                    i64::from(keyfile_required),
                    now,
                ],
            )
            .map_err(map_sqlite_err)?;

        if updated != 1 {
            return Err(VaultError::StorageError(
                "Không thể cập nhật header két sắt".into(),
            ));
        }

        self.record_audit(
            "master_password_changed",
            None,
            "Đã thay đổi mật khẩu chính và bọc lại DEK",
        )?;
        Ok(())
    }

    pub fn meta_info(&self) -> Result<VaultMetaInfo, VaultError> {
        self.conn()
            .query_row(
                "SELECT format_version, keyfile_required, created_at, updated_at
                 FROM vault_meta WHERE id = 1",
                [],
                |row| {
                    let kf: i64 = row.get(1)?;
                    Ok(VaultMetaInfo {
                        format_version: row.get(0)?,
                        keyfile_required: kf != 0,
                        created_at: row.get(2)?,
                        updated_at: row.get(3)?,
                    })
                },
            )
            .map_err(map_sqlite_err)
    }

    pub fn upsert_entry(&self, dek: &SecretKey, entry: &VaultEntry) -> Result<(), VaultError> {
        if entry.id.trim().is_empty() {
            return Err(VaultError::InvalidInput(
                "ID bản ghi không được để trống".into(),
            ));
        }
        if entry.category != entry.payload.data.category() {
            return Err(VaultError::InvalidInput(
                "Danh mục bản ghi không khớp với loại dữ liệu".into(),
            ));
        }

        let mut plaintext = serde_json::to_vec(&entry.payload)
            .map_err(|e| VaultError::StorageError(format!("Tuần tự hóa bản ghi thất bại: {e}")))?;
        let aad = entry_aad(&entry.id);
        let enc_result = encrypt_aead(dek, &plaintext, aad.as_bytes());
        plaintext.zeroize();
        let (ciphertext, nonce) = enc_result?;

        self.conn()
            .execute(
                "INSERT INTO entries (id, category, ciphertext, nonce, created_at, updated_at, deleted_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                 ON CONFLICT(id) DO UPDATE SET
                    category = excluded.category,
                    ciphertext = excluded.ciphertext,
                    nonce = excluded.nonce,
                    updated_at = excluded.updated_at,
                    deleted_at = excluded.deleted_at",
                params![
                    entry.id,
                    entry.category.as_str(),
                    ciphertext.as_slice(),
                    nonce.as_slice(),
                    entry.created_at,
                    entry.updated_at,
                    entry.deleted_at,
                ],
            )
            .map_err(map_sqlite_err)?;

        Ok(())
    }

    pub fn entry_exists(&self, id: &str) -> Result<bool, VaultError> {
        let exists: i64 = self
            .conn()
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM entries WHERE id = ?1)",
                params![id],
                |r| r.get(0),
            )
            .map_err(map_sqlite_err)?;
        Ok(exists != 0)
    }

    pub fn get_entry(&self, dek: &SecretKey, id: &str) -> Result<VaultEntry, VaultError> {
        let row = self
            .conn()
            .query_row(
                "SELECT id, category, ciphertext, nonce, created_at, updated_at, deleted_at
                 FROM entries WHERE id = ?1",
                params![id],
                |r| {
                    Ok(RawEntryRow {
                        id: r.get(0)?,
                        category: r.get(1)?,
                        ciphertext: r.get(2)?,
                        nonce: r.get(3)?,
                        created_at: r.get(4)?,
                        updated_at: r.get(5)?,
                        deleted_at: r.get(6)?,
                    })
                },
            )
            .map_err(|e| match e {
                rusqlite::Error::QueryReturnedNoRows => {
                    VaultError::StorageError(format!("Không tìm thấy bản ghi: {id}"))
                }
                other => map_sqlite_err(other),
            })?;

        decrypt_entry_row(dek, row)
    }

    pub fn list_entries(
        &self,
        dek: &SecretKey,
        include_deleted: bool,
    ) -> Result<Vec<VaultEntry>, VaultError> {
        let sql = if include_deleted {
            "SELECT id, category, ciphertext, nonce, created_at, updated_at, deleted_at
             FROM entries ORDER BY updated_at DESC, id ASC"
        } else {
            "SELECT id, category, ciphertext, nonce, created_at, updated_at, deleted_at
             FROM entries WHERE deleted_at IS NULL ORDER BY updated_at DESC, id ASC"
        };

        let mut stmt = self.conn().prepare(sql).map_err(map_sqlite_err)?;
        let rows = stmt
            .query_map([], |r| {
                Ok(RawEntryRow {
                    id: r.get(0)?,
                    category: r.get(1)?,
                    ciphertext: r.get(2)?,
                    nonce: r.get(3)?,
                    created_at: r.get(4)?,
                    updated_at: r.get(5)?,
                    deleted_at: r.get(6)?,
                })
            })
            .map_err(map_sqlite_err)?;

        let mut entries = Vec::new();
        for row_res in rows {
            let row = row_res.map_err(map_sqlite_err)?;
            entries.push(decrypt_entry_row(dek, row)?);
        }
        Ok(entries)
    }

    pub fn soft_delete_entry(&self, id: &str) -> Result<(), VaultError> {
        let now = now_epoch_secs();
        let affected = self
            .conn()
            .execute(
                "UPDATE entries SET deleted_at = ?1, updated_at = ?1 WHERE id = ?2",
                params![now, id],
            )
            .map_err(map_sqlite_err)?;
        if affected == 0 {
            return Err(VaultError::StorageError(format!(
                "Không tìm thấy bản ghi để chuyển vào thùng rác: {id}"
            )));
        }
        Ok(())
    }

    pub fn restore_entry(&self, id: &str) -> Result<(), VaultError> {
        let now = now_epoch_secs();
        let affected = self
            .conn()
            .execute(
                "UPDATE entries SET deleted_at = NULL, updated_at = ?1 WHERE id = ?2",
                params![now, id],
            )
            .map_err(map_sqlite_err)?;
        if affected == 0 {
            return Err(VaultError::StorageError(format!(
                "Không tìm thấy bản ghi để khôi phục: {id}"
            )));
        }
        Ok(())
    }

    pub fn purge_entry(&self, id: &str) -> Result<(), VaultError> {
        let affected = self
            .conn()
            .execute("DELETE FROM entries WHERE id = ?1", params![id])
            .map_err(map_sqlite_err)?;
        if affected == 0 {
            return Err(VaultError::StorageError(format!(
                "Không tìm thấy bản ghi để xóa vĩnh viễn: {id}"
            )));
        }
        Ok(())
    }

    pub fn record_audit(
        &self,
        event_type: &str,
        entry_id: Option<&str>,
        detail: &str,
    ) -> Result<(), VaultError> {
        let now = now_epoch_secs();
        self.conn()
            .execute(
                "INSERT INTO audit_events (event_type, entry_id, detail, created_at)
                 VALUES (?1, ?2, ?3, ?4)",
                params![event_type, entry_id, detail, now],
            )
            .map_err(map_sqlite_err)?;
        Ok(())
    }

    pub fn list_audit_events(&self, limit: usize) -> Result<Vec<AuditEvent>, VaultError> {
        let limit_i64 = i64::try_from(limit).unwrap_or(i64::MAX);
        let mut stmt = self
            .conn()
            .prepare(
                "SELECT id, event_type, entry_id, detail, created_at
                 FROM audit_events ORDER BY id DESC LIMIT ?1",
            )
            .map_err(map_sqlite_err)?;
        let rows = stmt
            .query_map(params![limit_i64], |r| {
                Ok(AuditEvent {
                    id: r.get(0)?,
                    event_type: r.get(1)?,
                    entry_id: r.get(2)?,
                    detail: r.get(3)?,
                    created_at: r.get(4)?,
                })
            })
            .map_err(map_sqlite_err)?;

        let mut events = Vec::new();
        for row_res in rows {
            events.push(row_res.map_err(map_sqlite_err)?);
        }
        Ok(events)
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use uuid::Uuid;

    use super::*;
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

        fn path(&self) -> &Path {
            &self.path
        }
    }

    impl Drop for TempVaultPath {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.path);
            let wal = PathBuf::from(format!("{}-wal", self.path.display()));
            let shm = PathBuf::from(format!("{}-shm", self.path.display()));
            let _ = std::fs::remove_file(wal);
            let _ = std::fs::remove_file(shm);
        }
    }

    fn sample_entries() -> Vec<VaultEntry> {
        let now = 1_700_000_000;
        vec![
            VaultEntry {
                id: "entry-gov-1".into(),
                category: EntryCategory::GovAccount,
                payload: EntryPayload {
                    title: "Cổng DVC Quốc Gia — Quản trị".into(),
                    favorite: true,
                    tags: vec!["dvc".into(), "quantri".into()],
                    expires_at: Some("2027-12-31".into()),
                    notes: "Ghi chú bí mật GOV_NOTE_SECRET_991".into(),
                    data: EntryData::GovAccount {
                        system_type: "Dịch vụ công".into(),
                        url: "https://dichvucong.gov.vn".into(),
                        username: "admin_ictc_secret".into(),
                        password: "SUPER_SECRET_GOV_PASS_!@#123".into(),
                        totp_secret: Some("JBSWY3DPEHPK3PXP".into()),
                        unit_role: "Quản trị viên".into(),
                    },
                },
                created_at: now,
                updated_at: now,
                deleted_at: None,
            },
            VaultEntry {
                id: "entry-pin-2".into(),
                category: EntryCategory::PinToken,
                payload: EntryPayload {
                    title: "USB Token VGCA — Lãnh đạo".into(),
                    favorite: false,
                    tags: vec!["token".into(), "vgca".into()],
                    expires_at: Some("2028-06-30".into()),
                    notes: "Token cất tủ sắt".into(),
                    data: EntryData::PinToken {
                        device_name: "SafeNet eToken 5110".into(),
                        pin: "94827163".into(),
                        puk: "PUK_SECRET_882211".into(),
                        serial_number: "SN-VGCA-001122".into(),
                        provider: "Ban Cơ yếu Chính phủ".into(),
                        issued_at: Some("2025-01-15".into()),
                    },
                },
                created_at: now + 1,
                updated_at: now + 1,
                deleted_at: None,
            },
            VaultEntry {
                id: "entry-api-3".into(),
                category: EntryCategory::ApiKey,
                payload: EntryPayload {
                    title: "LGSP Production Gateway".into(),
                    favorite: true,
                    tags: vec!["lgsp".into(), "prod".into()],
                    expires_at: None,
                    notes: "Chỉ dùng trên máy chủ tích hợp".into(),
                    data: EntryData::ApiKey {
                        service_name: "LGSP API".into(),
                        environment: "production".into(),
                        endpoint_url: "https://lgsp.ictc.gov.vn/v1".into(),
                        api_key: "ictc_live_api_key_ABCDEF123456".into(),
                        secret_key: "ictc_live_secret_key_ZYXWVU987654".into(),
                        scopes: "read:citizen write:dossier".into(),
                    },
                },
                created_at: now + 2,
                updated_at: now + 2,
                deleted_at: None,
            },
            VaultEntry {
                id: "entry-note-4".into(),
                category: EntryCategory::SecureNote,
                payload: EntryPayload {
                    title: "Quy trình khôi phục phòng máy chủ".into(),
                    favorite: false,
                    tags: vec!["dr".into()],
                    expires_at: None,
                    notes: "Bản cập nhật Q4".into(),
                    data: EntryData::SecureNote {
                        content_markdown: "# Khôi phục\nMã két sắt dự phòng: DR_CODE_774499".into(),
                    },
                },
                created_at: now + 3,
                updated_at: now + 3,
                deleted_at: None,
            },
        ]
    }

    #[test]
    fn test_create_unlock_wrong_password_and_keyfile() {
        let tmp = TempVaultPath::new("test_unlock_auth");
        let keyfile = b"ictc-secret-keyfile-bytes-2026";

        let (db, _dek) = VaultDb::create_new(tmp.path(), "CorrectMasterPass!2026", Some(keyfile))
            .expect("create_new should succeed");
        let meta = db.meta_info().expect("meta_info should succeed");
        assert_eq!(meta.format_version, "ICTCV1");
        assert!(meta.keyfile_required);
        drop(db);

        // Wrong password with right keyfile -> InvalidCredentials + unlock_fail audit
        let err_pw = VaultDb::open_and_unlock(tmp.path(), "WrongPassword", Some(keyfile));
        assert!(
            matches!(err_pw, Err(VaultError::InvalidCredentials)),
            "Expected InvalidCredentials for wrong password, got: {:?}",
            err_pw.err()
        );

        // Missing keyfile with right password -> InvalidCredentials + unlock_fail audit
        let err_no_kf = VaultDb::open_and_unlock(tmp.path(), "CorrectMasterPass!2026", None);
        assert!(
            matches!(err_no_kf, Err(VaultError::InvalidCredentials)),
            "Expected InvalidCredentials for missing keyfile, got: {:?}",
            err_no_kf.err()
        );

        // Wrong keyfile with right password -> InvalidCredentials + unlock_fail audit
        let err_wrong_kf = VaultDb::open_and_unlock(
            tmp.path(),
            "CorrectMasterPass!2026",
            Some(b"wrong-keyfile-bytes"),
        );
        assert!(
            matches!(err_wrong_kf, Err(VaultError::InvalidCredentials)),
            "Expected InvalidCredentials for wrong keyfile, got: {:?}",
            err_wrong_kf.err()
        );

        // Correct password + correct keyfile -> succeeds and shows 3 unlock_fail rows in audit_events
        let (db_ok, _dek_ok) =
            VaultDb::open_and_unlock(tmp.path(), "CorrectMasterPass!2026", Some(keyfile))
                .expect("open_and_unlock with valid credentials should succeed");

        let events = db_ok
            .list_audit_events(20)
            .expect("list_audit_events should succeed");
        let fail_count = events
            .iter()
            .filter(|e| e.event_type == "unlock_fail")
            .count();
        assert_eq!(
            fail_count, 3,
            "Expected 3 unlock_fail audit events, got {fail_count}: {events:?}"
        );
    }

    #[test]
    fn test_crud_4_categories_and_no_plaintext_on_disk() {
        let tmp = TempVaultPath::new("test_crud_plaintext");
        let (db, dek) =
            VaultDb::create_new(tmp.path(), "StrongPass!CRUD", None).expect("create_new");

        let entries = sample_entries();
        for entry in &entries {
            db.upsert_entry(&dek, entry).expect("upsert_entry");
        }

        // Verify list_entries returns all 4
        let listed = db.list_entries(&dek, false).expect("list_entries");
        assert_eq!(listed.len(), 4);

        // Verify get_entry for each
        for entry in &entries {
            let fetched = db.get_entry(&dek, &entry.id).expect("get_entry");
            assert_eq!(fetched.id, entry.id);
            assert_eq!(fetched.category, entry.category);
            assert_eq!(fetched.payload, entry.payload);
        }

        // Soft delete one entry
        db.soft_delete_entry("entry-pin-2")
            .expect("soft_delete_entry");
        let active = db.list_entries(&dek, false).expect("list active");
        assert_eq!(active.len(), 3);
        let all_incl = db.list_entries(&dek, true).expect("list include_deleted");
        assert_eq!(all_incl.len(), 4);
        assert!(all_incl
            .iter()
            .find(|e| e.id == "entry-pin-2")
            .unwrap()
            .deleted_at
            .is_some());

        // Restore entry
        db.restore_entry("entry-pin-2").expect("restore_entry");
        let after_restore = db.list_entries(&dek, false).expect("list after restore");
        assert_eq!(after_restore.len(), 4);

        // Purge entry
        db.purge_entry("entry-note-4").expect("purge_entry");
        let after_purge = db.list_entries(&dek, true).expect("list after purge");
        assert_eq!(after_purge.len(), 3);

        // Flush WAL to main DB file before inspecting raw bytes on disk
        db.conn()
            .execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")
            .expect("wal_checkpoint");
        drop(db);

        let raw_bytes = std::fs::read(tmp.path()).expect("read raw vault bytes");
        let secrets = [
            "SUPER_SECRET_GOV_PASS_!@#123",
            "GOV_NOTE_SECRET_991",
            "admin_ictc_secret",
            "Cổng DVC Quốc Gia",
            "94827163",
            "PUK_SECRET_882211",
            "ictc_live_api_key_ABCDEF123456",
            "ictc_live_secret_key_ZYXWVU987654",
            "DR_CODE_774499",
            "Quy trình khôi phục phòng máy chủ",
        ];

        for secret in secrets {
            let needle = secret.as_bytes();
            let found = raw_bytes.windows(needle.len()).any(|w| w == needle);
            assert!(
                !found,
                "Plaintext secret '{secret}' was found on disk in .ictcvault!"
            );
        }
    }

    #[test]
    fn test_change_master_password_re_wraps_dek_only() {
        let tmp = TempVaultPath::new("test_change_pw");
        let (db, dek) =
            VaultDb::create_new(tmp.path(), "OldMasterPass!1", None).expect("create_new");

        let entries = sample_entries();
        for entry in &entries {
            db.upsert_entry(&dek, entry).expect("upsert_entry");
        }

        let new_keyfile = b"new-keyfile-entropy-999";
        db.change_master_password(&dek, "NewMasterPass!2", Some(new_keyfile))
            .expect("change_master_password");
        let meta = db.meta_info().expect("meta_info");
        assert!(meta.keyfile_required);
        drop(db);

        // Old password must fail
        let old_res = VaultDb::open_and_unlock(tmp.path(), "OldMasterPass!1", None);
        assert!(matches!(old_res, Err(VaultError::InvalidCredentials)));

        // New password without keyfile must fail
        let no_kf_res = VaultDb::open_and_unlock(tmp.path(), "NewMasterPass!2", None);
        assert!(matches!(no_kf_res, Err(VaultError::InvalidCredentials)));

        // New password + new keyfile unlocks and decrypts all entries intact
        let (db2, dek2) =
            VaultDb::open_and_unlock(tmp.path(), "NewMasterPass!2", Some(new_keyfile))
                .expect("open_and_unlock with new credentials");
        assert_eq!(dek2.as_bytes(), dek.as_bytes());

        let listed = db2.list_entries(&dek2, false).expect("list_entries");
        assert_eq!(listed.len(), entries.len());
        for entry in &entries {
            let fetched = db2.get_entry(&dek2, &entry.id).expect("get_entry");
            assert_eq!(fetched.payload, entry.payload);
        }
    }

    #[test]
    fn test_row_swap_tampering_detected() {
        let tmp = TempVaultPath::new("test_row_swap");
        let (db, dek) =
            VaultDb::create_new(tmp.path(), "TamperTestPass!1", None).expect("create_new");

        let entries = sample_entries();
        db.upsert_entry(&dek, &entries[0]).expect("upsert 0");
        db.upsert_entry(&dek, &entries[1]).expect("upsert 1");

        // Directly swap ciphertext & nonce between row 0 and row 1 in SQLite
        let (ct0, nonce0): (Vec<u8>, Vec<u8>) = db
            .conn()
            .query_row(
                "SELECT ciphertext, nonce FROM entries WHERE id = ?1",
                [&entries[0].id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .expect("select row 0");
        let (ct1, nonce1): (Vec<u8>, Vec<u8>) = db
            .conn()
            .query_row(
                "SELECT ciphertext, nonce FROM entries WHERE id = ?1",
                [&entries[1].id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .expect("select row 1");

        db.conn()
            .execute(
                "UPDATE entries SET ciphertext = ?1, nonce = ?2 WHERE id = ?3",
                rusqlite::params![ct1, nonce1, &entries[0].id],
            )
            .expect("swap into row 0");
        db.conn()
            .execute(
                "UPDATE entries SET ciphertext = ?1, nonce = ?2 WHERE id = ?3",
                rusqlite::params![ct0, nonce0, &entries[1].id],
            )
            .expect("swap into row 1");

        // get_entry and list_entries MUST fail with CryptoError due to AAD mismatch
        let get_err = db.get_entry(&dek, &entries[0].id);
        assert!(
            matches!(get_err, Err(VaultError::CryptoError(_))),
            "Expected CryptoError on row-swapped get_entry, got: {get_err:?}"
        );

        let list_err = db.list_entries(&dek, false);
        assert!(
            matches!(list_err, Err(VaultError::CryptoError(_))),
            "Expected CryptoError on row-swapped list_entries, got: {list_err:?}"
        );
    }

    #[test]
    fn test_category_column_tampering_rejected() {
        let tmp = TempVaultPath::new("test_category_tamper");
        let (db, dek) =
            VaultDb::create_new(tmp.path(), "CatTamperPass!1", None).expect("create_new");

        let entries = sample_entries();
        db.upsert_entry(&dek, &entries[0]).expect("upsert 0");

        // Tamper with entries.category column directly in SQLite
        db.conn()
            .execute(
                "UPDATE entries SET category = 'secure_note' WHERE id = ?1",
                [&entries[0].id],
            )
            .expect("tamper category column");

        let get_err = db.get_entry(&dek, &entries[0].id);
        assert!(
            matches!(get_err, Err(VaultError::CryptoError(_))),
            "Expected CryptoError on category-tampered get_entry, got: {get_err:?}"
        );

        let list_err = db.list_entries(&dek, false);
        assert!(
            matches!(list_err, Err(VaultError::CryptoError(_))),
            "Expected CryptoError on category-tampered list_entries, got: {list_err:?}"
        );
    }
}
