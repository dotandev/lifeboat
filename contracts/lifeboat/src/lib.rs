//! # Lifeboat
//!
//! A Stellar smart account that is quantum-safe **before** Q-day and switches itself to
//! post-quantum-only signing **on** Q-day, without its owner having to notice.
//!
//! It holds two keys:
//! - a classical key for everyday use: an **Ed25519** key, or a **passkey** (WebAuthn, secp256r1:
//!   Face ID, Touch ID, Windows Hello, a YubiKey). Both fall to Shor's algorithm;
//! - a post-quantum **ML-DSA-65** key (FIPS 204), verified on-chain by the host function added in
//!   Protocol 30.
//!
//! It watches one or more [Quantum Canaries](../canary/index.html): public bounties locked to keys
//! nobody knows. The moment any watched canary is claimed, which proves that someone can forge
//! classical signatures, the account latches into [`Mode::PqOnly`] for good and Ed25519 signatures
//! stop authorizing anything.
//!
//! Rules enforced in [`__check_auth`](Lifeboat::__check_auth):
//! - [`Mode::Classic`]: either key may authorize payments.
//! - [`Mode::Hybrid`]: both keys must sign everything (safe even against a quantum attacker who
//!   strikes before any canary falls).
//! - [`Mode::PqOnly`]: only the ML-DSA key counts.
//! - In every mode, changing the account itself (keys, mode, canaries) needs the ML-DSA key, so a
//!   stolen or forged classical key can never lock the owner out.
#![no_std]

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contractclient, contracterror, contractevent, contractimpl, contracttype,
    crypto::Hash,
    Address, Bytes, BytesN, Env, Vec,
};

#[cfg(test)]
mod test;

/// ML-DSA-65 verifying key length (FIPS 204).
pub const ML_DSA_65_PK_LEN: u32 = 1952;
/// ML-DSA-65 signature length (FIPS 204).
pub const ML_DSA_65_SIG_LEN: u32 = 3309;
/// Context string every Lifeboat ML-DSA signature is bound to (FIPS 204 `ctx`).
pub const ML_DSA_CONTEXT: &[u8] = b"lifeboat-v1";
/// Most canaries one account can watch. Each is one cheap read per authorization.
pub const MAX_CANARIES: u32 = 4;

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Mode {
    /// Either key may authorize. Most convenient. Protected by the canary tripwire.
    Classic = 0,
    /// Both keys must sign. Protected even against a silent quantum attacker.
    Hybrid = 1,
    /// Only the post-quantum key counts.
    PqOnly = 2,
}

/// Longest WebAuthn `clientDataJSON` the account will read.
pub const MAX_CLIENT_DATA_LEN: u32 = 1024;

/// The classical, everyday key. Convenient today, forgeable on Q-day.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum ClassicKey {
    /// Raw Ed25519 public key.
    Ed25519(BytesN<32>),
    /// WebAuthn passkey: uncompressed secp256r1 public key (`0x04 || x || y`).
    Passkey(BytesN<65>),
}

/// A WebAuthn assertion, as returned by `navigator.credentials.get()`.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WebAuthn {
    pub authenticator_data: Bytes,
    /// Must carry the base64url signature payload as its `challenge`.
    pub client_data_json: Bytes,
    /// Compact `r || s`, low-S.
    pub signature: BytesN<64>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum ClassicSignature {
    /// No classical signature (post-quantum only).
    None,
    Ed25519(BytesN<64>),
    Passkey(WebAuthn),
}

/// What a wallet attaches to an authorization for this account.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Signatures {
    /// Signature by the classical key over the 32-byte signature payload.
    pub classic: ClassicSignature,
    /// ML-DSA-65 signature over the 32-byte signature payload, context `lifeboat-v1`.
    pub ml_dsa: Option<BytesN<3309>>,
}

/// Why the account is locked into post-quantum-only mode.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Lockdown {
    /// A watched canary was claimed.
    Canary(Address),
    /// The owner declared a quantum emergency.
    Owner,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// No valid signature was attached.
    MissingSignature = 1,
    /// This mode needs the Ed25519 signature too.
    ClassicSignatureRequired = 2,
    /// This mode, or this action, needs the ML-DSA signature.
    QuantumSignatureRequired = 3,
    /// The account is locked into post-quantum-only mode and cannot be downgraded.
    QuantumLocked = 4,
    /// Too many canaries.
    TooManyCanaries = 5,
    /// Canary is not watched by this account.
    UnknownCanary = 6,
    /// This account does not deploy contracts on its owner's behalf.
    UnsupportedContext = 7,
    /// The classical signature is not of the kind the classical key needs.
    WrongClassicScheme = 8,
    /// The passkey assertion is malformed or was made for another payload.
    BadWebAuthn = 9,
}

#[contractclient(name = "CanaryClient")]
pub trait CanaryInterface {
    fn tripped(env: Env) -> bool;
}

/// Emitted once, the first time the account notices a tripped canary or the owner locks it.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct QuantumLockdown {
    pub reason: Lockdown,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ModeChanged {
    pub mode: Mode,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct KeyRotated {
    #[topic]
    pub quantum: bool,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    ClassicKey,
    PqKey,
    Mode,
    Canaries,
    Lockdown,
}

const DAY_IN_LEDGERS: u32 = 17_280;
const BUMP: u32 = 120 * DAY_IN_LEDGERS;
const THRESHOLD: u32 = BUMP - 7 * DAY_IN_LEDGERS;

#[contract]
pub struct Lifeboat;

#[contractimpl]
impl Lifeboat {
    pub fn __constructor(
        env: Env,
        classic_key: ClassicKey,
        pq_key: BytesN<1952>,
        mode: Mode,
        canaries: Vec<Address>,
    ) -> Result<(), Error> {
        if canaries.len() > MAX_CANARIES {
            return Err(Error::TooManyCanaries);
        }
        let s = env.storage().instance();
        s.set(&DataKey::ClassicKey, &classic_key);
        s.set(&DataKey::PqKey, &pq_key);
        s.set(&DataKey::Mode, &mode);
        s.set(&DataKey::Canaries, &canaries);
        bump(&env);
        Ok(())
    }

    // ------------------------------------------------------------------
    // Account management. Every one of these needs the ML-DSA signature.
    // ------------------------------------------------------------------

    /// Change the signing mode. Refused below `PqOnly` once the account is locked.
    pub fn set_mode(env: Env, mode: Mode) -> Result<(), Error> {
        require_self(&env);
        if mode != Mode::PqOnly && lockdown(&env).is_some() {
            return Err(Error::QuantumLocked);
        }
        env.storage().instance().set(&DataKey::Mode, &mode);
        ModeChanged { mode }.publish(&env);
        Ok(())
    }

    /// Lock the account into post-quantum-only mode for good (e.g. on news of a breakthrough).
    pub fn declare_emergency(env: Env) {
        require_self(&env);
        if lockdown(&env).is_none() {
            set_lockdown(&env, Lockdown::Owner);
        }
    }

    /// Replace the everyday key, e.g. move from a seed-phrase Ed25519 key to a passkey.
    pub fn rotate_classic_key(env: Env, classic_key: ClassicKey) {
        require_self(&env);
        env.storage()
            .instance()
            .set(&DataKey::ClassicKey, &classic_key);
        KeyRotated { quantum: false }.publish(&env);
    }

    pub fn rotate_pq_key(env: Env, pq_key: BytesN<1952>) {
        require_self(&env);
        env.storage().instance().set(&DataKey::PqKey, &pq_key);
        KeyRotated { quantum: true }.publish(&env);
    }

    pub fn add_canary(env: Env, canary: Address) -> Result<(), Error> {
        require_self(&env);
        let mut list = canaries(&env);
        if !list.contains(&canary) {
            if list.len() >= MAX_CANARIES {
                return Err(Error::TooManyCanaries);
            }
            list.push_back(canary);
            env.storage().instance().set(&DataKey::Canaries, &list);
        }
        Ok(())
    }

    pub fn remove_canary(env: Env, canary: Address) -> Result<(), Error> {
        require_self(&env);
        let mut list = canaries(&env);
        let i = list.first_index_of(&canary).ok_or(Error::UnknownCanary)?;
        list.remove(i);
        env.storage().instance().set(&DataKey::Canaries, &list);
        Ok(())
    }

    // ------------------------------------------------------------------
    // Views
    // ------------------------------------------------------------------

    /// The mode the owner chose.
    pub fn mode(env: Env) -> Mode {
        mode(&env)
    }

    /// The mode actually enforced right now, taking canaries and lockdown into account.
    pub fn effective_mode(env: Env) -> Mode {
        if lockdown(&env).is_some() || first_tripped(&env).is_some() {
            Mode::PqOnly
        } else {
            mode(&env)
        }
    }

    pub fn lockdown(env: Env) -> Option<Lockdown> {
        lockdown(&env)
    }

    pub fn canaries(env: Env) -> Vec<Address> {
        canaries(&env)
    }

    pub fn classic_key(env: Env) -> ClassicKey {
        env.storage().instance().get(&DataKey::ClassicKey).unwrap()
    }

    pub fn pq_key(env: Env) -> BytesN<1952> {
        env.storage().instance().get(&DataKey::PqKey).unwrap()
    }
}

#[contractimpl]
impl CustomAccountInterface for Lifeboat {
    type Signature = Signatures;
    type Error = Error;

    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        signatures: Signatures,
        auth_contexts: Vec<Context>,
    ) -> Result<(), Error> {
        bump(&env);
        let mode = enforce_canaries(&env);
        let payload: Bytes = signature_payload.to_bytes().into();

        // Verify whatever was attached. The host aborts on an invalid signature, so "present"
        // below means "present and valid".
        let pq_signed = match &signatures.ml_dsa {
            Some(sig) => {
                let pk: BytesN<1952> = env.storage().instance().get(&DataKey::PqKey).unwrap();
                env.crypto().ml_dsa_65_verify(
                    &pk,
                    &payload,
                    sig,
                    &Bytes::from_slice(&env, ML_DSA_CONTEXT),
                );
                true
            }
            None => false,
        };
        // After Q-day a classical signature proves nothing, so don't even look at it.
        let classic_signed = mode != Mode::PqOnly
            && match &signatures.classic {
                ClassicSignature::None => false,
                sig => {
                    verify_classic(&env, &signature_payload, sig)?;
                    true
                }
            };

        match mode {
            Mode::Classic if !(classic_signed || pq_signed) => return Err(Error::MissingSignature),
            Mode::Hybrid if !pq_signed => return Err(Error::QuantumSignatureRequired),
            Mode::Hybrid if !classic_signed => return Err(Error::ClassicSignatureRequired),
            Mode::PqOnly if !pq_signed => return Err(Error::QuantumSignatureRequired),
            _ => {}
        }

        let me = env.current_contract_address();
        for context in auth_contexts.iter() {
            match context {
                // Touching the account itself (keys, mode, canaries) always needs the PQ key.
                Context::Contract(c) if c.contract == me && !pq_signed => {
                    return Err(Error::QuantumSignatureRequired)
                }
                Context::Contract(_) => {}
                Context::CreateContractHostFn(_) | Context::CreateContractWithCtorHostFn(_) => {
                    return Err(Error::UnsupportedContext)
                }
            }
        }
        Ok(())
    }
}

fn verify_classic(env: &Env, payload: &Hash<32>, sig: &ClassicSignature) -> Result<(), Error> {
    let key: ClassicKey = env.storage().instance().get(&DataKey::ClassicKey).unwrap();
    match (key, sig) {
        (ClassicKey::Ed25519(pk), ClassicSignature::Ed25519(sig)) => {
            env.crypto()
                .ed25519_verify(&pk, &payload.to_bytes().into(), sig);
        }
        (ClassicKey::Passkey(pk), ClassicSignature::Passkey(assertion)) => {
            verify_webauthn(env, &pk, payload, assertion)?;
        }
        _ => return Err(Error::WrongClassicScheme),
    }
    Ok(())
}

/// WebAuthn (level 2) assertion check: the user was present, `clientDataJSON` is a `webauthn.get`
/// for exactly this payload, and the passkey signed `authenticatorData || sha256(clientDataJSON)`.
fn verify_webauthn(
    env: &Env,
    pk: &BytesN<65>,
    payload: &Hash<32>,
    a: &WebAuthn,
) -> Result<(), Error> {
    // authenticatorData = rpIdHash (32) || flags (1) || signCount (4) || ...
    if a.authenticator_data.len() < 37 || a.authenticator_data.get_unchecked(32) & 0x01 == 0 {
        return Err(Error::BadWebAuthn);
    }
    let len = a.client_data_json.len();
    if len > MAX_CLIENT_DATA_LEN {
        return Err(Error::BadWebAuthn);
    }
    let mut buf = [0u8; MAX_CLIENT_DATA_LEN as usize];
    let json = &mut buf[..len as usize];
    a.client_data_json.copy_into_slice(json);
    let challenge = base64url_32(&payload.to_array());
    if !json_has(json, b"\"type\":\"webauthn.get\"")
        || !json_has_string(json, b"\"challenge\":\"", &challenge)
    {
        return Err(Error::BadWebAuthn);
    }

    let mut signed = a.authenticator_data.clone();
    signed.append(&env.crypto().sha256(&a.client_data_json).to_bytes().into());
    let digest = env.crypto().sha256(&signed);
    env.crypto().secp256r1_verify(pk, &digest, &a.signature);
    Ok(())
}

fn find(hay: &[u8], needle: &[u8]) -> Option<usize> {
    hay.windows(needle.len()).position(|w| w == needle)
}

fn json_has(json: &[u8], needle: &[u8]) -> bool {
    find(json, needle).is_some()
}

/// `key` (which ends in the opening quote) followed by exactly `value` and a closing quote.
fn json_has_string(json: &[u8], key: &[u8], value: &[u8]) -> bool {
    match find(json, key) {
        Some(i) => {
            let start = i + key.len();
            let end = start + value.len();
            end < json.len() && &json[start..end] == value && json[end] == b'"'
        }
        None => false,
    }
}

/// Unpadded base64url of 32 bytes (43 characters), as browsers encode WebAuthn challenges.
fn base64url_32(bytes: &[u8; 32]) -> [u8; 43] {
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = [0u8; 43];
    let mut o = 0;
    let mut i = 0;
    while i < 32 {
        let b0 = bytes[i] as u32;
        let b1 = if i + 1 < 32 { bytes[i + 1] as u32 } else { 0 };
        let b2 = if i + 2 < 32 { bytes[i + 2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        let chars = [(n >> 18) & 63, (n >> 12) & 63, (n >> 6) & 63, n & 63];
        let take = if i + 3 <= 32 { 4 } else { 1 + (32 - i) };
        for c in chars.iter().take(take) {
            out[o] = ALPHABET[*c as usize];
            o += 1;
        }
        i += 3;
    }
    out
}

/// Look at the canaries; latch into lockdown the first time one has fallen.
fn enforce_canaries(env: &Env) -> Mode {
    if lockdown(env).is_some() {
        return Mode::PqOnly;
    }
    if let Some(canary) = first_tripped(env) {
        set_lockdown(env, Lockdown::Canary(canary));
        return Mode::PqOnly;
    }
    mode(env)
}

fn first_tripped(env: &Env) -> Option<Address> {
    for canary in canaries(env).iter() {
        // A canary that can't be read (archived, broken) is not evidence of a break. Owners who
        // want protection against that use Hybrid mode.
        if let Ok(Ok(true)) = CanaryClient::new(env, &canary).try_tripped() {
            return Some(canary);
        }
    }
    None
}

fn set_lockdown(env: &Env, reason: Lockdown) {
    env.storage().instance().set(&DataKey::Lockdown, &reason);
    QuantumLockdown { reason }.publish(env);
}

fn lockdown(env: &Env) -> Option<Lockdown> {
    env.storage().instance().get(&DataKey::Lockdown)
}

fn mode(env: &Env) -> Mode {
    env.storage().instance().get(&DataKey::Mode).unwrap()
}

fn canaries(env: &Env) -> Vec<Address> {
    env.storage()
        .instance()
        .get(&DataKey::Canaries)
        .unwrap_or_else(|| Vec::new(env))
}

fn require_self(env: &Env) {
    env.current_contract_address().require_auth();
    bump(env);
}

fn bump(env: &Env) {
    env.storage().instance().extend_ttl(THRESHOLD, BUMP);
}
