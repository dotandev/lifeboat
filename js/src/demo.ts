/**
 * Q-Day drill, live on Stellar testnet. One command, about two minutes:
 *
 *   npm run demo
 *
 * 1. Alice gets a Lifeboat account (Ed25519 + ML-DSA-65 keys) that watches three canaries:
 *    the two official nothing-up-my-sleeve canaries and a DRILL canary whose key we hold.
 * 2. A normal day: Alice pays with her everyday Ed25519 key.
 * 3. An attacker who has Alice's Ed25519 key tries to take over the account: refused.
 * 4. Q-Day: the attacker "breaks Ed25519" and claims the drill canary's bounty.
 * 5. The attacker tries to drain the account with Ed25519: refused, on-chain.
 * 6. Alice keeps paying with her post-quantum key.
 *
 * Every step prints a testnet transaction link. A summary is written to deployments/last-demo.json.
 */
import { Keypair } from "@stellar/stellar-sdk";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { claimCanary, claimDigest, deployCanary } from "./canary.js";
import { ROOT, ensureWasm, loadDeployments } from "./deployments.js";
import { generateKeys } from "./keys.js";
import {
  Mode,
  deployLifeboat,
  deposit,
  explainError,
  lifeboatSigner,
  lifeboatStatus,
  manage,
  nativeXlm,
  transfer,
} from "./lifeboat.js";
import { SimulationError, TxFailedError, contractUrl, fund, type TxResult } from "./network.js";
import { bytes, u32 } from "./scval.js";

const XLM = 10_000_000n;
const log: { step: string; outcome: "accepted" | "rejected"; tx?: string; reason?: string }[] = [];

const c = {
  bold: (s: string) => `\x1b[1m${s}\x1b[0m`,
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
  red: (s: string) => `\x1b[31m${s}\x1b[0m`,
  dim: (s: string) => `\x1b[2m${s}\x1b[0m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[0m`,
};

function section(title: string) {
  console.log(`\n${c.bold(title)}`);
}

async function expectOk(step: string, run: () => Promise<TxResult>): Promise<TxResult> {
  const tx = await run();
  console.log(`  ${c.green("✔ accepted")}  ${step}\n    ${c.dim(tx.url)}`);
  log.push({ step, outcome: "accepted", tx: tx.hash });
  return tx;
}

async function expectRejected(step: string, run: () => Promise<TxResult>) {
  try {
    const tx = await run();
    throw new Error(`SECURITY FAILURE: "${step}" was accepted (${tx.url})`);
  } catch (e) {
    if (e instanceof TxFailedError) {
      const reason = explainError(e.detail);
      console.log(`  ${c.red("✘ rejected on-chain")}  ${step}\n    reason: ${reason}\n    ${c.dim(`https://stellar.expert/explorer/testnet/tx/${e.hash}`)}`);
      log.push({ step, outcome: "rejected", tx: e.hash, reason });
    } else if (e instanceof SimulationError) {
      const reason = explainError(e.detail);
      console.log(`  ${c.red("✘ rejected")}  ${step}\n    reason: ${reason}`);
      log.push({ step, outcome: "rejected", reason });
    } else {
      throw e;
    }
  }
}

async function main() {
  console.log(c.bold("\n🛟  Lifeboat: Q-Day drill on Stellar testnet\n"));
  const d = loadDeployments();
  if (!d) throw new Error("deployments/testnet.json missing. Run `npm run deploy` first.");

  section("0. Setup");
  const feePayer = Keypair.random(); // pays fees only, never holds Alice's money
  const attackerFeePayer = Keypair.random();
  const bob = Keypair.random();
  await Promise.all([feePayer, attackerFeePayer, bob].map((k) => fund(k.publicKey())));
  const lifeboatWasm = await ensureWasm(feePayer, "lifeboat", d.wasm.lifeboat);
  const canaryWasm = await ensureWasm(feePayer, "canary", d.wasm.canary);

  const alice = generateKeys();
  console.log(`  Alice's Ed25519 key   ${alice.classic.publicKey()}`);
  console.log(`  Alice's ML-DSA-65 key ${Buffer.from(alice.pq.publicKey).toString("hex").slice(0, 32)}… (1952 bytes)`);

  // The drill canary uses a key we know, so we can play the quantum attacker. The official
  // canaries use hash-to-curve keys nobody knows (check with `npm run verify-canary`).
  const drillKey = Keypair.random();
  const drill = await deployCanary({
    source: feePayer,
    wasmHash: canaryWasm,
    scheme: "Ed25519",
    publicKey: drillKey.rawPublicKey(),
    seed: "DRILL: private key known to the demo, not a real canary",
    suite: "none (drill key)",
    bountyTokens: [nativeXlm()],
  });
  await deposit({ from: feePayer, account: drill.id, token: nativeXlm(), amount: 50n * XLM });
  console.log(`  drill canary          ${contractUrl(drill.id)}  (50 XLM bounty)`);

  const watched = [...d.canaries.map((x) => x.id), drill.id];
  const account = await deployLifeboat({
    source: feePayer,
    wasmHash: lifeboatWasm,
    keys: alice,
    mode: Mode.Classic,
    canaries: watched,
  });
  console.log(`  Alice's Lifeboat      ${contractUrl(account.id)}`);
  console.log(`  watching              ${watched.length} canaries (official Ed25519, official P-256, drill)`);
  await deposit({ from: feePayer, account: account.id, token: nativeXlm(), amount: 100n * XLM });
  console.log(`  funded                100 XLM`);
  log.push({ step: "deploy Lifeboat (Classic mode)", outcome: "accepted", tx: account.tx.hash });

  const id = account.id;
  const classicOnly = lifeboatSigner(id, alice, { classic: true });
  const quantumOnly = lifeboatSigner(id, alice, { quantum: true });
  const both = lifeboatSigner(id, alice, { classic: true, quantum: true });
  const pay = (signer: typeof both, by: Keypair, amount: bigint, to = bob.publicKey(), dryRun = false) =>
    transfer({
      feePayer: by,
      account: id,
      signer,
      token: nativeXlm(),
      to,
      amount,
      submitOnSimulationFailure: dryRun ? { dryRunAuth: both } : undefined,
    });

  section("1. A normal day: Alice pays with her everyday Ed25519 key");
  await expectOk("Alice pays Bob 5 XLM, Ed25519 signature only", () => pay(classicOnly, feePayer, 5n * XLM));

  section("2. A stolen Ed25519 key can't take over the account");
  console.log(c.dim("  Changing keys, mode or canaries always needs the ML-DSA key."));
  const attackerPq = generateKeys().pq.publicKey;
  await expectRejected("attacker with Alice's Ed25519 key swaps in their own ML-DSA key", () =>
    manage({
      feePayer: attackerFeePayer,
      account: id,
      signer: classicOnly,
      fn: "rotate_pq_key",
      args: [bytes(attackerPq)],
      submitOnSimulationFailure: { dryRunAuth: both },
    }),
  );

  section("3. Q-Day: someone can forge Ed25519 signatures");
  const hunter = Keypair.random();
  await fund(hunter.publicKey());
  const forged = drillKey.sign(Buffer.from(claimDigest(drill.id, hunter.publicKey())));
  await expectOk("attacker forges the drill canary's signature and takes its 50 XLM bounty", () =>
    claimCanary({
      source: hunter,
      canaryId: drill.id,
      recipient: hunter.publicKey(),
      scheme: "Ed25519",
      signature: forged,
    }),
  );
  console.log(c.yellow("  🐤 the canary has fallen. Every Lifeboat watching it is now post-quantum only."));

  section("4. The attacker goes for Alice's money with a forged Ed25519 signature");
  await expectRejected("attacker tries to move 90 XLM out with an Ed25519 signature", () =>
    pay(classicOnly, attackerFeePayer, 90n * XLM, attackerFeePayer.publicKey(), true),
  );

  section("5. Alice carries on with her post-quantum key");
  await expectOk("Alice pays Bob 5 XLM, ML-DSA-65 signature", () => pay(quantumOnly, feePayer, 5n * XLM));
  await expectRejected("even with BOTH keys, nobody can switch the account back to Classic mode", () =>
    manage({
      feePayer: feePayer,
      account: id,
      signer: both,
      fn: "set_mode",
      args: [u32(Mode.Classic)],
    }),
  );

  section("Result");
  const s = await lifeboatStatus(feePayer.publicKey(), id);
  console.log(`  effective mode   ${Mode[s.effectiveMode]}`);
  console.log(`  lockdown         ${s.lockdown}`);
  console.log(`  balance          ${Number(s.balance) / 1e7} XLM (attacker got nothing)`);

  const out = {
    ranAt: new Date().toISOString(),
    network: "testnet",
    lifeboat: id,
    drillCanary: drill.id,
    officialCanaries: d.canaries.map((x) => x.id),
    finalState: { effectiveMode: Mode[s.effectiveMode], lockdown: s.lockdown, balanceXlm: Number(s.balance) / 1e7 },
    steps: log,
  };
  writeFileSync(resolve(ROOT, "deployments/last-demo.json"), JSON.stringify(out, null, 2) + "\n");
  console.log(c.dim("\n  wrote deployments/last-demo.json\n"));
}

main().catch((e) => {
  console.error(c.red(`\n${e instanceof Error ? e.message : e}`));
  process.exit(1);
});
