/**
 * The Lifeboat factory: create accounts for people who hold no XLM.
 *
 * An account's address is fixed by its keys (see contracts/factory), so the app can show it,
 * and friends can pay into it, before it exists. Creating it needs nobody's signature, so a fee
 * sponsor can do it on the owner's behalf without being trusted with anything.
 */
import { sha256 } from "@noble/hashes/sha2.js";
import { Address, Keypair, Operation, StrKey, scValToNative, xdr } from "@stellar/stellar-sdk";

import { concat, randomBytes, utf8 } from "./bytes.js";

import type { LifeboatKeys } from "./keys.js";
import type { Mode } from "./lifeboat.js";
import { NETWORK, invoke, scanEvents, type TxResult } from "./network.js";
import { addr, bytes, u32, vec } from "./scval.js";

export const FACTORY_WASM_NAME = "lifeboat_factory";

/** Deploy a factory that hands out `lifeboatWasm` accounts watching `canaries`. */
export async function deployFactory(p: {
  source: Keypair;
  factoryWasm: Uint8Array;
  lifeboatWasm: Uint8Array;
  canaries: string[];
}): Promise<{ id: string; tx: TxResult }> {
  const tx = await invoke({
    source: p.source,
    operation: Operation.createCustomContract({
      address: new Address(p.source.publicKey()),
      wasmHash: p.factoryWasm,
      salt: randomBytes(32),
      constructorArgs: [bytes(p.lifeboatWasm), vec(p.canaries.map(addr))],
    }),
  });
  return { id: Address.fromScVal(tx.returnValue!).toString(), tx };
}

const be32 = (n: number) => new Uint8Array([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);

/** sha256(xdr(ClassicKey) || pq_key || mode), exactly as the factory computes it. */
export function accountSalt(keys: LifeboatKeys, mode: Mode): Uint8Array {
  return sha256(concat(keys.everyday.keyScVal().toXDR(), keys.pq.publicKey, be32(mode)));
}

/**
 * The address the factory gives these keys, computed offline: the network's standard contract
 * address derivation (`HashIdPreimage::ContractId`) with the factory as deployer.
 */
export function predictAccount(factory: string, keys: LifeboatKeys, mode: Mode): string {
  const preimage = xdr.HashIdPreimage.envelopeTypeContractId(
    new xdr.HashIdPreimageContractId({
      networkId: sha256(utf8(NETWORK.passphrase)) as unknown as Buffer,
      contractIdPreimage: xdr.ContractIdPreimage.contractIdPreimageFromAddress(
        new xdr.ContractIdPreimageFromAddress({
          address: new Address(factory).toScAddress(),
          salt: accountSalt(keys, mode) as unknown as Buffer,
        }),
      ),
    }),
  );
  return StrKey.encodeContract(sha256(preimage.toXDR()) as unknown as Buffer);
}

/** The factory's `create` call, ready for any fee payer or sponsor to submit. */
export function createAccountOp(factory: string, keys: LifeboatKeys, mode: Mode): xdr.Operation {
  return Operation.invokeContractFunction({
    contract: factory,
    function: "create",
    args: [keys.everyday.keyScVal(), bytes(keys.pq.publicKey), u32(mode)],
  });
}

/** Lifeboats this factory opened since `fromLedger` (default: as far back as RPC remembers). */
export async function accountsOpened(factory: string, fromLedger = 0): Promise<{ account: string; ledger: number; at: string }[]> {
  const { events } = await scanEvents([{ type: "contract", contractIds: [factory] }], { fromLedger });
  return events
    .map((e) => ({ topics: e.topic.map((t) => scValToNative(t) as unknown), e }))
    .filter(({ topics }) => topics[0] === "created")
    .map(({ topics, e }) => ({ account: String(topics[1]), ledger: e.ledger, at: e.ledgerClosedAt }));
}
