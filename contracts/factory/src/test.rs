#![cfg(test)]
extern crate std;

use soroban_sdk::{testutils::Address as _, vec, Address, BytesN, Env, Vec};

use crate::{ClassicKey, Error, Factory, FactoryClient};

/// A copy of the release Lifeboat build (the code testnet accounts run), so `cargo test` works on
/// a fresh clone. CI rebuilds it and fails if this copy is stale.
mod lifeboat {
    soroban_sdk::contractimport!(file = "testdata/lifeboat.wasm");
}

fn setup<'a>() -> (Env, FactoryClient<'a>, Vec<Address>) {
    let env = Env::default();
    let hash = env.deployer().upload_contract_wasm(lifeboat::WASM);
    let canaries = vec![&env, Address::generate(&env), Address::generate(&env)];
    let id = env.register(Factory, (hash, canaries.clone()));
    let client = FactoryClient::new(&env, &id);
    (env, client, canaries)
}

fn passkey(env: &Env, b: u8) -> ClassicKey {
    let mut k = [b; 65];
    k[0] = 4;
    ClassicKey::Passkey(BytesN::from_array(env, &k))
}

fn pq(env: &Env, b: u8) -> BytesN<1952> {
    BytesN::from_array(env, &[b; 1952])
}

#[test]
fn creates_at_the_predicted_address_without_anyones_signature() {
    let (env, f, canaries) = setup();
    let key = passkey(&env, 1);
    let predicted = f.address_of(&key, &pq(&env, 7), &0);
    // No mock_all_auths: creation needs no signature at all.
    let account = f.create(&key, &pq(&env, 7), &0);
    assert_eq!(account, predicted);

    let lb = lifeboat::Client::new(&env, &account);
    assert_eq!(lb.canaries(), canaries);
    assert_eq!(lb.mode(), lifeboat::Mode::Classic);
    assert_eq!(lb.pq_key(), pq(&env, 7));
}

#[test]
fn different_keys_or_mode_give_a_different_address() {
    let (env, f, _) = setup();
    let a = f.address_of(&passkey(&env, 1), &pq(&env, 7), &0);
    assert_ne!(a, f.address_of(&passkey(&env, 2), &pq(&env, 7), &0));
    assert_ne!(a, f.address_of(&passkey(&env, 1), &pq(&env, 8), &0));
    assert_ne!(a, f.address_of(&passkey(&env, 1), &pq(&env, 7), &1));
    let ed = ClassicKey::Ed25519(BytesN::from_array(&env, &[1; 32]));
    assert_ne!(a, f.address_of(&ed, &pq(&env, 7), &0));
}

#[test]
fn hybrid_accounts_keep_their_mode() {
    let (env, f, _) = setup();
    let account = f.create(&passkey(&env, 3), &pq(&env, 3), &1);
    assert_eq!(
        lifeboat::Client::new(&env, &account).mode(),
        lifeboat::Mode::Hybrid
    );
}

#[test]
fn refuses_unknown_modes() {
    let (env, f, _) = setup();
    assert_eq!(
        f.try_create(&passkey(&env, 1), &pq(&env, 1), &3),
        Err(Ok(Error::BadMode))
    );
}

#[test]
#[should_panic]
fn the_same_account_cannot_be_created_twice() {
    let (env, f, _) = setup();
    f.create(&passkey(&env, 1), &pq(&env, 1), &0);
    f.create(&passkey(&env, 1), &pq(&env, 1), &0);
}

#[test]
fn anyone_can_keep_the_factory_alive() {
    let (_env, f, _) = setup();
    f.keep_alive();
}
