use std::fmt::Write as _;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Duration;

use chrono::Utc;
use rusqlite::{backup::Backup, Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::crypto::SecretKey;
use crate::error::VaultError;
use crate::models::{EntryCategory, EntryData, EntryPayload, VaultEntry};
use crate::storage::db::VaultDb;

const UTF8_BOM: &[u8] = &[0xEF, 0xBB, 0xBF];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupResult {
    pub path: String,
    pub sha256: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSummary {
    pub imported: usize,
    pub skipped: usize,
    pub errors: Vec<String>,
}

struct TempBackupGuard {
    path: PathBuf,
    active: bool,
}

impl TempBackupGuard {
    fn new(path: PathBuf) -> Self {
        Self { path, active: true }
    }

    fn disarm(&mut self) {
        self.active = false;
    }
}

impl Drop for TempBackupGuard {
    fn drop(&mut self) {
        if self.active {
            let _ = fs::remove_file(&self.path);
            let _ = fs::remove_file(format!("{}-wal", self.path.display()));
            let _ = fs::remove_file(format!("{}-shm", self.path.display()));
        }
    }
}

fn sha256_and_size_of_file(path: &Path) -> Result<(String, u64), VaultError> {
    let mut file = File::open(path)
        .map_err(|e| VaultError::StorageError(format!("Không thể mở tệp sao lưu để băm: {e}")))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 65_536];
    let mut size_bytes: u64 = 0;

    loop {
        let n = file.read(&mut buf).map_err(|e| {
            VaultError::StorageError(format!("Không thể đọc tệp sao lưu để tính SHA-256: {e}"))
        })?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        size_bytes += n as u64;
    }

    let digest = hasher.finalize();
    let mut hex = String::with_capacity(64);
    for b in digest {
        let _ = write!(&mut hex, "{b:02x}");
    }
    Ok((hex, size_bytes))
}

pub fn create_verified_backup(db: &VaultDb, dest_path: &Path) -> Result<BackupResult, VaultError> {
    if dest_path.as_os_str().is_empty() {
        return Err(VaultError::InvalidInput(
            "Đường dẫn tệp sao lưu không được để trống".into(),
        ));
    }
    if dest_path.is_dir() {
        return Err(VaultError::InvalidInput(
            "Đường dẫn sao lưu không được là thư mục".into(),
        ));
    }

    let parent = dest_path.parent().unwrap_or_else(|| Path::new(""));
    if !parent.as_os_str().is_empty() {
        fs::create_dir_all(parent).map_err(|e| {
            VaultError::StorageError(format!("Không thể tạo thư mục sao lưu: {e}"))
        })?;
    }

    let file_name = dest_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("vault.ictcvault");
    let temp_path = if parent.as_os_str().is_empty() {
        PathBuf::from(format!(".{file_name}.tmp-{}", Uuid::new_v4()))
    } else {
        parent.join(format!(".{file_name}.tmp-{}", Uuid::new_v4()))
    };
    let mut guard = TempBackupGuard::new(temp_path.clone());

    let mut dst_conn = Connection::open_with_flags(
        &temp_path,
        OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_CREATE,
    )
    .map_err(|e| VaultError::StorageError(format!("Không thể mở tệp SQLite sao lưu: {e}")))?;

    {
        let backup = Backup::new(db.conn(), &mut dst_conn).map_err(|e| {
            VaultError::StorageError(format!("Không thể khởi tạo SQLite Online Backup: {e}"))
        })?;
        backup
            .run_to_completion(100, Duration::from_millis(5), None)
            .map_err(|e| {
                VaultError::StorageError(format!("Sao lưu nguyên tử SQLite thất bại: {e}"))
            })?;
    }

    dst_conn
        .close()
        .map_err(|(_, e)| VaultError::StorageError(format!("Không thể đóng tệp sao lưu: {e}")))?;

    // Clean up any temporary WAL/SHM sidecars if SQLite created them during backup.
    let _ = fs::remove_file(format!("{}-wal", temp_path.display()));
    let _ = fs::remove_file(format!("{}-shm", temp_path.display()));

    // Atomically replace destination on same volume (MOVEFILE_REPLACE_EXISTING on Windows,
    // rename(2) on Unix) without deleting the existing backup beforehand.
    fs::rename(&temp_path, dest_path).map_err(|e| {
        VaultError::StorageError(format!("Không thể hoàn tất tệp sao lưu đích: {e}"))
    })?;
    guard.disarm();

    // Clean up any stale WAL/SHM sidecars left behind at the destination path.
    let _ = fs::remove_file(format!("{}-wal", dest_path.display()));
    let _ = fs::remove_file(format!("{}-shm", dest_path.display()));

    let (sha256, size_bytes) = sha256_and_size_of_file(dest_path)?;

    db.record_audit(
        "export_backup",
        None,
        &format!("Sao lưu két sắt ({size_bytes} bytes, sha256={sha256})"),
    )?;

    Ok(BackupResult {
        path: dest_path.to_string_lossy().into_owned(),
        sha256,
        size_bytes,
    })
}

#[derive(Default)]
struct CsvColumnMap {
    title: Option<usize>,
    url: Option<usize>,
    username: Option<usize>,
    password: Option<usize>,
    notes: Option<usize>,
}

impl CsvColumnMap {
    fn from_headers(headers: &csv::StringRecord) -> Self {
        let mut map = Self::default();
        for (idx, raw) in headers.iter().enumerate() {
            let norm = raw.trim().trim_start_matches('\u{FEFF}').to_lowercase();
            match norm.as_str() {
                "name" | "title" | "account" => {
                    map.title.get_or_insert(idx);
                }
                "url" | "web site" | "website" => {
                    map.url.get_or_insert(idx);
                }
                "username" | "login name" | "user" => {
                    map.username.get_or_insert(idx);
                }
                "password" => {
                    map.password.get_or_insert(idx);
                }
                "note" | "notes" | "comments" => {
                    map.notes.get_or_insert(idx);
                }
                _ => {}
            }
        }
        map
    }

    fn has_any_recognized(&self) -> bool {
        self.title.is_some()
            || self.url.is_some()
            || self.username.is_some()
            || self.password.is_some()
    }
}

pub fn import_browser_csv(
    db: &VaultDb,
    dek: &SecretKey,
    csv_bytes: &[u8],
) -> Result<ImportSummary, VaultError> {
    let content = csv_bytes.strip_prefix(UTF8_BOM).unwrap_or(csv_bytes);
    let mut reader = csv::ReaderBuilder::new()
        .flexible(true)
        .from_reader(content);

    let headers = reader
        .headers()
        .map_err(|e| VaultError::InvalidInput(format!("Không đọc được dòng tiêu đề CSV: {e}")))?
        .clone();

    if headers.is_empty() {
        db.record_audit("import_csv", None, "Nhập CSV trình duyệt: tệp trống")?;
        return Ok(ImportSummary {
            imported: 0,
            skipped: 0,
            errors: Vec::new(),
        });
    }

    let cols = CsvColumnMap::from_headers(&headers);
    if !cols.has_any_recognized() {
        return Err(VaultError::InvalidInput(
            "Tệp CSV không chứa cột hợp lệ (name/title/account, url, username, password)".into(),
        ));
    }

    let mut imported = 0usize;
    let mut skipped = 0usize;
    let mut errors = Vec::new();

    for (idx, record_res) in reader.records().enumerate() {
        let row_num = idx + 2;
        let record = match record_res {
            Ok(rec) => rec,
            Err(err) => {
                skipped += 1;
                errors.push(format!("Dòng {row_num}: lỗi phân tích CSV ({err})"));
                continue;
            }
        };

        let get_trimmed = |col: Option<usize>| -> String {
            col.and_then(|i| record.get(i))
                .map(|s| s.trim().to_string())
                .unwrap_or_default()
        };
        let get_raw = |col: Option<usize>| -> String {
            col.and_then(|i| record.get(i))
                .map(ToString::to_string)
                .unwrap_or_default()
        };

        let title = get_trimmed(cols.title);
        let url = get_trimmed(cols.url);
        let username = get_trimmed(cols.username);
        let password = get_raw(cols.password);
        let notes = get_trimmed(cols.notes);

        if title.is_empty() && url.is_empty() && username.is_empty() {
            skipped += 1;
            errors.push(format!(
                "Dòng {row_num}: thiếu tiêu đề, URL và tên đăng nhập"
            ));
            continue;
        }

        let final_title = if !title.is_empty() {
            title
        } else if !url.is_empty() {
            url.clone()
        } else {
            username.clone()
        };

        let now = Utc::now().timestamp();
        let entry = VaultEntry {
            id: Uuid::new_v4().to_string(),
            category: EntryCategory::GovAccount,
            payload: EntryPayload {
                title: final_title,
                favorite: false,
                tags: vec!["imported".into()],
                expires_at: None,
                notes,
                data: EntryData::GovAccount {
                    system_type: "Nhập từ trình duyệt".into(),
                    url,
                    username,
                    password,
                    totp_secret: None,
                    unit_role: String::new(),
                },
            },
            created_at: now,
            updated_at: now,
            deleted_at: None,
        };

        match db.upsert_entry(dek, &entry) {
            Ok(()) => imported += 1,
            Err(err) => {
                skipped += 1;
                errors.push(format!("Dòng {row_num}: không thể lưu bản ghi ({err})"));
            }
        }
    }

    db.record_audit(
        "import_csv",
        None,
        &format!("Nhập CSV trình duyệt: thành công {imported}, bỏ qua {skipped}"),
    )?;

    Ok(ImportSummary {
        imported,
        skipped,
        errors,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempVaultFile {
        path: PathBuf,
    }

    impl TempVaultFile {
        fn new(prefix: &str) -> Self {
            let mut path = std::env::temp_dir();
            path.push(format!("{prefix}_{}.ictcvault", Uuid::new_v4()));
            Self { path }
        }

        fn path(&self) -> &Path {
            &self.path
        }
    }

    impl Drop for TempVaultFile {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.path);
            let wal = PathBuf::from(format!("{}-wal", self.path.display()));
            let shm = PathBuf::from(format!("{}-shm", self.path.display()));
            let _ = std::fs::remove_file(wal);
            let _ = std::fs::remove_file(shm);
        }
    }

    fn compute_file_sha256(path: &Path) -> String {
        let bytes = std::fs::read(path).expect("read backup file for sha256");
        let digest = Sha256::digest(&bytes);
        let mut out = String::with_capacity(64);
        for b in digest {
            let _ = write!(&mut out, "{b:02x}");
        }
        out
    }

    #[test]
    fn test_backup_creates_valid_copy_and_sha256() {
        let src_tmp = TempVaultFile::new("test_backup_src");
        let dst_tmp = TempVaultFile::new("test_backup_dst");
        let master_pw = "BackupMasterPass!2026";

        let (db, dek) = VaultDb::create_new(src_tmp.path(), master_pw, None).expect("create_new");

        let now = 1_700_000_100;
        let entry1 = VaultEntry {
            id: "backup-entry-1".into(),
            category: EntryCategory::GovAccount,
            payload: EntryPayload {
                title: "Cổng DVC Tỉnh".into(),
                favorite: true,
                tags: vec!["dvc".into()],
                expires_at: None,
                notes: "Tài khoản quản trị".into(),
                data: EntryData::GovAccount {
                    system_type: "Dịch vụ công".into(),
                    url: "https://dvc.ictc.gov.vn".into(),
                    username: "admin_dvc".into(),
                    password: "StrongPassword#1".into(),
                    totp_secret: Some("JBSWY3DPEHPK3PXP".into()),
                    unit_role: "Quản trị".into(),
                },
            },
            created_at: now,
            updated_at: now,
            deleted_at: None,
        };
        let entry2 = VaultEntry {
            id: "backup-entry-2".into(),
            category: EntryCategory::SecureNote,
            payload: EntryPayload {
                title: "Ghi chú vận hành".into(),
                favorite: false,
                tags: vec!["ops".into()],
                expires_at: None,
                notes: "Nội bộ".into(),
                data: EntryData::SecureNote {
                    content_markdown: "# Quy trình sao lưu\nKiểm tra SHA-256 định kỳ.".into(),
                },
            },
            created_at: now + 1,
            updated_at: now + 1,
            deleted_at: None,
        };

        db.upsert_entry(&dek, &entry1).expect("upsert entry1");
        db.upsert_entry(&dek, &entry2).expect("upsert entry2");

        let result = create_verified_backup(&db, dst_tmp.path()).expect("create_verified_backup");
        assert_eq!(result.path, dst_tmp.path().to_string_lossy());
        assert!(dst_tmp.path().exists(), "backup file should exist on disk");

        let disk_meta = std::fs::metadata(dst_tmp.path()).expect("metadata");
        assert_eq!(result.size_bytes, disk_meta.len());
        assert!(result.size_bytes > 0);
        assert_eq!(result.sha256.len(), 64);
        assert_eq!(result.sha256, compute_file_sha256(dst_tmp.path()));

        let audit = db.list_audit_events(10).expect("list_audit_events");
        assert!(
            audit.iter().any(|e| e.event_type == "export_backup"),
            "export_backup audit event should be recorded"
        );

        let (backup_db, backup_dek) =
            VaultDb::open_and_unlock(dst_tmp.path(), master_pw, None).expect("open backup vault");
        let restored_entries = backup_db
            .list_entries(&backup_dek, false)
            .expect("list_entries from backup");
        assert_eq!(restored_entries.len(), 2);

        let restored1 = backup_db
            .get_entry(&backup_dek, "backup-entry-1")
            .expect("get backup-entry-1");
        let restored2 = backup_db
            .get_entry(&backup_dek, "backup-entry-2")
            .expect("get backup-entry-2");
        assert_eq!(restored1.payload, entry1.payload);
        assert_eq!(restored2.payload, entry2.payload);
    }

    #[test]
    fn test_import_csv_utf8_bom_and_malformed_rows() {
        let tmp = TempVaultFile::new("test_import_csv_bom");
        let (db, dek) = VaultDb::create_new(tmp.path(), "ImportPass!2026", None).expect("create");

        let csv_str = concat!(
            "\u{FEFF}name,url,username,password,note\n",
            "\"Cổng Dịch vụ công, Quốc gia\",https://dichvucong.gov.vn,canbo_ictc,MatKhau@123,\"Ghi chú, có dấu phẩy\"\n",
            "Hệ thống Một cửa Điện tử,https://motcua.gov.vn,vanthu01,Pass#456,Phòng Văn thư\n",
            ",,,pass_only_no_identity,\n",
        );

        let summary =
            import_browser_csv(&db, &dek, csv_str.as_bytes()).expect("import_browser_csv");
        assert_eq!(summary.imported, 2);
        assert_eq!(summary.skipped, 1);
        assert_eq!(summary.errors.len(), 1);

        let entries = db.list_entries(&dek, false).expect("list_entries");
        assert_eq!(entries.len(), 2);

        let dvc = entries
            .iter()
            .find(|e| e.payload.title == "Cổng Dịch vụ công, Quốc gia")
            .expect("should preserve Vietnamese title with comma");
        assert_eq!(dvc.category, EntryCategory::GovAccount);
        assert_eq!(dvc.payload.notes, "Ghi chú, có dấu phẩy");
        match &dvc.payload.data {
            EntryData::GovAccount {
                system_type,
                url,
                username,
                password,
                ..
            } => {
                assert_eq!(system_type, "Nhập từ trình duyệt");
                assert_eq!(url, "https://dichvucong.gov.vn");
                assert_eq!(username, "canbo_ictc");
                assert_eq!(password, "MatKhau@123");
            }
            other => panic!("expected GovAccount, got {other:?}"),
        }

        let motcua = entries
            .iter()
            .find(|e| e.payload.title == "Hệ thống Một cửa Điện tử")
            .expect("should import second valid row");
        assert_eq!(motcua.category, EntryCategory::GovAccount);

        let audit = db.list_audit_events(10).expect("list_audit_events");
        assert!(
            audit.iter().any(|e| e.event_type == "import_csv"),
            "import_csv audit event should be recorded"
        );
    }

    #[test]
    fn test_import_keepass_csv_headers() {
        let tmp = TempVaultFile::new("test_import_keepass");
        let (db, dek) = VaultDb::create_new(tmp.path(), "KeePass!2026", None).expect("create");

        let csv_str = concat!(
            "Account,Login Name,Password,Web Site,Comments\n",
            "\"Thư điện tử công vụ\",nguyen.van.a@gov.vn,KpPass!99,https://mail.gov.vn,\"Hộp thư cơ quan\"\n",
        );

        let summary =
            import_browser_csv(&db, &dek, csv_str.as_bytes()).expect("import KeePass CSV");
        assert_eq!(summary.imported, 1);
        assert_eq!(summary.skipped, 0);
        assert!(summary.errors.is_empty());

        let entries = db.list_entries(&dek, false).expect("list_entries");
        assert_eq!(entries.len(), 1);
        let e = &entries[0];
        assert_eq!(e.payload.title, "Thư điện tử công vụ");
        assert_eq!(e.payload.notes, "Hộp thư cơ quan");
        match &e.payload.data {
            EntryData::GovAccount {
                system_type,
                url,
                username,
                password,
                ..
            } => {
                assert_eq!(system_type, "Nhập từ trình duyệt");
                assert_eq!(url, "https://mail.gov.vn");
                assert_eq!(username, "nguyen.van.a@gov.vn");
                assert_eq!(password, "KpPass!99");
            }
            other => panic!("expected GovAccount, got {other:?}"),
        }
    }
}
