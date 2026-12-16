/** Offline tests: sponsor policy, address prediction, SEP-43 wallet. `npm test`. No network. */
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { Address, Asset, Keypair, Networks, Operation, StrKey, scValToNative, xdr } from "@stellar/stellar-sdk";
import assert from "node:assert/strict";
import { test } from "node:test";

import { accountSalt, createAccountOp, predictAccount } from "./factory.js";
import { ML_DSA_CONTEXT, generateKeys } from "./keys.js";
import { Mode } from "./lifeboat.js";
import { softwarePasskey } from "./passkey.js";
import { addr, i128 } from "./scval.js";
import { SponsorRefused, inspectOperation } from "./sponsor.js";
import { lifeboatWallet } from "./wallet.js";

const FACTORY = StrKey.encodeContract(Buffer.alloc(32, 9));
const XLM = Asset.native().contractId(Networks.TESTNET);
const someone = Keypair.random().publicKey();

const transfer = (from: string) => ({ contract: XLM, function: "transfer", args: [addr(from), addr(someone), i128(1n)] });

function withAuth(op: xdr.Operation, auth: xdr.SorobanAuthorizationEntry[]): xdr.Operation {
  const body = op.body;
  assert(body.type === "invokeHostFunction");
  return Operation.invokeHostFunction({ func: body.invokeHostFunctionOp.hostFunction, auth });
}

const rootInvocation = () =>
  new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(XLM).toScAddress(),
        functionName: "transfer",
        args: [],
      }),
    ),
    subInvocations: [],
  });

function addressEntry(who: string): xdr.SorobanAuthorizationEntry {
  return new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(
      new xdr.SorobanAddressCredentials({
        address: new Address(who).toScAddress(),
        nonce: xdr.Int64.fromString("1"),
        signatureExpirationLedger: 100,
        signature: xdr.ScVal.scvVoid(),
      }),
    ),
    rootInvocation: rootInvocation(),
  });
}

const sourceEntry = () =>
  new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
    rootInvocation: rootInvocation(),
  });

test("predicted addresses are stable and bound to the keys", () => {
  const keys = generateKeys(softwarePasskey());
  const a = predictAccount(FACTORY, keys, Mode.Classic);
  assert.equal(a, predictAccount(FACTORY, keys, Mode.Classic));
  assert.ok(StrKey.isValidContract(a));
  assert.notEqual(a, predictAccount(FACTORY, keys, Mode.Hybrid));
  assert.notEqual(a, predictAccount(FACTORY, generateKeys(softwarePasskey()), Mode.Classic));
  assert.notEqual(a, predictAccount(StrKey.encodeContract(Buffer.alloc(32, 8)), keys, Mode.Classic));
  assert.equal(accountSalt(keys, Mode.Classic).length, 32);
});

test("sponsor accepts the factory's create with no signatures", () => {
  const op = createAccountOp(FACTORY, generateKeys(), Mode.Classic);
  assert.deepEqual(inspectOperation(op, FACTORY), { kind: "create", contract: FACTORY, fn: "create", signers: [] });
});

test("sponsor accepts a call signed by a contract account", () => {
  const lifeboat = StrKey.encodeContract(Buffer.alloc(32, 1));
  const op = withAuth(Operation.invokeContractFunction(transfer(lifeboat)), [addressEntry(lifeboat)]);
  assert.deepEqual(inspectOperation(op, FACTORY).signers, [lifeboat]);
});

test("sponsor refuses anything that needs its own signature", () => {
  const op = withAuth(Operation.invokeContractFunction(transfer(someone)), [sourceEntry()]);
  assert.throws(() => inspectOperation(op, FACTORY), SponsorRefused);
});

test("sponsor refuses unsigned calls other than create", () => {
  assert.throws(() => inspectOperation(Operation.invokeContractFunction(transfer(someone)), FACTORY), /nothing for a Lifeboat to sign/);
});

test("sponsor refuses payments, uploads and deployments", () => {
  assert.throws(
    () => inspectOperation(Operation.payment({ destination: someone, asset: Asset.native(), amount: "1" }), FACTORY),
    SponsorRefused,
  );
  assert.throws(() => inspectOperation(Operation.uploadContractWasm({ wasm: Buffer.alloc(8) }), FACTORY), SponsorRefused);
});

test("SEP-43 signAuthEntry returns the contract's Signatures value", async () => {
  const keys = generateKeys(softwarePasskey());
  const account = StrKey.encodeContract(Buffer.alloc(32, 2));
  const wallet = lifeboatWallet({ account, keys, use: { classic: true, quantum: true } });
  const preimage = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
    new xdr.HashIdPreimageSorobanAuthorization({
      networkId: sha256(new TextEncoder().encode(Networks.TESTNET)) as never,
      nonce: xdr.Int64.fromString("7"),
      signatureExpirationLedger: 1000,
      invocation: rootInvocation(),
    }),
  ).toXDR("base64");
  const res = await wallet.signAuthEntry(preimage, { networkPassphrase: Networks.TESTNET });
  assert.ok("signedAuthEntry" in res);
  assert.equal(res.signerAddress, account);
  const sig = scValToNative(xdr.ScVal.fromXDR(res.signedAuthEntry, "base64")) as { classic: unknown[]; ml_dsa: Uint8Array };
  assert.equal(sig.classic[0], "Passkey");
  const payload = sha256(Uint8Array.from(Buffer.from(preimage, "base64")));
  assert.ok(ml_dsa65.verify(sig.ml_dsa, payload, keys.pq.publicKey, { context: ML_DSA_CONTEXT }));
});

test("SEP-43 errors: wrong network, wrong address, bad XDR, declined, messages", async () => {
  const keys = generateKeys();
  const account = StrKey.encodeContract(Buffer.alloc(32, 3));
  const wallet = lifeboatWallet({ account, keys, approve: async () => false });
  const code = (r: object) => (r as { error?: { code: number } }).error?.code;
  assert.equal(code(await wallet.signAuthEntry("AAAA", { networkPassphrase: Networks.PUBLIC })), -3);
  assert.equal(code(await wallet.signAuthEntry("AAAA", { address: someone })), -3);
  assert.equal(code(await wallet.signAuthEntry("not xdr")), -3);
  assert.equal(code(await wallet.signMessage("hi")), -3);
  const preimage = xdr.HashIdPreimage.envelopeTypeSorobanAuthorization(
    new xdr.HashIdPreimageSorobanAuthorization({
      networkId: Buffer.alloc(32) as never,
      nonce: xdr.Int64.fromString("1"),
      signatureExpirationLedger: 1,
      invocation: rootInvocation(),
    }),
  ).toXDR("base64");
  assert.equal(code(await wallet.signAuthEntry(preimage)), -4);
  assert.deepEqual(await wallet.getAddress(), { address: account });
});
