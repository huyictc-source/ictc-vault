use std::collections::HashMap;

use chrono::{DateTime, NaiveDate};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::crypto::calculate_entropy_bits;
use crate::models::entry::{EntryData, VaultEntry};

const WEAK_ENTROPY_THRESHOLD_BITS: f64 = 50.0;
const EXPIRING_SOON_WINDOW_SECS: i64 = 30 * 86_400;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HealthIssueKind {
    WeakPassword,
    ReusedPassword,
    ExpiringSoon,
    Expired,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HealthIssue {
    pub entry_id: String,
    pub entry_title: String,
    pub category: String,
    pub kind: HealthIssueKind,
    pub detail: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultHealthReport {
    pub score: u8,
    pub total_entries: usize,
    pub weak_count: usize,
    pub reused_count: usize,
    pub expiring_soon_count: usize,
    pub expired_count: usize,
    pub issues: Vec<HealthIssue>,
}

fn parse_expires_at(raw: &str) -> Option<i64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }

    if let Ok(dt) = DateTime::parse_from_rfc3339(trimmed) {
        return Some(dt.timestamp());
    }

    if let Ok(date) = NaiveDate::parse_from_str(trimmed, "%Y-%m-%d") {
        return date
            .and_hms_opt(23, 59, 59)
            .map(|ndt| ndt.and_utc().timestamp());
    }

    None
}

pub fn evaluate_vault_health(entries: &[VaultEntry], now_ts: i64) -> VaultHealthReport {
    let active_entries: Vec<&VaultEntry> = entries
        .iter()
        .filter(|entry| entry.deleted_at.is_none())
        .collect();

    let total_entries = active_entries.len();
    let mut weak_count = 0usize;
    let mut reused_count = 0usize;
    let mut expiring_soon_count = 0usize;
    let mut expired_count = 0usize;
    let mut issues = Vec::new();

    // Group GovAccount entries by SHA-256 hash of non-empty password to avoid storing plaintext keys
    let mut password_groups: HashMap<[u8; 32], Vec<&VaultEntry>> = HashMap::new();
    let mut password_order: Vec<[u8; 32]> = Vec::new();

    for entry in &active_entries {
        if let EntryData::GovAccount { password, .. } = &entry.payload.data {
            let entropy = calculate_entropy_bits(password);
            if entropy < WEAK_ENTROPY_THRESHOLD_BITS {
                weak_count += 1;
                issues.push(HealthIssue {
                    entry_id: entry.id.clone(),
                    entry_title: entry.payload.title.clone(),
                    category: entry.category.as_str().to_string(),
                    kind: HealthIssueKind::WeakPassword,
                    detail: format!(
                        "Mật khẩu yếu (độ phức tạp {entropy:.1} bits, khuyến nghị >= 50 bits)"
                    ),
                });
            }

            if !password.is_empty() {
                let digest: [u8; 32] = Sha256::digest(password.as_bytes()).into();
                password_groups
                    .entry(digest)
                    .or_insert_with(|| {
                        password_order.push(digest);
                        Vec::new()
                    })
                    .push(entry);
            }
        }

        if let Some(ref exp_raw) = entry.payload.expires_at {
            if let Some(exp_ts) = parse_expires_at(exp_raw) {
                if exp_ts < now_ts {
                    expired_count += 1;
                    issues.push(HealthIssue {
                        entry_id: entry.id.clone(),
                        entry_title: entry.payload.title.clone(),
                        category: entry.category.as_str().to_string(),
                        kind: HealthIssueKind::Expired,
                        detail: format!("Đã hết hạn vào {exp_raw}"),
                    });
                } else if exp_ts <= now_ts.saturating_add(EXPIRING_SOON_WINDOW_SECS) {
                    expiring_soon_count += 1;
                    let days_left = (exp_ts - now_ts) / 86_400;
                    issues.push(HealthIssue {
                        entry_id: entry.id.clone(),
                        entry_title: entry.payload.title.clone(),
                        category: entry.category.as_str().to_string(),
                        kind: HealthIssueKind::ExpiringSoon,
                        detail: format!("Sắp hết hạn vào {exp_raw} (còn khoảng {days_left} ngày)"),
                    });
                }
            }
        }
    }

    for digest in password_order {
        if let Some(group) = password_groups.get(&digest) {
            if group.len() >= 2 {
                let count = group.len();
                for entry in group {
                    reused_count += 1;
                    issues.push(HealthIssue {
                        entry_id: entry.id.clone(),
                        entry_title: entry.payload.title.clone(),
                        category: entry.category.as_str().to_string(),
                        kind: HealthIssueKind::ReusedPassword,
                        detail: format!("Mật khẩu đang bị trùng lặp trên {count} tài khoản"),
                    });
                }
            }
        }
    }

    let penalty = expired_count
        .saturating_mul(15)
        .saturating_add(reused_count.saturating_mul(12))
        .saturating_add(weak_count.saturating_mul(10))
        .saturating_add(expiring_soon_count.saturating_mul(5));
    let score = 100u8.saturating_sub(u8::try_from(penalty).unwrap_or(100));

    VaultHealthReport {
        score,
        total_entries,
        weak_count,
        reused_count,
        expiring_soon_count,
        expired_count,
        issues,
    }
}

#[cfg(test)]
mod tests {
    use chrono::TimeZone;

    use super::*;
    use crate::models::entry::{EntryCategory, EntryData, EntryPayload};

    #[test]
    fn test_health_report_detects_weak_reused_and_expiring() {
        // Fixed reference timestamp: 2026-06-01T00:00:00Z
        let now_ts = chrono::Utc
            .with_ymd_and_hms(2026, 6, 1, 0, 0, 0)
            .unwrap()
            .timestamp();

        let entries = vec![
            VaultEntry {
                id: "gov-1".into(),
                category: EntryCategory::GovAccount,
                payload: EntryPayload {
                    title: "Cổng DVC 1".into(),
                    favorite: false,
                    tags: vec![],
                    expires_at: None,
                    notes: String::new(),
                    data: EntryData::GovAccount {
                        system_type: "DVC".into(),
                        url: "https://dvc1.gov.vn".into(),
                        username: "user1".into(),
                        password: "123456".into(),
                        totp_secret: None,
                        unit_role: "Chuyên viên".into(),
                    },
                },
                created_at: now_ts,
                updated_at: now_ts,
                deleted_at: None,
            },
            VaultEntry {
                id: "gov-2".into(),
                category: EntryCategory::GovAccount,
                payload: EntryPayload {
                    title: "Cổng DVC 2".into(),
                    favorite: false,
                    tags: vec![],
                    expires_at: None,
                    notes: String::new(),
                    data: EntryData::GovAccount {
                        system_type: "DVC".into(),
                        url: "https://dvc2.gov.vn".into(),
                        username: "user2".into(),
                        password: "123456".into(),
                        totp_secret: None,
                        unit_role: "Chuyên viên".into(),
                    },
                },
                created_at: now_ts,
                updated_at: now_ts,
                deleted_at: None,
            },
            VaultEntry {
                id: "pin-1".into(),
                category: EntryCategory::PinToken,
                payload: EntryPayload {
                    title: "USB Token sắp hết hạn".into(),
                    favorite: false,
                    tags: vec![],
                    expires_at: Some("2026-06-11".into()), // 10 days after 2026-06-01
                    notes: String::new(),
                    data: EntryData::PinToken {
                        device_name: "eToken".into(),
                        pin: "12345678".into(),
                        puk: "87654321".into(),
                        serial_number: "SN-01".into(),
                        provider: "VGCA".into(),
                        issued_at: None,
                    },
                },
                created_at: now_ts,
                updated_at: now_ts,
                deleted_at: None,
            },
            VaultEntry {
                id: "api-1".into(),
                category: EntryCategory::ApiKey,
                payload: EntryPayload {
                    title: "API Key đã hết hạn".into(),
                    favorite: false,
                    tags: vec![],
                    expires_at: Some("2026-05-30".into()), // 2 days before 2026-06-01
                    notes: String::new(),
                    data: EntryData::ApiKey {
                        service_name: "LGSP".into(),
                        environment: "prod".into(),
                        endpoint_url: "https://lgsp.gov.vn".into(),
                        api_key: "key".into(),
                        secret_key: "secret".into(),
                        scopes: "read".into(),
                    },
                },
                created_at: now_ts,
                updated_at: now_ts,
                deleted_at: None,
            },
            VaultEntry {
                id: "deleted-1".into(),
                category: EntryCategory::GovAccount,
                payload: EntryPayload {
                    title: "Bản ghi đã xóa".into(),
                    favorite: false,
                    tags: vec![],
                    expires_at: Some("2020-01-01".into()),
                    notes: String::new(),
                    data: EntryData::GovAccount {
                        system_type: "Old".into(),
                        url: "https://old.gov.vn".into(),
                        username: "old".into(),
                        password: "123456".into(),
                        totp_secret: None,
                        unit_role: "Old".into(),
                    },
                },
                created_at: now_ts,
                updated_at: now_ts,
                deleted_at: Some(now_ts - 100),
            },
        ];

        let report = evaluate_vault_health(&entries, now_ts);

        assert_eq!(report.total_entries, 4, "Deleted entry must be ignored");
        assert_eq!(report.weak_count, 2);
        assert_eq!(report.reused_count, 2);
        assert_eq!(report.expiring_soon_count, 1);
        assert_eq!(report.expired_count, 1);
        assert!(report.score < 100);

        assert!(report
            .issues
            .iter()
            .all(|issue| issue.entry_id != "deleted-1"));
        assert!(report
            .issues
            .iter()
            .any(|i| i.entry_id == "gov-1" && i.kind == HealthIssueKind::WeakPassword));
        assert!(report
            .issues
            .iter()
            .any(|i| i.entry_id == "gov-2" && i.kind == HealthIssueKind::WeakPassword));
        assert!(report
            .issues
            .iter()
            .any(|i| i.entry_id == "gov-1" && i.kind == HealthIssueKind::ReusedPassword));
        assert!(report
            .issues
            .iter()
            .any(|i| i.entry_id == "gov-2" && i.kind == HealthIssueKind::ReusedPassword));
        assert!(report
            .issues
            .iter()
            .any(|i| i.entry_id == "pin-1" && i.kind == HealthIssueKind::ExpiringSoon));
        assert!(report
            .issues
            .iter()
            .any(|i| i.entry_id == "api-1" && i.kind == HealthIssueKind::Expired));
    }
}
