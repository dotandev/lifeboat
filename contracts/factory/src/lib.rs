//! Lifeboat factory: gasless, front-run-proof account creation.
//!
//! Anyone (usually a fee sponsor) can call `create` for a user, so the user needs no XLM to
//! get a Lifeboat. The account's address is derived from a hash of its keys and settings, so:
//!
//! - the address is known before the account exists, and can receive payments already;
//! - nobody can take a user's address with different keys, because different keys give a
//!   different address. Deploying someone else's account early just deploys it for them.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, xdr::ToXdr, Address, Bytes,
    BytesN, ContractExecutable, Env, Vec,
};

/// Same shape as `lifeboat::ClassicKey`, so values pass straight through to the constructor.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum ClassicKey {
    Ed25519(BytesN<32>),
    Passkey(BytesN<65>),
}

#[contracttype]
enum DataKey {
    WasmHash,
    Canaries,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// Mode must be 0 (Classic), 1 (Hybrid) or 2 (PqOnly).
    BadMode = 1,
}

/// A Lifeboat was created through the factory.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Created {
    #[topic]
    pub account: Address,
    pub mode: u32,
}

const DAY: u32 = 17_280;
const BUMP: u32 = 120 * DAY;

#[contract]
pub struct Factory;

#[contractimpl]
impl Factory {
    /// `wasm_hash` is the Lifeboat code every account gets; `canaries` are the ones every
    /// account watches from birth (the official Ed25519 and P-256 canaries).
    pub fn __constructor(env: Env, wasm_hash: BytesN<32>, canaries: Vec<Address>) {
        let s = env.storage().instance();
        s.set(&DataKey::WasmHash, &wasm_hash);
        s.set(&DataKey::Canaries, &canaries);
        // The deployer pays to keep the factory alive. `create` never extends it, so a sign-up
        // costs the sponsor only the new account's own storage.
        s.extend_ttl(BUMP, BUMP);
    }

    /// Keep the factory (and its code) alive for another 120 days. Anyone may pay for this.
    pub fn keep_alive(env: Env) {
        env.storage().instance().extend_ttl(BUMP - 7 * DAY, BUMP);
    }

    /// Deploy a Lifeboat for these keys. Needs nobody's signature: the address is bound to
    /// the keys, so whoever pays for the call can only ever create the owner's own account.
    pub fn create(
        env: Env,
        classic_key: ClassicKey,
        pq_key: BytesN<1952>,
        mode: u32,
    ) -> Result<Address, Error> {
        if mode > 2 {
            return Err(Error::BadMode);
        }
        let s = env.storage().instance();
        let wasm: BytesN<32> = s.get(&DataKey::WasmHash).unwrap();
        let canaries: Vec<Address> = s.get(&DataKey::Canaries).unwrap();
        let salt = salt(&env, &classic_key, &pq_key, mode);
        let account = env.deployer().with_current_contract(salt).deploy_contract(
            ContractExecutable::Wasm(wasm),
            (classic_key, pq_key, mode, canaries),
        );
        Created {
            account: account.clone(),
            mode,
        }
        .publish(&env);
        Ok(account)
    }

    /// The address `create` will give (or gave) these keys. Works before the account exists.
    pub fn address_of(
        env: Env,
        classic_key: ClassicKey,
        pq_key: BytesN<1952>,
        mode: u32,
    ) -> Address {
        let salt = salt(&env, &classic_key, &pq_key, mode);
        env.deployer()
            .with_current_contract(salt)
            .deployed_address()
    }

    pub fn wasm_hash(env: Env) -> BytesN<32> {
        env.storage().instance().get(&DataKey::WasmHash).unwrap()
    }

    pub fn canaries(env: Env) -> Vec<Address> {
        env.storage().instance().get(&DataKey::Canaries).unwrap()
    }
}

/// sha256(xdr(classic_key) || pq_key || mode): different keys, different address.
fn salt(env: &Env, classic_key: &ClassicKey, pq_key: &BytesN<1952>, mode: u32) -> BytesN<32> {
    let mut b = Bytes::new(env);
    b.append(&classic_key.clone().to_xdr(env));
    b.append(&Bytes::from_array(env, &pq_key.to_array()));
    b.append(&Bytes::from_array(env, &mode.to_be_bytes()));
    env.crypto().sha256(&b).into()
}

#[cfg(test)]
mod test;
