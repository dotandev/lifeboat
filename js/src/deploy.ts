/**
 * Deploy the official v1 Quantum Canaries to testnet and seed their bounty.
 *
 *   npm run deploy            # uses a fresh friendbot-funded deployer
 *
 * Writes deployments/testnet.json. Judges do not need to run this: `npm run demo` reuses the
 * committed canaries and deploys its own Lifeboat accounts.
 */
import { Keypair } from "@stellar/stellar-sdk";

import { SUITES, deployCanary, nothingUpMySleeveKey, type Scheme } from "./canary.js";
import { ensureWasm, loadDeployments, saveDeployments, type Deployments } from "./deployments.js";
import { deposit, nativeXlm } from "./lifeboat.js";
import { contractUrl, fund } from "./network.js";

export const OFFICIAL_SEEDS: Record<Scheme, string> = {
  Ed25519: "Lifeboat Quantum Canary v1 / Ed25519 / Stellar Hacks: Full Orbit / 2026-12",
  Secp256r1: "Lifeboat Quantum Canary v1 / P-256 / Stellar Hacks: Full Orbit / 2026-12",
};

const BOUNTY_STROOPS = 4_000n * 10_000_000n; // 4,000 testnet XLM per canary (friendbot gives 10,000)

async function main() {
  const deployer = process.env.LIFEBOAT_DEPLOYER_SECRET
    ? Keypair.fromSecret(process.env.LIFEBOAT_DEPLOYER_SECRET)
    : Keypair.random();
  await fund(deployer.publicKey());
  console.log(`deployer ${deployer.publicKey()}`);

  const prev = loadDeployments();
  const lifeboatWasm = await ensureWasm(deployer, "lifeboat", prev?.wasm.lifeboat);
  const canaryWasm = await ensureWasm(deployer, "canary", prev?.wasm.canary);

  const canaries: Deployments["canaries"] = [];
  for (const scheme of ["Ed25519", "Secp256r1"] as Scheme[]) {
    const seed = OFFICIAL_SEEDS[scheme];
    const { id, tx } = await deployCanary({
      source: deployer,
      wasmHash: canaryWasm,
      scheme,
      publicKey: nothingUpMySleeveKey(scheme, seed),
      seed,
      suite: SUITES[scheme].suite,
      bountyTokens: [nativeXlm()],
    });
    await deposit({ from: deployer, account: id, token: nativeXlm(), amount: BOUNTY_STROOPS });
    console.log(`${scheme} canary ${contractUrl(id)}`);
    canaries.push({ scheme, id, seed, deployTx: tx.hash });
  }

  saveDeployments({
    network: "testnet",
    wasm: {
      lifeboat: Buffer.from(lifeboatWasm).toString("hex"),
      canary: Buffer.from(canaryWasm).toString("hex"),
    },
    canaries,
    updated: "",
  });
  console.log("wrote deployments/testnet.json");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
