use chrono::Utc;
use tauri::State;

use crate::commands::AppState;
use crate::error::VaultError;
use crate::models::{evaluate_vault_health, AuditEvent, VaultHealthReport};

const DEFAULT_AUDIT_LIMIT: usize = 100;
const MAX_AUDIT_LIMIT: usize = 1_000;

#[tauri::command]
pub fn get_health_report(state: State<'_, AppState>) -> Result<VaultHealthReport, VaultError> {
    state.with_session(|s| {
        let entries = s.db.list_entries(&s.dek, false)?;
        Ok(evaluate_vault_health(&entries, Utc::now().timestamp()))
    })
}

#[tauri::command]
pub fn get_audit_logs(
    state: State<'_, AppState>,
    limit: Option<usize>,
) -> Result<Vec<AuditEvent>, VaultError> {
    let effective_limit = limit
        .unwrap_or(DEFAULT_AUDIT_LIMIT)
        .clamp(1, MAX_AUDIT_LIMIT);
    state.with_session(|s| s.db.list_audit_events(effective_limit))
}
