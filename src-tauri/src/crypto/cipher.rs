use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use rand::rngs::OsRng;
use rand::RngCore;
use zeroize::Zeroize;

use crate::crypto::SecretKey;
use crate::error::VaultError;

pub fn generate_dek() -> SecretKey {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    let key = SecretKey::from_bytes(bytes);
    bytes.zeroize();
    key
}

pub fn encrypt_aead(
    key: &SecretKey,
    plaintext: &[u8],
    aad: &[u8],
) -> Result<(Vec<u8>, [u8; 12]), VaultError> {
    let cipher = Aes256Gcm::new_from_slice(key.as_bytes())
        .map_err(|e| VaultError::CryptoError(format!("Không thể khởi tạo AES-256-GCM: {e}")))?;

    let mut nonce_bytes = [0u8; 12];
    OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);

    let ciphertext = cipher
        .encrypt(nonce, Payload { msg: plaintext, aad })
        .map_err(|e| VaultError::CryptoError(format!("Mã hóa AES-256-GCM thất bại: {e}")))?;

    Ok((ciphertext, nonce_bytes))
}

pub fn decrypt_aead(
    key: &SecretKey,
    ciphertext: &[u8],
    nonce: &[u8; 12],
    aad: &[u8],
) -> Result<Vec<u8>, VaultError> {
    let cipher = Aes256Gcm::new_from_slice(key.as_bytes())
        .map_err(|e| VaultError::CryptoError(format!("Không thể khởi tạo AES-256-GCM: {e}")))?;

    let nonce = Nonce::from_slice(nonce);

    cipher
        .decrypt(nonce, Payload { msg: ciphertext, aad })
        .map_err(|_| {
            VaultError::CryptoError(
                "Giải mã AES-256-GCM thất bại hoặc dữ liệu/AAD đã bị thay đổi".into(),
            )
        })
}

pub fn wrap_dek(
    kek: &SecretKey,
    dek: &SecretKey,
    header_aad: &[u8],
) -> Result<(Vec<u8>, [u8; 12]), VaultError> {
    encrypt_aead(kek, dek.as_bytes(), header_aad)
}

pub fn unwrap_dek(
    kek: &SecretKey,
    wrapped: &[u8],
    nonce: &[u8; 12],
    header_aad: &[u8],
) -> Result<SecretKey, VaultError> {
    let mut raw = decrypt_aead(kek, wrapped, nonce, header_aad)?;
    if raw.len() != 32 {
        raw.zeroize();
        return Err(VaultError::CryptoError(
            "Độ dài DEK sau giải mã không hợp lệ".into(),
        ));
    }

    let mut key_bytes = [0u8; 32];
    key_bytes.copy_from_slice(&raw);
    raw.zeroize();

    let dek = SecretKey::from_bytes(key_bytes);
    key_bytes.zeroize();
    Ok(dek)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_envelope_wrap_unwrap_and_tamper_rejected() {
        let kek = generate_dek();
        let dek = generate_dek();
        let header_aad = b"vault_id:0190-ictc|schema:1|entry_id:header";

        let (wrapped, nonce) =
            wrap_dek(&kek, &dek, header_aad).expect("wrap_dek should succeed");
        let unwrapped =
            unwrap_dek(&kek, &wrapped, &nonce, header_aad).expect("unwrap_dek should succeed");
        assert_eq!(unwrapped.as_bytes(), dek.as_bytes());

        // Flip 1 bit in ciphertext -> MUST fail with CryptoError
        let mut tampered = wrapped.clone();
        tampered[0] ^= 0x01;
        let tamper_err = unwrap_dek(&kek, &tampered, &nonce, header_aad);
        assert!(
            matches!(tamper_err, Err(VaultError::CryptoError(_))),
            "Expected CryptoError on bit-flipped ciphertext, got: {:?}",
            tamper_err
        );

        // Change AAD (entry_id mismatch) -> MUST fail with CryptoError
        let wrong_aad = b"vault_id:0190-ictc|schema:1|entry_id:other-entry";
        let aad_err = unwrap_dek(&kek, &wrapped, &nonce, wrong_aad);
        assert!(
            matches!(aad_err, Err(VaultError::CryptoError(_))),
            "Expected CryptoError on AAD mismatch, got: {:?}",
            aad_err
        );
    }

    #[test]
    fn test_aead_roundtrip_and_unique_nonces() {
        let dek = generate_dek();
        let plaintext = b"sensitive-secret-payload-utf8-mat-khau";
        let aad = b"entry_id:abc-123";

        let (ct1, nonce1) = encrypt_aead(&dek, plaintext, aad).expect("first encrypt");
        let (ct2, nonce2) = encrypt_aead(&dek, plaintext, aad).expect("second encrypt");

        assert_ne!(nonce1, nonce2, "Each encryption must use a unique 12B nonce");
        assert_ne!(ct1, ct2, "Ciphertexts with different nonces must differ");

        let pt1 = decrypt_aead(&dek, &ct1, &nonce1, aad).expect("first decrypt");
        let pt2 = decrypt_aead(&dek, &ct2, &nonce2, aad).expect("second decrypt");
        assert_eq!(pt1, plaintext);
        assert_eq!(pt2, plaintext);

        // Debug representation of SecretKey must redact raw bytes
        assert_eq!(format!("{:?}", dek), "SecretKey([REDACTED])");
    }
}
