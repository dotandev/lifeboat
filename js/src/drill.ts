/**
 * The Q-Day drill as a reusable scenario. The CLI (`npm run demo`) and the web app both drive it.
 *
 * Cast: Alice owns a Lifeboat account. Her everyday key is an Ed25519 key or a passkey. Bob gets
 * paid. The attacker can forge Alice's everyday key, which is exactly what a quantum computer
 * would hand them on Q-day. A DRILL canary of the same curve, whose key the drill knows, stands in
 * for a real canary so Q-day can be triggered on demand.
 */
import { Keypair } from "@stellar/stellar-sdk";
import { p256 } from "@noble/curves/nist.js";

import { claimCanary, claimDigest, deployCanary } from "./canary.js";
import { type ClassicSigner, generateKeys, quantumKey, type LifeboatKeys } from "./keys.js";
import {
  Mode,
  deployLifeboat,
  deposit,
  explainError,
  lifeboatSigner,
  lifeboatStatus,
  manage,
  nativeXlm,
  transfer,
  type LifeboatStatus,
} from "./lifeboat.js";
import { SimulationError, TxFailedError, fund, txUrl, type AuthSigner, type TxResult } from "./network.js";
import { addr, bytes, i128, option, u32 } from "./scval.js";

export const XLM = 10_000_000n;
/** Daily cap on what Alice's everyday key alone may move in the drill. */
export const DAILY_CAP = 20n * XLM;

export interface StepResult {
  step: string;
  outcome: "accepted" | "rejected";
  /** `true` when the outcome is what Lifeboat promises. Always true unless security failed. */
  expected: boolean;
  tx?: string;
  url?: string;
  reason?: string;
}

export interface DrillConfig {
  lifeboatWasm: Uint8Array;
  canaryWasm: Uint8Array;
  /** Official canaries to watch alongside the drill canary. */
  officialCanaries: string[];
  /** Optional progress messages for UIs. */
  onProgress?: (message: string) => void;
  /** Alice's everyday key. Default: a fresh Ed25519 key. */
  everyday?: ClassicSigner;
  /**
   * How the attacker forges Alice's everyday signature. Default: Alice's own signer (the drill
   * "steals" the key, which is what Shor's algorithm would do). A browser passkey can't be copied,
   * so the web app passes the same signer and asks the person to stand in for the attacker.
   */
  forger?: ClassicSigner;
}

/** Name of Alice's everyday key for step descriptions. */
const keyName = (s: ClassicSigner) => (s.kind === "Passkey" ? "passkey" : "Ed25519 key");

export class QDayDrill {
  readonly alice: LifeboatKeys;
  readonly feePayer = Keypair.random();
  readonly attacker = Keypair.random();
  readonly bob = Keypair.random();
  private readonly drillKey = Keypair.random();
  private readonly drillP256 = p256.utils.randomSecretKey();
  accountId = "";
  drillCanaryId = "";

  constructor(private readonly config: DrillConfig) {
    this.alice = generateKeys(config.everyday);
  }

  /** The drill canary uses the same curve as Alice's everyday key. */
  get passkeyMode() {
    return this.alice.everyday.kind === "Passkey";
  }

  private get everydayName() {
    return keyName(this.alice.everyday);
  }

  private say(m: string) {
    this.config.onProgress?.(m);
  }

  private get signers() {
    const id = this.accountId;
    return {
      classic: lifeboatSigner(id, this.alice, { classic: true }),
      forged: lifeboatSigner(id, this.alice, { classic: this.config.forger ?? true }),
      quantum: lifeboatSigner(id, this.alice, { quantum: true }),
      both: lifeboatSigner(id, this.alice, { classic: true, quantum: true }),
    };
  }

  /** Fund the cast, deploy the drill canary and Alice's Lifeboat (Classic mode), add 100 XLM. */
  async setup(): Promise<StepResult> {
    this.say("Funding test accounts with friendbot…");
    await Promise.all([this.feePayer, this.attacker, this.bob].map((k) => fund(k.publicKey())));

    this.say("Deploying the drill canary…");
    const drill = await deployCanary({
      source: this.feePayer,
      wasmHash: this.config.canaryWasm,
      scheme: this.passkeyMode ? "Secp256r1" : "Ed25519",
      publicKey: this.passkeyMode ? p256.getPublicKey(this.drillP256, false) : this.drillKey.rawPublicKey(),
      seed: "DRILL: private key known to the demo, not a real canary",
      suite: "none (drill key)",
      bountyTokens: [nativeXlm()],
    });
    this.drillCanaryId = drill.id;
    await deposit({ from: this.feePayer, account: drill.id, token: nativeXlm(), amount: 50n * XLM });

    this.say("Deploying Alice's Lifeboat…");
    const account = await deployLifeboat({
      source: this.feePayer,
      wasmHash: this.config.lifeboatWasm,
      keys: this.alice,
      mode: Mode.Classic,
      canaries: [...this.config.officialCanaries, drill.id],
    });
    this.accountId = account.id;

    this.say("Funding Alice's Lifeboat with 100 XLM…");
    await deposit({ from: this.feePayer, account: account.id, token: nativeXlm(), amount: 100n * XLM });

    this.say(`Capping what her ${this.everydayName} alone can move at ${fmt(DAILY_CAP)} XLM a day (signed with ML-DSA)…`);
    await manage({
      feePayer: this.feePayer,
      account: account.id,
      signer: this.signers.quantum,
      fn: "set_classic_limit",
      args: [addr(nativeXlm()), option(i128(DAILY_CAP))],
    });
    return ok(`Deploy Alice's Lifeboat (${this.everydayName} + ML-DSA-65) in Classic mode and fund it with 100 XLM`, account.tx);
  }

  /** Day-to-day: Alice pays with only her everyday key. */
  payWithClassicKey(amount = 5n * XLM) {
    return expectAccepted(`Alice pays Bob ${fmt(amount)} XLM with her ${this.everydayName}`, () =>
      this.pay(this.signers.classic, this.feePayer, amount, this.bob.publicKey()),
    );
  }

  /**
   * A *silent* quantum thief: forges Alice's everyday key but never claims a canary, so the
   * tripwire never fires. The daily classical cap is what stops them.
   */
  silentThiefHitsCap(amount = 50n * XLM) {
    return expectRejected(
      `Silent thief forges Alice's ${this.everydayName}, skips the canary, and tries to take ${fmt(amount)} XLM`,
      () => this.pay(this.signers.forged, this.attacker, amount, this.attacker.publicKey(), this.signers.both),
    );
  }

  /** The attacker, able to forge Alice's everyday key, tries to install their own post-quantum key. */
  attackerSwapsQuantumKey() {
    return expectRejected(`Attacker forging Alice's ${this.everydayName} tries to swap in their own ML-DSA key`, () =>
      manage({
        feePayer: this.attacker,
        account: this.accountId,
        signer: this.signers.forged,
        fn: "rotate_pq_key",
        args: [bytes(quantumKey().publicKey)],
        submitOnSimulationFailure: { dryRunAuth: this.signers.both },
      }),
    );
  }

  /** Q-day: the attacker forges the drill canary's signature and takes the bounty. */
  qDay() {
    const curve = this.passkeyMode ? "P-256" : "Ed25519";
    return expectAccepted(`Q-Day: attacker forges the canary's ${curve} signature and takes its 50 XLM bounty`, () => {
      const recipient = this.attacker.publicKey();
      const digest = claimDigest(this.drillCanaryId, recipient);
      const forged = this.passkeyMode
        ? p256.sign(digest, this.drillP256, { prehash: false })
        : this.drillKey.sign(digest);
      return claimCanary({
        source: this.attacker,
        canaryId: this.drillCanaryId,
        recipient,
        scheme: this.passkeyMode ? "Secp256r1" : "Ed25519",
        signature: forged,
      });
    });
  }

  /** The attacker tries to empty Alice's account with a forged everyday signature. */
  attackerDrains(amount = 90n * XLM) {
    const sig = this.passkeyMode ? "passkey" : "Ed25519";
    return expectRejected(`Attacker tries to move ${fmt(amount)} XLM out with a forged ${sig} signature`, () =>
      this.pay(this.signers.forged, this.attacker, amount, this.attacker.publicKey(), this.signers.both),
    );
  }

  /** Alice keeps going with her ML-DSA-65 key. */
  payWithQuantumKey(amount = 5n * XLM) {
    return expectAccepted(`Alice pays Bob ${fmt(amount)} XLM with her ML-DSA-65 key`, () =>
      this.pay(this.signers.quantum, this.feePayer, amount, this.bob.publicKey()),
    );
  }

  /** Nobody, not even Alice with both keys, can switch a locked account back to Classic. */
  tryDowngrade() {
    return expectRejected("Even with both keys, nobody can switch the account back to Classic mode", () =>
      manage({
        feePayer: this.feePayer,
        account: this.accountId,
        signer: this.signers.both,
        fn: "set_mode",
        args: [u32(Mode.Classic)],
      }),
    );
  }

  status(): Promise<LifeboatStatus> {
    return lifeboatStatus(this.feePayer.publicKey(), this.accountId);
  }

  private pay(signer: AuthSigner, by: Keypair, amount: bigint, to: string, dryRunAuth?: AuthSigner) {
    return transfer({
      feePayer: by,
      account: this.accountId,
      signer,
      token: nativeXlm(),
      to,
      amount,
      submitOnSimulationFailure: dryRunAuth ? { dryRunAuth } : undefined,
    });
  }
}

const fmt = (stroops: bigint) => (Number(stroops) / 1e7).toString();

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
  if (e instanceof TxFailedError) {
    return { step, outcome: "rejected", expected: true, tx: e.hash, url: txUrl(e.hash), reason: explainError(e.detail) };
  }
  if (e instanceof SimulationError) {
    return { step, outcome: "rejected", expected: true, reason: explainError(e.detail) };
  }
  throw e;
}
