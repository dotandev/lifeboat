/**
 * What the wallet keeps in this browser (localStorage). Testnet only.
 *
 * - The everyday key: a passkey (only its id and public key: the private key never leaves the
 *   authenticator) or, on devices without passkeys, an Ed25519 key in the browser.
 * - Optionally a copy of the Lifeboat card (the post-quantum seed). Real money would keep the
 *   card on paper only; the wallet then asks for the 24 words when a setting needs them.
 * - Activity already fetched, so history survives RPC's 7-day event window.
 */
import type { Activity } from "../../../src/account.js";
import type { StoredPasskey } from "../../../src/passkey.js";

export type EverydayKey = ({ kind: "passkey" } & StoredPasskey) | { kind: "device"; seed: string };

export interface Vault {
  v: 1;
  account: string;
  factory: string;
  everyday: EverydayKey;
  /** Hex ML-DSA seed, only if the owner chose to keep a copy of the card here. */
  cardSeed?: string;
  /** The owner proved they wrote the 24 words down (or restored from them). */
  cardBackedUp: boolean;
  /** Ledger the account was opened (or restored) in: where history starts. */
  sinceLedger: number;
  activity: StoredActivity[];
  scannedTo: number;
  /** Bottles this wallet sent, so they can be shared again or swept back if never opened. */
  bottles?: SentBottle[];
}

export interface SentBottle {
  /** The bottle link's secret part (keys + note). */
  code: string;
  address: string;
  amount: string;
  note: string;
  sentAt: number;
  /** The sender took it back before anyone opened it. */
  sweptBack?: boolean;
}

type StoredActivity = Omit<Activity, "amount"> & { amount: string };

const KEY = "lifeboat-wallet-v1";

export function loadVault(): Vault | null {
  try {
    const raw = localStorage.getItem(KEY);
    const v = raw ? (JSON.parse(raw) as Vault) : null;
    return v?.v === 1 ? v : null;
  } catch {
    return null;
  }
}

export function saveVault(v: Vault) {
  localStorage.setItem(KEY, JSON.stringify(v));
}

export function forgetVault() {
  localStorage.removeItem(KEY);
}

export const toStored = (a: Activity[]): StoredActivity[] => a.map((x) => ({ ...x, amount: x.amount.toString() }));
export const fromStored = (a: StoredActivity[]): Activity[] => a.map((x) => ({ ...x, amount: BigInt(x.amount) }));
