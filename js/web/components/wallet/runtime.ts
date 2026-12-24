/**
 * The wallet's connection to Stellar: who pays fees, which key signs, and the account client.
 * Everything here runs in the browser; keys never leave it.
 */
import { Keypair } from "@stellar/stellar-sdk";

import deployments from "../../../../deployments/testnet.json";
import { LifeboatAccount, xlm } from "../../../src/account.js";
import { fromHex } from "../../../src/bytes.js";
import { ed25519Signer, quantumKey, type ClassicSigner, type QuantumKey } from "../../../src/keys.js";
import { deposit, nativeXlm } from "../../../src/lifeboat.js";
import { fund, server } from "../../../src/network.js";
import { browserPasskey } from "../../../src/passkey.js";
import { httpSponsor, localSponsor, type Relayer } from "../../../src/sponsor.js";
import type { EverydayKey, Vault } from "./vault";

export const FACTORY = deployments.factory!.id;
export const CANARIES = deployments.canaries;

const SPONSOR_KEY = "lifeboat-wallet-sponsor";
let relayer: Promise<Relayer> | null = null;

/**
 * The fee sponsor. With NEXT_PUBLIC_SPONSOR_URL it's a hosted one (`npm run sponsor`). Otherwise
 * the same sponsor code runs in this page with a throwaway testnet key, funded once by friendbot
 * and kept for next time. Either way it can only carry what the owner signed.
 */
export function sponsor(): Promise<Relayer> {
  relayer ??= (async () => {
    const url = process.env.NEXT_PUBLIC_SPONSOR_URL;
    if (url) return httpSponsor(url);
    let secret = localStorage.getItem(SPONSOR_KEY);
    const key = secret ? Keypair.fromSecret(secret) : Keypair.random();
    if (!secret) {
      secret = key.secret();
      localStorage.setItem(SPONSOR_KEY, secret);
    }
    const exists = await server.getAccount(key.publicKey()).then(() => true, () => false);
    if (!exists) await fund(key.publicKey());
    return localSponsor(key, { factory: FACTORY, lifeboatWasm: deployments.wasm.lifeboat });
  })().catch((e) => {
    relayer = null;
    throw e;
  });
  return relayer;
}

/** The everyday key as a signer. `onPrompt` fires just before Face ID / fingerprint is asked for. */
export function everydaySigner(k: EverydayKey, onPrompt?: () => void): ClassicSigner {
  if (k.kind === "passkey") return browserPasskey(k, onPrompt);
  return ed25519Signer(Keypair.fromRawEd25519Seed(fromHex(k.seed) as Buffer));
}

export const hasPasskeys = () => typeof window !== "undefined" && !!window.PublicKeyCredential;

export async function accountFor(v: Vault, onPrompt?: () => void): Promise<LifeboatAccount> {
  return new LifeboatAccount({ account: v.account, everyday: everydaySigner(v.everyday, onPrompt), relayer: await sponsor() });
}

/** The card kept on this device, if the owner chose to keep one. */
export const storedCard = (v: Vault): QuantumKey | null => (v.cardSeed ? quantumKey(fromHex(v.cardSeed)) : null);

/**
 * Test money: friendbot funds a throwaway account, which pays `amount` XLM into the Lifeboat.
 * Works before the account exists too: the XLM waits at its address.
 */
export async function addTestXlm(account: string, amount = "100") {
  const friend = Keypair.random();
  await fund(friend.publicKey());
  return deposit({ from: friend, account, token: nativeXlm(), amount: xlm(amount) });
}

export const latestLedger = async () => (await server.getLatestLedger()).sequence;

/** The link that opens a bottle. The code sits in the #fragment, which never reaches a server. */
export const bottleLink = (code: string) => `${location.origin}${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/bottle/#${code}`;

/** A payment request: opens Send in the payer's Lifeboat, filled in. */
export function requestLink(account: string, amount?: string, note?: string) {
  const q = new URLSearchParams({ pay: account });
  if (amount) q.set("amount", amount);
  if (note) q.set("note", note);
  return `${location.origin}${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/wallet/#${q}`;
}
