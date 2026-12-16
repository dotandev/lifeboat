/**
 * Lifeboat account client: deploy an account, sign its authorizations with its everyday key
 * (Ed25519 or a passkey) and/or ML-DSA-65, move money, manage the account, and read its state.
 */
import {
  Address,
  Asset,
  Keypair,
  Operation,
  authorizeEntry,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { randomBytes } from "./bytes.js";

import { type ClassicSigner, type LifeboatKeys, NO_CLASSIC_SIGNATURE, signQuantum } from "./keys.js";
import { NETWORK, invoke, read, type AuthSigner, type InvokeOptions, type TxResult } from "./network.js";
import { addr, bytes, i128, option, struct, u32, vec } from "./scval.js";


export enum Mode {
  Classic = 0,
  Hybrid = 1,
  PqOnly = 2,
}

/** Contract error codes, as defined in contracts/lifeboat/src/lib.rs. */
export const LIFEBOAT_ERRORS: Record<number, string> = {
  1: "MissingSignature",
  2: "ClassicSignatureRequired",
  3: "QuantumSignatureRequired",
  4: "QuantumLocked",
  5: "TooManyCanaries",
  6: "UnknownCanary",
  7: "UnsupportedContext",
  8: "WrongClassicScheme",
  9: "BadWebAuthn",
  10: "SpendingLimitExceeded",
  11: "InvalidLimit",
  12: "OwnerStillActive",
  13: "InvalidGuardians",
  14: "NotEnoughGuardians",
  15: "NoRecovery",
  16: "RecoveryNotReady",
  17: "NoHeir",
  18: "ClassicalHelperAfterQDay",
};

export const nativeXlm = () => Asset.native().contractId(NETWORK.passphrase);

export async function deployLifeboat(p: {
  source: Keypair;
  wasmHash: Uint8Array;
  keys: LifeboatKeys;
  mode: Mode;
  canaries: string[];
}): Promise<{ id: string; tx: TxResult }> {
  const tx = await invoke({
    source: p.source,
    operation: Operation.createCustomContract({
      address: new Address(p.source.publicKey()),
      wasmHash: p.wasmHash,
      salt: randomBytes(32),
      constructorArgs: [
        p.keys.everyday.keyScVal(),
        bytes(p.keys.pq.publicKey),
        u32(p.mode),
        vec(p.canaries.map(addr)),
      ],
    }),
  });
  return { id: Address.fromScVal(tx.returnValue!).toString(), tx };
}

/** Which keys sign a Lifeboat authorization. */
export interface SignWith {
  /** `true` signs with the owner's everyday key; a signer signs with that key instead (a forger). */
  classic?: boolean | ClassicSigner;
  quantum?: boolean;
}

export function credentialAddress(entry: xdr.SorobanAuthorizationEntry): string | null {
  const c = entry.credentials as unknown as {
    type: string;
    address?: { address: xdr.ScAddress };
    addressV2?: { address: xdr.ScAddress };
  };
  const inner =
    c.type === "sorobanCredentialsAddress"
      ? c.address
      : c.type === "sorobanCredentialsAddressV2"
        ? c.addressV2
        : undefined;
  return inner ? Address.fromScAddress(inner.address).toString() : null;
}

/**
 * Auth signer for one Lifeboat account. Attaches a `Signatures { classic, ml_dsa }` struct, the
 * shape `__check_auth` expects, signed by the chosen keys over the host's signature payload.
 */
export function lifeboatSigner(accountId: string, keys: LifeboatKeys, use: SignWith): AuthSigner {
  return async (entry, validUntil) => {
    if (credentialAddress(entry) !== accountId) return null;
    return authorizeEntry(
      entry,
      async (_preimage, payload) => ({ signatureScVal: await signatures(keys, use, payload) }),
      validUntil,
      NETWORK.passphrase,
    );
  };
}

/** The contract's `Signatures { classic, ml_dsa }` over a 32-byte signature payload. */
export async function signatures(keys: LifeboatKeys, use: SignWith, payload: Uint8Array): Promise<xdr.ScVal> {
  const classic = use.classic === true ? keys.everyday : use.classic || undefined;
  return struct({
    classic: classic ? await classic.sign(payload) : NO_CLASSIC_SIGNATURE,
    ml_dsa: option(use.quantum ? bytes(signQuantum(keys.pq, payload)) : undefined),
  });
}

type Extra = Pick<InvokeOptions, "submitOnSimulationFailure">;

/** Pay `amount` (stroops) of `token` from a Lifeboat account. */
export function transfer(p: {
  feePayer: Keypair;
  account: string;
  signer: AuthSigner;
  token: string;
  to: string;
  amount: bigint;
} & Extra): Promise<TxResult> {
  return invoke({
    source: p.feePayer,
    operation: Operation.invokeContractFunction({
      contract: p.token,
      function: "transfer",
      args: [addr(p.account), addr(p.to), i128(p.amount)],
    }),
    signAuth: p.signer,
    submitOnSimulationFailure: p.submitOnSimulationFailure,
  });
}

/** Call one of the account's own management functions (needs the ML-DSA key). */
export function manage(p: {
  feePayer: Keypair;
  account: string;
  signer: AuthSigner;
  fn: "set_mode" | "set_classic_limit" | "set_guardians" | "set_heir" | "cancel_recovery" | "declare_emergency" | "rotate_classic_key" | "rotate_pq_key" | "add_canary" | "remove_canary";
  args?: xdr.ScVal[];
} & Extra): Promise<TxResult> {
  return invoke({
    source: p.feePayer,
    operation: Operation.invokeContractFunction({
      contract: p.account,
      function: p.fn,
      args: p.args ?? [],
    }),
    signAuth: p.signer,
    submitOnSimulationFailure: p.submitOnSimulationFailure,
  });
}

/** Fund a Lifeboat from a classic account (the classic account signs as tx source). */
export function deposit(p: { from: Keypair; account: string; token: string; amount: bigint }) {
  return invoke({
    source: p.from,
    operation: Operation.invokeContractFunction({
      contract: p.token,
      function: "transfer",
      args: [addr(p.from.publicKey()), addr(p.account), i128(p.amount)],
    }),
  });
}

export interface LifeboatStatus {
  id: string;
  mode: Mode;
  effectiveMode: Mode;
  lockdown: string | null;
  canaries: string[];
  balance: bigint;
  /** Daily cap on what the classical key alone may move of the token, if set. */
  classicLimit: bigint | null;
  /** What the classical key alone has moved of the token today. */
  classicSpent: bigint;
}

const view = (contract: string, fn: string, args: xdr.ScVal[] = []) =>
  Operation.invokeContractFunction({ contract, function: fn, args });

export async function lifeboatStatus(viewer: string, id: string, token = nativeXlm()): Promise<LifeboatStatus> {
  const [mode, eff, lock, canaries, balance, limit, spent] = await Promise.all([
    read(viewer, view(id, "mode")),
    read(viewer, view(id, "effective_mode")),
    read(viewer, view(id, "lockdown")),
    read(viewer, view(id, "canaries")),
    read(viewer, view(token, "balance", [addr(id)])),
    read(viewer, view(id, "classic_limit", [addr(token)])),
    read(viewer, view(id, "classic_spent", [addr(token)])),
  ]);
  const l = scValToNative(lock) as [string, string?] | undefined;
  return {
    id,
    mode: scValToNative(mode) as Mode,
    effectiveMode: scValToNative(eff) as Mode,
    lockdown: l ? (l[1] ? `${l[0]}(${l[1]})` : l[0]) : null,
    canaries: scValToNative(canaries) as string[],
    balance: scValToNative(balance) as bigint,
    classicLimit: (scValToNative(limit) as bigint | undefined) ?? null,
    classicSpent: scValToNative(spent) as bigint,
  };
}

/** Pull a readable Lifeboat error out of a simulation error string, if there is one. */
export function explainError(message: string): string {
  const m =
    message.match(/Error\(Contract, #(\d+)\)/) ?? message.match(/"error":\{"contract":(\d+)\}/);
  if (m) return `${LIFEBOAT_ERRORS[Number(m[1])] ?? "contract error"} (#${m[1]})`;
  if (/ed25519|ml_dsa|signature/i.test(message)) return "invalid signature";
  return message.split("\n")[0].slice(0, 160);
}
