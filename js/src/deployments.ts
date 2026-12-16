/**
 * Where things live on testnet. `deployments/testnet.json` is committed so judges can check the
 * canaries and transactions; `ensureWasm` re-uploads the contracts if testnet has been reset.
 */
import { Keypair, Operation, scValToNative, xdr } from "@stellar/stellar-sdk";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { invoke, server } from "./network.js";

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(here, "../..");
export const DEPLOYMENTS_FILE = resolve(ROOT, "deployments/testnet.json");
export const WASM = {
  lifeboat: resolve(ROOT, "target/wasm32v1-none/release/lifeboat.wasm"),
  canary: resolve(ROOT, "target/wasm32v1-none/release/canary.wasm"),
  factory: resolve(ROOT, "target/wasm32v1-none/release/lifeboat_factory.wasm"),
};

export interface Deployments {
  network: "testnet";
  wasm: { lifeboat: string; canary: string; factory?: string };
  /** The account factory used for gasless sign-up. */
  factory?: { id: string; deployTx: string };
  canaries: { scheme: "Ed25519" | "Secp256r1"; id: string; seed: string; deployTx: string }[];
  updated: string;
}

export function loadDeployments(): Deployments | null {
  return existsSync(DEPLOYMENTS_FILE)
    ? (JSON.parse(readFileSync(DEPLOYMENTS_FILE, "utf8")) as Deployments)
    : null;
}

export function saveDeployments(d: Deployments) {
  writeFileSync(DEPLOYMENTS_FILE, JSON.stringify({ ...d, updated: new Date().toISOString() }, null, 2) + "\n");
}

async function wasmOnChain(hashHex: string): Promise<boolean> {
  try {
    const key = xdr.LedgerKey.contractCode(
      new xdr.LedgerKeyContractCode({ hash: Buffer.from(hashHex, "hex") }),
    );
    const res = await server.getLedgerEntries(key);
    return res.entries.length > 0;
  } catch {
    return false;
  }
}

/** Return the wasm hash for a contract, uploading the local build if testnet doesn't have it. */
export async function ensureWasm(
  source: Keypair,
  which: keyof typeof WASM,
  knownHash?: string,
): Promise<Uint8Array> {
  if (knownHash && (await wasmOnChain(knownHash))) return Buffer.from(knownHash, "hex");
  if (!existsSync(WASM[which])) {
    throw new Error(`${WASM[which]} not found. Run \`stellar contract build\` in the repo root first.`);
  }
  const tx = await invoke({
    source,
    operation: Operation.uploadContractWasm({ wasm: readFileSync(WASM[which]) }),
  });
  return Buffer.from(scValToNative(tx.returnValue!) as Uint8Array);
}
