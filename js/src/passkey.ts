/**
 * Passkeys (WebAuthn, ES256 / secp256r1) as a Lifeboat everyday key.
 *
 * - `browserPasskey` makes and uses a real platform passkey (Face ID, Touch ID, Windows Hello,
 *   a security key) through `navigator.credentials`.
 * - `softwarePasskey` produces byte-for-byte the same kind of assertion from a key in memory. The
 *   CLI drill uses it, and so does the drill's quantum attacker, who can forge a passkey signature
 *   without anyone's finger.
 *
 * The contract checks: user-present flag, `type == "webauthn.get"`, `challenge ==
 * base64url(signature payload)`, then secp256r1 over `authenticatorData || sha256(clientDataJSON)`.
 */
import { p256 } from "@noble/curves/nist.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { xdr } from "@stellar/stellar-sdk";

import { concat, randomBytes, utf8 } from "./bytes.js";
import type { ClassicSigner } from "./keys.js";
import { bytes, struct, variant } from "./scval.js";

export const base64url = (b: Uint8Array): string => {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

/** The contract's `ClassicSignature::Passkey(WebAuthn { .. })`. */
export function webAuthnScVal(authenticatorData: Uint8Array, clientDataJSON: Uint8Array, signature: Uint8Array): xdr.ScVal {
  return variant(
    "Passkey",
    struct({
      authenticator_data: bytes(authenticatorData),
      client_data_json: bytes(clientDataJSON),
      signature: bytes(signature),
    }),
  );
}

const passkeyKeyScVal = (pk: Uint8Array) => variant("Passkey", bytes(pk));

/** A passkey whose private key sits in memory. Same wire format as a real authenticator. */
export function softwarePasskey(
  secretKey: Uint8Array = p256.utils.randomSecretKey(),
  origin = "https://dotandev.github.io",
): ClassicSigner & { secretKey: Uint8Array } {
  const publicKey = p256.getPublicKey(secretKey, false);
  const rpIdHash = sha256(utf8(new URL(origin).hostname));
  return {
    kind: "Passkey",
    secretKey,
    publicKey,
    label: "passkey (software authenticator)",
    keyScVal: () => passkeyKeyScVal(publicKey),
    sign: async (payload) => {
      const authenticatorData = concat(rpIdHash, new Uint8Array([0x05, 0, 0, 0, 1])); // UP | UV
      const clientDataJSON = utf8(
        JSON.stringify({ type: "webauthn.get", challenge: base64url(payload), origin, crossOrigin: false }),
      );
      const signed = concat(authenticatorData, sha256(clientDataJSON));
      const signature = p256.sign(signed, secretKey); // sha256 prehash, compact, low-S
      return webAuthnScVal(authenticatorData, clientDataJSON, signature);
    },
  };
}

/** DER ECDSA signature → compact r||s, with s normalized to the low half (the host requires it). */
export function derToCompactLowS(der: Uint8Array): Uint8Array {
  const sig = p256.Signature.fromBytes(der, "der");
  const normalized = sig.hasHighS() ? new p256.Signature(sig.r, p256.Point.CURVE().n - sig.s) : sig;
  return normalized.toBytes("compact");
}

/** Uncompressed P-256 point from a SubjectPublicKeyInfo (what `getPublicKey()` returns). */
export function spkiToRaw(spki: Uint8Array): Uint8Array {
  const raw = spki.slice(spki.length - 65);
  if (raw[0] !== 0x04) throw new Error("not an uncompressed P-256 key");
  return raw;
}

export interface StoredPasskey {
  credentialId: string;
  publicKey: string;
}

/** Create a new platform passkey for Lifeboat in this browser. */
export async function createBrowserPasskey(name = "Lifeboat demo"): Promise<StoredPasskey> {
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: randomBytes(32),
      rp: { name: "Lifeboat" },
      user: { id: randomBytes(16), name, displayName: name },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }], // ES256 only: what Soroban verifies
      authenticatorSelection: { residentKey: "preferred", userVerification: "preferred" },
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error("passkey creation was cancelled");
  const res = cred.response as AuthenticatorAttestationResponse;
  const spki = res.getPublicKey();
  if (!spki || res.getPublicKeyAlgorithm() !== -7) throw new Error("authenticator did not give an ES256 key");
  return { credentialId: base64url(new Uint8Array(cred.rawId)), publicKey: base64url(spkiToRaw(new Uint8Array(spki))) };
}

const fromBase64url = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

/** Sign Lifeboat authorizations with a passkey in this browser (one prompt per signature). */
export function browserPasskey(stored: StoredPasskey, onPrompt?: () => void): ClassicSigner {
  const publicKey = fromBase64url(stored.publicKey);
  return {
    kind: "Passkey",
    publicKey,
    label: "passkey (this device)",
    keyScVal: () => passkeyKeyScVal(publicKey),
    sign: async (payload) => {
      onPrompt?.();
      const cred = (await navigator.credentials.get({
        publicKey: {
          challenge: new Uint8Array(payload),
          allowCredentials: [{ type: "public-key", id: fromBase64url(stored.credentialId) }],
          userVerification: "preferred",
          timeout: 60_000,
        },
      })) as PublicKeyCredential | null;
      if (!cred) throw new Error("passkey signature was cancelled");
      const res = cred.response as AuthenticatorAssertionResponse;
      return webAuthnScVal(
        new Uint8Array(res.authenticatorData),
        new Uint8Array(res.clientDataJSON),
        derToCompactLowS(new Uint8Array(res.signature)),
      );
    },
  };
}
