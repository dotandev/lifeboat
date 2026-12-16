/**
 * Q-Day drill, live on Stellar testnet. One command, about two minutes:
 *
 *   npm run demo             # Alice's everyday key is an Ed25519 key
 *   npm run demo:passkey     # Alice's everyday key is a passkey (WebAuthn / P-256)
 *
 * Every step prints a testnet transaction link. A summary is written to deployments/last-demo.json.
 * The scenario itself lives in drill.ts and is shared with the web app.
 */
import { Keypair } from "@stellar/stellar-sdk";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { toHex } from "./bytes.js";
import { ROOT, ensureWasm, loadDeployments } from "./deployments.js";
import { QDayDrill, type StepResult } from "./drill.js";
import { softwarePasskey } from "./passkey.js";
import { Mode } from "./lifeboat.js";
import { contractUrl, fund } from "./network.js";

const c = {
  bold: (s: string) => `\x1b[1m${s}\x1b[0m`,
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
  red: (s: string) => `\x1b[31m${s}\x1b[0m`,
  dim: (s: string) => `\x1b[2m${s}\x1b[0m`,
  yellow: (s: string) => `\x1b[33m${s}\x1b[0m`,
};

const steps: StepResult[] = [];

function show(r: StepResult) {
  steps.push(r);
  const mark =
    r.outcome === "accepted" ? c.green("✔ accepted") : c.red(r.tx ? "✘ rejected on-chain" : "✘ rejected");
  console.log(`  ${mark}  ${r.step}`);
  if (r.reason) console.log(`    reason: ${r.reason}`);
  if (r.url) console.log(`    ${c.dim(r.url)}`);
  if (!r.expected) throw new Error(`SECURITY EXPECTATION FAILED: ${r.step}`);
}

const PASSKEY = process.argv.includes("--passkey");

async function main() {
  console.log(c.bold(`\n🛟  Lifeboat: Q-Day drill on Stellar testnet${PASSKEY ? " (passkey edition)" : ""}\n`));
  const d = loadDeployments();
  if (!d) throw new Error("deployments/testnet.json missing. Run `npm run deploy` first.");

  // Re-uploads the contracts only if testnet was reset since deployments were recorded.
  const uploader = Keypair.random();
  await fund(uploader.publicKey());
  const drill = new QDayDrill({
    lifeboatWasm: await ensureWasm(uploader, "lifeboat", d.wasm.lifeboat),
    canaryWasm: await ensureWasm(uploader, "canary", d.wasm.canary),
    officialCanaries: d.canaries.map((x) => x.id),
    onProgress: (m) => console.log(c.dim(`  … ${m}`)),
    // Same WebAuthn bytes a phone produces; the web app uses a real platform passkey.
    everyday: PASSKEY ? softwarePasskey() : undefined,
  });
  const key = PASSKEY ? "passkey" : "Ed25519 key";
  const curve = PASSKEY ? "P-256 (passkey)" : "Ed25519";

  console.log(c.bold("0. Setup"));
  console.log(`  Alice's everyday key   ${drill.alice.everyday.kind}: ${drill.alice.everyday.label}`);
  console.log(`  Alice's ML-DSA-65 key  ${toHex(drill.alice.pq.publicKey).slice(0, 32)}… (1952 bytes)`);
  show(await drill.setup());
  console.log(`  Alice's Lifeboat       ${contractUrl(drill.accountId)}`);
  console.log(`  drill canary           ${contractUrl(drill.drillCanaryId)}`);
  console.log(c.dim("                         (the demo knows this key; nobody knows the official canaries' keys)"));

  console.log(c.bold(`\n1. A normal day: Alice uses her everyday ${key}`));
  show(await drill.payWithClassicKey());

  console.log(c.bold(`\n2. A silent thief who never touches a canary hits the daily cap`));
  console.log(c.dim("  The classical key alone may move 20 XLM a day. More needs ML-DSA."));
  show(await drill.silentThiefHitsCap());

  console.log(c.bold(`\n3. A forged ${key} can't take over the account`));
  console.log(c.dim("  Changing keys, mode or canaries always needs the ML-DSA key."));
  show(await drill.attackerSwapsQuantumKey());

  console.log(c.bold(`\n4. Q-Day: someone can forge ${curve} signatures`));
  show(await drill.qDay());
  console.log(c.yellow("  🐤 The canary has fallen. Every Lifeboat watching it is now post-quantum only."));

  console.log(c.bold("\n5. The attacker goes for Alice's money"));
  show(await drill.attackerDrains());

  console.log(c.bold("\n6. Alice carries on with her post-quantum key"));
  show(await drill.payWithQuantumKey());
  show(await drill.tryDowngrade());

  const s = await drill.status();
  console.log(c.bold("\nResult"));
  console.log(`  effective mode   ${Mode[s.effectiveMode]}`);
  console.log(`  lockdown         ${s.lockdown}`);
  console.log(`  balance          ${Number(s.balance) / 1e7} XLM (100 funded, 10 paid to Bob, attacker got nothing)`);

  writeFileSync(
    resolve(ROOT, PASSKEY ? "deployments/last-demo-passkey.json" : "deployments/last-demo.json"),
    JSON.stringify(
      {
        ranAt: new Date().toISOString(),
        network: "testnet",
        everydayKey: PASSKEY ? "Passkey (WebAuthn, secp256r1)" : "Ed25519",
        lifeboat: drill.accountId,
        drillCanary: drill.drillCanaryId,
        officialCanaries: d.canaries.map((x) => x.id),
        finalState: {
          effectiveMode: Mode[s.effectiveMode],
          lockdown: s.lockdown,
          balanceXlm: Number(s.balance) / 1e7,
        },
        steps,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(c.dim(`\n  wrote deployments/${PASSKEY ? "last-demo-passkey" : "last-demo"}.json\n`));
}

main().catch((e) => {
  console.error(c.red(`\n${e instanceof Error ? e.message : e}`));
  process.exit(1);
});
