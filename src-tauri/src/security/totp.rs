use serde::{Deserialize, Serialize};
use totp_rs::{Algorithm, Secret, TOTP};
use zeroize::Zeroize;

use crate::error::VaultError;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TotpCode {
    pub code: String,
    pub remaining_secs: u64,
    pub period: u64,
}

fn normalize_base32_secret(raw: &str) -> Result<String, VaultError> {
    let mut cleaned: String = raw
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .map(|c| c.to_ascii_uppercase())
        .collect();

    let unpadded_len = cleaned.trim_end_matches('=').len();
    cleaned.truncate(unpadded_len);

    if cleaned.is_empty() {
        cleaned.zeroize();
        return Err(VaultError::InvalidInput(
            "Khóa bí mật TOTP không được để trống".into(),
        ));
    }

    if !cleaned
        .bytes()
        .all(|b| matches!(b, b'A'..=b'Z' | b'2'..=b'7'))
    {
        cleaned.zeroize();
        return Err(VaultError::InvalidInput(
            "Khóa Base32 TOTP chứa ký tự không hợp lệ".into(),
        ));
    }

    Ok(cleaned)
}

pub fn generate_totp_code(secret_input: &str, timestamp: u64) -> Result<TotpCode, VaultError> {
    let trimmed = secret_input.trim();
    if trimmed.is_empty() {
        return Err(VaultError::InvalidInput(
            "Khóa bí mật TOTP không được để trống".into(),
        ));
    }

    let mut totp = if trimmed
        .as_bytes()
        .get(..10)
        .is_some_and(|p| p.eq_ignore_ascii_case(b"otpauth://"))
    {
        let mut parsed = TOTP::from_url_unchecked(trimmed)
            .map_err(|e| VaultError::InvalidInput(format!("URI TOTP không hợp lệ: {e}")))?;
        if parsed.step == 0 || parsed.secret.is_empty() {
            parsed.secret.zeroize();
            return Err(VaultError::InvalidInput(
                "Tham số TOTP trong URI không hợp lệ".into(),
            ));
        }
        parsed
    } else {
        let normalized = normalize_base32_secret(trimmed)?;
        let encoded = Secret::Encoded(normalized);
        let secret_bytes_res = encoded.to_bytes();
        if let Secret::Encoded(mut s) = encoded {
            s.zeroize();
        }
        let mut secret_bytes = secret_bytes_res
            .map_err(|e| VaultError::InvalidInput(format!("Khóa Base32 TOTP không hợp lệ: {e}")))?;
        if secret_bytes.is_empty() {
            secret_bytes.zeroize();
            return Err(VaultError::InvalidInput(
                "Khóa bí mật TOTP giải mã rỗng".into(),
            ));
        }
        TOTP::new_unchecked(
            Algorithm::SHA1,
            6,
            1,
            30,
            secret_bytes,
            None,
            String::new(),
        )
    };

    let code = totp.generate(timestamp);
    let period = totp.step;
    let remaining_secs = period - (timestamp % period);
    totp.secret.zeroize();

    Ok(TotpCode {
        code,
        remaining_secs,
        period,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_totp_rfc6238_known_vector() {
        // RFC 6238 SHA1 6-digit test vector: ASCII "12345678901234567890"
        let secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

        let res1 = generate_totp_code(secret, 59).expect("TOTP at t=59 should succeed");
        assert_eq!(res1.code, "287082");
        assert_eq!(res1.remaining_secs, 1);
        assert_eq!(res1.period, 30);

        let res2 =
            generate_totp_code(secret, 1_111_111_109).expect("TOTP at t=1111111109 should succeed");
        assert_eq!(res2.code, "081804");
        assert_eq!(res2.period, 30);

        // Whitespace and dash-separated lowercase Base32 should normalize identically
        let spaced = "gezd gnbv-gy3t qojq gezd-gnbv gy3t qojq";
        let res_spaced = generate_totp_code(spaced, 59).expect("spaced Base32 should succeed");
        assert_eq!(res_spaced.code, "287082");
        assert_eq!(res_spaced.remaining_secs, 1);

        // otpauth:// URI support
        let uri = "otpauth://totp/ICTC:admin?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=ICTC";
        let res_uri = generate_totp_code(uri, 59).expect("otpauth URI should succeed");
        assert_eq!(res_uri.code, "287082");
        assert_eq!(res_uri.remaining_secs, 1);

        // Invalid secret must return InvalidInput
        let err = generate_totp_code("NOT_VALID_BASE32_!@#", 59);
        assert!(
            matches!(err, Err(VaultError::InvalidInput(_))),
            "Expected InvalidInput, got: {err:?}"
        );
        let err_empty = generate_totp_code("   ", 59);
        assert!(
            matches!(err_empty, Err(VaultError::InvalidInput(_))),
            "Expected InvalidInput for empty secret, got: {err_empty:?}"
        );

        // Non-ASCII / Vietnamese input where byte 10 falls inside a multi-byte UTF-8 char
        let err_utf8 = generate_totp_code("mật khẩu 2fa", 59);
        assert!(
            matches!(err_utf8, Err(VaultError::InvalidInput(_))),
            "Expected InvalidInput for Vietnamese non-ASCII input, got: {err_utf8:?}"
        );
    }
}
