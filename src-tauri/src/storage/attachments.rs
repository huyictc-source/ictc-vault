use std::fmt::Write as _;

use chrono::Utc;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;
use zeroize::Zeroize;

use crate::crypto::{decrypt_aead, encrypt_aead, SecretKey};
use crate::error::VaultError;
use crate::storage::db::VaultDb;

pub const MAX_ATTACHMENT_BYTES: usize = 10_485_760;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AttachmentMeta {
    pub id: String,
    pub entry_id: String,
    pub filename: String,
    pub mime: String,
    pub size_bytes: u64,
    pub sha256_plain: String,
    pub created_at: i64,
}

fn filename_aad(entry_id: &str, id: &str) -> String {
    format!("attachment:{entry_id}:{id}:filename")
}

fn mime_aad(entry_id: &str, id: &str) -> String {
    format!("attachment:{entry_id}:{id}:mime")
}

fn body_aad(entry_id: &str, id: &str) -> String {
    format!("attachment:{entry_id}:{id}:body")
}

fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(64);
    for b in digest {
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

fn map_sqlite_err(err: rusqlite::Error) -> VaultError {
    VaultError::StorageError(err.to_string())
}

fn decrypt_utf8_field(
    dek: &SecretKey,
    ciphertext: &[u8],
    nonce: Vec<u8>,
    aad: &str,
    field_label: &str,
) -> Result<String, VaultError> {
    let nonce_arr: [u8; 12] = nonce.try_into().map_err(|_| {
        VaultError::CryptoError(format!("Độ dài nonce {field_label} không hợp lệ"))
    })?;
    let plain = decrypt_aead(dek, ciphertext, &nonce_arr, aad.as_bytes())?;
    String::from_utf8(plain).map_err(|e| {
        let mut bad_bytes = e.into_bytes();
        bad_bytes.zeroize();
        VaultError::StorageError(format!("Giải mã UTF-8 {field_label} thất bại"))
    })
}

struct RawAttachmentMetaRow {
    id: String,
    entry_id: String,
    filename_enc: Vec<u8>,
    filename_nonce: Vec<u8>,
    mime_enc: Vec<u8>,
    mime_nonce: Vec<u8>,
    size_bytes: i64,
    sha256_plain: String,
    created_at: i64,
}

fn decrypt_meta_row(dek: &SecretKey, row: RawAttachmentMetaRow) -> Result<AttachmentMeta, VaultError> {
    let filename = decrypt_utf8_field(
        dek,
        &row.filename_enc,
        row.filename_nonce,
        &filename_aad(&row.entry_id, &row.id),
        "tên tệp đính kèm",
    )?;
    let mime = decrypt_utf8_field(
        dek,
        &row.mime_enc,
        row.mime_nonce,
        &mime_aad(&row.entry_id, &row.id),
        "MIME tệp đính kèm",
    )?;
    let size_bytes = u64::try_from(row.size_bytes).map_err(|_| {
        VaultError::StorageError("Kích thước tệp đính kèm lưu trữ không hợp lệ".into())
    })?;

    Ok(AttachmentMeta {
        id: row.id,
        entry_id: row.entry_id,
        filename,
        mime,
        size_bytes,
        sha256_plain: row.sha256_plain,
        created_at: row.created_at,
    })
}

pub fn add_attachment(
    db: &VaultDb,
    dek: &SecretKey,
    entry_id: &str,
    filename: &str,
    mime: &str,
    bytes: &[u8],
) -> Result<AttachmentMeta, VaultError> {
    if bytes.len() > MAX_ATTACHMENT_BYTES {
        return Err(VaultError::AttachmentTooLarge);
    }
    if entry_id.trim().is_empty() {
        return Err(VaultError::InvalidInput(
            "ID bản ghi không được để trống".into(),
        ));
    }
    if filename.trim().is_empty() {
        return Err(VaultError::InvalidInput(
            "Tên tệp đính kèm không được để trống".into(),
        ));
    }

    let id = Uuid::new_v4().to_string();
    let sha256_plain = sha256_hex(bytes);
    let created_at = Utc::now().timestamp();
    let size_bytes = bytes.len() as u64;
    let size_bytes_i64 = i64::try_from(size_bytes)
        .map_err(|_| VaultError::StorageError("Kích thước tệp đính kèm vượt giới hạn".into()))?;

    let (filename_enc, filename_nonce) = encrypt_aead(
        dek,
        filename.as_bytes(),
        filename_aad(entry_id, &id).as_bytes(),
    )?;
    let (mime_enc, mime_nonce) =
        encrypt_aead(dek, mime.as_bytes(), mime_aad(entry_id, &id).as_bytes())?;
    let (ciphertext, nonce) = encrypt_aead(dek, bytes, body_aad(entry_id, &id).as_bytes())?;

    db.conn()
        .execute(
            "INSERT INTO attachments (
                id, entry_id, filename_enc, filename_nonce,
                mime_enc, mime_nonce, ciphertext, nonce,
                size_bytes, sha256_plain, created_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            params![
                id,
                entry_id,
                filename_enc.as_slice(),
                filename_nonce.as_slice(),
                mime_enc.as_slice(),
                mime_nonce.as_slice(),
                ciphertext.as_slice(),
                nonce.as_slice(),
                size_bytes_i64,
                sha256_plain,
                created_at,
            ],
        )
        .map_err(map_sqlite_err)?;

    Ok(AttachmentMeta {
        id,
        entry_id: entry_id.to_string(),
        filename: filename.to_string(),
        mime: mime.to_string(),
        size_bytes,
        sha256_plain,
        created_at,
    })
}

pub fn list_attachments(
    db: &VaultDb,
    dek: &SecretKey,
    entry_id: &str,
) -> Result<Vec<AttachmentMeta>, VaultError> {
    let mut stmt = db
        .conn()
        .prepare(
            "SELECT id, entry_id, filename_enc, filename_nonce,
                    mime_enc, mime_nonce, size_bytes, sha256_plain, created_at
             FROM attachments
             WHERE entry_id = ?1
             ORDER BY created_at DESC, id ASC",
        )
        .map_err(map_sqlite_err)?;

    let rows = stmt
        .query_map(params![entry_id], |r| {
            Ok(RawAttachmentMetaRow {
                id: r.get(0)?,
                entry_id: r.get(1)?,
                filename_enc: r.get(2)?,
                filename_nonce: r.get(3)?,
                mime_enc: r.get(4)?,
                mime_nonce: r.get(5)?,
                size_bytes: r.get(6)?,
                sha256_plain: r.get(7)?,
                created_at: r.get(8)?,
            })
        })
        .map_err(map_sqlite_err)?;

    let mut result = Vec::new();
    for row_res in rows {
        let row = row_res.map_err(map_sqlite_err)?;
        result.push(decrypt_meta_row(dek, row)?);
    }
    Ok(result)
}

pub fn get_attachment_bytes(
    db: &VaultDb,
    dek: &SecretKey,
    attachment_id: &str,
) -> Result<(AttachmentMeta, Vec<u8>), VaultError> {
    let (meta_row, ciphertext, nonce) = db
        .conn()
        .query_row(
            "SELECT id, entry_id, filename_enc, filename_nonce,
                    mime_enc, mime_nonce, size_bytes, sha256_plain, created_at,
                    ciphertext, nonce
             FROM attachments
             WHERE id = ?1",
            params![attachment_id],
            |r| {
                let meta_row = RawAttachmentMetaRow {
                    id: r.get(0)?,
                    entry_id: r.get(1)?,
                    filename_enc: r.get(2)?,
                    filename_nonce: r.get(3)?,
                    mime_enc: r.get(4)?,
                    mime_nonce: r.get(5)?,
                    size_bytes: r.get(6)?,
                    sha256_plain: r.get(7)?,
                    created_at: r.get(8)?,
                };
                let ciphertext: Vec<u8> = r.get(9)?;
                let nonce: Vec<u8> = r.get(10)?;
                Ok((meta_row, ciphertext, nonce))
            },
        )
        .map_err(|e| match e {
            rusqlite::Error::QueryReturnedNoRows => {
                VaultError::StorageError(format!("Không tìm thấy tệp đính kèm: {attachment_id}"))
            }
            other => map_sqlite_err(other),
        })?;

    let meta = decrypt_meta_row(dek, meta_row)?;

    let nonce_arr: [u8; 12] = nonce
        .try_into()
        .map_err(|_| VaultError::CryptoError("Độ dài nonce nội dung tệp đính kèm không hợp lệ".into()))?;
    let mut plaintext = decrypt_aead(
        dek,
        &ciphertext,
        &nonce_arr,
        body_aad(&meta.entry_id, &meta.id).as_bytes(),
    )?;

    if plaintext.len() as u64 != meta.size_bytes {
        plaintext.zeroize();
        return Err(VaultError::CryptoError(
            "Kích thước tệp đính kèm giải mã không khớp".into(),
        ));
    }

    let actual_sha256 = sha256_hex(&plaintext);
    if actual_sha256 != meta.sha256_plain {
        plaintext.zeroize();
        return Err(VaultError::CryptoError(
            "Mã kiểm tra SHA-256 tệp đính kèm không khớp".into(),
        ));
    }

    Ok((meta, plaintext))
}

pub fn delete_attachment(db: &VaultDb, attachment_id: &str) -> Result<(), VaultError> {
    let affected = db
        .conn()
        .execute("DELETE FROM attachments WHERE id = ?1", params![attachment_id])
        .map_err(map_sqlite_err)?;
    if affected == 0 {
        return Err(VaultError::StorageError(format!(
            "Không tìm thấy tệp đính kèm để xóa: {attachment_id}"
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    use super::*;
    use crate::models::{EntryCategory, EntryData, EntryPayload, VaultEntry};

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

    fn seed_entry(db: &VaultDb, dek: &SecretKey, id: &str) {
        let entry = VaultEntry {
            id: id.into(),
            category: EntryCategory::SecureNote,
            payload: EntryPayload {
                title: "Hồ sơ đính kèm".into(),
                favorite: false,
                tags: vec![],
                expires_at: None,
                notes: String::new(),
                data: EntryData::SecureNote {
                    content_markdown: "Nội dung".into(),
                },
            },
            created_at: 1_700_000_000,
            updated_at: 1_700_000_000,
            deleted_at: None,
        };
        db.upsert_entry(dek, &entry).expect("seed entry");
    }

    #[test]
    fn test_attachment_encrypt_decrypt_and_reject_over_10mb() {
        let tmp = TempVaultPath::new("test_attachments");
        let (db, dek) = VaultDb::create_new(tmp.path(), "AttachPass!2026", None)
            .expect("create_new should succeed");
        seed_entry(&db, &dek, "entry-att-1");

        // 10 MiB + 1 byte must be rejected before encryption with AttachmentTooLarge
        let oversized = vec![0xABu8; MAX_ATTACHMENT_BYTES + 1];
        let err = add_attachment(
            &db,
            &dek,
            "entry-att-1",
            "too-large.bin",
            "application/octet-stream",
            &oversized,
        );
        assert!(
            matches!(err, Err(VaultError::AttachmentTooLarge)),
            "Expected AttachmentTooLarge, got: {err:?}"
        );

        // Valid attachment encrypts, lists, decrypts with matching SHA-256, and deletes cleanly
        let payload = b"Tai lieu mat ICTC - secret attachment payload 2026";
        let expected_sha = sha256_hex(payload);

        let meta = add_attachment(
            &db,
            &dek,
            "entry-att-1",
            "quyet-dinh-mat.pdf",
            "application/pdf",
            payload,
        )
        .expect("add_attachment should succeed");

        assert_eq!(meta.entry_id, "entry-att-1");
        assert_eq!(meta.filename, "quyet-dinh-mat.pdf");
        assert_eq!(meta.mime, "application/pdf");
        assert_eq!(meta.size_bytes, payload.len() as u64);
        assert_eq!(meta.sha256_plain, expected_sha);

        let listed = list_attachments(&db, &dek, "entry-att-1").expect("list_attachments");
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0], meta);

        let (fetched_meta, decrypted_bytes) =
            get_attachment_bytes(&db, &dek, &meta.id).expect("get_attachment_bytes");
        assert_eq!(fetched_meta, meta);
        assert_eq!(decrypted_bytes, payload);
        assert_eq!(sha256_hex(&decrypted_bytes), meta.sha256_plain);

        // Verify plaintext filename/mime/body are not stored unencrypted on disk
        let raw_db = std::fs::read(tmp.path()).expect("read db file");
        assert!(
            !raw_db
                .windows(b"quyet-dinh-mat.pdf".len())
                .any(|w| w == b"quyet-dinh-mat.pdf"),
            "Filename should be encrypted on disk"
        );
        assert!(
            !raw_db
                .windows(b"secret attachment payload".len())
                .any(|w| w == b"secret attachment payload"),
            "Attachment body should be encrypted on disk"
        );

        // Delete cleanly
        delete_attachment(&db, &meta.id).expect("delete_attachment");
        let after_delete = list_attachments(&db, &dek, "entry-att-1").expect("list after delete");
        assert!(after_delete.is_empty());
        assert!(get_attachment_bytes(&db, &dek, &meta.id).is_err());
    }

    #[test]
    fn test_attachment_sha256_mismatch_is_rejected() {
        let tmp = TempVaultPath::new("test_attachments_sha_mismatch");
        let (db, dek) = VaultDb::create_new(tmp.path(), "AttachPass!2026", None)
            .expect("create_new should succeed");
        seed_entry(&db, &dek, "entry-att-sha");

        let meta = add_attachment(
            &db,
            &dek,
            "entry-att-sha",
            "doc.txt",
            "text/plain",
            b"integrity check payload",
        )
        .expect("add_attachment should succeed");

        // Corrupt stored sha256_plain directly in SQLite
        db.conn()
            .execute(
                "UPDATE attachments SET sha256_plain = ?1 WHERE id = ?2",
                params!["0".repeat(64), meta.id],
            )
            .expect("tamper sha256_plain");

        let err = get_attachment_bytes(&db, &dek, &meta.id);
        assert!(
            matches!(err, Err(VaultError::CryptoError(_))),
            "Expected CryptoError on SHA-256 mismatch, got: {err:?}"
        );
    }

    #[test]
    fn test_attachment_size_and_entry_id_tampering_rejected() {
        let tmp = TempVaultPath::new("test_attachments_tamper");
        let (db, dek) = VaultDb::create_new(tmp.path(), "AttachPass!2026", None)
            .expect("create_new should succeed");
        seed_entry(&db, &dek, "entry-att-a");
        seed_entry(&db, &dek, "entry-att-b");

        let meta = add_attachment(
            &db,
            &dek,
            "entry-att-a",
            "secret.bin",
            "application/octet-stream",
            b"sensitive attachment bytes",
        )
        .expect("add_attachment should succeed");

        // Tamper with size_bytes column
        db.conn()
            .execute(
                "UPDATE attachments SET size_bytes = ?1 WHERE id = ?2",
                params![999i64, meta.id],
            )
            .expect("tamper size_bytes");
        let size_err = get_attachment_bytes(&db, &dek, &meta.id);
        assert!(
            matches!(size_err, Err(VaultError::CryptoError(_))),
            "Expected CryptoError on size_bytes mismatch, got: {size_err:?}"
        );

        // Restore size_bytes, then re-parent attachment to another entry_id
        db.conn()
            .execute(
                "UPDATE attachments SET size_bytes = ?1, entry_id = 'entry-att-b' WHERE id = ?2",
                params![meta.size_bytes as i64, meta.id],
            )
            .expect("tamper entry_id");
        let reparent_err = get_attachment_bytes(&db, &dek, &meta.id);
        assert!(
            matches!(reparent_err, Err(VaultError::CryptoError(_))),
            "Expected CryptoError on entry_id reassignment (AAD mismatch), got: {reparent_err:?}"
        );
    }
}
