//! # Quantum Canary
//!
//! A public bounty locked to a public key that **nobody knows the private key for**.
//!
//! The key is a "nothing-up-my-sleeve" point: it is derived by hashing a public seed string onto
//! the curve (RFC 9380 hash-to-curve), so its discrete log is unknown to everyone, including
//! whoever deployed it. Anyone can re-derive the key from [`CanaryInfo::seed`] and check it.
//!
//! Producing a valid signature for that key therefore means the signature scheme itself has been
//! broken, for example by a quantum computer running Shor's algorithm. Whoever does it can claim
//! the bounty. The claim flips [`Canary::tripped`] to `true` forever, and every Lifeboat account
//! that watches this canary stops accepting classical signatures from that moment on.
//!
//! Claims are bound to the recipient address, so a pending claim copied from the mempool is
//! useless to a front-runner.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, crypto::Hash, token,
    xdr::ToXdr, Address, Bytes, BytesN, Env, String, Vec,
};

#[cfg(test)]
mod test;

/// Domain separator for claim messages.
pub const CLAIM_DOMAIN: &[u8] = b"LIFEBOAT_QUANTUM_CANARY_CLAIM_V1";

/// Most bounty tokens one canary can hold. Fixed at deploy time so nobody can grief a claim by
/// adding junk tokens.
pub const MAX_BOUNTY_TOKENS: u32 = 8;

/// The signature scheme a canary watches.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum CanaryKey {
    /// Stellar's account signature scheme (G... addresses, most smart accounts).
    Ed25519(BytesN<32>),
    /// NIST P-256, the curve behind passkeys / WebAuthn smart wallets. SEC1 uncompressed point.
    Secp256r1(BytesN<65>),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CanaryInfo {
    pub key: CanaryKey,
    /// Public seed the key was hashed from. Anyone can recompute the key from it.
    pub seed: String,
    /// Hash-to-curve suite used, e.g. `edwards25519_XMD:SHA-512_ELL2_RO_`.
    pub suite: String,
    /// Tokens whose full balance is paid to whoever trips the canary.
    pub bounty_tokens: Vec<Address>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Trip {
    /// Address that received the bounty.
    pub recipient: Address,
    pub ledger: u32,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Info,
    Trip,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The canary was already tripped.
    AlreadyTripped = 1,
    /// Signature has the wrong shape for this canary's scheme.
    WrongSignatureType = 2,
    /// Deposit amount must be positive and the token must be a bounty token.
    InvalidDeposit = 3,
    /// Too many bounty tokens.
    TooManyTokens = 4,
}

/// A signature over [`Canary::claim_message`].
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum CanarySignature {
    Ed25519(BytesN<64>),
    Secp256r1(BytesN<64>),
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Tripped {
    #[topic]
    pub recipient: Address,
    pub ledger: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BountyAdded {
    #[topic]
    pub from: Address,
    #[topic]
    pub token: Address,
    pub amount: i128,
}

const DAY_IN_LEDGERS: u32 = 17_280;
const BUMP: u32 = 120 * DAY_IN_LEDGERS;
const THRESHOLD: u32 = BUMP - 7 * DAY_IN_LEDGERS;

#[contract]
pub struct Canary;

#[contractimpl]
impl Canary {
    pub fn __constructor(
        env: Env,
        key: CanaryKey,
        seed: String,
        suite: String,
        bounty_tokens: Vec<Address>,
    ) -> Result<(), Error> {
        if bounty_tokens.len() > MAX_BOUNTY_TOKENS {
            return Err(Error::TooManyTokens);
        }
        let info = CanaryInfo {
            key,
            seed,
            suite,
            bounty_tokens,
        };
        env.storage().instance().set(&DataKey::Info, &info);
        bump(&env);
        Ok(())
    }

    /// The 32-byte message a claimant must sign: `sha256(domain || canary || recipient)`.
    pub fn claim_message(env: Env, recipient: Address) -> BytesN<32> {
        claim_digest(&env, &recipient).to_bytes()
    }

    /// Prove the canary's signature scheme is broken and collect the bounty.
    ///
    /// The host aborts the transaction if the signature does not verify, so the only way this
    /// call succeeds is with a real forgery for a key nobody holds.
    pub fn claim(env: Env, recipient: Address, signature: CanarySignature) -> Result<(), Error> {
        bump(&env);
        if env.storage().instance().has(&DataKey::Trip) {
            return Err(Error::AlreadyTripped);
        }
        let info = info(&env);
        let digest = claim_digest(&env, &recipient);
        match (&info.key, &signature) {
            (CanaryKey::Ed25519(pk), CanarySignature::Ed25519(sig)) => {
                let message: Bytes = digest.to_bytes().into();
                env.crypto().ed25519_verify(pk, &message, sig);
            }
            (CanaryKey::Secp256r1(pk), CanarySignature::Secp256r1(sig)) => {
                env.crypto().secp256r1_verify(pk, &digest, sig);
            }
            _ => return Err(Error::WrongSignatureType),
        }

        let trip = Trip {
            recipient: recipient.clone(),
            ledger: env.ledger().sequence(),
            timestamp: env.ledger().timestamp(),
        };
        env.storage().instance().set(&DataKey::Trip, &trip);

        let me = env.current_contract_address();
        for token_id in info.bounty_tokens.iter() {
            let token = token::TokenClient::new(&env, &token_id);
            // A broken or hostile token must not be able to block the alarm.
            if let Ok(Ok(balance)) = token.try_balance(&me) {
                if balance > 0 {
                    let _ = token.try_transfer(&me, &recipient, &balance);
                }
            }
        }

        Tripped {
            recipient,
            ledger: trip.ledger,
        }
        .publish(&env);
        Ok(())
    }

    /// Add to the bounty. Anyone can grow the reward for breaking the canary.
    pub fn deposit(env: Env, from: Address, token: Address, amount: i128) -> Result<(), Error> {
        from.require_auth();
        bump(&env);
        if amount <= 0 || !info(&env).bounty_tokens.contains(&token) {
            return Err(Error::InvalidDeposit);
        }
        if env.storage().instance().has(&DataKey::Trip) {
            return Err(Error::AlreadyTripped);
        }
        token::TokenClient::new(&env, &token).transfer(
            &from,
            env.current_contract_address(),
            &amount,
        );
        BountyAdded {
            from,
            token,
            amount,
        }
        .publish(&env);
        Ok(())
    }

    /// `true` once anyone has produced a valid signature for the canary key.
    pub fn tripped(env: Env) -> bool {
        env.storage().instance().has(&DataKey::Trip)
    }

    pub fn trip(env: Env) -> Option<Trip> {
        env.storage().instance().get(&DataKey::Trip)
    }

    pub fn info(env: Env) -> CanaryInfo {
        info(&env)
    }

    /// Current bounty balance per token.
    pub fn bounty(env: Env) -> Vec<(Address, i128)> {
        let me = env.current_contract_address();
        let mut out = Vec::new(&env);
        for token_id in info(&env).bounty_tokens.iter() {
            let balance = token::TokenClient::new(&env, &token_id)
                .try_balance(&me)
                .ok()
                .and_then(|r| r.ok())
                .unwrap_or(0);
            out.push_back((token_id, balance));
        }
        out
    }
}

fn info(env: &Env) -> CanaryInfo {
    env.storage().instance().get(&DataKey::Info).unwrap()
}

fn bump(env: &Env) {
    env.storage().instance().extend_ttl(THRESHOLD, BUMP);
}

fn claim_digest(env: &Env, recipient: &Address) -> Hash<32> {
    let mut msg = Bytes::from_slice(env, CLAIM_DOMAIN);
    msg.append(&env.current_contract_address().to_xdr(env));
    msg.append(&recipient.clone().to_xdr(env));
    env.crypto().sha256(&msg)
}
