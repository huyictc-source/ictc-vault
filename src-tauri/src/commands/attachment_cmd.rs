use std::fs;
use std::path::Path;

use tauri::State;
use zeroize::Zeroize;

use crate::commands::AppState;
use crate::error::VaultError;
use crate::storage::{
    add_attachment, delete_attachment, get_attachment_bytes, list_attachments, AttachmentMeta,
    MAX_ATTACHMENT_BYTES,
};

fn guess_mime_type(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("pdf") => "application/pdf",
        Some("txt") | Some("log") => "text/plain",
        Some("md") => "text/markdown",
        Some("json") => "application/json",
        Some("csv") => "text/csv",
        Some("xml") => "application/xml",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("zip") => "application/zip",
        Some("cer") | Some("crt") | Some("pem") | Some("p12") | Some("pfx") => {
            "application/x-x509-ca-cert"
        }
        Some("key") => "application/octet-stream",
        Some("doc") => "application/msword",
        Some("docx") => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        Some("xls") => "application/vnd.ms-excel",
        Some("xlsx") => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        _ => "application/octet-stream",
    }
}

#[tauri::command]
pub fn list_attachments_cmd(
    state: State<'_, AppState>,
    entry_id: String,
) -> Result<Vec<AttachmentMeta>, VaultError> {
    state.with_session(|s| list_attachments(&s.db, &s.dek, &entry_id))
}

pub(crate) fn add_attachment_from_path_inner(
    state: &AppState,
    entry_id: String,
    file_path: String,
) -> Result<AttachmentMeta, VaultError> {
    if !state.is_unlocked() {
        return Err(VaultError::VaultLocked);
    }

    let trimmed = file_path.trim();
    if trimmed.is_empty() {
        return Err(VaultError::InvalidInput(
            "Đường dẫn tệp đính kèm không được để trống".into(),
        ));
    }

    let path = Path::new(trimmed);
    let metadata = fs::metadata(path).map_err(|e| {
        VaultError::StorageError(format!("Không thể đọc thông tin tệp đính kèm: {e}"))
    })?;
    if !metadata.is_file() {
        return Err(VaultError::InvalidInput(
            "Đường dẫn đính kèm phải là một tệp hợp lệ".into(),
        ));
    }
    if metadata.len() > MAX_ATTACHMENT_BYTES as u64 {
        return Err(VaultError::AttachmentTooLarge);
    }

    let filename = path
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| VaultError::InvalidInput("Tên tệp đính kèm không hợp lệ".into()))?
        .to_string();
    let mime = guess_mime_type(path);

    let mut bytes = fs::read(path)
        .map_err(|e| VaultError::StorageError(format!("Không thể đọc tệp đính kèm: {e}")))?;
    if bytes.len() > MAX_ATTACHMENT_BYTES {
        bytes.zeroize();
        return Err(VaultError::AttachmentTooLarge);
    }

    let res = state.with_session(|s| {
        let meta = add_attachment(&s.db, &s.dek, &entry_id, &filename, mime, &bytes)?;
        s.db.record_audit(
            "add_attachment",
            Some(&entry_id),
            &format!("Đính kèm tệp ({} bytes)", meta.size_bytes),
        )?;
        Ok(meta)
    });

    bytes.zeroize();
    res
}

#[tauri::command]
pub fn add_attachment_from_path(
    state: State<'_, AppState>,
    entry_id: String,
    file_path: String,
) -> Result<AttachmentMeta, VaultError> {
    add_attachment_from_path_inner(&state, entry_id, file_path)
}

#[tauri::command]
pub fn export_attachment_to_path(
    state: State<'_, AppState>,
    attachment_id: String,
    dest_path: String,
) -> Result<String, VaultError> {
    let trimmed = dest_path.trim();
    if trimmed.is_empty() {
        return Err(VaultError::InvalidInput(
            "Đường dẫn xuất tệp đính kèm không được để trống".into(),
        ));
    }

    let (meta, mut bytes) =
        state.with_session(|s| get_attachment_bytes(&s.db, &s.dek, &attachment_id))?;

    let path = Path::new(trimmed);
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            if let Err(e) = fs::create_dir_all(parent) {
                bytes.zeroize();
                return Err(VaultError::StorageError(format!(
                    "Không thể tạo thư mục đích: {e}"
                )));
            }
        }
    }

    let write_res = fs::write(path, &bytes);
    bytes.zeroize();
    write_res.map_err(|e| VaultError::StorageError(format!("Không thể ghi tệp đính kèm: {e}")))?;

    let _ = state.with_session(|s| {
        s.db.record_audit(
            "export_attachment",
            Some(&meta.entry_id),
            &format!("Xuất tệp đính kèm ({} bytes)", meta.size_bytes),
        )
    });

    Ok(trimmed.to_string())
}

#[tauri::command]
pub fn delete_attachment_cmd(
    state: State<'_, AppState>,
    attachment_id: String,
) -> Result<(), VaultError> {
    state.with_session(|s| {
        delete_attachment(&s.db, &attachment_id)?;
        s.db.record_audit(
            "delete_attachment",
            None,
            &format!("Xóa tệp đính kèm: {attachment_id}"),
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_add_attachment_rejects_locked_before_disk_io() {
        let state = AppState::new();
        let res = add_attachment_from_path_inner(
            &state,
            "entry-1".into(),
            "Z:/nonexistent/path/secret.pdf".into(),
        );
        assert!(
            matches!(res, Err(VaultError::VaultLocked)),
            "Expected VaultLocked before reading attachment from disk, got: {res:?}"
        );
    }

    #[test]
    fn test_add_attachment_audit_does_not_leak_plaintext_filename() {
        use std::path::PathBuf;
        use uuid::Uuid;

        use crate::commands::entry_cmd::upsert_entry_inner;
        use crate::commands::vault_cmd::create_vault_inner;
        use crate::models::{EntryCategory, EntryData, EntryPayload, VaultEntry};

        let mut vault_path = std::env::temp_dir();
        vault_path.push(format!("test_att_audit_{}.ictcvault", Uuid::new_v4()));
        let mut att_path = std::env::temp_dir();
        let secret_filename = format!("SECRET_CLASSIFIED_REPORT_{}.pdf", Uuid::new_v4());
        att_path.push(&secret_filename);
        fs::write(&att_path, b"confidential-bytes").expect("write temp attachment");

        let state = AppState::new();
        create_vault_inner(
            &state,
            vault_path.to_string_lossy().into_owned(),
            "AttAuditPass!2026".into(),
            None,
        )
        .expect("create_vault_inner");

        let entry = upsert_entry_inner(
            &state,
            VaultEntry {
                id: String::new(),
                category: EntryCategory::SecureNote,
                payload: EntryPayload {
                    title: "Note".into(),
                    favorite: false,
                    tags: vec![],
                    expires_at: None,
                    notes: String::new(),
                    data: EntryData::SecureNote {
                        content_markdown: "body".into(),
                    },
                },
                created_at: 0,
                updated_at: 0,
                deleted_at: None,
            },
        )
        .expect("upsert entry");

        let meta = add_attachment_from_path_inner(
            &state,
            entry.id.clone(),
            att_path.to_string_lossy().into_owned(),
        )
        .expect("add_attachment_from_path_inner");

        let events = state
            .with_session(|s| s.db.list_audit_events(10))
            .expect("list_audit_events");
        let att_evt = events
            .iter()
            .find(|e| e.event_type == "add_attachment")
            .expect("add_attachment audit event");

        assert_eq!(att_evt.detail, format!("Đính kèm tệp ({} bytes)", meta.size_bytes));
        assert!(!att_evt.detail.contains(&secret_filename));

        state.lock();
        let _ = fs::remove_file(&att_path);
        let _ = fs::remove_file(&vault_path);
        let _ = fs::remove_file(PathBuf::from(format!("{}-wal", vault_path.display())));
        let _ = fs::remove_file(PathBuf::from(format!("{}-shm", vault_path.display())));
    }
}
