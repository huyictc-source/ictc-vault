use std::str::FromStr;

use serde::{Deserialize, Serialize};

use crate::error::VaultError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EntryCategory {
    GovAccount,
    PinToken,
    ApiKey,
    SecureNote,
}

impl EntryCategory {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::GovAccount => "gov_account",
            Self::PinToken => "pin_token",
            Self::ApiKey => "api_key",
            Self::SecureNote => "secure_note",
        }
    }

    #[allow(clippy::should_implement_trait)]
    pub fn from_str(s: &str) -> Result<Self, VaultError> {
        <Self as FromStr>::from_str(s)
    }
}

impl FromStr for EntryCategory {
    type Err = VaultError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s {
            "gov_account" => Ok(Self::GovAccount),
            "pin_token" => Ok(Self::PinToken),
            "api_key" => Ok(Self::ApiKey),
            "secure_note" => Ok(Self::SecureNote),
            other => Err(VaultError::InvalidInput(format!(
                "Danh mục bản ghi không hợp lệ: {other}"
            ))),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum EntryData {
    #[serde(rename_all = "camelCase")]
    GovAccount {
        system_type: String,
        url: String,
        username: String,
        password: String,
        totp_secret: Option<String>,
        unit_role: String,
    },
    #[serde(rename_all = "camelCase")]
    PinToken {
        device_name: String,
        pin: String,
        puk: String,
        serial_number: String,
        provider: String,
        issued_at: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    ApiKey {
        service_name: String,
        environment: String,
        endpoint_url: String,
        api_key: String,
        secret_key: String,
        scopes: String,
    },
    #[serde(rename_all = "camelCase")]
    SecureNote {
        content_markdown: String,
    },
}

impl EntryData {
    pub fn category(&self) -> EntryCategory {
        match self {
            Self::GovAccount { .. } => EntryCategory::GovAccount,
            Self::PinToken { .. } => EntryCategory::PinToken,
            Self::ApiKey { .. } => EntryCategory::ApiKey,
            Self::SecureNote { .. } => EntryCategory::SecureNote,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EntryPayload {
    pub title: String,
    pub favorite: bool,
    pub tags: Vec<String>,
    pub expires_at: Option<String>,
    pub notes: String,
    pub data: EntryData,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultEntry {
    pub id: String,
    pub category: EntryCategory,
    pub payload: EntryPayload,
    pub created_at: i64,
    pub updated_at: i64,
    pub deleted_at: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditEvent {
    pub id: i64,
    pub event_type: String,
    pub entry_id: Option<String>,
    pub detail: String,
    pub created_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultMetaInfo {
    pub format_version: String,
    pub keyfile_required: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    #[test]
    fn test_entry_category_roundtrip() {
        for (cat, expected) in [
            (EntryCategory::GovAccount, "gov_account"),
            (EntryCategory::PinToken, "pin_token"),
            (EntryCategory::ApiKey, "api_key"),
            (EntryCategory::SecureNote, "secure_note"),
        ] {
            assert_eq!(cat.as_str(), expected);
            assert_eq!(EntryCategory::from_str(expected).unwrap(), cat);
            let json = serde_json::to_string(&cat).unwrap();
            assert_eq!(json, format!("\"{expected}\""));
        }
        assert!(matches!(
            EntryCategory::from_str("unknown"),
            Err(VaultError::InvalidInput(_))
        ));
    }

    #[test]
    fn test_entry_data_serde_tags_and_camel_case() {
        let data = EntryData::GovAccount {
            system_type: "Cổng DVC".into(),
            url: "https://dichvucong.gov.vn".into(),
            username: "canbo01".into(),
            password: "secret".into(),
            totp_secret: Some("JBSWY3DPEHPK3PXP".into()),
            unit_role: "Quản trị".into(),
        };
        let val: Value = serde_json::to_value(&data).unwrap();
        assert_eq!(val["type"], "gov_account");
        assert_eq!(val["systemType"], "Cổng DVC");
        assert_eq!(val["totpSecret"], "JBSWY3DPEHPK3PXP");
        assert_eq!(val["unitRole"], "Quản trị");
        let back: EntryData = serde_json::from_value(val).unwrap();
        assert_eq!(back, data);
    }
}
