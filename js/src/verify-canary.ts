/**
 * Prove the official canaries are honest: re-derive each canary key from its public seed with
 * RFC 9380 hash-to-curve and compare it with the key stored on-chain. If they match, nobody
 * (including us) knows the private key, so only a real break of the curve can trip it.
 *
 *   npm run verify-canary
 */
import { Keypair } from "@stellar/stellar-sdk";

import { canaryStatus, nothingUpMySleeveKey } from "./canary.js";
import { loadDeployments } from "./deployments.js";
import { contractUrl, fund } from "./network.js";

async function main() {
  const d = loadDeployments();
  if (!d) throw new Error("deployments/testnet.json not found");
  const viewer = Keypair.random();
  await fund(viewer.publicKey());

  let ok = true;
  for (const c of d.canaries) {
    const s = await canaryStatus(viewer.publicKey(), c.id);
    const expected = Buffer.from(nothingUpMySleeveKey(s.scheme, s.seed)).toString("hex");
    const match = expected === s.publicKeyHex;
    ok &&= match;
    console.log(`\n${s.scheme} canary  ${contractUrl(c.id)}`);
    console.log(`  seed      "${s.seed}"`);
    console.log(`  suite     ${s.suite}`);
    console.log(`  on-chain  ${s.publicKeyHex}`);
    console.log(`  derived   ${expected}`);
    console.log(`  ${match ? "✅ key is nothing-up-my-sleeve" : "❌ KEY MISMATCH"}`);
    console.log(`  tripped   ${s.tripped ? `YES at ledger ${s.trip?.ledger}` : "no"}`);
    for (const b of s.bounty) console.log(`  bounty    ${Number(b.amount) / 1e7} XLM`);
  }
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
