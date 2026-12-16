/**
 * Quantum Canary client: derive nothing-up-my-sleeve keys, deploy canaries, claim them, read them.
 */
import { Address, Keypair, Operation, StrKey, hash, scValToNative, xdr } from "@stellar/stellar-sdk";
import { ed25519_hasher } from "@noble/curves/ed25519.js";
import { p256_hasher } from "@noble/curves/nist.js";
import { concat, randomBytes, toHex, utf8 } from "./bytes.js";

import { invoke, read, server, type TxResult } from "./network.js";
import { addr, bytes, i128, str, variant, vec } from "./scval.js";

export type Scheme = "Ed25519" | "Secp256r1";

/** Domain separation tags for RFC 9380 hash-to-curve. Fixed forever for v1 canaries. */
export const SUITES: Record<Scheme, { dst: string; suite: string }> = {
  Ed25519: {
    dst: "LIFEBOAT-QUANTUM-CANARY-V1_XMD:SHA-512_ELL2_RO_",
    suite: "RFC9380 edwards25519_XMD:SHA-512_ELL2_RO_ DST=LIFEBOAT-QUANTUM-CANARY-V1_XMD:SHA-512_ELL2_RO_",
  },
  Secp256r1: {
    dst: "LIFEBOAT-QUANTUM-CANARY-V1_XMD:SHA-256_SSWU_RO_",
    suite: "RFC9380 P256_XMD:SHA-256_SSWU_RO_ DST=LIFEBOAT-QUANTUM-CANARY-V1_XMD:SHA-256_SSWU_RO_",
  },
};

/**
 * The canary's public key: the seed hashed onto the curve. Its discrete log (the private key) is
 * unknown to everyone, so only someone who can break the curve can sign for it.
 */
export function nothingUpMySleeveKey(scheme: Scheme, seed: string): Uint8Array {
  const msg = new TextEncoder().encode(seed);
  const DST = SUITES[scheme].dst;
  return scheme === "Ed25519"
    ? ed25519_hasher.hashToCurve(msg, { DST }).toBytes()
    : p256_hasher.hashToCurve(msg, { DST }).toBytes(false);
}

export interface DeployCanaryParams {
  source: Keypair;
  wasmHash: Uint8Array;
  scheme: Scheme;
  /** Raw public key. Use `nothingUpMySleeveKey` for a real canary. */
  publicKey: Uint8Array;
  seed: string;
  suite: string;
  bountyTokens: string[];
}

export async function deployCanary(p: DeployCanaryParams): Promise<{ id: string; tx: TxResult }> {
  const tx = await invoke({
    source: p.source,
    operation: Operation.createCustomContract({
      address: new Address(p.source.publicKey()),
      wasmHash: p.wasmHash,
      salt: randomBytes(32),
      constructorArgs: [
        variant(p.scheme, bytes(p.publicKey)),
        str(p.seed),
        str(p.suite),
        vec(p.bountyTokens.map(addr)),
      ],
    }),
  });
  return { id: Address.fromScVal(tx.returnValue!).toString(), tx };
}

/** The 32-byte digest a claimant signs: sha256(domain || canary || recipient). */
export function claimDigest(canaryId: string, recipient: string): Uint8Array {
  const domain = utf8("LIFEBOAT_QUANTUM_CANARY_CLAIM_V1");
  const c = new Address(canaryId).toScVal().toXDR();
  const r = new Address(recipient).toScVal().toXDR();
  return hash(concat(domain, c, r));
}

/**
 * Claim a canary with a forged signature. On a real (nothing-up-my-sleeve) canary this only works
 * if Ed25519 / P-256 is broken. On a drill canary the "attacker" simply holds the key.
 */
export async function claimCanary(p: {
  source: Keypair;
  canaryId: string;
  recipient: string;
  scheme: Scheme;
  signature: Uint8Array;
}): Promise<TxResult> {
  return invoke({
    source: p.source,
    operation: Operation.invokeContractFunction({
      contract: p.canaryId,
      function: "claim",
      args: [addr(p.recipient), variant(p.scheme, bytes(p.signature))],
    }),
  });
}

export interface CanaryStatus {
  id: string;
  scheme: Scheme;
  publicKeyHex: string;
  seed: string;
  suite: string;
  tripped: boolean;
  trip?: { recipient: string; ledger: number; timestamp: bigint };
  bounty: { token: string; amount: bigint }[];
}

const call = (contract: string, fn: string, args: xdr.ScVal[] = []) =>
  Operation.invokeContractFunction({ contract, function: fn, args });

export async function canaryStatus(viewer: string, canaryId: string): Promise<CanaryStatus> {
  const [info, tripped, trip, bounty] = await Promise.all([
    read(viewer, call(canaryId, "info")),
    read(viewer, call(canaryId, "tripped")),
    read(viewer, call(canaryId, "trip")),
    read(viewer, call(canaryId, "bounty")),
  ]);
  const i = scValToNative(info) as {
    key: [Scheme, Uint8Array];
    seed: string;
    suite: string;
  };
  const t = scValToNative(trip) as
    | { recipient: string; ledger: number; timestamp: bigint }
    | undefined;
  return {
    id: canaryId,
    scheme: i.key[0],
    publicKeyHex: toHex(i.key[1]),
    seed: i.seed,
    suite: i.suite,
    tripped: scValToNative(tripped) as boolean,
    trip: t ?? undefined,
    bounty: (scValToNative(bounty) as [string, bigint][]).map(([token, amount]) => ({
      token,
      amount,
    })),
  };
}

export const isContractId = (id: string) => StrKey.isValidContract(id);

/** Grow a canary's bounty. Anyone can: a bigger bounty pays a quantum attacker to go public. */
export function fundCanary(p: { source: Keypair; canaryId: string; token: string; amount: bigint }): Promise<TxResult> {
  return invoke({
    source: p.source,
    operation: Operation.invokeContractFunction({
      contract: p.canaryId,
      function: "deposit",
      args: [addr(p.source.publicKey()), addr(p.token), i128(p.amount)],
    }),
  });
}

export interface CanaryEvent {
  kind: "bounty_added" | "tripped";
  /** Funder (bounty_added) or claimant (tripped). */
  who: string;
  amount?: bigint;
  ledger: number;
  tx: string;
  at: string;
}

/** Recent bounty deposits and trips, newest first (as far back as the RPC keeps events). */
export async function canaryEvents(canaryId: string, lookbackLedgers = 100_000): Promise<CanaryEvent[]> {
  const latest = await server.getLatestLedger();
  const filters = [{ type: "contract" as const, contractIds: [canaryId] }];
  // RPC scans a bounded ledger window per request, so follow the cursor to the tip.
  let page = await server.getEvents({ startLedger: Math.max(1, latest.sequence - lookbackLedgers), filters, limit: 200 })
    .catch(() => server.getEvents({ startLedger: Math.max(1, latest.sequence - 17_280), filters, limit: 200 }));
  const events = [...page.events];
  for (let i = 0; i < 40 && page.cursor && page.events.length < 200; i++) {
    const last = page.events.at(-1)?.ledger ?? 0;
    if (last >= page.latestLedger) break;
    const next = await server.getEvents({ cursor: page.cursor, filters, limit: 200 });
    if (!next.events.length && next.cursor === page.cursor) break;
    events.push(...next.events);
    page = next;
  }
  const res = { events };
  const out: CanaryEvent[] = [];
  for (const e of res.events) {
    const topics = e.topic.map((t) => scValToNative(t) as unknown);
    const kind = topics[0];
    if (kind !== "bounty_added" && kind !== "tripped") continue;
    const value = scValToNative(e.value) as Record<string, unknown>;
    out.push({
      kind,
      who: String(topics[1]),
      amount: kind === "bounty_added" ? (value.amount as bigint) : undefined,
      ledger: e.ledger,
      tx: e.txHash,
      at: e.ledgerClosedAt,
    });
  }
  return out.reverse();
}
