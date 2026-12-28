use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use sha2::{Digest, Sha256};
use zeroize::Zeroize;

use crate::error::VaultError;

pub const DEFAULT_CLEAR_AFTER_SECS: u64 = 20;
pub const MIN_CLEAR_AFTER_SECS: u64 = 5;
pub const MAX_CLEAR_AFTER_SECS: u64 = 300;

static CLIPBOARD_GENERATION: AtomicU64 = AtomicU64::new(0);
static LAST_COPIED_HASH: Mutex<Option<[u8; 32]>> = Mutex::new(None);

pub fn hash_clipboard_text(text: &str) -> [u8; 32] {
    Sha256::digest(text.as_bytes()).into()
}

pub fn should_clear_clipboard(expected_hash: &[u8; 32], current_text: Option<&str>) -> bool {
    match current_text {
        Some(text) if !text.is_empty() => &hash_clipboard_text(text) == expected_hash,
        _ => false,
    }
}

#[cfg(target_os = "windows")]
fn set_clipboard_protected_os(secret: &str) -> Result<(), VaultError> {
    use std::ptr;
    use std::thread;

    use windows::core::{w, PCWSTR};
    use windows::Win32::Foundation::{GlobalFree, HANDLE, HGLOBAL, HWND};
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, RegisterClipboardFormatW, SetClipboardData,
    };
    use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};

    const CF_UNICODETEXT: u32 = 13;

    struct ClipboardGuard;
    impl Drop for ClipboardGuard {
        fn drop(&mut self) {
            // SAFETY: ClipboardGuard is only created after a successful OpenClipboard call.
            let _ = unsafe { CloseClipboard() };
        }
    }

    unsafe fn set_global_bytes(format: u32, bytes: &[u8]) -> Result<(), VaultError> {
        let hmem: HGLOBAL = GlobalAlloc(GMEM_MOVEABLE, bytes.len()).map_err(|e| {
            VaultError::OsError(format!("Không thể cấp phát bộ nhớ clipboard: {e}"))
        })?;

        let ptr = GlobalLock(hmem);
        if ptr.is_null() {
            let _ = GlobalFree(hmem);
            return Err(VaultError::OsError(
                "Không thể khóa vùng nhớ clipboard".into(),
            ));
        }

        ptr::copy_nonoverlapping(bytes.as_ptr(), ptr.cast::<u8>(), bytes.len());
        let _ = GlobalUnlock(hmem);

        if let Err(e) = SetClipboardData(format, HANDLE(hmem.0)) {
            let _ = GlobalFree(hmem);
            return Err(VaultError::OsError(format!(
                "Không thể ghi dữ liệu vào clipboard (format {format}): {e}"
            )));
        }

        // On success, Windows owns `hmem` and will free it when clipboard is emptied.
        Ok(())
    }

    fn register_format(name: PCWSTR, label: &str) -> Result<u32, VaultError> {
        // SAFETY: `name` is a valid static null-terminated UTF-16 string.
        let fmt = unsafe { RegisterClipboardFormatW(name) };
        if fmt == 0 {
            return Err(VaultError::OsError(format!(
                "Không thể đăng ký định dạng clipboard Windows: {label}"
            )));
        }
        Ok(fmt)
    }

    let exclude_monitor_fmt = register_format(
        w!("ExcludeClipboardContentFromMonitorProcessing"),
        "ExcludeClipboardContentFromMonitorProcessing",
    )?;
    let exclude_history_fmt = register_format(
        w!("CanIncludeInClipboardHistory"),
        "CanIncludeInClipboardHistory",
    )?;
    let exclude_cloud_fmt = register_format(
        w!("CanUploadToCloudClipboard"),
        "CanUploadToCloudClipboard",
    )?;

    let mut opened = false;
    for _ in 0..5 {
        // SAFETY: Passing NULL HWND associates the clipboard with the current task.
        if unsafe { OpenClipboard(HWND(ptr::null_mut())) }.is_ok() {
            opened = true;
            break;
        }
        thread::sleep(Duration::from_millis(15));
    }
    if !opened {
        return Err(VaultError::OsError(
            "Không thể mở clipboard Windows (đang bị tiến trình khác giữ khóa)".into(),
        ));
    }
    let _guard = ClipboardGuard;

    // SAFETY: Clipboard is open and owned by this thread via ClipboardGuard.
    unsafe { EmptyClipboard() }
        .map_err(|e| VaultError::OsError(format!("Không thể làm trống clipboard: {e}")))?;

    let zero_dword = 0u32.to_le_bytes();
    let mut utf16: Vec<u16> = secret.encode_utf16().chain(std::iter::once(0)).collect();
    let utf16_bytes: &[u8] =
        // SAFETY: `utf16` is a contiguous slice of `u16` with valid alignment and length.
        unsafe { std::slice::from_raw_parts(utf16.as_ptr().cast::<u8>(), utf16.len() * 2) };

    // SAFETY: Clipboard is open; attach exclusion formats and text atomically, clearing on any failure.
    let write_res = unsafe {
        set_global_bytes(exclude_monitor_fmt, &zero_dword)
            .and_then(|()| set_global_bytes(exclude_history_fmt, &zero_dword))
            .and_then(|()| set_global_bytes(exclude_cloud_fmt, &zero_dword))
            .and_then(|()| set_global_bytes(CF_UNICODETEXT, utf16_bytes))
    };
    utf16.zeroize();

    if let Err(err) = write_res {
        // SAFETY: Clipboard is still open; wipe any partial data so no unprotected secret remains.
        let _ = unsafe { EmptyClipboard() };
        return Err(err);
    }

    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn set_clipboard_protected_os(secret: &str) -> Result<(), VaultError> {
    let mut clipboard = arboard::Clipboard::new()
        .map_err(|e| VaultError::OsError(format!("Không thể khởi tạo clipboard: {e}")))?;
    clipboard
        .set_text(secret.to_string())
        .map_err(|e| VaultError::OsError(format!("Không thể sao chép vào clipboard: {e}")))
}

fn clear_clipboard_if_matches(expected_hash: &[u8; 32]) {
    let Ok(mut clipboard) = arboard::Clipboard::new() else {
        return;
    };
    let Ok(mut current) = clipboard.get_text() else {
        return;
    };
    let should_clear = should_clear_clipboard(expected_hash, Some(&current));
    current.zeroize();
    if should_clear {
        let _ = clipboard.clear();
    }
}

pub fn copy_protected_secret(secret: &str, clear_after_secs: u64) -> Result<u64, VaultError> {
    let expected_hash = hash_clipboard_text(secret);
    set_clipboard_protected_os(secret)?;

    let generation = CLIPBOARD_GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    {
        let mut last = LAST_COPIED_HASH.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(ref mut prev) = *last {
            prev.zeroize();
        }
        *last = Some(expected_hash);
    }

    if clear_after_secs > 0 {
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(clear_after_secs));
            if CLIPBOARD_GENERATION.load(Ordering::SeqCst) != generation {
                return;
            }
            clear_clipboard_if_matches(&expected_hash);
            if CLIPBOARD_GENERATION.load(Ordering::SeqCst) == generation {
                let mut last = LAST_COPIED_HASH.lock().unwrap_or_else(|e| e.into_inner());
                if let Some(ref mut prev) = *last {
                    prev.zeroize();
                }
                *last = None;
            }
        });
    }

    Ok(clear_after_secs)
}

pub fn clear_clipboard_if_matching_last() {
    CLIPBOARD_GENERATION.fetch_add(1, Ordering::SeqCst);
    let last_hash = {
        let mut last = LAST_COPIED_HASH.lock().unwrap_or_else(|e| e.into_inner());
        last.take()
    };
    if let Some(mut hash) = last_hash {
        clear_clipboard_if_matches(&hash);
        hash.zeroize();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_clipboard_should_clear_only_when_hash_matches() {
        let secret = "ICTC_SuperSecret_P@ssw0rd_2026!";
        let expected_hash = hash_clipboard_text(secret);

        assert!(
            should_clear_clipboard(&expected_hash, Some(secret)),
            "Should clear when clipboard content matches exact copied secret"
        );
        assert!(
            !should_clear_clipboard(&expected_hash, Some("User copied something else")),
            "Must NOT clear when user copied a different string"
        );
        assert!(
            !should_clear_clipboard(&expected_hash, Some("")),
            "Must NOT clear when clipboard content is empty"
        );
        assert!(
            !should_clear_clipboard(&expected_hash, None),
            "Must NOT clear when clipboard has no text"
        );
    }
}
