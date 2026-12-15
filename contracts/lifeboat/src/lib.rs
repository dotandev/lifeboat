//! # Lifeboat
//!
//! A Stellar smart account that is quantum-safe **before** Q-day and switches itself to
//! post-quantum-only signing **on** Q-day, without its owner having to notice.
//!
//! It holds two keys:
//! - a classical **Ed25519** key, convenient and supported everywhere;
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

/// What a wallet attaches to an authorization for this account.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Signatures {
    /// Ed25519 signature over the 32-byte signature payload.
    pub ed25519: Option<BytesN<64>>,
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
        classic_key: BytesN<32>,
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

    pub fn rotate_classic_key(env: Env, classic_key: BytesN<32>) {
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

    pub fn classic_key(env: Env) -> BytesN<32> {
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
            && match &signatures.ed25519 {
                Some(sig) => {
                    let pk: BytesN<32> =
                        env.storage().instance().get(&DataKey::ClassicKey).unwrap();
                    env.crypto().ed25519_verify(&pk, &payload, sig);
                    true
                }
                None => false,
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
