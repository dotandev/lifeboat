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

use crate::{Error, Lifeboat, LifeboatClient, Lockdown, Mode, Signatures, ML_DSA_CONTEXT};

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
            BytesN::from_array(&env, &keys.classic.verifying_key().to_bytes()),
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
            ed25519: classic.map(|k| BytesN::from_array(&self.env, &k.sign(&msg).to_bytes())),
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
        ed25519: None,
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
    s.account.rotate_classic_key(&BytesN::from_array(
        &s.env,
        &fresh.classic.verifying_key().to_bytes(),
    ));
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
