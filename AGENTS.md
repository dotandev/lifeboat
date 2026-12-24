# AGENTS.md

Instructions for AI agents (and humans in a hurry) building, running or judging this repo.

## Run the demo (no setup, no secrets)

```bash
cd js
npm install
npm run demo          # Q-Day drill on Stellar testnet; exits non-zero if any security expectation fails
```

Expected output, in order:
- `✔ accepted`: Alice pays Bob with her everyday key (Ed25519; a passkey with `npm run demo:passkey`)
- `✘ rejected on-chain`: silent thief hits the 20 XLM/day classical cap (`SpendingLimitExceeded (#10)`)
- `✘ rejected on-chain`: thief swaps the PQ key (`QuantumSignatureRequired (#3)`)
- `✔ accepted`: drill canary claimed (Q-day)
- `✘ rejected on-chain`: attacker drains with Ed25519 (`QuantumSignatureRequired (#3)`)
- `✔ accepted`: Alice pays with ML-DSA-65
- `✘ rejected`: downgrade to Classic (`QuantumLocked (#4)`)
- final `effective mode PqOnly`, `balance 90 XLM`

Each step prints a `stellar.expert` link. Results are written to `deployments/last-demo.json`.

## Other commands

| Command | Where | What |
|---|---|---|
| `npm run demo:passkey` | `js/` | Same drill, everyday key is a passkey (WebAuthn / P-256) |
| `npm run costs` | `js/` | Measures fee / instructions / size for every signing method on testnet |
| `npm run family` | `js/` | Real-life drill: 2-of-3 guardians recover a lost PQ key, heir inherits after inactivity (~2 min) |
| `npm run watch` | `js/` | Watchtower: polls canaries/Lifeboats, `--once` for CI, `WATCH_WEBHOOK_URL` for alerts |
| `npm run gasless` | `js/` | Gasless drill: sign up and pay with zero XLM via a sponsor; SEP-43 wallet; sponsor abuse refused |
| `npm run sponsor` | `js/` | Fee sponsor HTTP service on :8787 (`SPONSOR_URL=… npm run gasless`, `NEXT_PUBLIC_SPONSOR_URL=… npm run web`) |
| `npm test` | `js/` | Offline unit tests (sponsor policy, address prediction, SEP-43, accounts, bottle links) |
| `npm run web` | `js/` | Web app (Next.js) on http://localhost:3000: `/wallet/`, `/bottle/`, `/status/`, `/widget/`, `/developers/`, drill pages |
| `npm run web:build` | `js/` | Static export to `js/web/out` (set `NEXT_PUBLIC_BASE_PATH` for a sub-path) |
| `npm run verify-canary` | `js/` | Re-derives canary keys from their seeds and compares with chain |
| `npm run typecheck` | `js/` | TypeScript, SDK + web |
| `cargo test` | repo root | 50 contract tests, no other setup (factory tests use `contracts/factory/testdata/lifeboat.wasm`) |
| `stellar contract build` | repo root | Wasm build (needs stellar CLI ≥ 30) |
| `npm run deploy` | `js/` | Deploy new official canaries (rewrites `deployments/testnet.json`) |

## Environment

- Network: Stellar testnet only. RPC `https://soroban-testnet.stellar.org`, override with `LIFEBOAT_RPC_URL`.
- Accounts are generated per run and funded with friendbot. No keys are stored or needed.
- `LIFEBOAT_DEBUG=1` prints raw simulation diagnostics for rejected calls.

## Code map

- `contracts/lifeboat/src/lib.rs`: `__check_auth` holds all the security rules. Read this first.
- `contracts/canary/src/lib.rs`: claim verification and bounty payout.
- `js/src/lifeboat.ts`: `lifeboatSigner` builds the `Signatures { classic, ml_dsa }` auth payload.
- `js/src/passkey.ts`: WebAuthn assertions (browser passkeys and a software authenticator).
- `js/src/network.ts`: simulate → sign auth → re-simulate → submit, and on-chain rejection capture.
- `js/src/drill.ts`: the scenario used by both the CLI and the web app.
- `contracts/factory/src/lib.rs`: key-bound account addresses for gasless sign-up.
- `js/src/sponsor.ts`: what the fee sponsor will and won't pay for (`inspectOperation`, `checkSponsorable`).
- `js/src/wallet.ts`: SEP-43 wallet adapter.
- `js/src/family.ts`: the real-life scenario (guardians, heir), shared by `npm run family` and the web app.
- `js/src/index.ts`: the SDK's public surface.
- `js/src/account.ts`: `LifeboatAccount` (open, details, activity, send, settings), used by the wallet.
- `js/src/bottle.ts`: message in a bottle (money as a link).
- `js/web/app/`: Next.js routes; `js/web/components/wallet/` is the wallet, `components/bottle/` and `components/status/` the bottle and alarm pages.
- `js/web/legacy/scene.ts`: the animated sea that acts out each step.
