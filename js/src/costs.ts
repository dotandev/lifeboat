/**
 * What does post-quantum safety cost? Deploys two Lifeboats on testnet (Ed25519 and passkey
 * everyday keys) and simulates the same 1 XLM payment signed every possible way.
 *
 *   npm run costs
 */
import { Keypair, Operation } from "@stellar/stellar-sdk";

import { ensureWasm, loadDeployments } from "./deployments.js";
import { generateKeys } from "./keys.js";
import { Mode, deployLifeboat, deposit, lifeboatSigner, nativeXlm } from "./lifeboat.js";
import { fund, measure } from "./network.js";
import { softwarePasskey } from "./passkey.js";
import { addr, i128 } from "./scval.js";

async function main() {
  const d = loadDeployments();
  if (!d) throw new Error("deployments/testnet.json missing");
  const payer = Keypair.random();
  const bob = Keypair.random();
  await Promise.all([fund(payer.publicKey()), fund(bob.publicKey())]);
  const wasm = await ensureWasm(payer, "lifeboat", d.wasm.lifeboat);
  const canaries = d.canaries.map((c) => c.id);

  const rows: [string, string, Awaited<ReturnType<typeof measure>>][] = [];
  for (const [label, keys] of [
    ["Ed25519", generateKeys()],
    ["Passkey", generateKeys(softwarePasskey())],
  ] as const) {
    for (const mode of [Mode.Classic, Mode.Hybrid]) {
      const { id } = await deployLifeboat({ source: payer, wasmHash: wasm, keys, mode, canaries });
      await deposit({ from: payer, account: id, token: nativeXlm(), amount: 10_000_000n * 2n });
      const op = Operation.invokeContractFunction({
        contract: nativeXlm(),
        function: "transfer",
        args: [addr(id), addr(bob.publicKey()), i128(10_000_000n)],
      });
      const ways =
        mode === Mode.Classic
          ? ([[label, { classic: true }], ["ML-DSA-65", { quantum: true }]] as const)
          : ([[`${label} + ML-DSA-65 (Hybrid)`, { classic: true, quantum: true }]] as const);
      for (const [name, use] of ways) {
        if (label === "Passkey" && name === "ML-DSA-65") continue; // same as the Ed25519 account
        rows.push([name, Mode[mode], await measure({ source: payer, operation: op, signAuth: lifeboatSigner(id, keys, use) })]);
      }
    }
  }

  console.log("\n| Signed with | Resource fee | Instructions | Tx size |\n|---|---|---|---|");
  for (const [name, , c] of rows) {
    console.log(`| ${name} | ${c.feeXlm.toFixed(4)} XLM | ${(c.instructions / 1e6).toFixed(1)} M | ${(c.bytes / 1024).toFixed(1)} KB |`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
