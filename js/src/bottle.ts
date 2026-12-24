/**
 * Message in a bottle: send XLM as a link, to someone with no wallet, no account and no XLM.
 *
 * A bottle is a Lifeboat that doesn't exist yet. Its keys are made fresh by the sender, so its
 * address is known in advance (the factory binds addresses to keys), and the sender pays straight
 * into that address: the money waits there. The keys travel in the link's #fragment, which
 * browsers never send to a server. Whoever opens the link has the sponsor create the bottle
 * (nobody signs for that) and then sweeps it, signed with the bottle key, into their own account.
 * An unopened bottle can be swept back by the sender, who keeps the link.
 *
 * Like cash in an envelope: anyone holding the link can claim it. The bottle's post-quantum key
 * rides along, so even a bottle left at sea past Q-day can still be opened by its holder.
 */
import { Keypair, Operation, scValToNative } from "@stellar/stellar-sdk";

import { isDeployed } from "./account.js";
import { concat, randomBytes, utf8 } from "./bytes.js";
import { createAccountOp, predictAccount } from "./factory.js";
import { ed25519Signer, quantumKey, type LifeboatKeys } from "./keys.js";
import { Mode, lifeboatSigner, nativeXlm } from "./lifeboat.js";
import { VIEWER, read, type TxResult } from "./network.js";
import { base64url } from "./passkey.js";
import { addr, i128 } from "./scval.js";
import { sponsoredInvoke, type Relayer } from "./sponsor.js";

/** Everything in a bottle link. The two seeds are the bottle's keys. */
export interface Bottle {
  classicSeed: Uint8Array;
  pqSeed: Uint8Array;
  /** A note from the sender, shown when the bottle is opened. Never leaves the link. */
  note: string;
}

const VERSION = 1;
export const MAX_NOTE = 140;

export function newBottle(note = ""): Bottle {
  return { classicSeed: randomBytes(32), pqSeed: randomBytes(32), note: note.slice(0, MAX_NOTE) };
}

export function bottleKeys(b: Bottle): LifeboatKeys {
  return { everyday: ed25519Signer(Keypair.fromRawEd25519Seed(b.classicSeed as Buffer)), pq: quantumKey(b.pqSeed) };
}

/** The bottle's address: where the sender pays, before the bottle exists. */
export function bottleAddress(factory: string, b: Bottle): string {
  return predictAccount(factory, bottleKeys(b), Mode.Classic);
}

const fromBase64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** The secret part of a link: version byte, both seeds, then the note (UTF-8), base64url. */
export function encodeBottle(b: Bottle): string {
  return base64url(concat(new Uint8Array([VERSION]), b.classicSeed, b.pqSeed, utf8(b.note.slice(0, MAX_NOTE))));
}

export function decodeBottle(code: string): Bottle {
  let raw: Uint8Array;
  try {
    raw = fromBase64url(code.trim());
  } catch {
    throw new Error("This bottle link is damaged.");
  }
  if (raw.length < 65 || raw[0] !== VERSION) throw new Error("This bottle link is damaged.");
  return { classicSeed: raw.slice(1, 33), pqSeed: raw.slice(33, 65), note: new TextDecoder().decode(raw.slice(65)) };
}

export interface BottleState {
  address: string;
  amount: bigint;
  /** The bottle account exists (someone opened it, or started to). */
  opened: boolean;
}

export async function bottleState(factory: string, b: Bottle, token = nativeXlm()): Promise<BottleState> {
  const address = bottleAddress(factory, b);
  const [amount, opened] = await Promise.all([
    read(VIEWER, Operation.invokeContractFunction({ contract: token, function: "balance", args: [addr(address)] })).then(
      (v) => scValToNative(v) as bigint,
    ),
    isDeployed(address),
  ]);
  return { address, amount, opened };
}

/**
 * Open a bottle and pour everything in it into `to` (any G- or C-address). The sponsor pays both
 * fees. Safe to retry: an already created bottle is just swept.
 */
export async function claimBottle(p: {
  factory: string;
  bottle: Bottle;
  to: string;
  relayer: Relayer;
  token?: string;
}): Promise<{ amount: bigint; created: TxResult | null; swept: TxResult }> {
  const token = p.token ?? nativeXlm();
  const keys = bottleKeys(p.bottle);
  const state = await bottleState(p.factory, p.bottle, token);
  if (state.amount <= 0n) throw new Error(state.opened ? "This bottle has already been emptied." : "This bottle is empty.");
  const created = state.opened
    ? null
    : await sponsoredInvoke({ relayer: p.relayer, operation: createAccountOp(p.factory, keys, Mode.Classic) });
  const swept = await sponsoredInvoke({
    relayer: p.relayer,
    operation: Operation.invokeContractFunction({
      contract: token,
      function: "transfer",
      args: [addr(state.address), addr(p.to), i128(state.amount)],
    }),
    signAuth: lifeboatSigner(state.address, keys, { classic: true }),
  });
  return { amount: state.amount, created, swept };
}
