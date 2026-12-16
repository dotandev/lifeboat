/**
 * Gasless sign-up and payments, acted out on testnet. Shared by `npm run gasless` and the web.
 *
 * Ada has a passkey and a 24-word Lifeboat card, and no XLM, no G-account, nothing to pay fees
 * with. A sponsor pays every fee; she still holds every key, and the sponsor can't touch her money.
 */
import { Keypair, Operation, contract, scValToNative } from "@stellar/stellar-sdk";

import type { StepResult } from "./drill.js";
import { createAccountOp, predictAccount } from "./factory.js";
import { accountSigner } from "./family.js";
import { generateKeys, type ClassicSigner, type LifeboatKeys } from "./keys.js";
import { Mode, deposit, explainError, nativeXlm } from "./lifeboat.js";
import { softwarePasskey } from "./passkey.js";
import { NETWORK, SimulationError, TxFailedError, fund, read, txUrl } from "./network.js";
import { addr, bytes, i128, u32 } from "./scval.js";
import { SponsorRefused, sponsoredInvoke, type Relayer } from "./sponsor.js";
import { lifeboatWallet, type LifeboatWallet } from "./wallet.js";

const XLM = 10_000_000n;

export interface GaslessConfig {
  factory: string;
  relayer: Relayer;
  /** Ada's everyday key. Default: a software passkey. The web app uses her real one. */
  everyday?: ClassicSigner;
  onProgress?: (m: string) => void;
}

function refused(step: string, e: unknown): StepResult {
  if (e instanceof SponsorRefused) return { step, outcome: "rejected", expected: true, reason: e.message };
  if (e instanceof TxFailedError) {
    return { step, outcome: "rejected", expected: true, tx: e.hash, url: txUrl(e.hash), reason: explainError(e.detail) };
  }
  if (e instanceof SimulationError) return { step, outcome: "rejected", expected: true, reason: explainError(e.detail) };
  throw e;
}

export class GaslessDrill {
  readonly ada: LifeboatKeys;
  readonly friend = Keypair.random();
  readonly shop = Keypair.random();
  readonly attacker = Keypair.random();
  readonly account: string;
  readonly wallet: LifeboatWallet;

  constructor(private readonly cfg: GaslessConfig) {
    this.ada = generateKeys(cfg.everyday ?? softwarePasskey());
    this.account = predictAccount(cfg.factory, this.ada, Mode.Classic);
    this.wallet = lifeboatWallet({ account: this.account, keys: this.ada, relayer: cfg.relayer });
  }

  private say(m: string) {
    this.cfg.onProgress?.(m);
  }

  /** Ada's address, worked out on her device before the account exists. */
  async predict(): Promise<StepResult> {
    const onChain = await read(
      this.cfg.relayer.address,
      Operation.invokeContractFunction({
        contract: this.cfg.factory,
        function: "address_of",
        args: [this.ada.everyday.keyScVal(), bytes(this.ada.pq.publicKey), u32(Mode.Classic)],
      }),
    );
    const same = scValToNative(onChain) === this.account;
    return {
      step: `Ada's address is known before her account exists: ${this.account}`,
      outcome: "accepted",
      expected: same,
      reason: same ? "the factory agrees with the address computed on her device" : "address mismatch",
    };
  }

  /** A friend sends Ada 25 XLM. Her account doesn't exist yet; the money waits at her address. */
  async friendPaysFirst(): Promise<StepResult> {
    this.say("funding the friend through friendbot");
    await Promise.all([fund(this.friend.publicKey()), fund(this.shop.publicKey()), fund(this.attacker.publicKey())]);
    const tx = await deposit({ from: this.friend, account: this.account, token: nativeXlm(), amount: 25n * XLM });
    return { step: "A friend sends Ada 25 XLM before her account even exists", outcome: "accepted", expected: true, tx: tx.hash, url: tx.url };
  }

  /** The sponsor creates Ada's Lifeboat. Nobody signs: the address is bound to her keys. */
  async sponsorCreates(): Promise<StepResult> {
    const tx = await sponsoredInvoke({
      relayer: this.cfg.relayer,
      operation: createAccountOp(this.cfg.factory, this.ada, Mode.Classic),
    });
    const created = scValToNative(tx.returnValue!) as string;
    return {
      step: "The sponsor creates Ada's Lifeboat and pays the fee",
      outcome: "accepted",
      expected: created === this.account,
      tx: tx.hash,
      url: tx.url,
      reason: created === this.account ? "created at the promised address, with her 25 XLM already in it" : "wrong address",
    };
  }

  /**
   * Ada pays a shop through an ordinary stellar-sdk contract client, the way any dapp would. The
   * only Lifeboat-specific line is passing the wallet's `authorizeEntry`.
   */
  async payThroughAnyDapp(): Promise<StepResult> {
    const xlm = await contract.Client.from({
      contractId: nativeXlm(),
      networkPassphrase: NETWORK.passphrase,
      rpcUrl: NETWORK.rpcUrl,
      publicKey: this.cfg.relayer.address,
    });
    const call = (await (xlm as unknown as Record<string, (a: object) => Promise<contract.AssembledTransaction<unknown>>>).transfer({
      from: this.account,
      to: this.shop.publicKey(),
      amount: 5n * XLM,
    }));
    await call.signAuthEntries({ address: this.account, authorizeEntry: this.wallet.authorizeEntry as never });
    const op = call.built!.operations[0] as Operation.InvokeHostFunction;
    const tx = await this.cfg.relayer.submit(Operation.invokeHostFunction({ func: op.func, auth: op.auth ?? [] }));
    return { step: "Ada pays a shop 5 XLM from a standard stellar-sdk dapp, sponsor pays the fee", outcome: "accepted", expected: true, tx: tx.hash, url: tx.url };
  }

  /** The same through the SEP-43 wallet interface that Stellar Wallets Kit speaks. */
  async payThroughSep43(): Promise<StepResult> {
    const xlm = await contract.Client.from({
      contractId: nativeXlm(),
      networkPassphrase: NETWORK.passphrase,
      rpcUrl: NETWORK.rpcUrl,
      publicKey: this.cfg.relayer.address,
    });
    const call = await (xlm as unknown as Record<string, (a: object) => Promise<contract.AssembledTransaction<unknown>>>).transfer({
      from: this.account,
      to: this.shop.publicKey(),
      amount: 2n * XLM,
    });
    const res = await this.wallet.signTransaction(call.built!.toXDR(), { submit: true, networkPassphrase: NETWORK.passphrase });
    if ("error" in res) throw new Error(res.error.message);
    const hash = (res as { hash: string }).hash;
    return { step: "Ada pays 2 XLM through the SEP-43 wallet interface (signTransaction, submit)", outcome: "accepted", expected: true, tx: hash, url: txUrl(hash) };
  }

  /** Someone asks the sponsor to pay for a transfer out of the sponsor's own wallet. */
  async drainSponsor(): Promise<StepResult> {
    const step = "An attacker asks the sponsor to send its own XLM to them";
    try {
      await sponsoredInvoke({
        relayer: this.cfg.relayer,
        operation: Operation.invokeContractFunction({
          contract: nativeXlm(),
          function: "transfer",
          args: [addr(this.cfg.relayer.address), addr(this.attacker.publicKey()), i128(100n * XLM)],
        }),
      });
      return { step, outcome: "accepted", expected: false };
    } catch (e) {
      return refused(step, e);
    }
  }

  /** Someone who isn't a Lifeboat tries to get free transactions. */
  async freeRide(): Promise<StepResult> {
    const step = "A plain account tries to get its fees paid by the sponsor";
    try {
      await sponsoredInvoke({
        relayer: this.cfg.relayer,
        operation: Operation.invokeContractFunction({
          contract: nativeXlm(),
          function: "transfer",
          args: [addr(this.attacker.publicKey()), addr(this.shop.publicKey()), i128(1n * XLM)],
        }),
        signAuth: accountSigner(this.attacker),
      });
      return { step, outcome: "accepted", expected: false };
    } catch (e) {
      return refused(step, e);
    }
  }

  async balance(who = this.account): Promise<bigint> {
    const v = await read(
      this.cfg.relayer.address,
      Operation.invokeContractFunction({ contract: nativeXlm(), function: "balance", args: [addr(who)] }),
    );
    return scValToNative(v) as bigint;
  }
}
