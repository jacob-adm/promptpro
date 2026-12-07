use aes_gcm::{
    aead::{Aead, KeyInit},
    Aes256Gcm, Key, Nonce,
};
use anyhow::Result;
use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use rand::{rngs::OsRng, RngCore};
use zeroize::Zeroize;

#[derive(Zeroize)]
#[zeroize(drop)]
pub struct EncryptionKey {
    key: Key<Aes256Gcm>,
}

impl EncryptionKey {
    pub fn new() -> Result<Self> {
        let mut key_bytes = [0u8; 32];
        OsRng.fill_bytes(&mut key_bytes);
        let key = Key::<Aes256Gcm>::from_slice(&key_bytes);
        Ok(Self { key: key.clone() })
    }

    /// An AES-256 key is 32 bytes; any other length is an error (`from_slice` would panic).
    pub fn from_bytes(bytes: &[u8]) -> Result<Self> {
        if bytes.len() != 32 {
            return Err(anyhow::anyhow!("an encryption key is 32 bytes, not {}", bytes.len()));
        }
        let key = Key::<Aes256Gcm>::from_slice(bytes);
        Ok(Self { key: key.clone() })
    }

    pub fn to_bytes(&self) -> Vec<u8> {
        self.key.to_vec()
    }
}

pub struct EncryptedData {
    pub nonce: Vec<u8>,
    pub ciphertext: Vec<u8>,
}

impl EncryptedData {
    pub fn to_string(&self) -> String {
        let mut combined = Vec::new();
        combined.extend_from_slice(&self.nonce);
        combined.extend_from_slice(&self.ciphertext);
        BASE64.encode(&combined)
    }

    pub fn from_string(s: &str) -> Result<Self> {
        let decoded = BASE64.decode(s)?;
        if decoded.len() < 12 {
            return Err(anyhow::anyhow!("Invalid encrypted data format"));
        }
        let nonce = decoded[..12].to_vec();
        let ciphertext = decoded[12..].to_vec();
        Ok(Self { nonce, ciphertext })
    }
}

pub fn encrypt_data(key: &EncryptionKey, data: &str) -> Result<EncryptedData> {
    let cipher = Aes256Gcm::new(&key.key);
    let mut nonce_bytes = [0u8; 12];
    OsRng.fill_bytes(&mut nonce_bytes);
    let nonce = Nonce::from_slice(&nonce_bytes);

    let ciphertext = cipher
        .encrypt(nonce, data.as_bytes())
        .map_err(|e| anyhow::anyhow!("Encryption failed: {}", e))?;

    Ok(EncryptedData {
        nonce: nonce_bytes.to_vec(),
        ciphertext,
    })
}

pub fn decrypt_data(key: &EncryptionKey, encrypted: &EncryptedData) -> Result<String> {
    let cipher = Aes256Gcm::new(&key.key);
    let nonce = Nonce::from_slice(&encrypted.nonce);

    let plaintext = cipher
        .decrypt(nonce, encrypted.ciphertext.as_ref())
        .map_err(|e| anyhow::anyhow!("Decryption failed: {}", e))?;
    Ok(String::from_utf8(plaintext)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_encryption_decryption() -> Result<()> {
        let key = EncryptionKey::new()?;
        let original_data = "Test data for encryption";

        let encrypted = encrypt_data(&key, original_data)?;
        let encrypted_str = encrypted.to_string();
        let decrypted = decrypt_data(&key, &EncryptedData::from_string(&encrypted_str)?)?;

        assert_eq!(original_data, decrypted);
        Ok(())
    }

    #[test]
    fn a_key_that_is_not_32_bytes_is_an_error_not_a_crash() {
        for len in [0, 16, 31, 33] {
            assert!(EncryptionKey::from_bytes(&vec![7u8; len]).is_err(), "{len}-byte key");
        }
        assert!(EncryptionKey::from_bytes(&[7u8; 32]).is_ok());
    }
} 