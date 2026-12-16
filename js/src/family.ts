/**
 * Everyday-life protections, acted out on testnet. Shared by `npm run family` and the web app.
 *
 * Story A, "I lost my Lifeboat card": Alice's guardians (Mum, her brother, her aunt; any 2 of 3)
 * approve a new post-quantum key. It only takes effect after a waiting period, so if it wasn't
 * Alice, she can cancel with the card she still has.
 *
 * Story B, "If something happens to me": Alice names her daughter as heir. If Alice signs nothing
 * for the period she chose, her daughter takes over the account with her own keys.
 *
 * Real-life settings would be days (recovery) and a year (inheritance). The drill uses seconds.
 */
import { Keypair, authorizeEntry } from "@stellar/stellar-sdk";

import { generateKeys, quantumKey, type LifeboatKeys } from "./keys.js";
import {
  Mode,
  credentialAddress,
  deployLifeboat,
  deposit,
  explainError,
  lifeboatSigner,
  manage,
  nativeXlm,
  transfer,
} from "./lifeboat.js";
import { NETWORK, SimulationError, TxFailedError, fund, invoke, read, txUrl, type AuthSigner, type TxResult } from "./network.js";
import { addr, bytes, option, u32, u64, vec } from "./scval.js";
import { Operation, scValToNative } from "@stellar/stellar-sdk";
import type { StepResult } from "./drill.js";

const XLM = 10_000_000n;

/** Signs auth entries for a plain G-account (a guardian or an heir). */
export function accountSigner(kp: Keypair): AuthSigner {
  return async (entry, validUntil) => {
    if (credentialAddress(entry) !== kp.publicKey()) return null;
    return authorizeEntry(entry, kp, validUntil, NETWORK.passphrase);
  };
}

/** Try each signer in turn; the first that handles the entry wins. */
export const anyOf =
  (...signers: AuthSigner[]): AuthSigner =>
  async (entry, validUntil) => {
    for (const s of signers) {
      const r = await s(entry, validUntil);
      if (r) return r;
    }
    return null;
  };

export interface FamilyConfig {
  lifeboatWasm: Uint8Array;
  canaries: string[];
  /** Recovery waiting period, seconds. Real life: days. */
  recoveryDelay?: number;
  /** Inheritance inactivity period, seconds. Real life: a year. */
  inheritAfter?: number;
  onProgress?: (m: string) => void;
}

export class FamilyDrill {
  readonly alice: LifeboatKeys = generateKeys();
  readonly feePayer = Keypair.random();
  readonly mum = Keypair.random();
  readonly brother = Keypair.random();
  readonly aunt = Keypair.random();
  readonly daughter = Keypair.random();
  readonly daughterKeys: LifeboatKeys = generateKeys();
  readonly shop = Keypair.random();
  /** Alice's new card after she lost the old one. */
  newCard = quantumKey();
  accountId = "";
  readonly recoveryDelay: number;
  readonly inheritAfter: number;

  constructor(private readonly cfg: FamilyConfig) {
    this.recoveryDelay = cfg.recoveryDelay ?? 20;
    this.inheritAfter = cfg.inheritAfter ?? 30;
  }

  private say(m: string) {
    this.cfg.onProgress?.(m);
  }

  private quantum() {
    return lifeboatSigner(this.accountId, this.alice, { quantum: true });
  }

  /** Alice opens a Lifeboat, names 3 guardians (any 2 can help) and her daughter as heir. */
  async setup(): Promise<StepResult> {
    this.say("Funding Alice's family with friendbot…");
    await Promise.all([this.feePayer, this.mum, this.brother, this.aunt, this.daughter, this.shop].map((k) => fund(k.publicKey())));
    this.say("Opening Alice's Lifeboat…");
    const { id } = await deployLifeboat({
      source: this.feePayer,
      wasmHash: this.cfg.lifeboatWasm,
      keys: this.alice,
      mode: Mode.Classic,
      canaries: this.cfg.canaries,
    });
    this.accountId = id;
    await deposit({ from: this.feePayer, account: id, token: nativeXlm(), amount: 100n * XLM });
    this.say("Alice picks Mum, her brother and her aunt as guardians (any 2 of 3)…");
    const tx = await manage({
      feePayer: this.feePayer,
      account: id,
      signer: this.quantum(),
      fn: "set_guardians",
      args: [vec([addr(this.mum.publicKey()), addr(this.brother.publicKey()), addr(this.aunt.publicKey())]), u32(2), u64(this.recoveryDelay)],
    });
    return ok(`Alice opens a Lifeboat with 100 XLM and picks 3 guardians: any 2 can help (wait: ${this.recoveryDelay} s, real life: days)`, tx);
  }

  /** Alice loses her paper card. Mum alone tries to help: not enough. */
  mumAloneTries() {
    this.newCard = quantumKey();
    return expectRejected("Alice lost her Lifeboat card. Mum alone tries to approve a new one", () =>
      this.startRecovery([this.mum]),
    );
  }

  /** Mum and her brother approve Alice's new card together. */
  mumAndBrotherApprove() {
    return expectAccepted("Mum and her brother approve Alice's new Lifeboat card together", () =>
      this.startRecovery([this.mum, this.brother]),
    );
  }

  /** Too early: the waiting period protects Alice from guardians who go rogue. */
  finishTooEarly() {
    return expectRejected("Anyone tries to finish the recovery before the waiting period ends", () => this.finish());
  }

  /** After the wait, anyone finishes it, and Alice pays the corner shop with her new card. */
  async finishAndPay(): Promise<StepResult[]> {
    const finished = await expectAccepted("The waiting period is over: the new card becomes Alice's post-quantum key", () => this.finish());
    this.alice.pq = this.newCard;
    const paid = await expectAccepted("Alice pays the corner shop 5 XLM with her new card", () =>
      transfer({ feePayer: this.feePayer, account: this.accountId, signer: this.quantum(), token: nativeXlm(), to: this.shop.publicKey(), amount: 5n * XLM }),
    );
    return [finished, paid];
  }

  /** Alice names her daughter as heir. */
  async nameHeir(): Promise<StepResult> {
    return expectAccepted(`Alice names her daughter as heir: if Alice signs nothing for ${this.inheritAfter} s (real life: a year), she inherits`, () =>
      manage({
        feePayer: this.feePayer,
        account: this.accountId,
        signer: this.quantum(),
        fn: "set_heir",
        args: [option(addr(this.daughter.publicKey())), u64(this.inheritAfter)],
      }),
    );
  }

  daughterTooEarly() {
    return expectRejected("Her daughter tries to take over while Alice is still active", () => this.claim());
  }

  async daughterInherits(): Promise<StepResult[]> {
    const claimed = await expectAccepted("Alice has been silent long enough: her daughter inherits the account with her own keys", () => this.claim());
    const paid = await expectAccepted("The daughter pays the shop 5 XLM with her own key", () =>
      transfer({
        feePayer: this.feePayer,
        account: this.accountId,
        signer: lifeboatSigner(this.accountId, this.daughterKeys, { classic: true }),
        token: nativeXlm(),
        to: this.shop.publicKey(),
        amount: 5n * XLM,
      }),
    );
    return [claimed, paid];
  }

  /** Seconds until a deadline on the ledger clock. */
  async secondsUntilReady(kind: "recovery" | "inheritance"): Promise<number> {
    const now = Math.floor(Date.now() / 1000);
    if (kind === "recovery") {
      const r = scValToNative(await read(this.feePayer.publicKey(), view(this.accountId, "recovery"))) as { ready_at: bigint } | undefined;
      return r ? Math.max(0, Number(r.ready_at) - now) : 0;
    }
    const last = scValToNative(await read(this.feePayer.publicKey(), view(this.accountId, "last_active"))) as bigint;
    return Math.max(0, Number(last) + this.inheritAfter - now);
  }

  private startRecovery(approvers: Keypair[]): Promise<TxResult> {
    return invoke({
      source: this.feePayer,
      operation: Operation.invokeContractFunction({
        contract: this.accountId,
        function: "start_recovery",
        args: [vec(approvers.map((k) => addr(k.publicKey()))), bytes(this.newCard.publicKey)],
      }),
      signAuth: anyOf(...approvers.map(accountSigner)),
    });
  }

  private finish(): Promise<TxResult> {
    return invoke({ source: this.feePayer, operation: view(this.accountId, "finish_recovery") });
  }

  private claim(): Promise<TxResult> {
    return invoke({
      source: this.feePayer,
      operation: Operation.invokeContractFunction({
        contract: this.accountId,
        function: "claim_inheritance",
        args: [this.daughterKeys.everyday.keyScVal(), bytes(this.daughterKeys.pq.publicKey)],
      }),
      signAuth: accountSigner(this.daughter),
    });
  }
}

const view = (contract: string, fn: string) => Operation.invokeContractFunction({ contract, function: fn, args: [] });

function ok(step: string, tx: TxResult): StepResult {
  return { step, outcome: "accepted", expected: true, tx: tx.hash, url: tx.url };
}

async function expectAccepted(step: string, run: () => Promise<TxResult>): Promise<StepResult> {
  try {
    return ok(step, await run());
  } catch (e) {
    return { ...rejection(step, e), expected: false };
  }
}

async function expectRejected(step: string, run: () => Promise<TxResult>): Promise<StepResult> {
  try {
    const tx = await run();
    return { step, outcome: "accepted", expected: false, tx: tx.hash, url: tx.url };
  } catch (e) {
    return rejection(step, e);
  }
}

function rejection(step: string, e: unknown): StepResult {
  if (e instanceof TxFailedError) return { step, outcome: "rejected", expected: true, tx: e.hash, url: txUrl(e.hash), reason: explainError(e.detail) };
  if (e instanceof SimulationError) return { step, outcome: "rejected", expected: true, reason: explainError(e.detail) };
  throw e;
}
