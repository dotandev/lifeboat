/**
 * Gasless Lifeboat: a fee sponsor (relayer) pays the network fees, the owner pays nothing and
 * never needs an XLM account at all.
 *
 * It works because a Lifeboat authorizes with signed auth entries, not with a transaction
 * signature. Anyone can carry those entries on-chain; the carrier pays the fee and gains no power
 * over the account. The sponsor still has to protect its own wallet, so `checkSponsorable` only
 * lets through:
 *
 *   - the factory's `create`, which needs no signature (the address is bound to the keys), and
 *   - calls whose every signer is a genuine Lifeboat (checked by its on-chain code hash).
 *
 * and never anything that asks for the sponsor's own authorization. Rate limits keep a single
 * account, or a flood of sign-ups, from draining it.
 */
import {
  Account,
  Address,
  BASE_FEE,
  Keypair,
  Operation,
  TransactionBuilder,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";

import { toHex } from "./bytes.js";
import { credentialAddress } from "./lifeboat.js";
import { NETWORK, SimulationError, TxFailedError, server, txUrl, type AuthSigner, type TxResult } from "./network.js";

/** Something that pays for and submits a Lifeboat call. */
export interface Relayer {
  /** The fee-paying account. Clients simulate with it as the transaction source. */
  address: string;
  /** Submit one `InvokeHostFunction` operation whose auth entries are already signed. */
  submit(op: xdr.Operation): Promise<TxResult>;
}

export interface SponsorPolicy {
  /** The factory whose `create` the sponsor pays for. */
  factory: string;
  /** Hex code hash of genuine Lifeboat accounts. */
  lifeboatWasm: string;
  /** Most the sponsor pays for one call, in stroops. Default 0.05 XLM. */
  maxFeeStroops?: number;
  /**
   * Most the sponsor pays for one sign-up, in stroops. Default 5 XLM: a new account prepays
   * 120 days of storage rent for its ~2.4 KB of state (keys, settings): about 2.54 XLM on testnet
   * in late December 2026, up from under 2.5 a week earlier, so the cap leaves room for rent to rise.
   */
  maxCreateFeeStroops?: number;
  /** Calls per account per UTC day. Default 50. */
  perAccountDaily?: number;
  /** New accounts per hour, across everyone. Default 60. */
  createsPerHour?: number;
}

export class SponsorRefused extends Error {
  constructor(reason: string) {
    super(reason.startsWith("sponsor refused: ") ? reason : `sponsor refused: ${reason}`);
  }
}

/** The code hash behind a contract address, or null if it is not a deployed Wasm contract. */
export async function contractWasm(id: string): Promise<string | null> {
  const key = xdr.LedgerKey.contractData(
    new xdr.LedgerKeyContractData({
      contract: new Address(id).toScAddress(),
      key: xdr.ScVal.scvLedgerKeyContractInstance(),
      durability: xdr.ContractDataDurability.persistent,
    }),
  );
  const res = await server.getLedgerEntries(key);
  const entry = res.entries[0];
  if (!entry) return null;
  if (entry.val.type !== "contractData" || entry.val.contractData.val.type !== "scvContractInstance") return null;
  const exe = entry.val.contractData.val.instance.executable;
  return exe.type === "contractExecutableWasm" ? toHex(exe.wasmHash.value) : null;
}

/** What a sponsored operation asks for, once it passes the structural checks. */
export interface SponsorRequest {
  kind: "create" | "call";
  contract: string;
  fn: string;
  /** The accounts that signed it. */
  signers: string[];
}

/**
 * Structural checks only (no network): one contract call, and every auth entry is an address
 * credential, so the transaction source (the sponsor) authorizes nothing.
 */
export function inspectOperation(op: xdr.Operation, factory: string): SponsorRequest {
  const body = op.body;
  if (body.type !== "invokeHostFunction") throw new SponsorRefused("not a contract call");
  const ihf = body.invokeHostFunctionOp;
  const func = ihf.hostFunction;
  if (func.type !== "hostFunctionTypeInvokeContract") {
    throw new SponsorRefused("only contract calls are sponsored");
  }
  const call = func.invokeContract;
  const contract = Address.fromScAddress(call.contractAddress).toString();
  const fn = call.functionName.toString();
  const signers: string[] = [];
  for (const entry of ihf.auth) {
    const who = credentialAddress(entry);
    if (!who) throw new SponsorRefused("asks the sponsor to authorize something");
    signers.push(who);
  }
  if (contract === factory && fn === "create" && signers.length === 0) {
    return { kind: "create", contract, fn, signers };
  }
  if (signers.length === 0) throw new SponsorRefused("nothing for a Lifeboat to sign");
  return { kind: "call", contract, fn, signers };
}

/** Full policy check, including that every signer really is a Lifeboat. */
export async function checkSponsorable(op: xdr.Operation, policy: SponsorPolicy): Promise<SponsorRequest> {
  const req = inspectOperation(op, policy.factory);
  for (const s of new Set(req.signers)) {
    if (!s.startsWith("C") || (await contractWasm(s)) !== policy.lifeboatWasm) {
      throw new SponsorRefused(`${s.slice(0, 8)}… is not a Lifeboat account`);
    }
  }
  return req;
}

/** Submit an operation as `source`, paying its fees. Auth entries must already be signed. */
async function submitAs(source: Keypair, op: xdr.Operation, maxFeeStroops: number): Promise<TxResult> {
  const loaded = await server.getAccount(source.publicKey());
  const tx = new TransactionBuilder(new Account(source.publicKey(), loaded.sequenceNumber()), {
    fee: BASE_FEE,
    networkPassphrase: NETWORK.passphrase,
  })
    .addOperation(op)
    .setTimeout(120)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new SimulationError(sim.error);
  if (Number(sim.minResourceFee) > maxFeeStroops) {
    throw new SponsorRefused(`fee ${Number(sim.minResourceFee) / 1e7} XLM is over the sponsor's cap`);
  }
  const prepared = rpc.assembleTransaction(tx, sim).build();
  prepared.sign(source);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") throw new Error(`submission rejected: ${JSON.stringify(sent.errorResult ?? sent)}`);
  const final = await server.pollTransaction(sent.hash, { attempts: 40, sleepStrategy: () => 1500 });
  if (final.status === rpc.Api.GetTransactionStatus.SUCCESS) {
    return { hash: sent.hash, url: txUrl(sent.hash), returnValue: final.returnValue };
  }
  throw new TxFailedError(sent.hash, final.status);
}

/**
 * A sponsor that runs in this process with its own funded key. `npm run sponsor` wraps one in
 * an HTTP server; the web app runs one in the page when no sponsor URL is configured.
 */
export function localSponsor(key: Keypair, policy: SponsorPolicy): Relayer & { served: number } {
  const perDay = policy.perAccountDaily ?? 50;
  const perHour = policy.createsPerHour ?? 60;
  const maxFee = policy.maxFeeStroops ?? 500_000;
  const maxCreateFee = policy.maxCreateFeeStroops ?? 50_000_000;
  const usage = new Map<string, number>();
  const creates: number[] = [];
  const self = {
    address: key.publicKey(),
    served: 0,
    async submit(op: xdr.Operation) {
      const req = await checkSponsorable(op, policy);
      const now = Date.now();
      if (req.kind === "create") {
        while (creates.length && now - creates[0] > 3_600_000) creates.shift();
        if (creates.length >= perHour) throw new SponsorRefused("too many new accounts this hour");
        creates.push(now);
      }
      const day = Math.floor(now / 86_400_000);
      for (const s of new Set(req.signers)) {
        const k = `${day}:${s}`;
        const n = (usage.get(k) ?? 0) + 1;
        if (n > perDay) throw new SponsorRefused(`${s.slice(0, 8)}… used today's ${perDay} free calls`);
        usage.set(k, n);
      }
      const res = await submitAs(key, op, req.kind === "create" ? maxCreateFee : maxFee);
      self.served++;
      return res;
    },
  };
  return self;
}

/** A sponsor behind HTTP (`npm run sponsor`). */
export async function httpSponsor(url: string): Promise<Relayer & { factory: string }> {
  const base = url.replace(/\/$/, "");
  const info = (await (await fetch(`${base}/info`)).json()) as { address: string; factory: string };
  return {
    ...info,
    async submit(op) {
      const res = await fetch(`${base}/submit`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ operation: op.toXDR("base64") }),
      });
      const body = (await res.json()) as { hash: string; url: string; returnValue?: string; error?: string };
      if (!res.ok) throw new SponsorRefused(body.error ?? `HTTP ${res.status}`);
      return {
        hash: body.hash,
        url: body.url,
        returnValue: body.returnValue ? xdr.ScVal.fromXDR(body.returnValue, "base64") : undefined,
      };
    },
  };
}

/**
 * Make a call from a Lifeboat with someone else paying: simulate with the sponsor as source, sign
 * the auth entries locally (keys never leave the device), hand the operation to the sponsor.
 */
export async function sponsoredInvoke(p: {
  relayer: Relayer;
  operation: xdr.Operation;
  signAuth?: AuthSigner;
}): Promise<TxResult> {
  const loaded = await server.getAccount(p.relayer.address);
  const tx = new TransactionBuilder(new Account(p.relayer.address, loaded.sequenceNumber()), {
    fee: BASE_FEE,
    networkPassphrase: NETWORK.passphrase,
  })
    .addOperation(p.operation)
    .setTimeout(120)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new SimulationError(sim.error);
  const latest = (await server.getLatestLedger()).sequence;
  const auth = await Promise.all(
    (sim.result?.auth ?? []).map(async (e) => (p.signAuth ? ((await p.signAuth(e, latest + 100)) ?? e) : e)),
  );
  const func = (tx.operations[0] as Operation.InvokeHostFunction).func;
  return p.relayer.submit(Operation.invokeHostFunction({ func, auth }));
}
