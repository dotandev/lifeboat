/**
 * Lifeboat owner keys: an everyday classical key (Ed25519, or a WebAuthn passkey) and a
 * post-quantum ML-DSA-65 key (FIPS 204). The ML-DSA key comes from a 32-byte seed, so it can be
 * written down as a 24-word recovery phrase and kept offline until Q-day.
 */
import { Keypair, xdr } from "@stellar/stellar-sdk";
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { randomBytes } from "./bytes.js";
import { bytes, sym, variant, vec } from "./scval.js";

/** Must match `ML_DSA_CONTEXT` in contracts/lifeboat/src/lib.rs. */
export const ML_DSA_CONTEXT = new TextEncoder().encode("lifeboat-v1");

/**
 * The everyday key. `keyScVal` is the contract's `ClassicKey`, and `sign` returns its
 * `ClassicSignature` for a 32-byte signature payload.
 */
export interface ClassicSigner {
  kind: "Ed25519" | "Passkey";
  /** Raw public key: 32 bytes (Ed25519) or 65 bytes uncompressed secp256r1 (passkey). */
  publicKey: Uint8Array;
  /** Human-readable label, e.g. a G-address or "passkey (Touch ID)". */
  label: string;
  keyScVal(): xdr.ScVal;
  sign(payload: Uint8Array): Promise<xdr.ScVal>;
}

export function ed25519Signer(keypair: Keypair): ClassicSigner & { keypair: Keypair } {
  return {
    kind: "Ed25519",
    keypair,
    publicKey: keypair.rawPublicKey(),
    label: keypair.publicKey(),
    keyScVal: () => variant("Ed25519", bytes(keypair.rawPublicKey())),
    sign: async (payload) => variant("Ed25519", bytes(keypair.sign(payload))),
  };
}

/** `ClassicSignature::None`: a unit enum variant. */
export const NO_CLASSIC_SIGNATURE = vec([sym("None")]);

export interface QuantumKey {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
  seed: Uint8Array;
}

export interface LifeboatKeys {
  everyday: ClassicSigner;
  pq: QuantumKey;
}

export function quantumKey(seed: Uint8Array = randomBytes(32)): QuantumKey {
  const { publicKey, secretKey } = ml_dsa65.keygen(seed);
  return { publicKey, secretKey, seed };
}

export function generateKeys(everyday?: ClassicSigner): LifeboatKeys {
  return {
    everyday: everyday ?? ed25519Signer(Keypair.random()),
    pq: quantumKey(),
  };
}

export function keysFromSeeds(classicSeed: Uint8Array, pqSeed: Uint8Array): LifeboatKeys {
  return { everyday: ed25519Signer(Keypair.fromRawEd25519Seed(classicSeed)), pq: quantumKey(pqSeed) };
}

export function signQuantum(key: QuantumKey, payload: Uint8Array): Uint8Array {
  return ml_dsa65.sign(payload, key.secretKey, { context: ML_DSA_CONTEXT });
}

// ------------------------------------------------------------------ paper backup

/**
 * The ML-DSA seed as a 24-word BIP-39 phrase: the "Lifeboat card" an owner prints and keeps
 * offline. The post-quantum key is never needed before Q-day, so it can live in a drawer.
 */
export async function recoveryPhrase(key: QuantumKey): Promise<string[]> {
  const { entropyToMnemonic } = await import("@scure/bip39");
  const { wordlist } = await import("@scure/bip39/wordlists/english.js");
  return entropyToMnemonic(key.seed, wordlist).split(" ");
}

/** Rebuild the ML-DSA-65 key from the 24 words on a Lifeboat card. */
export async function quantumKeyFromPhrase(words: string[] | string): Promise<QuantumKey> {
  const { mnemonicToEntropy } = await import("@scure/bip39");
  const { wordlist } = await import("@scure/bip39/wordlists/english.js");
  const phrase = Array.isArray(words) ? words.join(" ") : words.trim().toLowerCase().split(/\s+/).join(" ");
  return quantumKey(mnemonicToEntropy(phrase, wordlist));
}
