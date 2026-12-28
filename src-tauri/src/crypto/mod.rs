use std::fmt;
use zeroize::{Zeroize, ZeroizeOnDrop};

pub mod cipher;
pub mod generator;
pub mod kdf;

pub use cipher::{decrypt_aead, encrypt_aead, generate_dek, unwrap_dek, wrap_dek};
pub use generator::{
    calculate_entropy_bits, generate_api_token, generate_password, generate_pin,
    PasswordGenOptions,
};
pub use kdf::{derive_kek, generate_salt, KdfParams};

/// 256-bit secret key material (KEK or DEK).
///
/// Intentionally does NOT implement `Serialize`, `Deserialize`, or `Copy`
/// to prevent secret key material from crossing IPC boundaries or being silently duplicated.
#[derive(Zeroize, ZeroizeOnDrop)]
pub struct SecretKey([u8; 32]);

impl SecretKey {
    pub fn from_bytes(bytes: [u8; 32]) -> Self {
        Self(bytes)
    }

    pub fn as_bytes(&self) -> &[u8; 32] {
        &self.0
    }
}

impl fmt::Debug for SecretKey {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("SecretKey([REDACTED])")
    }
}
