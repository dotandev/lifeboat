/**
 * Talking to Stellar: simulate, sign, submit, wait. Nothing Lifeboat-specific lives here.
 */
import {
  Account,
  BASE_FEE,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";

/** Environment variable in Node, `undefined` in the browser. */
const env = (name: string): string | undefined =>
  typeof process !== "undefined" ? process.env?.[name] : undefined;

export const NETWORK = {
  name: "testnet",
  rpcUrl: env("LIFEBOAT_RPC_URL") ?? "https://soroban-testnet.stellar.org",
  passphrase: Networks.TESTNET,
  friendbot: "https://friendbot.stellar.org",
  explorer: "https://stellar.expert/explorer/testnet",
};

export const server = new rpc.Server(NETWORK.rpcUrl);

export const txUrl = (hash: string) => `${NETWORK.explorer}/tx/${hash}`;
export const contractUrl = (id: string) => `${NETWORK.explorer}/contract/${id}`;

/** Fund a fresh testnet account through friendbot. */
export async function fund(publicKey: string): Promise<void> {
  const res = await fetch(`${NETWORK.friendbot}/?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok && res.status !== 400) {
    // 400 means "already funded", which is fine.
    throw new Error(`friendbot failed for ${publicKey}: HTTP ${res.status}`);
  }
}

export interface TxResult {
  hash: string;
  url: string;
  returnValue?: xdr.ScVal;
}

/** A transaction that made it on-chain but was rejected there. */
export class TxFailedError extends Error {
  constructor(
    public readonly hash: string,
    public readonly detail: string,
  ) {
    super(`transaction ${hash} failed on-chain: ${detail}`);
  }
}

/** Simulation refused the call, so nothing was submitted. */
export class SimulationError extends Error {
  constructor(public readonly detail: string) {
    super(`simulation failed: ${detail}`);
  }
}

/**
 * Signs the address-credential auth entries of a simulated call. Returns `null` to leave an entry
 * untouched (e.g. entries the transaction source authorizes on its own).
 */
export type AuthSigner = (
  entry: xdr.SorobanAuthorizationEntry,
  validUntilLedger: number,
) => Promise<xdr.SorobanAuthorizationEntry | null>;

export interface InvokeOptions {
  /** Pays fees and sequence numbers. Never holds Lifeboat funds. */
  source: Keypair;
  /** A single host-function operation (invoke, create contract, upload). */
  operation: xdr.Operation;
  /** Signs auth entries for custom accounts. */
  signAuth?: AuthSigner;
  /**
   * If simulation with the real signatures fails, submit anyway using the resources from a
   * dry-run signed by `dryRunAuth`. This is how the demo lands an attacker's transaction on-chain
   * so everyone can see the contract reject it, instead of it dying quietly in simulation.
   */
  submitOnSimulationFailure?: { dryRunAuth: AuthSigner };
}

/** Simulate, sign auth, re-simulate with signatures, sign the envelope, submit and wait. */
export async function invoke(opts: InvokeOptions): Promise<TxResult> {
  const { source } = opts;
  const loaded = await server.getAccount(source.publicKey());
  const sequence = loaded.sequenceNumber();
  const build = (op: xdr.Operation) =>
    new TransactionBuilder(new Account(source.publicKey(), sequence), {
      fee: BASE_FEE,
      networkPassphrase: NETWORK.passphrase,
    })
      .addOperation(op)
      .setTimeout(120)
      .build();

  let tx = build(opts.operation);
  let sim = await server.simulateTransaction(tx);
  let rejection = "";
  if (rpc.Api.isSimulationError(sim)) throw new SimulationError(sim.error);

  if (opts.signAuth) {
    const unsigned = sim.result?.auth ?? [];
    const latest = (await server.getLatestLedger()).sequence;
    const withAuth = async (signer: AuthSigner) =>
      build(
        Operation.invokeHostFunction({
          func: (tx.operations[0] as Operation.InvokeHostFunction).func,
          auth: await Promise.all(
            unsigned.map(async (e) => (await signer(e, latest + 100)) ?? e),
          ),
        }),
      );

    const signedTx = await withAuth(opts.signAuth);
    const signedSim = await server.simulateTransaction(signedTx);
    if (rpc.Api.isSimulationError(signedSim)) {
      if (!opts.submitOnSimulationFailure) throw new SimulationError(signedSim.error);
      const dry = await server.simulateTransaction(
        await withAuth(opts.submitOnSimulationFailure.dryRunAuth),
      );
      if (rpc.Api.isSimulationError(dry)) throw new SimulationError(dry.error);
      tx = signedTx;
      sim = dry;
      rejection = signedSim.error;
      rejection = `${signedSim.error}\n${describeEvents(signedSim.events)}`;
      if (env("LIFEBOAT_DEBUG")) console.error(rejection);
    } else {
      tx = signedTx;
      sim = signedSim;
    }
  }

  const prepared = rpc.assembleTransaction(tx, sim).build();
  prepared.sign(source);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") {
    throw new Error(`submission rejected: ${JSON.stringify(sent.errorResult ?? sent)}`);
  }
  const final = await server.pollTransaction(sent.hash, {
    attempts: 40,
    sleepStrategy: () => 1500,
  });
  if (final.status === rpc.Api.GetTransactionStatus.SUCCESS) {
    return { hash: sent.hash, url: txUrl(sent.hash), returnValue: final.returnValue };
  }
  throw new TxFailedError(sent.hash, rejection || final.status);
}

/** Read-only call: simulate and return the result value. */
export async function read(source: string, operation: xdr.Operation): Promise<xdr.ScVal> {
  const loaded = await server.getAccount(source);
  const tx = new TransactionBuilder(loaded, {
    fee: BASE_FEE,
    networkPassphrase: NETWORK.passphrase,
  })
    .addOperation(operation)
    .setTimeout(60)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new SimulationError(sim.error);
  if (!sim.result) throw new SimulationError("no result");
  return sim.result.retval;
}

/** Flatten diagnostic events to text so contract error codes (e.g. `Error(Contract, #3)`) show. */
function describeEvents(events: unknown[] | undefined): string {
  return (events ?? [])
    .map((e) => {
      try {
        return JSON.stringify(e, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
      } catch {
        return "";
      }
    })
    .join("\n");
}

export interface Cost {
  /** Minimum resource fee, in XLM. */
  feeXlm: number;
  /** CPU instructions used. */
  instructions: number;
  /** Envelope size in bytes, signatures included. */
  bytes: number;
}

/** Simulate a call with signed auth and report what it would cost. Sends nothing. */
export async function measure(opts: { source: Keypair; operation: xdr.Operation; signAuth: AuthSigner }): Promise<Cost> {
  const loaded = await server.getAccount(opts.source.publicKey());
  const build = (op: xdr.Operation) =>
    new TransactionBuilder(new Account(opts.source.publicKey(), loaded.sequenceNumber()), {
      fee: BASE_FEE,
      networkPassphrase: NETWORK.passphrase,
    })
      .addOperation(op)
      .setTimeout(120)
      .build();
  const tx = build(opts.operation);
  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new SimulationError(sim.error);
  const latest = (await server.getLatestLedger()).sequence;
  const signed = build(
    Operation.invokeHostFunction({
      func: (tx.operations[0] as Operation.InvokeHostFunction).func,
      auth: await Promise.all((sim.result?.auth ?? []).map(async (e) => (await opts.signAuth(e, latest + 100)) ?? e)),
    }),
  );
  const s = await server.simulateTransaction(signed);
  if (rpc.Api.isSimulationError(s)) throw new SimulationError(s.error);
  const prepared = rpc.assembleTransaction(signed, s).build();
  prepared.sign(opts.source);
  return {
    feeXlm: Number(s.minResourceFee) / 1e7,
    instructions: Number((s.transactionData.build().resources as unknown as { instructions: number }).instructions),
    bytes: prepared.toEnvelope().toXDR().length,
  };
}
