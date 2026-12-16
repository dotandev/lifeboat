#![cfg(test)]
extern crate std;

use canary::{Canary, CanaryClient, CanaryKey, CanarySignature};
use ed25519_dalek::{Signer as _, SigningKey};
use fips204::{
    ml_dsa_65,
    traits::{KeyGen, SerDes, Signer as _},
};
use soroban_sdk::{
    auth::{Context, ContractContext, CreateContractHostFnContext},
    testutils::Address as _,
    vec, Address, BytesN, Env, IntoVal, String, Symbol, Vec,
};

use crate::{
    ClassicKey, ClassicSignature, Error, Lifeboat, LifeboatClient, Lockdown, Mode, Signatures,
    WebAuthn, ML_DSA_CONTEXT,
};

struct Keys {
    classic: SigningKey,
    pq: ml_dsa_65::PrivateKey,
    pq_pub: [u8; 1952],
}

fn keys(seed: u8) -> Keys {
    let (pk, sk) = ml_dsa_65::KG::keygen_from_seed(&[seed; 32]);
    Keys {
        classic: SigningKey::from_bytes(&[seed; 32]),
        pq: sk,
        pq_pub: pk.into_bytes(),
    }
}

struct Setup<'a> {
    env: Env,
    account: LifeboatClient<'a>,
    canary: CanaryClient<'a>,
    canary_key: SigningKey,
    keys: Keys,
}

fn setup<'a>(mode: Mode) -> Setup<'a> {
    let env = Env::default();
    // Drill canary: we know its key so the test can play the quantum attacker.
    let canary_key = SigningKey::from_bytes(&[42; 32]);
    let canary_id = env.register(
        Canary,
        (
            CanaryKey::Ed25519(BytesN::from_array(
                &env,
                &canary_key.verifying_key().to_bytes(),
            )),
            String::from_str(&env, "DRILL"),
            String::from_str(&env, "none (drill key)"),
            Vec::<Address>::new(&env),
        ),
    );
    let keys = keys(1);
    let account_id = env.register(
        Lifeboat,
        (
            ClassicKey::Ed25519(BytesN::from_array(
                &env,
                &keys.classic.verifying_key().to_bytes(),
            )),
            BytesN::from_array(&env, &keys.pq_pub),
            mode,
            vec![&env, canary_id.clone()],
        ),
    );
    Setup {
        account: LifeboatClient::new(&env, &account_id),
        canary: CanaryClient::new(&env, &canary_id),
        env,
        canary_key,
        keys,
    }
}

impl Setup<'_> {
    fn payload(&self) -> BytesN<32> {
        BytesN::from_array(&self.env, &[9; 32])
    }

    fn sign(&self, classic: Option<&SigningKey>, pq: Option<&ml_dsa_65::PrivateKey>) -> Signatures {
        let msg = self.payload().to_array();
        Signatures {
            classic: classic.map_or(ClassicSignature::None, |k| {
                ClassicSignature::Ed25519(BytesN::from_array(&self.env, &k.sign(&msg).to_bytes()))
            }),
            ml_dsa: pq.map(|k| {
                let sig = k.try_sign(&msg, ML_DSA_CONTEXT).unwrap();
                BytesN::from_array(&self.env, &sig)
            }),
        }
    }

    fn payment(&self) -> Vec<Context> {
        vec![
            &self.env,
            Context::Contract(ContractContext {
                contract: Address::generate(&self.env),
                fn_name: Symbol::new(&self.env, "transfer"),
                args: vec![&self.env, 100_i128.into_val(&self.env)],
            }),
        ]
    }

    fn self_call(&self, name: &str) -> Vec<Context> {
        vec![
            &self.env,
            Context::Contract(ContractContext {
                contract: self.account.address.clone(),
                fn_name: Symbol::new(&self.env, name),
                args: Vec::new(&self.env),
            }),
        ]
    }

    fn check(&self, sigs: Signatures, contexts: &Vec<Context>) -> Result<(), Error> {
        self.env
            .try_invoke_contract_check_auth::<Error>(
                &self.account.address,
                &self.payload(),
                sigs.into_val(&self.env),
                contexts,
            )
            .map_err(|e| e.expect("contract error"))
    }

    /// The quantum attacker forges a signature for the canary key and claims the bounty.
    fn trip_canary(&self) {
        let hunter = Address::generate(&self.env);
        let msg = self.canary.claim_message(&hunter);
        let sig = self.canary_key.sign(&msg.to_array());
        self.canary.claim(
            &hunter,
            &CanarySignature::Ed25519(BytesN::from_array(&self.env, &sig.to_bytes())),
        );
    }
}

// ---------------------------------------------------------------- Classic mode

#[test]
fn classic_mode_accepts_either_key() {
    let s = setup(Mode::Classic);
    let k = &s.keys;
    assert_eq!(
        s.check(s.sign(Some(&k.classic), None), &s.payment()),
        Ok(())
    );
    assert_eq!(s.check(s.sign(None, Some(&k.pq)), &s.payment()), Ok(()));
    assert_eq!(
        s.check(s.sign(Some(&k.classic), Some(&k.pq)), &s.payment()),
        Ok(())
    );
}

#[test]
fn unsigned_request_is_refused() {
    let s = setup(Mode::Classic);
    assert_eq!(
        s.check(s.sign(None, None), &s.payment()),
        Err(Error::MissingSignature)
    );
}

#[test]
fn forged_classic_signature_aborts() {
    let s = setup(Mode::Classic);
    let stranger = SigningKey::from_bytes(&[2; 32]);
    let res = s.env.try_invoke_contract_check_auth::<Error>(
        &s.account.address,
        &s.payload(),
        s.sign(Some(&stranger), None).into_val(&s.env),
        &s.payment(),
    );
    assert!(res.is_err());
}

#[test]
fn forged_quantum_signature_aborts() {
    let s = setup(Mode::Classic);
    let stranger = keys(3);
    let res = s.env.try_invoke_contract_check_auth::<Error>(
        &s.account.address,
        &s.payload(),
        s.sign(None, Some(&stranger.pq)).into_val(&s.env),
        &s.payment(),
    );
    assert!(res.is_err());
}

#[test]
fn ml_dsa_signature_is_bound_to_lifeboat_context() {
    let s = setup(Mode::Classic);
    // Same key, same payload, but signed without the `lifeboat-v1` context.
    let sig = s.keys.pq.try_sign(&s.payload().to_array(), b"").unwrap();
    let sigs = Signatures {
        classic: ClassicSignature::None,
        ml_dsa: Some(BytesN::from_array(&s.env, &sig)),
    };
    let res = s.env.try_invoke_contract_check_auth::<Error>(
        &s.account.address,
        &s.payload(),
        sigs.into_val(&s.env),
        &s.payment(),
    );
    assert!(res.is_err());
}

#[test]
fn managing_the_account_always_needs_the_quantum_key() {
    let s = setup(Mode::Classic);
    let k = &s.keys;
    for f in [
        "set_mode",
        "rotate_pq_key",
        "rotate_classic_key",
        "remove_canary",
    ] {
        assert_eq!(
            s.check(s.sign(Some(&k.classic), None), &s.self_call(f)),
            Err(Error::QuantumSignatureRequired)
        );
        assert_eq!(s.check(s.sign(None, Some(&k.pq)), &s.self_call(f)), Ok(()));
    }
}

#[test]
fn refuses_to_deploy_contracts() {
    let s = setup(Mode::Classic);
    let ctx = vec![
        &s.env,
        Context::CreateContractHostFn(CreateContractHostFnContext {
            executable: soroban_sdk::auth::ContractExecutable::Wasm(BytesN::from_array(
                &s.env, &[0; 32],
            )),
            salt: BytesN::from_array(&s.env, &[0; 32]),
        }),
    ];
    assert_eq!(
        s.check(s.sign(None, Some(&s.keys.pq)), &ctx),
        Err(Error::UnsupportedContext)
    );
}

// ---------------------------------------------------------------- Hybrid mode

#[test]
fn hybrid_mode_needs_both_keys() {
    let s = setup(Mode::Hybrid);
    let k = &s.keys;
    assert_eq!(
        s.check(s.sign(Some(&k.classic), None), &s.payment()),
        Err(Error::QuantumSignatureRequired)
    );
    assert_eq!(
        s.check(s.sign(None, Some(&k.pq)), &s.payment()),
        Err(Error::ClassicSignatureRequired)
    );
    assert_eq!(
        s.check(s.sign(Some(&k.classic), Some(&k.pq)), &s.payment()),
        Ok(())
    );
}

// ---------------------------------------------------------------- Q-day

#[test]
fn qday_tripped_canary_locks_out_classical_signatures() {
    let s = setup(Mode::Classic);
    let k = &s.keys;
    assert_eq!(s.account.effective_mode(), Mode::Classic);

    s.trip_canary();
    assert_eq!(s.account.effective_mode(), Mode::PqOnly);

    // The attacker who can now forge Ed25519 (here: holds the classic key) gets nothing.
    assert_eq!(
        s.check(s.sign(Some(&k.classic), None), &s.payment()),
        Err(Error::QuantumSignatureRequired)
    );
    // The owner carries on with the post-quantum key.
    assert_eq!(s.check(s.sign(None, Some(&k.pq)), &s.payment()), Ok(()));
}

#[test]
fn qday_lockdown_is_latched_and_announced() {
    let s = setup(Mode::Classic);
    s.trip_canary();
    assert_eq!(s.account.lockdown(), None); // not yet noticed by the account
    assert_eq!(
        s.check(s.sign(None, Some(&s.keys.pq)), &s.payment()),
        Ok(())
    );
    assert_eq!(
        s.account.lockdown(),
        Some(Lockdown::Canary(s.canary.address.clone()))
    );

    // Removing the canary afterwards does not undo the lockdown.
    s.env.mock_all_auths();
    s.account.remove_canary(&s.canary.address);
    assert_eq!(s.account.effective_mode(), Mode::PqOnly);
    assert_eq!(
        s.account.try_set_mode(&Mode::Classic),
        Err(Ok(Error::QuantumLocked))
    );
    assert_eq!(
        s.account.try_set_mode(&Mode::Hybrid),
        Err(Ok(Error::QuantumLocked))
    );
}

#[test]
fn hybrid_account_also_locks_down_on_qday() {
    let s = setup(Mode::Hybrid);
    s.trip_canary();
    let k = &s.keys;
    assert_eq!(s.check(s.sign(None, Some(&k.pq)), &s.payment()), Ok(()));
    assert_eq!(
        s.check(s.sign(Some(&k.classic), None), &s.payment()),
        Err(Error::QuantumSignatureRequired)
    );
}

#[test]
fn owner_can_declare_emergency_early() {
    let s = setup(Mode::Classic);
    s.env.mock_all_auths();
    s.account.declare_emergency();
    assert_eq!(s.account.lockdown(), Some(Lockdown::Owner));
    assert_eq!(s.account.effective_mode(), Mode::PqOnly);
    assert_eq!(
        s.check(s.sign(Some(&s.keys.classic), None), &s.payment()),
        Err(Error::QuantumSignatureRequired)
    );
}

#[test]
fn unreadable_canary_is_not_treated_as_a_break() {
    let s = setup(Mode::Classic);
    s.env.mock_all_auths();
    s.account.add_canary(&Address::generate(&s.env));
    assert_eq!(s.account.effective_mode(), Mode::Classic);
    assert_eq!(
        s.check(s.sign(Some(&s.keys.classic), None), &s.payment()),
        Ok(())
    );
}

#[test]
fn key_rotation_and_mode_changes() {
    let s = setup(Mode::Classic);
    s.env.mock_all_auths();
    s.account.set_mode(&Mode::Hybrid);
    assert_eq!(s.account.mode(), Mode::Hybrid);

    let fresh = keys(5);
    s.account
        .rotate_pq_key(&BytesN::from_array(&s.env, &fresh.pq_pub));
    s.account
        .rotate_classic_key(&ClassicKey::Ed25519(BytesN::from_array(
            &s.env,
            &fresh.classic.verifying_key().to_bytes(),
        )));
    s.env.set_auths(&[]);
    assert_eq!(
        s.check(s.sign(Some(&fresh.classic), Some(&fresh.pq)), &s.payment()),
        Ok(())
    );
}

#[test]
fn canary_list_is_bounded() {
    let s = setup(Mode::Classic);
    s.env.mock_all_auths();
    for _ in 1..crate::MAX_CANARIES {
        s.account.add_canary(&Address::generate(&s.env));
    }
    assert_eq!(
        s.account.try_add_canary(&Address::generate(&s.env)),
        Err(Ok(Error::TooManyCanaries))
    );
}

// ---------------------------------------------------------------- Passkeys (WebAuthn, secp256r1)

mod passkey {
    use super::*;
    use p256::ecdsa::{Signature, SigningKey as P256Key};
    use sha2::{Digest, Sha256};
    use soroban_sdk::Bytes;

    fn b64url(bytes: &[u8]) -> std::string::String {
        use base64::Engine as _;
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
    }

    pub struct Passkey(pub P256Key);

    impl Passkey {
        pub fn new() -> Self {
            Passkey(P256Key::from_slice(&[7; 32]).unwrap())
        }

        pub fn public(&self, env: &Env) -> ClassicKey {
            let point = self.0.verifying_key().to_encoded_point(false);
            ClassicKey::Passkey(BytesN::from_array(
                env,
                point.as_bytes().try_into().unwrap(),
            ))
        }

        /// What a browser returns from `navigator.credentials.get({challenge: payload})`.
        pub fn assert(&self, env: &Env, challenge: &[u8; 32], flags: u8) -> ClassicSignature {
            let mut auth_data = std::vec![0x49u8; 32]; // rpIdHash
            auth_data.push(flags);
            auth_data.extend_from_slice(&[0, 0, 0, 1]);
            let client_data = std::format!(
                r#"{{"type":"webauthn.get","challenge":"{}","origin":"https://dotandev.github.io","crossOrigin":false}}"#,
                b64url(challenge)
            );
            let mut signed = auth_data.clone();
            signed.extend_from_slice(&Sha256::digest(client_data.as_bytes()));
            let sig: Signature = self.0.sign(&signed);
            let sig = sig.normalize_s().unwrap_or(sig);
            ClassicSignature::Passkey(WebAuthn {
                authenticator_data: Bytes::from_slice(env, &auth_data),
                client_data_json: Bytes::from_slice(env, client_data.as_bytes()),
                signature: BytesN::from_array(env, &sig.to_bytes().into()),
            })
        }
    }

    fn passkey_setup<'a>(mode: Mode) -> (Setup<'a>, Passkey) {
        let s = setup(mode);
        let pk = Passkey::new();
        s.env.mock_all_auths();
        s.account.rotate_classic_key(&pk.public(&s.env));
        s.env.set_auths(&[]);
        (s, pk)
    }

    fn with(classic: ClassicSignature, ml_dsa: Option<BytesN<3309>>) -> Signatures {
        Signatures { classic, ml_dsa }
    }

    #[test]
    fn face_id_pays_in_classic_mode() {
        let (s, pk) = passkey_setup(Mode::Classic);
        let a = pk.assert(&s.env, &s.payload().to_array(), 0x05);
        assert_eq!(s.check(with(a, None), &s.payment()), Ok(()));
    }

    #[test]
    fn assertion_for_another_payload_is_refused() {
        let (s, pk) = passkey_setup(Mode::Classic);
        let a = pk.assert(&s.env, &[1; 32], 0x05);
        assert_eq!(
            s.check(with(a, None), &s.payment()),
            Err(Error::BadWebAuthn)
        );
    }

    #[test]
    fn assertion_without_user_presence_is_refused() {
        let (s, pk) = passkey_setup(Mode::Classic);
        let a = pk.assert(&s.env, &s.payload().to_array(), 0x04);
        assert_eq!(
            s.check(with(a, None), &s.payment()),
            Err(Error::BadWebAuthn)
        );
    }

    #[test]
    #[should_panic]
    fn tampered_client_data_aborts() {
        let (s, pk) = passkey_setup(Mode::Classic);
        let ClassicSignature::Passkey(mut a) = pk.assert(&s.env, &s.payload().to_array(), 0x05)
        else {
            unreachable!()
        };
        let mut json = std::vec![0u8; a.client_data_json.len() as usize];
        a.client_data_json.copy_into_slice(&mut json);
        let json = std::string::String::from_utf8(json)
            .unwrap()
            .replace("dotandev.github.io", "evil.example");
        a.client_data_json = Bytes::from_slice(&s.env, json.as_bytes());
        let _ = s.check(with(ClassicSignature::Passkey(a), None), &s.payment());
    }

    #[test]
    fn ed25519_signature_does_not_fit_a_passkey_account() {
        let (s, _) = passkey_setup(Mode::Classic);
        assert_eq!(
            s.check(s.sign(Some(&s.keys.classic), None), &s.payment()),
            Err(Error::WrongClassicScheme)
        );
    }

    #[test]
    fn passkey_and_ml_dsa_together_satisfy_hybrid() {
        let (s, pk) = passkey_setup(Mode::Hybrid);
        let msg = s.payload().to_array();
        let pq = s.sign(None, Some(&s.keys.pq)).ml_dsa;
        assert_eq!(
            s.check(with(pk.assert(&s.env, &msg, 0x05), pq), &s.payment()),
            Ok(())
        );
    }

    #[test]
    fn qday_locks_out_the_passkey_too() {
        let (s, pk) = passkey_setup(Mode::Classic);
        s.trip_canary();
        let a = pk.assert(&s.env, &s.payload().to_array(), 0x05);
        assert_eq!(
            s.check(with(a, None), &s.payment()),
            Err(Error::QuantumSignatureRequired)
        );
        assert_eq!(
            s.check(s.sign(None, Some(&s.keys.pq)), &s.payment()),
            Ok(())
        );
    }

    #[test]
    fn contract_base64url_matches_browsers() {
        for seed in 0..=255u8 {
            let bytes = [seed.wrapping_mul(37); 32].map(|b| b ^ seed);
            assert_eq!(&crate::base64url_32(&bytes)[..], b64url(&bytes).as_bytes());
        }
    }
}

// ---------------------------------------------------------------- classical spending caps

mod caps {
    use super::*;
    use soroban_sdk::testutils::Ledger as _;

    fn token_call(s: &Setup, token: &Address, name: &str, amount: i128) -> Vec<Context> {
        let me = s.account.address.clone();
        let other = Address::generate(&s.env);
        let args: Vec<soroban_sdk::Val> = match name {
            "burn" => vec![&s.env, me.into_val(&s.env), amount.into_val(&s.env)],
            "approve" => vec![
                &s.env,
                me.into_val(&s.env),
                other.into_val(&s.env),
                amount.into_val(&s.env),
                1000_u32.into_val(&s.env),
            ],
            _ => vec![
                &s.env,
                me.into_val(&s.env),
                other.into_val(&s.env),
                amount.into_val(&s.env),
            ],
        };
        vec![
            &s.env,
            Context::Contract(ContractContext {
                contract: token.clone(),
                fn_name: Symbol::new(&s.env, name),
                args,
            }),
        ]
    }

    fn capped(limit: i128) -> (Setup<'static>, Address) {
        let s = setup(Mode::Classic);
        let token = Address::generate(&s.env);
        s.env.mock_all_auths();
        s.account.set_classic_limit(&token, &Some(limit));
        s.env.set_auths(&[]);
        (s, token)
    }

    #[test]
    fn silent_attacker_is_capped_per_day() {
        let (s, token) = capped(100);
        let stolen = s.sign(Some(&s.keys.classic), None);
        assert_eq!(
            s.check(stolen.clone(), &token_call(&s, &token, "transfer", 60)),
            Ok(())
        );
        assert_eq!(s.account.classic_spent(&token), 60);
        assert_eq!(
            s.check(stolen.clone(), &token_call(&s, &token, "transfer", 41)),
            Err(Error::SpendingLimitExceeded)
        );
        assert_eq!(
            s.check(stolen, &token_call(&s, &token, "transfer", 40)),
            Ok(())
        );
    }

    #[test]
    fn cap_resets_the_next_day() {
        let (s, token) = capped(100);
        let sig = s.sign(Some(&s.keys.classic), None);
        assert_eq!(
            s.check(sig.clone(), &token_call(&s, &token, "transfer", 100)),
            Ok(())
        );
        s.env
            .ledger()
            .with_mut(|l| l.timestamp += crate::DAY_SECONDS);
        assert_eq!(s.account.classic_spent(&token), 0);
        assert_eq!(
            s.check(sig, &token_call(&s, &token, "transfer", 100)),
            Ok(())
        );
    }

    #[test]
    fn ml_dsa_signature_lifts_the_cap() {
        let (s, token) = capped(100);
        let big = token_call(&s, &token, "transfer", 1_000_000);
        assert_eq!(
            s.check(s.sign(Some(&s.keys.classic), None), &big),
            Err(Error::SpendingLimitExceeded)
        );
        assert_eq!(s.check(s.sign(None, Some(&s.keys.pq)), &big), Ok(()));
        assert_eq!(
            s.check(s.sign(Some(&s.keys.classic), Some(&s.keys.pq)), &big),
            Ok(())
        );
        assert_eq!(s.account.classic_spent(&token), 0);
    }

    #[test]
    fn approvals_and_burns_count_too() {
        let (s, token) = capped(100);
        let sig = s.sign(Some(&s.keys.classic), None);
        assert_eq!(
            s.check(sig.clone(), &token_call(&s, &token, "approve", 101)),
            Err(Error::SpendingLimitExceeded)
        );
        assert_eq!(
            s.check(sig.clone(), &token_call(&s, &token, "burn", 70)),
            Ok(())
        );
        assert_eq!(
            s.check(sig, &token_call(&s, &token, "approve", 31)),
            Err(Error::SpendingLimitExceeded)
        );
    }

    #[test]
    fn uncapped_tokens_are_unaffected() {
        let (s, _) = capped(100);
        let other = Address::generate(&s.env);
        assert_eq!(
            s.check(
                s.sign(Some(&s.keys.classic), None),
                &token_call(&s, &other, "transfer", 1_000_000)
            ),
            Ok(())
        );
    }

    #[test]
    fn only_the_quantum_key_can_change_caps() {
        let (s, _) = capped(100);
        assert_eq!(
            s.check(
                s.sign(Some(&s.keys.classic), None),
                &s.self_call("set_classic_limit")
            ),
            Err(Error::QuantumSignatureRequired)
        );
        s.env.mock_all_auths();
        assert_eq!(
            s.account
                .try_set_classic_limit(&Address::generate(&s.env), &Some(-1)),
            Err(Ok(Error::InvalidLimit))
        );
    }
}

// ---------------------------------------------------------------- family recovery & inheritance

mod family {
    use super::*;
    use crate::{Guardians, MAX_GUARDIANS};
    use soroban_sdk::testutils::Ledger as _;

    const DAY: u64 = 86_400;

    fn later(s: &Setup, seconds: u64) {
        s.env.ledger().with_mut(|l| l.timestamp += seconds);
    }

    fn with_family<'a>() -> (Setup<'a>, Address, Address, Address) {
        let s = setup(Mode::Classic);
        let (mum, bro, aunt) = (
            Address::generate(&s.env),
            Address::generate(&s.env),
            Address::generate(&s.env),
        );
        s.env.mock_all_auths();
        s.account.set_guardians(
            &vec![&s.env, mum.clone(), bro.clone(), aunt.clone()],
            &2,
            &(3 * DAY),
        );
        (s, mum, bro, aunt)
    }

    #[test]
    fn two_of_three_family_members_restore_a_lost_card() {
        let (s, mum, bro, _) = with_family();
        let fresh = keys(9);
        let new_pk = BytesN::from_array(&s.env, &fresh.pq_pub);
        s.account
            .start_recovery(&vec![&s.env, mum.clone(), bro.clone()], &new_pk);
        // Both guardians really had to sign.
        let signers: std::vec::Vec<Address> =
            s.env.auths().iter().map(|(a, _)| a.clone()).collect();
        assert!(signers.contains(&mum) && signers.contains(&bro));

        assert_eq!(
            s.account.try_finish_recovery(),
            Err(Ok(Error::RecoveryNotReady))
        );
        later(&s, 3 * DAY);
        s.account.finish_recovery();
        assert_eq!(s.account.pq_key(), new_pk);
        s.env.set_auths(&[]);
        assert_eq!(s.check(s.sign(None, Some(&fresh.pq)), &s.payment()), Ok(()));
    }

    #[test]
    fn one_guardian_or_a_stranger_is_not_enough() {
        let (s, mum, _, _) = with_family();
        let pk = BytesN::from_array(&s.env, &keys(9).pq_pub);
        let stranger = Address::generate(&s.env);
        for approvers in [
            vec![&s.env, mum.clone()],
            vec![&s.env, mum.clone(), mum.clone()],
            vec![&s.env, mum.clone(), stranger],
        ] {
            assert_eq!(
                s.account.try_start_recovery(&approvers, &pk),
                Err(Ok(Error::NotEnoughGuardians))
            );
        }
    }

    #[test]
    fn owner_with_the_card_can_cancel_a_rogue_recovery() {
        let (s, mum, bro, _) = with_family();
        let pk = BytesN::from_array(&s.env, &keys(9).pq_pub);
        s.account.start_recovery(&vec![&s.env, mum, bro], &pk);
        s.account.cancel_recovery();
        later(&s, 3 * DAY);
        assert_eq!(s.account.try_finish_recovery(), Err(Ok(Error::NoRecovery)));
        assert_eq!(
            s.account.pq_key(),
            BytesN::from_array(&s.env, &s.keys.pq_pub)
        );
    }

    #[test]
    fn guardian_rules_are_checked() {
        let (s, mum, bro, _) = with_family();
        for (list, t) in [
            (vec![&s.env, mum.clone(), bro.clone()], 0u32),
            (vec![&s.env, mum.clone(), bro.clone()], 3),
            (vec![&s.env, mum.clone(), mum.clone()], 1),
        ] {
            assert_eq!(
                s.account.try_set_guardians(&list, &t, &DAY),
                Err(Ok(Error::InvalidGuardians))
            );
        }
        let mut many = Vec::new(&s.env);
        for _ in 0..=MAX_GUARDIANS {
            many.push_back(Address::generate(&s.env));
        }
        assert_eq!(
            s.account.try_set_guardians(&many, &1, &DAY),
            Err(Ok(Error::InvalidGuardians))
        );
        let g: Guardians = s.account.guardians().unwrap();
        assert_eq!(
            (g.guardians.len(), g.threshold, g.delay_seconds),
            (3, 2, 3 * DAY)
        );
        assert_eq!(g.guardians.get(0), Some(mum));
        assert_eq!(g.guardians.get(1), Some(bro));
    }

    #[test]
    fn a_stolen_classical_key_cannot_change_family_or_heir() {
        let s = setup(Mode::Classic);
        for f in ["set_guardians", "set_heir", "cancel_recovery"] {
            assert_eq!(
                s.check(s.sign(Some(&s.keys.classic), None), &s.self_call(f)),
                Err(Error::QuantumSignatureRequired)
            );
        }
    }

    fn with_heir<'a>(after: u64) -> (Setup<'a>, Address) {
        let s = setup(Mode::Classic);
        let heir = Address::generate(&s.env);
        s.env.mock_all_auths();
        s.account.set_heir(&Some(heir.clone()), &after);
        (s, heir)
    }

    #[test]
    fn heir_inherits_after_a_year_of_silence() {
        let (s, heir) = with_heir(365 * DAY);
        let kid = keys(7);
        let classic = ClassicKey::Ed25519(BytesN::from_array(
            &s.env,
            &kid.classic.verifying_key().to_bytes(),
        ));
        let pq = BytesN::from_array(&s.env, &kid.pq_pub);
        assert_eq!(
            s.account.try_claim_inheritance(&classic, &pq),
            Err(Ok(Error::OwnerStillActive))
        );
        later(&s, 365 * DAY);
        s.account.claim_inheritance(&classic, &pq);
        assert!(s.env.auths().iter().any(|(a, _)| *a == heir));
        assert_eq!(s.account.classic_key(), classic);
        assert_eq!(s.account.pq_key(), pq);
        assert_eq!(s.account.heir(), None);
        s.env.set_auths(&[]);
        assert_eq!(
            s.check(s.sign(Some(&kid.classic), None), &s.payment()),
            Ok(())
        );
    }

    #[test]
    fn any_signature_from_the_owner_resets_the_clock() {
        let (s, _) = with_heir(100 * DAY);
        later(&s, 99 * DAY);
        s.env.set_auths(&[]);
        assert_eq!(
            s.check(s.sign(Some(&s.keys.classic), None), &s.payment()),
            Ok(())
        );
        s.env.mock_all_auths();
        later(&s, 2 * DAY);
        let k = keys(7);
        assert_eq!(
            s.account.try_claim_inheritance(
                &ClassicKey::Ed25519(BytesN::from_array(
                    &s.env,
                    &k.classic.verifying_key().to_bytes()
                )),
                &BytesN::from_array(&s.env, &k.pq_pub)
            ),
            Err(Ok(Error::OwnerStillActive))
        );
    }

    #[test]
    fn after_qday_a_plain_account_heir_or_guardian_is_refused() {
        let (s, _) = with_heir(DAY);
        s.account.set_guardians(
            &vec![&s.env, Address::generate(&s.env), Address::generate(&s.env)],
            &1,
            &DAY,
        );
        s.trip_canary();
        later(&s, 2 * DAY);
        let k = keys(7);
        let pq = BytesN::from_array(&s.env, &k.pq_pub);
        assert_eq!(
            s.account.try_claim_inheritance(
                &ClassicKey::Ed25519(BytesN::from_array(
                    &s.env,
                    &k.classic.verifying_key().to_bytes()
                )),
                &pq
            ),
            Err(Ok(Error::ClassicalHelperAfterQDay))
        );
        let g = s.account.guardians().unwrap().guardians;
        assert_eq!(
            s.account
                .try_start_recovery(&vec![&s.env, g.get(0).unwrap()], &pq),
            Err(Ok(Error::ClassicalHelperAfterQDay))
        );
    }
}
