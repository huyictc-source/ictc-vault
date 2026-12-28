use argon2::{Algorithm, Argon2, Params, Version};
use rand::rngs::OsRng;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use zeroize::Zeroize;

use crate::crypto::SecretKey;
use crate::error::VaultError;

pub const DEFAULT_M_COST_KIB: u32 = 65_536;
pub const DEFAULT_T_COST: u32 = 3;
pub const DEFAULT_P_COST: u32 = 4;

pub const MAX_M_COST_KIB: u32 = 1_048_576;
pub const MAX_T_COST: u32 = 16;
pub const MAX_P_COST: u32 = 16;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct KdfParams {
    pub m_cost: u32,
    pub t_cost: u32,
    pub p_cost: u32,
}

impl Default for KdfParams {
    fn default() -> Self {
        Self {
            m_cost: DEFAULT_M_COST_KIB,
            t_cost: DEFAULT_T_COST,
            p_cost: DEFAULT_P_COST,
        }
    }
}

impl KdfParams {
    pub fn validate(&self) -> Result<(), VaultError> {
        if self.m_cost < DEFAULT_M_COST_KIB || self.m_cost > MAX_M_COST_KIB {
            return Err(VaultError::InvalidInput(format!(
                "Tham số Argon2id m_cost phải nằm trong khoảng {DEFAULT_M_COST_KIB}..={MAX_M_COST_KIB} KiB"
            )));
        }
        if self.t_cost < DEFAULT_T_COST || self.t_cost > MAX_T_COST {
            return Err(VaultError::InvalidInput(format!(
                "Tham số Argon2id t_cost phải nằm trong khoảng {DEFAULT_T_COST}..={MAX_T_COST}"
            )));
        }
        if self.p_cost < DEFAULT_P_COST || self.p_cost > MAX_P_COST {
            return Err(VaultError::InvalidInput(format!(
                "Tham số Argon2id p_cost phải nằm trong khoảng {DEFAULT_P_COST}..={MAX_P_COST}"
            )));
        }
        Ok(())
    }
}

pub fn generate_salt() -> [u8; 32] {
    let mut salt = [0u8; 32];
    OsRng.fill_bytes(&mut salt);
    salt
}

pub fn derive_kek(
    password: &str,
    keyfile_bytes: Option<&[u8]>,
    salt: &[u8; 32],
    params: &KdfParams,
) -> Result<SecretKey, VaultError> {
    params.validate()?;

    let argon_params = Params::new(params.m_cost, params.t_cost, params.p_cost, Some(32))
        .map_err(|e| VaultError::CryptoError(format!("Tham số Argon2id không hợp lệ: {e}")))?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, argon_params);

    let mut output = [0u8; 32];

    let hash_result = match keyfile_bytes {
        Some(kf) => {
            let mut kf_hash: [u8; 32] = Sha256::digest(kf).into();
            let mut hasher = Sha256::new();
            hasher.update(password.as_bytes());
            hasher.update([0x00u8]);
            hasher.update(kf_hash);
            kf_hash.zeroize();

            let mut mixed: [u8; 32] = hasher.finalize().into();
            let res = argon2.hash_password_into(&mixed, salt, &mut output);
            mixed.zeroize();
            res
        }
        None => argon2.hash_password_into(password.as_bytes(), salt, &mut output),
    };

    if let Err(e) = hash_result {
        output.zeroize();
        return Err(VaultError::CryptoError(format!(
            "Argon2id KDF thất bại: {e}"
        )));
    }

    let key = SecretKey::from_bytes(output);
    output.zeroize();
    Ok(key)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_argon2id_deterministic_and_keyfile_changes_kek() {
        let params = KdfParams::default();
        assert_eq!(params.m_cost, 65_536);
        assert_eq!(params.t_cost, 3);
        assert_eq!(params.p_cost, 4);
        assert!(params.validate().is_ok());

        let salt = generate_salt();
        assert_ne!(salt, [0u8; 32]);

        let kek_a = derive_kek("correct horse battery staple", None, &salt, &params)
            .expect("derive_kek without keyfile should succeed");
        let kek_b = derive_kek("correct horse battery staple", None, &salt, &params)
            .expect("second derive_kek without keyfile should succeed");
        assert_eq!(
            kek_a.as_bytes(),
            kek_b.as_bytes(),
            "Argon2id with identical inputs must be deterministic"
        );

        let kek_with_kf = derive_kek(
            "correct horse battery staple",
            Some(b"secret-keyfile-entropy-bytes"),
            &salt,
            &params,
        )
        .expect("derive_kek with keyfile should succeed");
        assert_ne!(
            kek_a.as_bytes(),
            kek_with_kf.as_bytes(),
            "Adding a keyfile must change the derived KEK"
        );

        let kek_with_kf_2 = derive_kek(
            "correct horse battery staple",
            Some(b"secret-keyfile-entropy-bytes"),
            &salt,
            &params,
        )
        .expect("second derive_kek with same keyfile should succeed");
        assert_eq!(
            kek_with_kf.as_bytes(),
            kek_with_kf_2.as_bytes(),
            "Keyfile derivation must also be deterministic"
        );
    }

    #[test]
    fn test_kdf_params_validate_rejects_weak_params() {
        let weak_mem = KdfParams {
            m_cost: 32_768,
            t_cost: 3,
            p_cost: 4,
        };
        assert!(matches!(
            weak_mem.validate(),
            Err(VaultError::InvalidInput(_))
        ));

        let weak_time = KdfParams {
            m_cost: 65_536,
            t_cost: 2,
            p_cost: 4,
        };
        assert!(matches!(
            weak_time.validate(),
            Err(VaultError::InvalidInput(_))
        ));

        let weak_lanes = KdfParams {
            m_cost: 65_536,
            t_cost: 3,
            p_cost: 3,
        };
        assert!(matches!(
            weak_lanes.validate(),
            Err(VaultError::InvalidInput(_))
        ));

        let excessive_mem = KdfParams {
            m_cost: MAX_M_COST_KIB + 1,
            t_cost: 3,
            p_cost: 4,
        };
        assert!(matches!(
            excessive_mem.validate(),
            Err(VaultError::InvalidInput(_))
        ));

        let excessive_time = KdfParams {
            m_cost: 65_536,
            t_cost: MAX_T_COST + 1,
            p_cost: 4,
        };
        assert!(matches!(
            excessive_time.validate(),
            Err(VaultError::InvalidInput(_))
        ));

        let excessive_lanes = KdfParams {
            m_cost: 65_536,
            t_cost: 3,
            p_cost: MAX_P_COST + 1,
        };
        assert!(matches!(
            excessive_lanes.validate(),
            Err(VaultError::InvalidInput(_))
        ));
    }
}
