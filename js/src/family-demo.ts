/**
 * Real-life drill on Stellar testnet: a lost Lifeboat card recovered by family, and inheritance.
 *
 *   npm run family
 */
import { Keypair } from "@stellar/stellar-sdk";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { ROOT, ensureWasm, loadDeployments } from "./deployments.js";
import type { StepResult } from "./drill.js";
import { FamilyDrill } from "./family.js";
import { contractUrl, fund } from "./network.js";

const c = {
  bold: (s: string) => `\x1b[1m${s}\x1b[0m`,
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
  red: (s: string) => `\x1b[31m${s}\x1b[0m`,
  dim: (s: string) => `\x1b[2m${s}\x1b[0m`,
};
const steps: StepResult[] = [];
function show(r: StepResult) {
  steps.push(r);
  const mark = r.outcome === "accepted" ? c.green("✔ accepted") : c.red(r.tx ? "✘ rejected on-chain" : "✘ rejected");
  console.log(`  ${mark}  ${r.step}`);
  if (r.reason) console.log(`    reason: ${r.reason}`);
  if (r.url) console.log(`    ${c.dim(r.url)}`);
  if (!r.expected) throw new Error(`EXPECTATION FAILED: ${r.step}`);
}
async function waitFor(d: FamilyDrill, kind: "recovery" | "inheritance") {
  // Ledger time trails wall time by a few seconds; wait a little longer than asked.
  const s = (await d.secondsUntilReady(kind)) + 8;
  console.log(c.dim(`  … waiting ${s} s (${kind === "recovery" ? "real life: a few days" : "real life: a year"})`));
  await new Promise((r) => setTimeout(r, s * 1000));
}

async function main() {
  console.log(c.bold("\n👪  Lifeboat: real-life drill on Stellar testnet\n"));
  const d = loadDeployments();
  if (!d) throw new Error("deployments/testnet.json missing");
  const uploader = Keypair.random();
  await fund(uploader.publicKey());
  const drill = new FamilyDrill({
    lifeboatWasm: await ensureWasm(uploader, "lifeboat", d.wasm.lifeboat),
    canaries: d.canaries.map((x) => x.id),
    onProgress: (m) => console.log(c.dim(`  … ${m}`)),
  });

  console.log(c.bold("A. \"I lost my Lifeboat card\""));
  show(await drill.setup());
  console.log(`  Alice's Lifeboat  ${contractUrl(drill.accountId)}`);
  show(await drill.mumAloneTries());
  show(await drill.mumAndBrotherApprove());
  show(await drill.finishTooEarly());
  await waitFor(drill, "recovery");
  for (const r of await drill.finishAndPay()) show(r);

  console.log(c.bold("\nB. \"If something happens to me\""));
  show(await drill.nameHeir());
  show(await drill.daughterTooEarly());
  await waitFor(drill, "inheritance");
  for (const r of await drill.daughterInherits()) show(r);

  writeFileSync(
    resolve(ROOT, "deployments/last-family.json"),
    JSON.stringify({ ranAt: new Date().toISOString(), network: "testnet", lifeboat: drill.accountId, steps }, null, 2) + "\n",
  );
  console.log(c.dim("\n  wrote deployments/last-family.json\n"));
}

main().catch((e) => {
  console.error(c.red(`\n${e instanceof Error ? e.message : e}`));
  process.exit(1);
});
