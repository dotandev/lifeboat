# 🛟 Lifeboat

**A Stellar account you use with your normal key or your Face ID passkey today, that switches itself to post-quantum signatures the moment anyone, anywhere, proves they can forge Ed25519 or P-256.**

Built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail) (Dec 14–29, 2026). Live on Stellar testnet.

- **Live app:** https://dotandev.github.io/lifeboat/ (runs real testnet transactions from your browser)
- **One-command demo:** `cd js && npm install && npm run demo` (or `npm run demo:passkey`)
- **What's real vs simulated:** [see below](#whats-real-whats-simulated)

![Lifeboat: the canary falls, the Lifeboat sails to the post-quantum harbour](docs/story.gif)

*The web app acts out every testnet transaction on an animated sea: the canary falls on Q-Day, the
ship takes on water, the Lifeboat cuts loose for the post-quantum harbour, and the quantum pirate's
cannonballs bounce off its shield.*

### What's new in the app

- **Your real passkey.** Pick "My real passkey" and the drill makes a Face ID / Touch ID / Windows
  Hello passkey, deploys a Lifeboat around it, and pays with it on testnet. Real WebAuthn, verified
  on-chain with `secp256r1_verify`.
- **The Lifeboat card.** The post-quantum key is never needed before Q-Day, so it's a 24-word phrase
  you print and keep in a drawer. Step 5 of the drill rebuilds the ML-DSA key from those 24 words
  before signing.
- **Am I exposed?** Paste any mainnet G-address and see what sits behind keys a quantum computer
  could derive. (Every one: a Stellar address *is* its Ed25519 public key.)

---

## The problem

Stellar's [Quantum Preparedness Plan](https://stellar.org/blog/foundation-news/introducing-the-quantum-preparedness-plan) adds post-quantum signature verification to Soroban now (ML-DSA, Protocol 30). It lets classic accounts add a post-quantum signer later (Stage 2), and retires Ed25519 "at an activation ledger set by quantum progress" (Stage 3). Two questions are left open, and the plan asks the community for input on them:

1. **When is Q-day?** Nobody will know in advance. The first party able to forge Ed25519 has every reason to stay quiet and drain accounts. An activation ledger chosen by governance will always be late.
2. **What about holders who don't act in time?** Dormant or busy holders keep Ed25519-only accounts. Asking everyone to switch to post-quantum signing today is expensive: ML-DSA signatures are 3.3 KB, and hardware wallets and passkeys don't support them yet.

## The idea

Lifeboat answers both with two small Soroban contracts.

**1. Quantum Canary** (`contracts/canary`). This is a public bounty locked to a public key **nobody knows the private key for**. The key is a sentence hashed onto the curve with [RFC 9380](https://www.rfc-editor.org/rfc/rfc9380) hash-to-curve. Its discrete log is unknown to everyone, including us, and anyone can re-derive it from the sentence and check (`npm run verify-canary`, or just open the web app). The only way to claim the bounty is to forge a signature, which means breaking the curve. A successful claim sets `tripped = true` forever.
   - There are two official canaries: **Ed25519** (Stellar accounts, most smart wallets) and **P-256** (passkey / WebAuthn wallets). Each holds 4,000 testnet XLM.
   - Claims are bound to the recipient, so a claim copied from the mempool is worthless to a front-runner.
   - Anyone can add to the bounty. A big bounty turns "stay quiet and steal" into "claim the reward and set off the alarm".

**2. Lifeboat account** (`contracts/lifeboat`). This is a Soroban custom account (`__check_auth`) with two keys: an everyday classical key and a post-quantum **ML-DSA-65** key (FIPS 204, verified on-chain with Protocol 30's `ml_dsa_65_verify`). It watches up to four canaries.

The everyday key is either an **Ed25519** key or a **passkey** (WebAuthn / secp256r1: Face ID, Touch ID, Windows Hello, YubiKey). For a passkey the contract checks the user-present flag, that `clientDataJSON` is a `webauthn.get` whose `challenge` is exactly the base64url signature payload, and the P-256 signature over `authenticatorData || sha256(clientDataJSON)`. Passkeys fall to Shor's algorithm just like Ed25519, which is why the P-256 canary exists: a passkey Lifeboat watches it and locks down when P-256 breaks.

| Mode | Payments need | Who it's for |
|---|---|---|
| `Classic` | everyday key **or** ML-DSA | Day-to-day use with any wallet. Protected by the tripwire. |
| `Hybrid` | everyday key **and** ML-DSA | Treasuries. Safe even against a silent attacker who never touches a canary. |
| `PqOnly` | ML-DSA | After Q-day. |

Rules enforced on every authorization:
- **Tripwire:** if any watched canary is tripped, the account behaves as `PqOnly`. On the first authorization after the trip it **latches** into lockdown, emits `QuantumLockdown`, and can never be switched back, even by the owner with both keys.
- **Management always needs the post-quantum key:** changing keys, mode or canaries requires the ML-DSA signature in every mode. A stolen or forged Ed25519 key can move money in `Classic` mode before a canary falls, but it can never lock the owner out or disable the tripwire.
- ML-DSA signatures are bound to the context string `lifeboat-v1`, so they can't be replayed from another protocol.
- The account refuses to deploy contracts on its owner's behalf.

The owner can also call `declare_emergency()` (ML-DSA signed) to lock down early, for example on news of a breakthrough.

## How to run

Requirements: **Node 20+**. Rust with `stellar` CLI v30+ is needed only to rebuild or test the contracts.

```bash
git clone https://github.com/dotandev/lifeboat && cd lifeboat/js
npm install

npm run demo           # the full Q-Day drill on testnet (~1–2 min), prints every tx link
npm run demo:passkey   # the same drill with a passkey (WebAuthn / P-256) as the everyday key
npm run web            # web app at http://localhost:5173 (animated drill, real passkeys, Lifeboat card, scanner)
npm run costs          # deploys Lifeboats and measures what every signing method costs
npm run verify-canary  # re-derive the official canary keys and check them against chain
npm run typecheck
```

There are no environment variables and no secrets. Every account the demo uses is generated on the spot and funded by friendbot. The contracts are already uploaded to testnet, and the demo re-uploads them from `target/` only if testnet has been reset.

Contracts:

```bash
cargo test                 # 30 tests: canary forgery/front-running, every mode, Q-day lockdown, passkeys, attacks
stellar contract build     # builds target/wasm32v1-none/release/{lifeboat,canary}.wasm
cd js && npm run deploy    # (optional) deploy fresh official canaries, rewrites deployments/testnet.json
```

## On-chain proof (testnet)

| What | ID |
|---|---|
| Lifeboat wasm hash | `645a0482cb9791c855e4fd4344346a506ac7b20901f49a5f5793ecc3d7501b52` |
| Canary wasm hash | `800ff4a130eba96e954d842713e5c9e20e9fae1a21307d0090740ad43a7a87dd` |
| Official Ed25519 canary | [`CB53LLEO5MU6MRADTKZSZ27XZXRZ77OHSQRCLNW4BHQVILYLYRAAGJVW`](https://stellar.expert/explorer/testnet/contract/CB53LLEO5MU6MRADTKZSZ27XZXRZ77OHSQRCLNW4BHQVILYLYRAAGJVW) |
| Official P-256 canary | [`CDZHJSFX5OPJGOWD5DFQTCNGYSZDJ4OWJTTHFIAIRCARHFRVJRFEE3HL`](https://stellar.expert/explorer/testnet/contract/CDZHJSFX5OPJGOWD5DFQTCNGYSZDJ4OWJTTHFIAIRCARHFRVJRFEE3HL) |

Two recorded drill runs: [`deployments/last-demo.json`](deployments/last-demo.json) (Ed25519 everyday key, Lifeboat [`CAT4FPV3…`](https://stellar.expert/explorer/testnet/contract/CAT4FPV3WQZRQSVBAZIZ6FQZE4M3CL3BYJPXZJWOU7SHLUS35SLBSRSA)) and [`deployments/last-demo-passkey.json`](deployments/last-demo-passkey.json) (passkey everyday key, Lifeboat [`CDQLXDII…`](https://stellar.expert/explorer/testnet/contract/CDQLXDIIMASEVQ3SHYBH34J3QLTBMBBI72MKQIQYJHBQ52EKCKKU3W6B), P-256 drill canary).

| Step | Result | Ed25519 run | Passkey run |
|---|---|---|---|
| Alice pays Bob 5 XLM with her everyday key | ✔ accepted | [92fa5d73…](https://stellar.expert/explorer/testnet/tx/92fa5d73d50321741f94677e3c151dc50249992423eb7e10554f1e3a6dc3a6ff) | [1368d757…](https://stellar.expert/explorer/testnet/tx/1368d757a8e6aeb0201e198a44034f1200ed13a4f9051562c623931034f9cd0e) |
| Thief forging her everyday key swaps in their own ML-DSA key | ✘ `QuantumSignatureRequired` | [213798f0…](https://stellar.expert/explorer/testnet/tx/213798f03423cdb5c18eaadb9f6f5c08b93ceffa54d766913de8d82c8914d7cb) | [11562a6f…](https://stellar.expert/explorer/testnet/tx/11562a6f2f014531eed498779b2106a2a39778c218e5abd39eb150ef245ca0b2) |
| Q-day: attacker forges the drill canary and takes its bounty | ✔ accepted | [16336e93…](https://stellar.expert/explorer/testnet/tx/16336e9344d4e79ea4c1156bbf220aa1cfb743ec1176bc89e13572a27cc5b836) | [be8282d4…](https://stellar.expert/explorer/testnet/tx/be8282d40ae699b5c689862765e06ccdc87ebebc4743bd4e6ce414fdbe0067dc) |
| Attacker moves 90 XLM out with a forged everyday signature | ✘ `QuantumSignatureRequired` | [3055453b…](https://stellar.expert/explorer/testnet/tx/3055453b176677860eb0ef33482188aa2414e7e6f61faf23212310ab424a372e) | [ff7b83eb…](https://stellar.expert/explorer/testnet/tx/ff7b83eb81a94328a23720d34e51516fdfa29011f0556185d32177420e99bc11) |
| Alice pays Bob 5 XLM with ML-DSA-65 | ✔ accepted | [35eb52df…](https://stellar.expert/explorer/testnet/tx/35eb52dfed06cb11fde8612ec8cb7f488f03234a8d8379f038200c9a5bdf0766) | [777ad0f7…](https://stellar.expert/explorer/testnet/tx/777ad0f7e4385f363c0e7e4eff0ec3c9445d0a006ac22897672f9c1d92f23261) |
| Owner (both keys) tries to switch back to Classic | ✘ `QuantumLocked` (refused in simulation) | – | – |

The attacker's transactions are submitted on purpose so the **contract** rejects them on-chain, where anyone can check. They don't just fail quietly in simulation. To do that, the demo borrows the resource footprint from a dry run.

## What it costs

Measured on testnet with `npm run costs`, which deploys real Lifeboats and simulates the same 1 XLM transfer signed each way:

| Signed with | Resource fee | Instructions | Tx size |
|---|---|---|---|
| Ed25519 | 0.0016 XLM | 2.8 M | 1.2 KB |
| Passkey (WebAuthn) | 0.0017 XLM | 5.3 M | 1.4 KB |
| ML-DSA-65 | 0.0024 XLM | 4.8 M | 4.3 KB |
| Ed25519 + ML-DSA-65 (Hybrid) | 0.0024 XLM | 5.6 M | 4.4 KB |
| Passkey + ML-DSA-65 (Hybrid) | 0.0025 XLM | 8.1 M | 4.7 KB |

Post-quantum security on Stellar costs a fraction of a cent per payment. Each authorization also reads every watched canary (one cheap cross-contract call each).

## What's real, what's simulated

- **Real:** both contracts, on-chain Ed25519, passkey (WebAuthn / secp256r1) and ML-DSA-65 verification, and every transaction and rejection above. In the web app the passkey is a real platform passkey on your device.
- **Real:** the Lifeboat card. The web drill rebuilds the ML-DSA key from the 24 words before it signs step 5.
- **Real:** the official canaries. Their keys come from hash-to-curve, so nobody holds the private keys. Re-derive them yourself.
- **Simulated:** the quantum attacker. Nobody can break Ed25519 today, so the drill uses a **drill canary** whose key the demo generated, and hands the "attacker" Alice's everyday key, which is exactly what Shor's algorithm would give them. The contracts can't tell the difference, and that's the point. A real passkey can't be copied, so in the browser's passkey drill your own authenticator stands in for the attacker's forgery (you'll be asked to confirm it). The CLI passkey drill uses a software authenticator that produces the same WebAuthn bytes.
- **Not done:** an audit. This is hackathon code. Mainnet canaries are deliberately not deployed.

## Threat model and limits

- **Silent attacker.** Someone who can forge Ed25519 but never touches a canary can still move money out of a `Classic` account. The canary is a tripwire for public and opportunistic breaks, and its bounty pays people to go public. Accounts that can't take that risk use **`Hybrid`** mode, which requires the ML-DSA signature on everything. The attacker still can't change keys or disable the tripwire in any mode.
- **Malicious canaries.** A canary is only as honest as its key. Anyone can deploy a canary whose key they know and trip it to grief accounts that watch it. The worst case is forced PQ-only mode, not theft. Watch only canaries whose key you have re-derived (`npm run verify-canary`).
- **Unreadable canaries.** If a canary contract is archived or broken, the read fails and is treated as "not tripped", so a broken canary can't freeze accounts. Keep canary TTLs extended (anyone can), or use `Hybrid`.
- **Lattice risk.** If ML-DSA itself is weakened, the owner rotates the PQ key with `rotate_pq_key`. A hash-based (SLH-DSA) signer is the natural next step once Soroban exposes it.
- **Fee payer.** Transactions are submitted by an ordinary G-account that only pays fees and holds none of the Lifeboat's funds. After Q-day a compromised fee payer can waste a few stroops, not move Lifeboat money.
- **Classic G-accounts** can't use a contract signer until Stage 2 of SDF's plan. Today, protection means moving funds into a Lifeboat. Lifeboat is designed so Stage 2 can reuse the same canaries as a trigger.

## Who it's for

- **Custodians, issuers and treasuries** holding long-lived balances: the $5B+ in tokenized funds on Stellar. SDF's plan names enterprise wallets as the first to move to post-quantum contract accounts. Lifeboat gives them that account plus an automatic trigger, without having to sign every payment with 3.3 KB signatures today.
- **Wallets** (Varial, passkey smart wallets). Lifeboat takes a passkey as its everyday key, and the P-256 canary watches the curve passkeys depend on.
- **The ecosystem.** A shared, verifiable, well-funded canary is a public good: one on-chain fact ("Ed25519 is broken") that any contract can read with `tripped()`.

## Repo layout

```
contracts/canary      Quantum Canary contract + tests (forgery, front-running, P-256)
contracts/lifeboat    Lifeboat custom account + tests (modes, Q-day lockdown, attacks)
js/src                TypeScript SDK: keys (Ed25519 / passkey + ML-DSA-65, 24-word backup), auth signing, canaries, deploy
js/src/passkey.ts     WebAuthn: real browser passkeys and a software authenticator for the CLI
js/src/drill.ts       The Q-Day drill scenario, shared by the CLI demo and the web app
js/web                Web app (Vite): animated sea (scene.ts), drill, Lifeboat card, mainnet exposure scanner
deployments           Testnet contract IDs, wasm hashes, last recorded demo run
```

## Roadmap

1. Ship Lifeboat's rules as a policy/signer module for OpenZeppelin Smart Accounts, so any smart wallet can add the tripwire.
2. A community-funded mainnet canary with a public bounty dashboard.
3. An SLH-DSA (hash-based) signer and canary to hedge lattice risk.
4. Propose the canary as an input to Stage 3's activation discussion: an objective, on-chain "Q-day happened" signal.

## License

MIT
