/**
 * Lifeboat as a standard Stellar wallet.
 *
 * - `lifeboatWallet(...)` implements the SEP-43 wallet interface (getAddress, getNetwork,
 *   signAuthEntry, signTransaction, signMessage), the shape Stellar Wallets Kit and dapps expect.
 * - Its `authorizeEntry` plugs into any stellar-sdk generated contract client:
 *
 *       const tx = await someContract.transfer({ from: lifeboat, ... }, { publicKey: sponsor });
 *       await tx.signAuthEntries({ address: lifeboat, authorizeEntry: wallet.authorizeEntry });
 *
 * so a dapp that already works with contract accounts works with Lifeboat unchanged.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { Operation, TransactionBuilder, xdr, type Transaction } from "@stellar/stellar-sdk";

import type { LifeboatKeys } from "./keys.js";
import { credentialAddress, lifeboatSigner, signatures, type SignWith } from "./lifeboat.js";
import { NETWORK, server } from "./network.js";
import type { Relayer } from "./sponsor.js";

/** SEP-43 error codes. */
export interface Sep43Error {
  message: string;
  code: -1 | -2 | -3 | -4;
  ext?: string[];
}

const fail = (code: Sep43Error["code"], message: string, ext?: string[]) => ({ error: { code, message, ext } });

const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export function lifeboatWallet(p: {
  account: string;
  keys: LifeboatKeys;
  /** Which keys sign. Default: the everyday key alone. */
  use?: SignWith;
  /** If set, `signTransaction(xdr, { submit: true })` has this sponsor pay and submit. */
  relayer?: Relayer;
  /** Ask the owner before signing. Resolve false to refuse (SEP-43 code -4). */
  approve?: (what: string) => Promise<boolean>;
}) {
  const use = p.use ?? { classic: true };
  const signer = lifeboatSigner(p.account, p.keys, use);
  const approve = p.approve ?? (async () => true);
  const wrongNetwork = (opts?: { networkPassphrase?: string }) =>
    opts?.networkPassphrase && opts.networkPassphrase !== NETWORK.passphrase;
  const wrongAddress = (opts?: { address?: string }) => opts?.address && opts.address !== p.account;

  /** Sign this account's auth entries inside one invoke operation; leaves the others alone. */
  async function signOperation(op: xdr.Operation, validUntil: number): Promise<{ op: xdr.Operation; signed: number }> {
    const body = op.body;
    if (body.type !== "invokeHostFunction") return { op, signed: 0 };
    let signed = 0;
    const auth = await Promise.all(
      body.invokeHostFunctionOp.auth.map(async (e) => {
        if (credentialAddress(e) !== p.account) return e;
        signed++;
        return (await signer(e, validUntil)) ?? e;
      }),
    );
    return { op: Operation.invokeHostFunction({ func: body.invokeHostFunctionOp.hostFunction, auth }), signed };
  }

  return {
    async getAddress() {
      return { address: p.account };
    },

    async getNetwork() {
      return { network: NETWORK.name.toUpperCase(), networkPassphrase: NETWORK.passphrase };
    },

    /**
     * SEP-43 `signAuthEntry`: takes a `HashIdPreimage` (ENVELOPE_TYPE_SOROBAN_AUTHORIZATION) in
     * base64 XDR, returns the account's signature value (the contract's `Signatures` ScVal) in
     * base64 XDR. A contract account's "signature" is that ScVal, not raw Ed25519 bytes.
     */
    async signAuthEntry(preimageXdr: string, opts?: { networkPassphrase?: string; address?: string }) {
      if (wrongNetwork(opts)) return fail(-3, "Lifeboat is on testnet.");
      if (wrongAddress(opts)) return fail(-3, `This wallet signs for ${p.account} only.`);
      let preimage: xdr.HashIdPreimage;
      try {
        preimage = xdr.HashIdPreimage.fromXDR(preimageXdr, "base64");
      } catch {
        return fail(-3, "Not an authorization preimage.", ["invalid XDR"]);
      }
      if (preimage.type !== "envelopeTypeSorobanAuthorization") {
        return fail(-3, "Not a Soroban authorization preimage.");
      }
      if (!(await approve("authorization entry"))) return fail(-4, "The owner declined.");
      const payload = sha256(fromBase64(preimageXdr));
      const sig = await signatures(p.keys, use, payload);
      return { signedAuthEntry: sig.toXDR("base64"), signerAddress: p.account };
    },

    /**
     * SEP-43 `signTransaction`: signs this account's auth entries in the transaction. A contract
     * account cannot sign the envelope itself; the fee payer does. With `submit: true` and a
     * relayer, the relayer pays, signs the envelope and submits.
     */
    async signTransaction(
      txXdr: string,
      opts?: { networkPassphrase?: string; address?: string; submit?: boolean },
    ) {
      if (wrongNetwork(opts)) return fail(-3, "Lifeboat is on testnet.");
      if (wrongAddress(opts)) return fail(-3, `This wallet signs for ${p.account} only.`);
      let tx: Transaction;
      try {
        tx = TransactionBuilder.fromXDR(txXdr, NETWORK.passphrase) as Transaction;
      } catch {
        return fail(-3, "Invalid transaction XDR.");
      }
      if (tx.operations.length !== 1 || tx.operations[0].type !== "invokeHostFunction") {
        return fail(-3, "Lifeboat signs Soroban contract calls (one invokeHostFunction operation).");
      }
      if (!(await approve("transaction"))) return fail(-4, "The owner declined.");
      const ihf = tx.operations[0] as Operation.InvokeHostFunction;
      const latest = await server.getLatestLedger();
      const { op, signed } = await signOperation(
        Operation.invokeHostFunction({ func: ihf.func, auth: ihf.auth ?? [] }),
        latest.sequence + 100,
      );
      if (!signed) return fail(-3, "Nothing in this transaction needs this account's signature.");
      if (opts?.submit) {
        if (!p.relayer) return fail(-3, "No sponsor configured to submit.");
        try {
          const res = await p.relayer.submit(op);
          return { signedTxXdr: txXdr, signerAddress: p.account, hash: res.hash };
        } catch (e) {
          return fail(-2, (e as Error).message);
        }
      }
      const out = TransactionBuilder.cloneFrom(tx).clearOperations().addOperation(op).build();
      return { signedTxXdr: out.toXDR(), signerAddress: p.account };
    },

    /** Arbitrary messages are not signed: use SEP-45 web auth to prove control of the account. */
    async signMessage(_message: string) {
      return fail(-3, "Lifeboat proves ownership with SEP-45 web auth, not message signatures.");
    },

    /** Drop-in for stellar-sdk's `authorizeEntry`, for `AssembledTransaction.signAuthEntries`. */
    authorizeEntry: async (
      entry: xdr.SorobanAuthorizationEntry,
      _signer: unknown,
      validUntilLedgerSeq: number,
    ): Promise<xdr.SorobanAuthorizationEntry> => (await signer(entry, validUntilLedgerSeq)) ?? entry,
  };
}

export type LifeboatWallet = ReturnType<typeof lifeboatWallet>;
