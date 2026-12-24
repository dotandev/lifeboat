# 🛟 Lifeboat

**A Stellar account you use with your normal key or your Face ID passkey today, that switches itself to post-quantum signatures the moment anyone, anywhere, proves they can forge Ed25519 or P-256.**

Built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail) (Dec 14–29, 2026). Live on Stellar testnet.

- **Live app:** https://dotandev.github.io/lifeboat/ (real testnet transactions from your browser, written for people who have never used crypto):
  - [**Wallet**](https://dotandev.github.io/lifeboat/wallet/): a persistent wallet. Open it with Face ID (zero fees), see your balance and history, send and receive (QR, request links), set a daily limit, family helpers and an heir, and print your Lifeboat card.
  - **Message in a bottle**: send XLM as a link to anyone, even someone with no wallet. They open it, it's theirs; not opened, you sweep it back.
  - [**Quantum alarm**](https://dotandev.github.io/lifeboat/status/): live canary status, keys re-derived in your browser, and an embeddable widget.
  - [**Developers**](https://dotandev.github.io/lifeboat/developers/): the SDK in a few lines.
  - [See an attack fail](https://dotandev.github.io/lifeboat/story/) (one button plays the whole Q-Day story), [For families](https://dotandev.github.io/lifeboat/family/), [Under the hood](https://dotandev.github.io/lifeboat/tech/).
- **One-command demo:** `cd js && npm install && npm run demo` (or `npm run demo:passkey`)
- **What's real vs simulated:** [see below](#whats-real-whats-simulated)

![Lifeboat: the canary falls, the Lifeboat sails to the post-quantum harbour](docs/story.gif)

*The web app acts out every testnet transaction on an animated sea: the canary falls on Q-Day, the
ship takes on water, the Lifeboat cuts loose for the post-quantum harbour, and the quantum pirate's
cannonballs bounce off its shield.*

### What's new in the app

- **A real wallet.** `/wallet/` keeps your account in this browser: balance, activity, send with a
  live "within your limit / needs your card" check, receive by QR or request link, a protection
  score (alarm, card backed up, daily limit, family helpers, heir), and a restore flow that moves an
  account to a new device with the 24 words. Every setting is signed by the card, on-chain.
- **Message in a bottle.** Send money as a link. The bottle is a Lifeboat that doesn't exist yet:
  its address is fixed by fresh keys, the sender pays into that address, and the keys travel in the
  link's `#fragment` (never sent to a server). Opening it creates the bottle (sponsored) and sweeps
  it into the opener's account, even a brand-new one. Unopened bottles can be swept back.
- **Request links.** Ask for an amount with a link or QR; it opens Send in the payer's Lifeboat,
  filled in.
- **Quantum alarm you can embed.** `/status/` re-derives both canary keys in the browser before
  trusting the chain, and `/widget/` is a one-line iframe for any site. `quantumAlarm()` in the SDK
  does the same for apps.
- **Sign up free, with Face ID.** Open a Lifeboat with only a passkey: no XLM, no exchange, no
  Stellar account. A fee sponsor pays every fee and can't touch your money. Your address is fixed
  by your keys, so friends can pay you *before* your account exists. (`npm run gasless`)
- **A standard Stellar wallet.** Lifeboat speaks SEP-43 (the Stellar Wallets Kit interface) and
  signs for any stellar-sdk generated contract client, so existing dapps work with it unchanged.
- **Your real passkey.** Pick "My real passkey" and the drill makes a Face ID / Touch ID / Windows
  Hello passkey, deploys a Lifeboat around it, and pays with it on testnet. Real WebAuthn, verified
  on-chain with `secp256r1_verify`.
- **The Lifeboat card.** The post-quantum key is never needed before Q-Day, so it's a 24-word phrase
  you print and keep in a drawer. Step 5 of the drill rebuilds the ML-DSA key from those 24 words
  before signing.
- **Daily cap on the classical key.** Even a *silent* quantum thief, one who forges your key but
  never claims a canary, can take at most your daily cap. Anything bigger needs ML-DSA.
- **Lost your card? Ask family.** Pick guardians (Mum, a brother, an aunt). Any 2 of 3 can approve
  a new post-quantum key. It only takes effect after a waiting period, and you can cancel it with
  the card you still have.
- **If something happens to me.** Name an heir. Every signature you make resets a silence clock.
  If you go quiet for the period you chose, your heir takes over with their own keys.
- **Grow the bounty.** One click adds testnet XLM to a canary's bounty, with a live feed of funders.
- **Watchtower.** `npm run watch` is the quantum alarm bell: it polls the canaries and your
  Lifeboats and posts to a Slack or Discord webhook the moment one falls.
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

**Family recovery and inheritance.** `set_guardians(list, threshold, delay)` and `set_heir(heir, inactive_seconds)` are ML-DSA signed. `start_recovery(approvers, new_pq_key)` needs `threshold` distinct guardians to sign, and `finish_recovery()` works only after the delay. `cancel_recovery()` needs the current ML-DSA key, so guardians who collude can't beat an owner who still has the card. `claim_inheritance(classic_key, pq_key)` needs the heir's signature and `last_active + inactive_seconds` to have passed. Every successful `__check_auth` resets `last_active`. After Q-day, a G-account's key can be forged, so heirs and guardians must then be contract accounts (another Lifeboat, a multisig), and plain G-accounts get `ClassicalHelperAfterQDay`.

**Classical spending caps.** `set_classic_limit(token, Some(amount))` (ML-DSA signed) caps what the classical key *alone* can move of a token per day. `__check_auth` adds up every SEP-41 `transfer`, `approve` and `burn` in the authorization tree. Value a DeFi contract pulls from the account always shows up as one of those nested token calls. When a classical-only signature would push today's total over the cap, it fails with `SpendingLimitExceeded`. An ML-DSA signature lifts the cap. This is the answer to the silent attacker who never touches a canary: they get the cap, not the account.

## How to run

Requirements: **Node 20+**. Rust with `stellar` CLI v30+ is needed only to rebuild or test the contracts.

```bash
git clone https://github.com/dotandev/lifeboat && cd lifeboat/js
npm install

npm run demo           # the full Q-Day drill on testnet (~1–2 min), prints every tx link
npm run demo:passkey   # the same drill with a passkey (WebAuthn / P-256) as the everyday key
npm run web            # web app (Next.js) at http://localhost:3000: wallet, bottles, alarm, drill, docs
npm run web:build      # static export to js/web/out (NEXT_PUBLIC_BASE_PATH=/lifeboat for GitHub Pages)
npm run costs          # deploys Lifeboats and measures what every signing method costs
npm run family         # real-life drill: family recovers a lost card, then an heir inherits
npm run watch          # watchtower: alarm (and webhook via WATCH_WEBHOOK_URL) when a canary falls
npm run gasless        # sign up and pay with zero XLM: sponsored fees, SEP-43 wallet, abuse attempts
npm run sponsor        # self-hosted fee sponsor on http://localhost:8787 (NEXT_PUBLIC_SPONSOR_URL for the web app)
npm test               # offline unit tests: sponsor policy, address prediction, SEP-43 wallet, accounts, bottle links
npm run verify-canary  # re-derive the official canary keys and check them against chain
npm run typecheck
```

There are no environment variables and no secrets. Every account the demo uses is generated on the spot and funded by friendbot. The contracts are already uploaded to testnet, and the demo re-uploads them from `target/` only if testnet has been reset.

Contracts:

```bash
cargo test                 # 50 tests: canary forgery/front-running, every mode, Q-day lockdown, passkeys, spending caps, family recovery, inheritance, factory, attacks
stellar contract build     # builds target/wasm32v1-none/release/{lifeboat,canary,lifeboat_factory}.wasm
cd js && npm run deploy    # (optional) deploy fresh official canaries, rewrites deployments/testnet.json
```

## On-chain proof (testnet)

| What | ID |
|---|---|
| Lifeboat wasm hash | `fee0f715dbdecd9f93f1a6892980d14a52ccd0b5e38bf16a503a08142d3a4f8b` |
| Canary wasm hash | `800ff4a130eba96e954d842713e5c9e20e9fae1a21307d0090740ad43a7a87dd` |
| Official Ed25519 canary | [`CB53LLEO5MU6MRADTKZSZ27XZXRZ77OHSQRCLNW4BHQVILYLYRAAGJVW`](https://stellar.expert/explorer/testnet/contract/CB53LLEO5MU6MRADTKZSZ27XZXRZ77OHSQRCLNW4BHQVILYLYRAAGJVW) |
| Official P-256 canary | [`CDZHJSFX5OPJGOWD5DFQTCNGYSZDJ4OWJTTHFIAIRCARHFRVJRFEE3HL`](https://stellar.expert/explorer/testnet/contract/CDZHJSFX5OPJGOWD5DFQTCNGYSZDJ4OWJTTHFIAIRCARHFRVJRFEE3HL) |
| Account factory (gasless sign-up) | [`CAPAS7PBAUMSGSLL5ZB2OQPAYTSKXIPLPDT2CFMES62LREOLKN2KARLW`](https://stellar.expert/explorer/testnet/contract/CAPAS7PBAUMSGSLL5ZB2OQPAYTSKXIPLPDT2CFMES62LREOLKN2KARLW) |
| Factory wasm hash | `70fc064fc672b8984420c369c87c40a76dfa0aae3c75fb74087584584cdf238b` |

Two recorded drill runs: [`deployments/last-demo.json`](deployments/last-demo.json) (Ed25519 everyday key, Lifeboat [`CCORIZ4X…`](https://stellar.expert/explorer/testnet/contract/CCORIZ4X3EHOOWSNWDEO2QHKQEBMVSSSEPKHLKFV4OHNRGS43VE2DKSU)) and [`deployments/last-demo-passkey.json`](deployments/last-demo-passkey.json) (passkey everyday key, Lifeboat [`CBD6X6AH…`](https://stellar.expert/explorer/testnet/contract/CBD6X6AHOL5HWA5MMUUPLZFOABBY526IE2MRKFMGJXQKHSJJBHXXUG5S), P-256 drill canary). Setup also sets a 20 XLM/day classical cap, signed with ML-DSA.

| Step | Result | Ed25519 run | Passkey run |
|---|---|---|---|
| Alice pays Bob 5 XLM with her everyday key | ✔ accepted | [1685746a…](https://stellar.expert/explorer/testnet/tx/1685746ac9544fda9509e56244037a96dcd1d025b3b3337ef3f11b09615fc404) | [9bc4df7e…](https://stellar.expert/explorer/testnet/tx/9bc4df7e539f2eb38b2a6cc68a01a44909672d73dacd175b5f85c3bfadce5af1) |
| Silent thief (no canary claimed) tries to take 50 XLM with a forged everyday key | ✘ `SpendingLimitExceeded` (20 XLM/day cap) | [fc12c08e…](https://stellar.expert/explorer/testnet/tx/fc12c08efeb5cd2ab4976d50ed8ceec53ebbc49fe057de2aa5456a227da43381) | [8a32ee54…](https://stellar.expert/explorer/testnet/tx/8a32ee5423aa8b2430771d7afdc09882c050630ffd47ed9f0bdc663d0ed3119b) |
| Thief forging her everyday key swaps in their own ML-DSA key | ✘ `QuantumSignatureRequired` | [39b454a5…](https://stellar.expert/explorer/testnet/tx/39b454a5e7e4fd42f7446651ff73c37bfcf6972dcaa7dca9a6d0ceeada6af591) | [1c7e0731…](https://stellar.expert/explorer/testnet/tx/1c7e0731f150cd767cbf21baf861dd0dc4265d5eadcd9cabfbcbc1588b1edafd) |
| Q-day: attacker forges the drill canary and takes its bounty | ✔ accepted | [353e407b…](https://stellar.expert/explorer/testnet/tx/353e407bd926b7fdcf7726d0b754e8b958ac17a9eeabf2da8b598ffe9349890e) | [5ec87f71…](https://stellar.expert/explorer/testnet/tx/5ec87f711c99aa8b0d9e93cf47e3dbe1977aabcf4b3fee6d475d205fe78d2a97) |
| Attacker moves 90 XLM out with a forged everyday signature | ✘ `QuantumSignatureRequired` | [66b44b17…](https://stellar.expert/explorer/testnet/tx/66b44b179984dbb1d1f0bf049ac969e0520de8e08be3133ff754846f7f535612) | [c8eff761…](https://stellar.expert/explorer/testnet/tx/c8eff761423d50f7d0732f2e3e63f12855611793f155dae774186b6216f99a90) |
| Alice pays Bob 5 XLM with ML-DSA-65 | ✔ accepted | [545ec838…](https://stellar.expert/explorer/testnet/tx/545ec838ccca182cd9bed551bd5ce3b26ccbf1cbf00ae65827069765f3f8802c) | [e7e6c3b2…](https://stellar.expert/explorer/testnet/tx/e7e6c3b22637d319c5de96b0628938fdf94c4daf1a5796552916c26344dbf54e) |
| Owner (both keys) tries to switch back to Classic | ✘ `QuantumLocked` (refused in simulation) | – | – |

Real-life drill ([`deployments/last-family.json`](deployments/last-family.json), Lifeboat [`CCRAKA6W…`](https://stellar.expert/explorer/testnet/contract/CCRAKA6WRJJEFY3L65CU5RAC7OHGIILSIHJ2FX3UVTDTZ2HXHD3HJ5TH)). Waits are seconds in the drill:

| Step | Result | Tx |
|---|---|---|
| Alice opens a Lifeboat with 100 XLM and picks 3 guardians: any 2 can help (wait: 20 s, real life: days) | ✔ accepted | [2219600f…](https://stellar.expert/explorer/testnet/tx/2219600f0222bd737f8104566cb2b056e2ca36b10612f86b1c4291e639dba9d4) |
| Alice lost her Lifeboat card. Mum alone tries to approve a new one | ✘ `NotEnoughGuardians` | – |
| Mum and her brother approve Alice's new Lifeboat card together | ✔ accepted | [087ae17e…](https://stellar.expert/explorer/testnet/tx/087ae17e3e74df7d8c62b6cc4589f9d3bc3fe13255d37e73c6c6ebed24f04cb6) |
| Anyone tries to finish the recovery before the waiting period ends | ✘ `RecoveryNotReady` | – |
| The waiting period is over: the new card becomes Alice's post-quantum key | ✔ accepted | [1160704a…](https://stellar.expert/explorer/testnet/tx/1160704a431cfb9dcff10cef5a875e1679beef376ff10d6454357b0ab28bb2c9) |
| Alice pays the corner shop 5 XLM with her new card | ✔ accepted | [615d741f…](https://stellar.expert/explorer/testnet/tx/615d741f4a97c11a1241192985eb8acd230977ed42e4286f49da0aefaba7d588) |
| Alice names her daughter as heir: if Alice signs nothing for 30 s (real life: a year), she inherits | ✔ accepted | [5292293f…](https://stellar.expert/explorer/testnet/tx/5292293faa1be6cc329927af8331e3061db679ca8f7ba63957998531fcfa8b2e) |
| Her daughter tries to take over while Alice is still active | ✘ `OwnerStillActive` | – |
| Alice has been silent long enough: her daughter inherits the account with her own keys | ✔ accepted | [06a76b9d…](https://stellar.expert/explorer/testnet/tx/06a76b9df2ae45b5422cca47a8364a82e99d31ae08edc94eeb8665a6c91e8a25) |
| The daughter pays the shop 5 XLM with her own key | ✔ accepted | [4616b874…](https://stellar.expert/explorer/testnet/tx/4616b874af1c9fe27ffcb76e1cec7679fe36b2fdd66f5d845d8ee1a3f97ed1f8) |

Gasless drill ([`deployments/last-gasless.json`](deployments/last-gasless.json), Lifeboat [`CAQNSUL3…`](https://stellar.expert/explorer/testnet/contract/CAQNSUL3RBOQQKEHV5D5SN7SB7EMJNETZUARU4HN2CSHIC4427MFSLMC), run against `npm run sponsor`). Ada has a software passkey and no XLM at all:

| Step | Result | Tx |
|---|---|---|
| Ada's address is known before her account exists | ✔ accepted | – |
| A friend sends Ada 25 XLM before her account even exists | ✔ accepted | [e131b9f6…](https://stellar.expert/explorer/testnet/tx/e131b9f6982c0c3068a5cec97cd39f5da0c7185877545c8cfc3334166086a44a) |
| The sponsor creates Ada's Lifeboat and pays the fee | ✔ accepted | [9df45434…](https://stellar.expert/explorer/testnet/tx/9df45434cd28a7fe61efb3dca09084b8b2b82f34d63338ec7ce8d09d437481ee) |
| Ada pays a shop 5 XLM from a standard stellar-sdk dapp, sponsor pays the fee | ✔ accepted | [20209a63…](https://stellar.expert/explorer/testnet/tx/20209a63709e8e2885b163b0b27d6f74120ea4cf9e55f855a97b77a77b5df065) |
| Ada pays 2 XLM through the SEP-43 wallet interface (signTransaction, submit) | ✔ accepted | [ed9a774c…](https://stellar.expert/explorer/testnet/tx/ed9a774ca76d14f138f263140e6bacf89e7d031961e1a638bd07b4816c936d0c) |
| An attacker asks the sponsor to send its own XLM to them | ✘ refused by the sponsor | – |
| A plain account tries to get its fees paid by the sponsor | ✘ refused by the sponsor | – |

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

Gasless sign-up costs the sponsor about **1.79 XLM** in all, for sign-up plus two payments, almost all of it storage rent: a new account prepays 120 days for its ~2.4 KB of state (the 1,952-byte ML-DSA key is most of it). Each sponsored payment after that costs it about 0.002 XLM. The owner pays nothing.

Post-quantum security on Stellar costs a fraction of a cent per payment. Each authorization also reads every watched canary (one cheap cross-contract call each).

## What's real, what's simulated

- **Real:** both contracts, on-chain Ed25519, passkey (WebAuthn / secp256r1) and ML-DSA-65 verification, and every transaction and rejection above. In the web app the passkey is a real platform passkey on your device.
- **Real:** the Lifeboat card. The web drill rebuilds the ML-DSA key from the 24 words before it signs step 5.
- **Real:** the official canaries. Their keys come from hash-to-curve, so nobody holds the private keys. Re-derive them yourself.
- **Simulated:** the quantum attacker. Nobody can break Ed25519 today, so the drill uses a **drill canary** whose key the demo generated, and hands the "attacker" Alice's everyday key, which is exactly what Shor's algorithm would give them. The contracts can't tell the difference, and that's the point. A real passkey can't be copied, so in the browser's passkey drill your own authenticator stands in for the attacker's forgery (you'll be asked to confirm it). The CLI passkey drill uses a software authenticator that produces the same WebAuthn bytes.
- **Not done:** an audit. This is hackathon code. Mainnet canaries are deliberately not deployed.

## Threat model and limits

- **Silent attacker.** Someone who can forge Ed25519 but never touches a canary can still move money out of a `Classic` account, **up to the daily classical cap** if the owner set one. The canary is a tripwire for public and opportunistic breaks, and its bounty pays people to go public. Accounts that can't take any risk use **`Hybrid`** mode, which requires the ML-DSA signature on everything. The attacker still can't change keys, caps or canaries, or disable the tripwire, in any mode.
- **Cap coverage.** Caps count SEP-41 `transfer`, `approve` and `burn` calls on capped tokens. A non-standard token with other ways to move value isn't covered. Cap only tokens you know.
- **Malicious canaries.** A canary is only as honest as its key. Anyone can deploy a canary whose key they know and trip it to grief accounts that watch it. The worst case is forced PQ-only mode, not theft. Watch only canaries whose key you have re-derived (`npm run verify-canary`).
- **Unreadable canaries.** If a canary contract is archived or broken, the read fails and is treated as "not tripped", so a broken canary can't freeze accounts. Keep canary TTLs extended (anyone can), or use `Hybrid`.
- **Lattice risk.** If ML-DSA itself is weakened, the owner rotates the PQ key with `rotate_pq_key`. A hash-based (SLH-DSA) signer is the natural next step once Soroban exposes it.
- **Bottles are bearer links.** Whoever holds a bottle link can open it, like cash in an envelope. Send it over a channel you trust, and sweep it back if it was never opened. The sender's wallet keeps the link so it can always do that.
- **Fee sponsor.** A sponsor only carries auth entries the owner already signed, so it can refuse service but never move money or change keys; the owner can switch sponsor or pay their own fees at any time. The sponsor protects its own wallet: it never authorizes anything itself, pays only for the factory's `create` or calls signed by accounts running the Lifeboat code hash, and enforces fee caps and rate limits. A sign-up flood still costs it rent, which is why sign-ups are rate-limited.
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
contracts/factory     Account factory: address bound to the keys, so anyone can pay for sign-up
js/src                TypeScript SDK: keys (Ed25519 / passkey + ML-DSA-65, 24-word backup), auth signing, canaries, deploy
js/src/index.ts       The SDK's public surface (see /developers/ in the web app)
js/src/account.ts     LifeboatAccount: open (sponsored), details, activity, send, every protection setting
js/src/bottle.ts      Message in a bottle: money as a link
js/src/passkey.ts     WebAuthn: real browser passkeys and a software authenticator for the CLI
js/src/drill.ts       The Q-Day drill scenario, shared by the CLI demo and the web app
js/src/sponsor.ts     Fee sponsor (relayer): policy, rate limits, in-process or HTTP (sponsor-server.ts)
js/src/wallet.ts      SEP-43 wallet interface + authorizeEntry for stellar-sdk contract clients
js/src/gasless.ts     The gasless sign-up scenario, shared by `npm run gasless` and the web app
js/web                Web app (Next.js, static export): wallet, bottles, quantum alarm + widget, developer docs; legacy/ holds the drill pages' scripts (animated sea, scanner)
deployments           Testnet contract IDs, wasm hashes, last recorded demo run
```

## Roadmap

1. Ship Lifeboat's rules as a policy/signer module for OpenZeppelin Smart Accounts, so any smart wallet can add the tripwire.
1. Run the sponsor behind OpenZeppelin Relayer, and let owners repay fees in USDC through its FeeForwarder.
1. SEP-45 web auth, so a Lifeboat can sign in to anchors (deposits and withdrawals) directly.
2. A community-funded mainnet canary with a public bounty dashboard.
3. An SLH-DSA (hash-based) signer and canary to hedge lattice risk.
4. Propose the canary as an input to Stage 3's activation discussion: an objective, on-chain "Q-day happened" signal.

## License

MIT
