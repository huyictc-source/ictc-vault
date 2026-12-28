use rand::rngs::OsRng;
use rand::seq::SliceRandom;
use rand::{Rng, RngCore};
use serde::{Deserialize, Serialize};
use zeroize::Zeroize;

use crate::error::VaultError;

const UPPERCASE: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const LOWERCASE: &[u8] = b"abcdefghijklmnopqrstuvwxyz";
const DIGITS: &[u8] = b"0123456789";
const SYMBOLS: &[u8] = b"!@#$%^&*()-_=+[]{}|;:,.<>?/~";
const HEX_CHARS: &[u8; 16] = b"0123456789abcdef";

pub const MAX_PASSWORD_LENGTH: usize = 256;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PasswordGenOptions {
    pub length: usize,
    pub uppercase: bool,
    pub lowercase: bool,
    pub digits: bool,
    pub symbols: bool,
}

impl Default for PasswordGenOptions {
    fn default() -> Self {
        Self {
            length: 20,
            uppercase: true,
            lowercase: true,
            digits: true,
            symbols: true,
        }
    }
}

pub fn generate_password(opts: &PasswordGenOptions) -> Result<String, VaultError> {
    if opts.length == 0 || opts.length > MAX_PASSWORD_LENGTH {
        return Err(VaultError::InvalidInput(format!(
            "Độ dài mật khẩu phải nằm trong khoảng 1 đến {MAX_PASSWORD_LENGTH} ký tự"
        )));
    }

    let mut classes: Vec<&[u8]> = Vec::with_capacity(4);
    if opts.uppercase {
        classes.push(UPPERCASE);
    }
    if opts.lowercase {
        classes.push(LOWERCASE);
    }
    if opts.digits {
        classes.push(DIGITS);
    }
    if opts.symbols {
        classes.push(SYMBOLS);
    }

    if classes.is_empty() {
        return Err(VaultError::InvalidInput(
            "Phải bật ít nhất một nhóm ký tự".into(),
        ));
    }

    let mut pool: Vec<u8> = Vec::new();
    for class in &classes {
        pool.extend_from_slice(class);
    }

    let mut rng = OsRng;
    let mut chars: Vec<u8> = Vec::with_capacity(opts.length);

    if opts.length >= classes.len() {
        for class in &classes {
            chars.push(class[rng.gen_range(0..class.len())]);
        }
        for _ in classes.len()..opts.length {
            chars.push(pool[rng.gen_range(0..pool.len())]);
        }
        chars.shuffle(&mut rng);
    } else {
        for _ in 0..opts.length {
            chars.push(pool[rng.gen_range(0..pool.len())]);
        }
    }

    String::from_utf8(chars)
        .map_err(|e| VaultError::CryptoError(format!("Không thể tạo chuỗi UTF-8: {e}")))
}

pub fn generate_pin(length: usize) -> Result<String, VaultError> {
    if !(4..=16).contains(&length) {
        return Err(VaultError::InvalidInput(
            "Độ dài mã PIN phải nằm trong khoảng 4 đến 16 chữ số".into(),
        ));
    }

    let mut rng = OsRng;
    let mut out = String::with_capacity(length);
    for _ in 0..length {
        let digit = DIGITS[rng.gen_range(0..DIGITS.len())] as char;
        out.push(digit);
    }
    Ok(out)
}

pub fn generate_api_token(byte_len: usize) -> Result<String, VaultError> {
    if !(16..=64).contains(&byte_len) {
        return Err(VaultError::InvalidInput(
            "Độ dài API token phải nằm trong khoảng 16 đến 64 byte".into(),
        ));
    }

    let mut bytes = vec![0u8; byte_len];
    OsRng.fill_bytes(&mut bytes);

    let mut token = String::with_capacity(byte_len * 2);
    for &b in &bytes {
        token.push(HEX_CHARS[(b >> 4) as usize] as char);
        token.push(HEX_CHARS[(b & 0x0f) as usize] as char);
    }
    bytes.zeroize();

    Ok(token)
}

pub fn calculate_entropy_bits(password: &str) -> f64 {
    if password.is_empty() {
        return 0.0;
    }

    let mut has_lower = false;
    let mut has_upper = false;
    let mut has_digit = false;
    let mut has_symbol = false;
    let mut has_unicode = false;

    for ch in password.chars() {
        if ch.is_ascii_lowercase() {
            has_lower = true;
        } else if ch.is_ascii_uppercase() {
            has_upper = true;
        } else if ch.is_ascii_digit() {
            has_digit = true;
        } else if ch.is_ascii() {
            has_symbol = true;
        } else {
            has_unicode = true;
        }
    }

    let mut pool_size: usize = 0;
    if has_lower {
        pool_size += 26;
    }
    if has_upper {
        pool_size += 26;
    }
    if has_digit {
        pool_size += 10;
    }
    if has_symbol {
        pool_size += 32;
    }
    if has_unicode {
        pool_size += 64;
    }

    if pool_size == 0 {
        return 0.0;
    }

    (password.chars().count() as f64) * (pool_size as f64).log2()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_generator_respects_charset_length_and_entropy() {
        let opts = PasswordGenOptions {
            length: 24,
            uppercase: true,
            lowercase: true,
            digits: true,
            symbols: true,
        };
        let pw = generate_password(&opts).expect("generate_password should succeed");
        assert_eq!(pw.len(), 24);
        assert!(pw.chars().any(|c| c.is_ascii_uppercase()));
        assert!(pw.chars().any(|c| c.is_ascii_lowercase()));
        assert!(pw.chars().any(|c| c.is_ascii_digit()));
        assert!(pw.chars().any(|c| !c.is_ascii_alphanumeric()));

        let pin = generate_pin(6).expect("generate_pin(6) should succeed");
        assert_eq!(pin.len(), 6);
        assert!(pin.chars().all(|c| c.is_ascii_digit()));

        let token = generate_api_token(32).expect("generate_api_token(32) should succeed");
        assert!(!token.is_empty());
        assert_eq!(token.len(), 64);

        let weak_entropy = calculate_entropy_bits("123456");
        assert!(
            weak_entropy < 25.0,
            "Expected '123456' entropy < 25 bits, got {}",
            weak_entropy
        );

        let pw20 = generate_password(&PasswordGenOptions::default())
            .expect("default 20-char password should succeed");
        assert_eq!(pw20.len(), 20);
        let strong_entropy = calculate_entropy_bits(&pw20);
        assert!(
            strong_entropy > 100.0,
            "Expected 20-char all-class password entropy > 100 bits, got {}",
            strong_entropy
        );

        // Invalid options
        let zero_len = PasswordGenOptions {
            length: 0,
            ..Default::default()
        };
        assert!(matches!(
            generate_password(&zero_len),
            Err(VaultError::InvalidInput(_))
        ));

        let max_len = PasswordGenOptions {
            length: MAX_PASSWORD_LENGTH,
            ..Default::default()
        };
        assert_eq!(
            generate_password(&max_len)
                .expect("256-char password should succeed")
                .len(),
            MAX_PASSWORD_LENGTH
        );

        let too_long = PasswordGenOptions {
            length: MAX_PASSWORD_LENGTH + 1,
            ..Default::default()
        };
        assert!(matches!(
            generate_password(&too_long),
            Err(VaultError::InvalidInput(_))
        ));

        let no_charset = PasswordGenOptions {
            length: 16,
            uppercase: false,
            lowercase: false,
            digits: false,
            symbols: false,
        };
        assert!(matches!(
            generate_password(&no_charset),
            Err(VaultError::InvalidInput(_))
        ));

        assert!(matches!(
            generate_pin(3),
            Err(VaultError::InvalidInput(_))
        ));
        assert!(matches!(
            generate_pin(17),
            Err(VaultError::InvalidInput(_))
        ));
        assert!(matches!(
            generate_api_token(15),
            Err(VaultError::InvalidInput(_))
        ));
        assert!(matches!(
            generate_api_token(65),
            Err(VaultError::InvalidInput(_))
        ));
    }
}
