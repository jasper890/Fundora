//! Key material: BIP-39 English recovery words, SEP-0005 derivation (SLIP-0010 ed25519, `m/44'/148'/0'`) and
//! SEP-53 message signatures (ADR-0004).

use base64::{engine::general_purpose::STANDARD as BASE64, Engine};
use bip39::{Language, Mnemonic};
use ed25519_dalek::{Signer, SigningKey};
use hmac::{Hmac, KeyInit, Mac};
use sha2::{Digest, Sha256, Sha512};

use crate::{public_str, refuse, secret_str, signing_key};

const WORD_COUNT: usize = 12;
/// SEP-53: this prefix is what separates a message signature from a transaction signature.
const MESSAGE_PREFIX: &[u8] = b"Stellar Signed Message:\n";
const MAX_MESSAGE_BYTES: usize = 1024;

fn hmac_sha512(key: &[u8], parts: &[&[u8]]) -> [u8; 64] {
    let mut mac = Hmac::<Sha512>::new_from_slice(key).expect("HMAC takes keys of any length");
    for part in parts {
        mac.update(part);
    }
    mac.finalize().into_bytes().into()
}

/// SLIP-0010 ed25519 private key at a path of hardened indexes (ed25519 has no other kind).
pub(crate) fn derive(seed: &[u8], path: &[u32]) -> [u8; 32] {
    let mut node = hmac_sha512(b"ed25519 seed", &[seed]);
    for index in path {
        let (key, chain) = node.split_at(32);
        node = hmac_sha512(chain, &[&[0], key, &(index | 0x8000_0000).to_be_bytes()]);
    }
    let mut key = [0u8; 32];
    key.copy_from_slice(&node[..32]);
    node.fill(0);
    key
}

/// (secret `S…`, public `G…`) of the primary account, `m/44'/148'/0'`, with no BIP-39 passphrase.
fn primary_account(mnemonic: &Mnemonic) -> (String, String) {
    let mut seed = mnemonic.to_seed_normalized("");
    let mut private = derive(&seed, &[44, 148, 0]);
    let key = SigningKey::from_bytes(&private);
    seed.fill(0);
    private.fill(0);
    (secret_str(key.to_bytes()), public_str(key.verifying_key().to_bytes()))
}

/// A new wallet from the operating system's secure random generator: (12 words, secret `S…`, public `G…`).
pub fn generate() -> Result<(String, String, String), String> {
    let mut entropy = [0u8; 16];
    getrandom::fill(&mut entropy).map_err(|_| "The phone's secure random generator is unavailable.".to_string())?;
    let mnemonic = Mnemonic::from_entropy(&entropy).map_err(|_| "The recovery words could not be created.".to_string())?;
    entropy.fill(0);
    let (secret, public) = primary_account(&mnemonic);
    Ok((mnemonic.words().collect::<Vec<_>>().join(" "), secret, public))
}

/// The (secret, public) pair for 12 recovery words. The error never repeats what was typed.
pub fn restore(phrase: &str) -> Result<(String, String), String> {
    let normalized = phrase.split_whitespace().map(str::to_lowercase).collect::<Vec<_>>().join(" ");
    Mnemonic::parse_in_normalized(Language::English, &normalized)
        .ok()
        .filter(|mnemonic| mnemonic.word_count() == WORD_COUNT)
        .map(|mnemonic| primary_account(&mnemonic))
        .ok_or_else(|| "Those are not 12 valid recovery words. Check the spelling and order. Nothing was changed.".to_string())
}

/// Base64 SEP-53 signature of `message`. There is deliberately no way to sign without the prefix: a transaction
/// signature is over a hash whose input starts with the network ID, so this can never produce one.
pub fn sign_message(message: &str, secret: &str) -> Result<String, String> {
    if message.is_empty() || message.len() > MAX_MESSAGE_BYTES {
        return Err(refuse("The message to sign is empty or too long."));
    }
    let hash = Sha256::new().chain_update(MESSAGE_PREFIX).chain_update(message.as_bytes()).finalize();
    Ok(BASE64.encode(signing_key(secret)?.sign(&hash).to_bytes()))
}
