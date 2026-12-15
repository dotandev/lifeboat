/**
 * The Q-Day drill as a reusable scenario. The CLI (`npm run demo`) and the web app both drive it.
 *
 * Cast: Alice owns a Lifeboat account. Bob gets paid. The attacker has stolen Alice's Ed25519
 * key, which is exactly what a quantum computer would hand them on Q-day. A DRILL canary, whose
 * key the drill knows, stands in for a real canary so Q-day can be triggered on demand.
 */
import { Keypair } from "@stellar/stellar-sdk";

import { claimCanary, claimDigest, deployCanary } from "./canary.js";
import { generateKeys, type LifeboatKeys } from "./keys.js";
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
import { bytes, u32 } from "./scval.js";

export const XLM = 10_000_000n;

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
}

export class QDayDrill {
  readonly alice: LifeboatKeys = generateKeys();
  readonly feePayer = Keypair.random();
  readonly attacker = Keypair.random();
  readonly bob = Keypair.random();
  private readonly drillKey = Keypair.random();
  accountId = "";
  drillCanaryId = "";

  constructor(private readonly config: DrillConfig) {}

  private say(m: string) {
    this.config.onProgress?.(m);
  }

  private get signers() {
    const id = this.accountId;
    return {
      classic: lifeboatSigner(id, this.alice, { classic: true }),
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
      scheme: "Ed25519",
      publicKey: this.drillKey.rawPublicKey(),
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
    return ok("Deploy Alice's Lifeboat in Classic mode and fund it with 100 XLM", account.tx);
  }

  /** Day-to-day: Alice pays with only her Ed25519 key. */
  payWithClassicKey(amount = 5n * XLM) {
    return expectAccepted(`Alice pays Bob ${fmt(amount)} XLM with her Ed25519 key`, () =>
      this.pay(this.signers.classic, this.feePayer, amount, this.bob.publicKey()),
    );
  }

  /** The attacker, holding Alice's Ed25519 key, tries to install their own post-quantum key. */
  attackerSwapsQuantumKey() {
    return expectRejected("Attacker with Alice's Ed25519 key tries to swap in their own ML-DSA key", () =>
      manage({
        feePayer: this.attacker,
        account: this.accountId,
        signer: this.signers.classic,
        fn: "rotate_pq_key",
        args: [bytes(generateKeys().pq.publicKey)],
        submitOnSimulationFailure: { dryRunAuth: this.signers.both },
      }),
    );
  }

  /** Q-day: the attacker forges the drill canary's signature and takes the bounty. */
  qDay() {
    return expectAccepted("Q-Day: attacker forges the canary's Ed25519 signature and takes its 50 XLM bounty", () => {
      const recipient = this.attacker.publicKey();
      const forged = this.drillKey.sign(claimDigest(this.drillCanaryId, recipient));
      return claimCanary({
        source: this.attacker,
        canaryId: this.drillCanaryId,
        recipient,
        scheme: "Ed25519",
        signature: forged,
      });
    });
  }

  /** The attacker tries to empty Alice's account with a (forged) Ed25519 signature. */
  attackerDrains(amount = 90n * XLM) {
    return expectRejected(`Attacker tries to move ${fmt(amount)} XLM out with a forged Ed25519 signature`, () =>
      this.pay(this.signers.classic, this.attacker, amount, this.attacker.publicKey(), this.signers.both),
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
