use crate::error::VaultError;

#[cfg(target_os = "windows")]
pub fn apply_screen_capture_guard(
    window: &tauri::WebviewWindow,
    enabled: bool,
) -> Result<(), VaultError> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowDisplayAffinity, WDA_EXCLUDEFROMCAPTURE, WDA_NONE,
    };

    let raw_hwnd = window
        .hwnd()
        .map_err(|e| VaultError::OsError(format!("Không lấy được HWND cửa sổ: {e}")))?;
    let hwnd = HWND(raw_hwnd.0 as _);
    let affinity = if enabled {
        WDA_EXCLUDEFROMCAPTURE
    } else {
        WDA_NONE
    };

    // SAFETY: `hwnd` is obtained directly from Tauri's live WebviewWindow and `affinity`
    // is a documented Win32 WINDOW_DISPLAY_AFFINITY constant.
    unsafe { SetWindowDisplayAffinity(hwnd, affinity) }.map_err(|e| {
        VaultError::OsError(format!(
            "Không thể áp dụng chế độ chống chụp màn hình Windows: {e}"
        ))
    })
}

#[cfg(not(target_os = "windows"))]
pub fn apply_screen_capture_guard(
    _window: &tauri::WebviewWindow,
    _enabled: bool,
) -> Result<(), VaultError> {
    Ok(())
}
