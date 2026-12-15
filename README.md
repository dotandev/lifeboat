# 🛟 Lifeboat

**A Stellar account you use with your normal key today that switches itself to post-quantum signatures the moment anyone, anywhere, proves they can forge Ed25519.**

Built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail) (Dec 14–29, 2026). Live on Stellar testnet.

- **Live app:** https://dotandev.github.io/lifeboat/ (runs real testnet transactions from your browser)
- **One-command demo:** `cd js && npm install && npm run demo`
- **What's real vs simulated:** [see below](#whats-real-whats-simulated)

![Lifeboat Q-Day drill](docs/drill.png)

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

**2. Lifeboat account** (`contracts/lifeboat`). This is a Soroban custom account (`__check_auth`) with two keys: an everyday **Ed25519** key and a post-quantum **ML-DSA-65** key (FIPS 204, verified on-chain with Protocol 30's `ml_dsa_65_verify`). It watches up to four canaries.

| Mode | Payments need | Who it's for |
|---|---|---|
| `Classic` | Ed25519 **or** ML-DSA | Day-to-day use with any wallet. Protected by the tripwire. |
| `Hybrid` | Ed25519 **and** ML-DSA | Treasuries. Safe even against a silent attacker who never touches a canary. |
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
npm run web            # web app at http://localhost:5173 (live canaries + interactive drill)
npm run verify-canary  # re-derive the official canary keys and check them against chain
npm run typecheck
```

There are no environment variables and no secrets. Every account the demo uses is generated on the spot and funded by friendbot. The contracts are already uploaded to testnet, and the demo re-uploads them from `target/` only if testnet has been reset.

Contracts:

```bash
cargo test                 # 22 tests: canary forgery/front-running, every mode, Q-day lockdown, attacks
stellar contract build     # builds target/wasm32v1-none/release/{lifeboat,canary}.wasm
cd js && npm run deploy    # (optional) deploy fresh official canaries, rewrites deployments/testnet.json
```

## On-chain proof (testnet)

| What | ID |
|---|---|
| Lifeboat wasm hash | `7161659d7ad8efd3a0023686f641a23ec6bc12e86b39f9528c86cf740660affb` |
| Canary wasm hash | `800ff4a130eba96e954d842713e5c9e20e9fae1a21307d0090740ad43a7a87dd` |
| Official Ed25519 canary | [`CB53LLEO5MU6MRADTKZSZ27XZXRZ77OHSQRCLNW4BHQVILYLYRAAGJVW`](https://stellar.expert/explorer/testnet/contract/CB53LLEO5MU6MRADTKZSZ27XZXRZ77OHSQRCLNW4BHQVILYLYRAAGJVW) |
| Official P-256 canary | [`CDZHJSFX5OPJGOWD5DFQTCNGYSZDJ4OWJTTHFIAIRCARHFRVJRFEE3HL`](https://stellar.expert/explorer/testnet/contract/CDZHJSFX5OPJGOWD5DFQTCNGYSZDJ4OWJTTHFIAIRCARHFRVJRFEE3HL) |

A recorded drill run ([`deployments/last-demo.json`](deployments/last-demo.json)). Lifeboat: [`CA57AOMG…TRNN`](https://stellar.expert/explorer/testnet/contract/CA57AOMGDITY4W6UHJLEGFW2KGAGOFOVAXAJMAURRYQM5GU3RNDPTRNN).

| Step | Result | Tx |
|---|---|---|
| Alice pays Bob 5 XLM with Ed25519 | ✔ accepted | [f31542c7…](https://stellar.expert/explorer/testnet/tx/f31542c75838118d570b63ee0ca16bfb5fbe9af931dd088063a8e028a1488e78) |
| Thief with Alice's Ed25519 key swaps in their own ML-DSA key | ✘ `QuantumSignatureRequired` | [a31187b1…](https://stellar.expert/explorer/testnet/tx/a31187b1743e89667e75a5f78924755d9bd3ef9e3cd3390ef41d832d40f510da) |
| Q-day: attacker forges the drill canary and takes its bounty | ✔ accepted | [88c8e590…](https://stellar.expert/explorer/testnet/tx/88c8e590a091508616d3b99eeb0e2dfb0e59ac8a9487bb06e51005d078f1b055) |
| Attacker moves 90 XLM out with a forged Ed25519 signature | ✘ `QuantumSignatureRequired` | [23352383…](https://stellar.expert/explorer/testnet/tx/2335238349920145f53084a02eb6369f1ac347fcb1ff74f335b7eb72aab32e92) |
| Alice pays Bob 5 XLM with ML-DSA-65 | ✔ accepted | [4dc7d68b…](https://stellar.expert/explorer/testnet/tx/4dc7d68bcd7ceaf55e7614c617b2ae67af51316e01537b7874b7d60a3f387cbe) |
| Owner (both keys) tries to switch back to Classic | ✘ `QuantumLocked` (refused in simulation) | – |

The attacker's transactions are submitted on purpose so the **contract** rejects them on-chain, where anyone can check. They don't just fail quietly in simulation. To do that, the demo borrows the resource footprint from a dry run.

## What it costs

Measured on testnet by simulating a 1 XLM transfer from a Lifeboat:

| Signed with | Resource fee | Instructions | Tx size |
|---|---|---|---|
| Ed25519 | 0.0016 XLM | 3.3 M | 0.6 KB |
| ML-DSA-65 | 0.0024 XLM | 5.3 M | 3.8 KB |
| Both (Hybrid) | 0.0024 XLM | 6.1 M | 3.9 KB |

Post-quantum security on Stellar costs a fraction of a cent per payment. Each authorization also reads every watched canary (one cheap cross-contract call each).

## What's real, what's simulated

- **Real:** both contracts, on-chain Ed25519 and ML-DSA-65 verification, and every transaction and rejection above.
- **Real:** the official canaries. Their keys come from hash-to-curve, so nobody holds the private keys. Re-derive them yourself.
- **Simulated:** the quantum attacker. Nobody can break Ed25519 today, so the drill uses a **drill canary** whose key the demo generated, and hands the "attacker" Alice's Ed25519 key, which is exactly what Shor's algorithm would give them. The contracts can't tell the difference, and that's the point.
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
- **Wallets** (Varial, passkey smart wallets). The P-256 canary covers passkey-based accounts too.
- **The ecosystem.** A shared, verifiable, well-funded canary is a public good: one on-chain fact ("Ed25519 is broken") that any contract can read with `tripped()`.

## Repo layout

```
contracts/canary      Quantum Canary contract + tests (forgery, front-running, P-256)
contracts/lifeboat    Lifeboat custom account + tests (modes, Q-day lockdown, attacks)
js/src                TypeScript SDK: keys (Ed25519 + ML-DSA-65), auth signing, canaries, deploy
js/src/drill.ts       The Q-Day drill scenario, shared by the CLI demo and the web app
js/web                Web app (Vite): live canary verification + interactive drill
deployments           Testnet contract IDs, wasm hashes, last recorded demo run
```

## Roadmap

1. Ship Lifeboat's rules as a policy/signer module for OpenZeppelin Smart Accounts, so any smart wallet can add the tripwire.
2. A community-funded mainnet canary with a public bounty dashboard.
3. An SLH-DSA (hash-based) signer and canary to hedge lattice risk.
4. Propose the canary as an input to Stage 3's activation discussion: an objective, on-chain "Q-day happened" signal.

## License

MIT
