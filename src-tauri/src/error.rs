use serde::{Serialize, Serializer};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum VaultError {
    #[error("Thông tin xác thực không hợp lệ")]
    InvalidCredentials,
    #[error("Két sắt đang bị khóa")]
    VaultLocked,
    #[error("Tệp két sắt đã tồn tại")]
    VaultAlreadyExists,
    #[error("Không tìm thấy tệp két sắt")]
    VaultNotFound,
    #[error("Lỗi mật mã: {0}")]
    CryptoError(String),
    #[error("Lỗi lưu trữ: {0}")]
    StorageError(String),
    #[error("Tệp đính kèm vượt quá giới hạn 10 MiB")]
    AttachmentTooLarge,
    #[error("Dữ liệu đầu vào không hợp lệ: {0}")]
    InvalidInput(String),
    #[error("Lỗi hệ điều hành: {0}")]
    OsError(String),
}

impl VaultError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::InvalidCredentials => "INVALID_CREDENTIALS",
            Self::VaultLocked => "VAULT_LOCKED",
            Self::VaultAlreadyExists => "VAULT_ALREADY_EXISTS",
            Self::VaultNotFound => "VAULT_NOT_FOUND",
            Self::CryptoError(_) => "CRYPTO_ERROR",
            Self::StorageError(_) => "STORAGE_ERROR",
            Self::AttachmentTooLarge => "ATTACHMENT_TOO_LARGE",
            Self::InvalidInput(_) => "INVALID_INPUT",
            Self::OsError(_) => "OS_ERROR",
        }
    }
}

#[derive(Serialize)]
struct SerializedError<'a> {
    code: &'static str,
    message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    detail: Option<&'a str>,
}

impl Serialize for VaultError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: Serializer,
    {
        let detail = match self {
            Self::CryptoError(d)
            | Self::StorageError(d)
            | Self::InvalidInput(d)
            | Self::OsError(d) => Some(d.as_str()),
            _ => None,
        };

        let payload = SerializedError {
            code: self.code(),
            message: self.to_string(),
            detail,
        };
        payload.serialize(serializer)
    }
}

#[cfg(test)]
mod tests {
    use super::VaultError;
    use serde_json::Value;

    #[test]
    fn serializes_invalid_credentials_with_stable_code() {
        let json: Value = serde_json::to_value(VaultError::InvalidCredentials).unwrap();
        assert_eq!(json["code"], "INVALID_CREDENTIALS");
        assert!(json["message"].as_str().is_some_and(|m| !m.is_empty()));
        assert!(json.get("detail").is_none());
    }

    #[test]
    fn serializes_vault_locked_with_stable_code() {
        let json: Value = serde_json::to_value(VaultError::VaultLocked).unwrap();
        assert_eq!(json["code"], "VAULT_LOCKED");
        assert!(json["message"].as_str().is_some_and(|m| !m.is_empty()));
    }

    #[test]
    fn serializes_crypto_error_with_stable_code_and_detail() {
        let json: Value =
            serde_json::to_value(VaultError::CryptoError("nonce mismatch".into())).unwrap();
        assert_eq!(json["code"], "CRYPTO_ERROR");
        assert_eq!(json["detail"], "nonce mismatch");
        assert!(json["message"]
            .as_str()
            .is_some_and(|m| m.contains("nonce mismatch")));
    }

    #[test]
    fn serializes_all_remaining_variants_with_expected_codes() {
        let cases = [
            (VaultError::VaultAlreadyExists, "VAULT_ALREADY_EXISTS"),
            (VaultError::VaultNotFound, "VAULT_NOT_FOUND"),
            (VaultError::StorageError("disk full".into()), "STORAGE_ERROR"),
            (VaultError::AttachmentTooLarge, "ATTACHMENT_TOO_LARGE"),
            (VaultError::InvalidInput("empty name".into()), "INVALID_INPUT"),
            (VaultError::OsError("clipboard denied".into()), "OS_ERROR"),
        ];

        for (err, expected_code) in cases {
            let json: Value = serde_json::to_value(&err).unwrap();
            assert_eq!(json["code"], expected_code);
            assert!(json["message"].as_str().is_some_and(|m| !m.is_empty()));
        }
    }
}
