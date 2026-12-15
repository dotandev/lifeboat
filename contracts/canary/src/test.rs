#![cfg(test)]
extern crate std;

use ed25519_dalek::{Signer, SigningKey};
use p256::ecdsa::{
    signature::hazmat::PrehashSigner, Signature as P256Signature, SigningKey as P256Key,
};
use soroban_sdk::{
    testutils::Address as _,
    token::{StellarAssetClient, TokenClient},
    vec, Address, BytesN, Env, String,
};

use crate::{Canary, CanaryClient, CanaryKey, CanarySignature, Error};

struct Setup<'a> {
    env: Env,
    canary: CanaryClient<'a>,
    token: TokenClient<'a>,
}

/// A "drill" canary: we hold the private key so the test can play the quantum attacker.
fn ed25519_drill<'a>(signing: &SigningKey) -> Setup<'a> {
    let env = Env::default();
    env.mock_all_auths();
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let token = TokenClient::new(&env, &sac.address());
    let key = CanaryKey::Ed25519(BytesN::from_array(
        &env,
        &signing.verifying_key().to_bytes(),
    ));
    let id = env.register(
        Canary,
        (
            key,
            String::from_str(&env, "DRILL"),
            String::from_str(&env, "none (drill key)"),
            vec![&env, sac.address()],
        ),
    );
    StellarAssetClient::new(&env, &sac.address()).mint(&id, &1_000);
    let canary = CanaryClient::new(&env, &id);
    Setup { env, canary, token }
}

fn sign_ed(s: &Setup, key: &SigningKey, recipient: &Address) -> CanarySignature {
    let msg = s.canary.claim_message(recipient);
    let sig = key.sign(&msg.to_array());
    CanarySignature::Ed25519(BytesN::from_array(&s.env, &sig.to_bytes()))
}

#[test]
fn valid_forgery_trips_the_canary_and_pays_the_bounty() {
    let key = SigningKey::from_bytes(&[7; 32]);
    let s = ed25519_drill(&key);
    let hunter = Address::generate(&s.env);
    assert!(!s.canary.tripped());

    s.canary.claim(&hunter, &sign_ed(&s, &key, &hunter));

    assert!(s.canary.tripped());
    assert_eq!(s.token.balance(&hunter), 1_000);
    assert_eq!(s.canary.trip().unwrap().recipient, hunter);
}

#[test]
#[should_panic]
fn wrong_key_cannot_trip() {
    let key = SigningKey::from_bytes(&[7; 32]);
    let s = ed25519_drill(&key);
    let impostor = SigningKey::from_bytes(&[8; 32]);
    let hunter = Address::generate(&s.env);
    s.canary.claim(&hunter, &sign_ed(&s, &impostor, &hunter));
}

#[test]
#[should_panic]
fn front_runner_cannot_reuse_a_claim_for_another_recipient() {
    let key = SigningKey::from_bytes(&[7; 32]);
    let s = ed25519_drill(&key);
    let hunter = Address::generate(&s.env);
    let thief = Address::generate(&s.env);
    // The thief copies the hunter's signature from the mempool and swaps the recipient.
    let sig = sign_ed(&s, &key, &hunter);
    s.canary.claim(&thief, &sig);
}

#[test]
fn trips_only_once() {
    let key = SigningKey::from_bytes(&[7; 32]);
    let s = ed25519_drill(&key);
    let hunter = Address::generate(&s.env);
    s.canary.claim(&hunter, &sign_ed(&s, &key, &hunter));
    assert_eq!(
        s.canary.try_claim(&hunter, &sign_ed(&s, &key, &hunter)),
        Err(Ok(Error::AlreadyTripped))
    );
}

#[test]
fn rejects_signature_of_the_wrong_scheme() {
    let key = SigningKey::from_bytes(&[7; 32]);
    let s = ed25519_drill(&key);
    let hunter = Address::generate(&s.env);
    let wrong = CanarySignature::Secp256r1(BytesN::from_array(&s.env, &[0; 64]));
    assert_eq!(
        s.canary.try_claim(&hunter, &wrong),
        Err(Ok(Error::WrongSignatureType))
    );
}

#[test]
fn anyone_can_grow_the_bounty() {
    let key = SigningKey::from_bytes(&[7; 32]);
    let s = ed25519_drill(&key);
    let donor = Address::generate(&s.env);
    StellarAssetClient::new(&s.env, &s.token.address).mint(&donor, &500);
    s.canary.deposit(&donor, &s.token.address, &500);
    assert_eq!(s.canary.bounty().get(0).unwrap().1, 1_500);

    let other = Address::generate(&s.env);
    assert_eq!(
        s.canary.try_deposit(&donor, &other, &1),
        Err(Ok(Error::InvalidDeposit))
    );
}

#[test]
fn secp256r1_canary_guards_passkey_wallets() {
    let env = Env::default();
    env.mock_all_auths();
    let signing = P256Key::from_slice(&[3; 32]).unwrap();
    let point = signing.verifying_key().to_encoded_point(false);
    let key = CanaryKey::Secp256r1(BytesN::from_array(
        &env,
        point.as_bytes().try_into().unwrap(),
    ));
    let id = env.register(
        Canary,
        (
            key,
            String::from_str(&env, "DRILL"),
            String::from_str(&env, "none (drill key)"),
            soroban_sdk::Vec::<Address>::new(&env),
        ),
    );
    let canary = CanaryClient::new(&env, &id);
    let hunter = Address::generate(&env);
    let digest = canary.claim_message(&hunter);
    let sig: P256Signature = signing.sign_prehash(&digest.to_array()).unwrap();
    let sig = sig.normalize_s().unwrap_or(sig);
    let sig_bytes: [u8; 64] = sig.to_bytes().into();
    canary.claim(
        &hunter,
        &CanarySignature::Secp256r1(BytesN::from_array(&env, &sig_bytes)),
    );
    assert!(canary.tripped());
}
