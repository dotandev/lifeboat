/**
 * Lifeboat owner keys: a classical Ed25519 key and a post-quantum ML-DSA-65 key (FIPS 204).
 * Both are derived from 32-byte seeds so they are easy to back up.
 */
import { Keypair } from "@stellar/stellar-sdk";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { randomBytes } from "node:crypto";

/** Must match `ML_DSA_CONTEXT` in contracts/lifeboat/src/lib.rs. */
export const ML_DSA_CONTEXT = new TextEncoder().encode("lifeboat-v1");

export interface LifeboatKeys {
  classic: Keypair;
  pq: { publicKey: Uint8Array; secretKey: Uint8Array; seed: Uint8Array };
}

export function generateKeys(): LifeboatKeys {
  return keysFromSeeds(randomBytes(32), randomBytes(32));
}

export function keysFromSeeds(classicSeed: Uint8Array, pqSeed: Uint8Array): LifeboatKeys {
  const { publicKey, secretKey } = ml_dsa65.keygen(pqSeed);
  return {
    classic: Keypair.fromRawEd25519Seed(Buffer.from(classicSeed)),
    pq: { publicKey, secretKey, seed: pqSeed },
  };
}

export function signClassic(keys: LifeboatKeys, payload: Uint8Array): Uint8Array {
  return keys.classic.sign(Buffer.from(payload));
}

export function signQuantum(keys: LifeboatKeys, payload: Uint8Array): Uint8Array {
  return ml_dsa65.sign(payload, keys.pq.secretKey, { context: ML_DSA_CONTEXT });
}
