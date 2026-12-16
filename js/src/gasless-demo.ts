/**
 * Gasless drill on Stellar testnet: sign up and pay with no XLM, a sponsor pays the fees.
 *
 *   npm run gasless                       # runs its own sponsor in-process
 *   SPONSOR_URL=http://localhost:8787 npm run gasless   # uses `npm run sponsor`
 *
 * Deploys the account factory on first run and records it in deployments/testnet.json.
 */
import { Keypair } from "@stellar/stellar-sdk";
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

import { ROOT, ensureWasm, loadDeployments, saveDeployments } from "./deployments.js";
import type { StepResult } from "./drill.js";
import { deployFactory } from "./factory.js";
import { GaslessDrill } from "./gasless.js";
import { contractUrl, fund } from "./network.js";
import { contractWasm, httpSponsor, localSponsor, type Relayer } from "./sponsor.js";

const c = {
  bold: (s: string) => `\x1b[1m${s}\x1b[0m`,
  green: (s: string) => `\x1b[32m${s}\x1b[0m`,
  red: (s: string) => `\x1b[31m${s}\x1b[0m`,
  dim: (s: string) => `\x1b[2m${s}\x1b[0m`,
};

/** The factory from deployments/testnet.json, deploying it if it's missing or testnet was reset. */
export async function ensureFactory(payer: Keypair): Promise<string> {
  const d = loadDeployments();
  if (!d) throw new Error("deployments/testnet.json missing");
  if (d.factory) {
    if (await contractWasm(d.factory.id)) return d.factory.id;
  }
  const lifeboatWasm = await ensureWasm(payer, "lifeboat", d.wasm.lifeboat);
  const factoryWasm = await ensureWasm(payer, "factory", d.wasm.factory);
  const { id, tx } = await deployFactory({
    source: payer,
    factoryWasm,
    lifeboatWasm,
    canaries: d.canaries.map((x) => x.id),
  });
  saveDeployments({
    ...d,
    wasm: { ...d.wasm, factory: Buffer.from(factoryWasm).toString("hex") },
    factory: { id, deployTx: tx.hash },
  });
  console.log(c.dim(`  deployed the account factory ${contractUrl(id)}`));
  return id;
}

const steps: StepResult[] = [];
function show(r: StepResult) {
  steps.push(r);
  const mark = r.outcome === "accepted" ? c.green("✔ accepted") : c.red("✘ refused");
  console.log(`  ${mark}  ${r.step}`);
  if (r.reason) console.log(`    ${r.outcome === "accepted" ? "" : "reason: "}${r.reason}`);
  if (r.url) console.log(`    ${c.dim(r.url)}`);
  if (!r.expected) throw new Error(`EXPECTATION FAILED: ${r.step}`);
}

async function main() {
  console.log(c.bold("\n⛽  Lifeboat: gasless sign-up on Stellar testnet\n"));
  const d = loadDeployments()!;
  let relayer: Relayer;
  let factory: string;
  if (process.env.SPONSOR_URL) {
    const s = await httpSponsor(process.env.SPONSOR_URL);
    relayer = s;
    factory = s.factory;
    console.log(c.dim(`  sponsor ${process.env.SPONSOR_URL} (${s.address})`));
  } else {
    const key = Keypair.random();
    await fund(key.publicKey());
    factory = await ensureFactory(key);
    relayer = localSponsor(key, { factory, lifeboatWasm: d.wasm.lifeboat });
    console.log(c.dim(`  in-process sponsor ${key.publicKey()}`));
  }

  const drill = new GaslessDrill({ factory, relayer, onProgress: (m) => console.log(c.dim(`  … ${m}`)) });
  const sponsorBefore = await drill.balance(relayer.address);
  console.log(`  Ada has a passkey and a 24-word Lifeboat card. ${c.bold("She has no XLM and no Stellar account.")}\n`);

  console.log(c.bold("1. Her address, before her account exists"));
  show(await drill.predict());
  show(await drill.friendPaysFirst());
  console.log(c.bold("\n2. Sign-up, paid by the sponsor"));
  show(await drill.sponsorCreates());
  console.log(c.bold("\n3. Paying, with any Stellar dapp or wallet kit"));
  show(await drill.payThroughAnyDapp());
  show(await drill.payThroughSep43());
  console.log(c.bold("\n4. The sponsor can't be abused"));
  show(await drill.drainSponsor());
  show(await drill.freeRide());

  const ada = await drill.balance();
  const sponsorPaid = Number(sponsorBefore - (await drill.balance(relayer.address))) / 1e7;
  console.log(c.bold("\n5. The bill"));
  console.log(`  Ada's Lifeboat: ${Number(ada) / 1e7} XLM (25 received − 5 − 2 paid; ${c.green("0 spent on fees")})`);
  console.log(`  Sponsor paid ${sponsorPaid.toFixed(4)} XLM in fees for sign-up and two payments`);
  console.log(`  Account ${contractUrl(drill.account)}`);

  writeFileSync(
    resolve(ROOT, "deployments/last-gasless.json"),
    JSON.stringify({ factory, account: drill.account, sponsor: relayer.address, sponsorPaidXlm: sponsorPaid, steps, ran: new Date().toISOString() }, null, 2) + "\n",
  );
  console.log(c.dim("\n  wrote deployments/last-gasless.json\n"));
}

if (process.argv[1]?.endsWith("gasless-demo.ts")) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
