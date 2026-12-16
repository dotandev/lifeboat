/** Small helpers for building the ScVals Lifeboat's contracts expect. */
import { Address, nativeToScVal, xdr } from "@stellar/stellar-sdk";

export const bytes = (b: Uint8Array) => xdr.ScVal.scvBytes(b);
export const addr = (a: string) => new Address(a).toScVal();
export const sym = (s: string) => xdr.ScVal.scvSymbol(s);
export const str = (s: string) => xdr.ScVal.scvString(s);
export const u32 = (n: number) => xdr.ScVal.scvU32(n);
export const vec = (items: xdr.ScVal[]) => xdr.ScVal.scvVec(items);

/** A `#[contracttype]` enum variant with one value, e.g. `CanaryKey::Ed25519(bytes)`. */
export const variant = (name: string, value: xdr.ScVal) => vec([sym(name), value]);

/** A `#[contracttype]` struct: a map keyed by field-name symbols, sorted. */
export function struct(fields: Record<string, xdr.ScVal>): xdr.ScVal {
  const keys = Object.keys(fields).sort();
  return xdr.ScVal.scvMap(
    keys.map((k) => new xdr.ScMapEntry({ key: sym(k), val: fields[k] })),
  );
}

/** `Option<T>`: `None` is void. */
export const option = (v: xdr.ScVal | undefined) => v ?? xdr.ScVal.scvVoid();

export function i128(n: bigint): xdr.ScVal {
  const mask = (1n << 64n) - 1n;
  const v = BigInt.asUintN(128, n);
  return xdr.ScVal.scvI128(
    new xdr.Int128Parts({ hi: BigInt.asIntN(64, v >> 64n), lo: v & mask }),
  );
}

export const u64 = (n: number | bigint) => nativeToScVal(BigInt(n), { type: "u64" });
