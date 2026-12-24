/**
 * A Lifeboat account for everyday use: everything a wallet needs, in one place.
 *
 *   const acct = new LifeboatAccount({ account, everyday, relayer });
 *   const details = await acct.details();          // balance, mode, cap, family, heir, alarms
 *   await acct.send(shop, xlm("5"));               // everyday key (passkey), sponsor pays the fee
 *   await acct.send(landlord, xlm("900"), { card }); // over the daily cap: add the 24-word card
 *   await acct.setDailyCap(xlm("50"), card);       // account settings always need the card
 *   const history = await acct.activity();         // incoming and outgoing XLM, newest first
 *
 * The everyday key signs payments. The post-quantum key (the Lifeboat card) is only needed for
 * account settings and for payments above the daily cap, so a wallet can keep it off the device.
 */
import { Operation, scValToNative, xdr } from "@stellar/stellar-sdk";

import { canaryStatus, type CanaryStatus } from "./canary.js";
import { createAccountOp, predictAccount } from "./factory.js";
import { quantumKey, type ClassicSigner, type LifeboatKeys, type QuantumKey } from "./keys.js";
import { Mode, lifeboatSigner, lifeboatStatus, nativeXlm, type LifeboatStatus } from "./lifeboat.js";
import { SimulationError, TxFailedError, VIEWER, read, scanEvents, type TxResult } from "./network.js";
import { addr, i128, option, u32, u64, vec } from "./scval.js";
import { sponsoredInvoke, type Relayer } from "./sponsor.js";

export const STROOPS_PER_XLM = 10_000_000n;

/** "12.5" → 125000000n stroops. Throws on anything that isn't a positive amount with ≤ 7 decimals. */
export function xlm(amount: string | number): bigint {
  const s = String(amount).trim().replace(/,/g, "");
  const m = s.match(/^(\d*)(?:\.(\d{0,7}))?$/);
  if (!m || (!m[1] && !m[2])) throw new Error(`"${amount}" is not an amount`);
  const whole = BigInt(m[1] || "0");
  const frac = BigInt((m[2] ?? "").padEnd(7, "0") || "0");
  return whole * STROOPS_PER_XLM + frac;
}

/** 125000000n → "12.5". Trims trailing zeros; keeps up to 7 decimals. */
export function formatXlm(stroops: bigint): string {
  const neg = stroops < 0n;
  const v = neg ? -stroops : stroops;
  const whole = (v / STROOPS_PER_XLM).toLocaleString("en-US");
  const frac = (v % STROOPS_PER_XLM).toString().padStart(7, "0").replace(/0+$/, "");
  return `${neg ? "-" : ""}${whole}${frac ? `.${frac}` : ""}`;
}

export interface Guardians {
  guardians: string[];
  threshold: number;
  delaySeconds: number;
}

export interface Heir {
  heir: string;
  inactiveSeconds: number;
}

export interface PendingRecovery {
  approvers: string[];
  /** Unix seconds when the new card takes effect unless the owner cancels. */
  readyAt: number;
}

export interface AccountDetails extends LifeboatStatus {
  everydayKind: "Ed25519" | "Passkey";
  guardians: Guardians | null;
  heir: Heir | null;
  recovery: PendingRecovery | null;
  /** Unix seconds of the owner's last signature (the inheritance clock). */
  lastActive: number;
  /** The canaries this account watches, read live. */
  alarms: CanaryStatus[];
  /** What the everyday key alone may still move today, or null without a cap. */
  capLeft: bigint | null;
}

const view = (contract: string, fn: string, args: xdr.ScVal[] = []) =>
  Operation.invokeContractFunction({ contract, function: fn, args });

/** Everything about an account a wallet shows, read in parallel. */
export async function accountDetails(id: string, token = nativeXlm()): Promise<AccountDetails> {
  const [status, key, guardians, heir, recovery, lastActive] = await Promise.all([
    lifeboatStatus(VIEWER, id, token),
    read(VIEWER, view(id, "classic_key")),
    read(VIEWER, view(id, "guardians")),
    read(VIEWER, view(id, "heir")),
    read(VIEWER, view(id, "recovery")),
    read(VIEWER, view(id, "last_active")),
  ]);
  const alarms = await Promise.all(status.canaries.map((c) => canaryStatus(VIEWER, c)));
  const g = scValToNative(guardians) as { guardians: string[]; threshold: number; delay_seconds: bigint } | undefined;
  const h = scValToNative(heir) as { heir: string; inactive_seconds: bigint } | undefined;
  const r = scValToNative(recovery) as { approvers: string[]; ready_at: bigint } | undefined;
  return {
    ...status,
    everydayKind: (scValToNative(key) as [string])[0] as AccountDetails["everydayKind"],
    guardians: g ? { guardians: g.guardians, threshold: g.threshold, delaySeconds: Number(g.delay_seconds) } : null,
    heir: h ? { heir: h.heir, inactiveSeconds: Number(h.inactive_seconds) } : null,
    recovery: r ? { approvers: r.approvers, readyAt: Number(r.ready_at) } : null,
    lastActive: Number(scValToNative(lastActive) as bigint),
    alarms,
    capLeft: capLeft(status),
  };
}

function capLeft(s: Pick<LifeboatStatus, "classicLimit" | "classicSpent">): bigint | null {
  if (s.classicLimit === null) return null;
  const left = s.classicLimit - s.classicSpent;
  return left > 0n ? left : 0n;
}

/**
 * Does a payment of `amount` need the Lifeboat card? Yes in Hybrid or post-Q-day mode, and when
 * it is over what the everyday key may still move today.
 */
export function needsCard(d: Pick<LifeboatStatus, "effectiveMode" | "classicLimit" | "classicSpent">, amount: bigint): boolean {
  if (d.effectiveMode !== Mode.Classic) return true;
  const left = capLeft(d);
  return left !== null && amount > left;
}

// ------------------------------------------------------------------ activity

export interface Activity {
  direction: "in" | "out";
  /** The other side of the payment. */
  counterparty: string;
  amount: bigint;
  ledger: number;
  /** ISO time the ledger closed. */
  at: string;
  tx: string;
}

export interface ActivityPage {
  items: Activity[];
  /** The last ledger scanned. Pass it back as `fromLedger` (plus one) to pick up only what's new. */
  scannedTo: number;
}

/**
 * XLM payments in and out of `id`, newest first, from `fromLedger` (default: the last ~14 hours)
 * to now. RPC keeps about 7 days of events; wallets keep their own copy and merge
 * (`mergeActivity`), starting from the ledger the account was opened in.
 */
export async function accountActivity(
  id: string,
  opts: { token?: string; fromLedger?: number; window?: number } = {},
): Promise<ActivityPage> {
  const token = opts.token ?? nativeXlm();
  const me = addr(id).toXDR("base64");
  const transfer = xdr.ScVal.scvSymbol("transfer").toXDR("base64");
  const filters = [
    { type: "contract" as const, contractIds: [token], topics: [[transfer, me, "*", "**"], [transfer, "*", me, "**"]] },
  ];
  const { events, scannedTo } = await scanEvents(filters, { fromLedger: opts.fromLedger, window: opts.window });
  const out: Activity[] = [];
  for (const e of events) {
    const [, from, to] = e.topic.map((t) => scValToNative(t) as string);
    const v = scValToNative(e.value) as bigint | { amount: bigint };
    const amount = typeof v === "bigint" ? v : v.amount;
    if (from === id && to === id) continue;
    out.push({
      direction: from === id ? "out" : "in",
      counterparty: from === id ? to : from,
      amount,
      ledger: e.ledger,
      at: e.ledgerClosedAt,
      tx: e.txHash,
    });
  }
  return { items: mergeActivity([], out), scannedTo };
}

/** Merge two activity lists: one entry per transaction and direction, newest first. */
export function mergeActivity(a: Activity[], b: Activity[]): Activity[] {
  const seen = new Map<string, Activity>();
  for (const x of [...a, ...b]) seen.set(`${x.tx}:${x.direction}:${x.counterparty}`, x);
  return [...seen.values()].sort((x, y) => y.ledger - x.ledger);
}

/** Does this card belong to this account? Compares the card's public key with the on-chain one. */
export async function cardMatches(account: string, card: QuantumKey): Promise<boolean> {
  const onChain = scValToNative(await read(VIEWER, view(account, "pq_key"))) as Uint8Array;
  return onChain.length === card.publicKey.length && onChain.every((b, i) => b === card.publicKey[i]);
}

// ------------------------------------------------------------------ opening one

/**
 * The account these keys will get from the factory, before it exists. Friends can pay into it
 * straight away; the money waits there.
 */
export function addressFor(factory: string, keys: LifeboatKeys, mode = Mode.Classic): string {
  return predictAccount(factory, keys, mode);
}

/**
 * Open a Lifeboat with no XLM: a fresh post-quantum key (the card), the address bound to both
 * keys, and the factory's `create` paid for by the sponsor. Nobody signs, so the sponsor is
 * trusted with nothing. Safe to call again if a previous attempt died halfway.
 */
export async function openAccount(p: {
  factory: string;
  everyday: ClassicSigner;
  relayer: Relayer;
  card?: QuantumKey;
  mode?: Mode;
}): Promise<{ account: string; card: QuantumKey; tx: TxResult | null }> {
  const keys: LifeboatKeys = { everyday: p.everyday, pq: p.card ?? quantumKey() };
  const mode = p.mode ?? Mode.Classic;
  const account = predictAccount(p.factory, keys, mode);
  if (await isDeployed(account)) return { account, card: keys.pq, tx: null };
  const tx = await sponsoredInvoke({ relayer: p.relayer, operation: createAccountOp(p.factory, keys, mode) });
  return { account, card: keys.pq, tx };
}

/** Does a contract live at this address yet? */
export async function isDeployed(id: string): Promise<boolean> {
  try {
    await read(VIEWER, view(id, "mode"));
    return true;
  } catch {
    return false;
  }
}

// ------------------------------------------------------------------ the account

/** A payment or setting needs the Lifeboat card (the post-quantum key) and none was given. */
export class CardRequired extends Error {
  constructor(public readonly why: string) {
    super(`needs the Lifeboat card: ${why}`);
  }
}

export interface LifeboatAccountConfig {
  account: string;
  everyday: ClassicSigner;
  relayer: Relayer;
  token?: string;
}

export class LifeboatAccount {
  readonly id: string;
  readonly token: string;

  constructor(private readonly cfg: LifeboatAccountConfig) {
    this.id = cfg.account;
    this.token = cfg.token ?? nativeXlm();
  }

  details(): Promise<AccountDetails> {
    return accountDetails(this.id, this.token);
  }

  /** Payments since `fromLedger` (default: the last ~14 hours). */
  activity(fromLedger?: number): Promise<ActivityPage> {
    return accountActivity(this.id, { token: this.token, fromLedger });
  }

  /** Does this card belong to this account? */
  cardMatches(card: QuantumKey): Promise<boolean> {
    return cardMatches(this.id, card);
  }

  private keys(card?: QuantumKey): LifeboatKeys {
    // The signer only touches `pq` when asked to sign with it.
    return { everyday: this.cfg.everyday, pq: card ?? (undefined as unknown as QuantumKey) };
  }

  private run(fn: string, args: xdr.ScVal[], use: { classic: boolean; card?: QuantumKey }): Promise<TxResult> {
    return sponsoredInvoke({
      relayer: this.cfg.relayer,
      operation: Operation.invokeContractFunction({ contract: fn === "transfer" ? this.token : this.id, function: fn, args }),
      signAuth: lifeboatSigner(this.id, this.keys(use.card), { classic: use.classic, quantum: !!use.card }),
    });
  }

  /**
   * Pay `amount` stroops to a G- or C-address. Signs with the everyday key; pass the card for a
   * payment over the daily cap or in Hybrid / post-Q-day mode (`needsCard` tells you in advance).
   */
  async send(to: string, amount: bigint, opts: { card?: QuantumKey } = {}): Promise<TxResult> {
    if (amount <= 0n) throw new Error("amount must be positive");
    const d = await lifeboatStatus(VIEWER, this.id, this.token);
    if (!opts.card && needsCard(d, amount)) {
      throw new CardRequired(d.effectiveMode === Mode.Classic ? "over today's limit for the everyday key" : "the account is in quantum-safe mode");
    }
    // After Q-day the everyday signature would be ignored anyway; don't ask for Face ID.
    const classic = d.effectiveMode !== Mode.PqOnly;
    return this.run("transfer", [addr(this.id), addr(to), i128(amount)], { classic, card: opts.card });
  }

  private async manage(fn: string, args: xdr.ScVal[], card: QuantumKey | undefined, why: string): Promise<TxResult> {
    if (!card) throw new CardRequired(why);
    return this.run(fn, args, { classic: false, card });
  }

  /** Cap what the everyday key alone may move per day; `null` removes the cap. */
  setDailyCap(limit: bigint | null, card?: QuantumKey) {
    return this.manage("set_classic_limit", [addr(this.token), option(limit === null ? undefined : i128(limit))], card, "changing the daily limit");
  }

  /** Family recovery: any `threshold` of `guardians` can approve a new card after `delaySeconds`. */
  setGuardians(guardians: string[], threshold: number, delaySeconds: number, card?: QuantumKey) {
    return this.manage("set_guardians", [vec(guardians.map(addr)), u32(threshold), u64(delaySeconds)], card, "choosing your family helpers");
  }

  clearGuardians(card?: QuantumKey) {
    return this.setGuardians([], 0, 0, card);
  }

  /** Name an heir who may take over after `inactiveSeconds` without a signature; `null` removes it. */
  setHeir(heir: string | null, inactiveSeconds: number, card?: QuantumKey) {
    return this.manage("set_heir", [option(heir ? addr(heir) : undefined), u64(inactiveSeconds)], card, "naming an heir");
  }

  /** Classic (everyday key), Hybrid (both keys, always) or PqOnly. */
  setMode(mode: Mode, card?: QuantumKey) {
    return this.manage("set_mode", [u32(mode)], card, "changing the security level");
  }

  /** Lock the account into quantum-safe mode for good, e.g. if the phone was stolen. */
  declareEmergency(card?: QuantumKey) {
    return this.manage("declare_emergency", [], card, "locking the account");
  }

  /** "That wasn't me": stop a family recovery someone started. */
  cancelRecovery(card?: QuantumKey) {
    return this.manage("cancel_recovery", [], card, "cancelling a recovery");
  }

  /** Replace the everyday key, e.g. with a passkey on a new phone. */
  replaceEverydayKey(next: ClassicSigner, card?: QuantumKey) {
    return this.manage("rotate_classic_key", [next.keyScVal()], card, "moving to a new device");
  }

  /** Watch one more canary (a contract whose key you have re-derived yourself). */
  addCanary(canary: string, card?: QuantumKey) {
    return this.manage("add_canary", [addr(canary)], card, "adding an alarm");
  }
}

/** A readable reason for any error a send or setting can throw. */
export function errorReason(e: unknown): string {
  if (e instanceof CardRequired) return e.message;
  if (e instanceof SimulationError || e instanceof TxFailedError) return e.detail;
  return e instanceof Error ? e.message : String(e);
}
