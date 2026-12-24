"use client";

import { StrKey } from "@stellar/stellar-sdk";
import { useEffect, useState } from "react";

import { bottleState, claimBottle, decodeBottle, type Bottle, type BottleState } from "../../../src/bottle.js";
import { BASE } from "@/components/base";
import { FACTORY, sponsor } from "@/components/wallet/runtime";
import { Copy, ErrorNote, Qr, Receipt, short, useAction, xlmText } from "@/components/wallet/ui";
import { loadVault } from "@/components/wallet/vault";
import { BottleArt, type BottleStage } from "./bottle-art";

/** What a sender sees after casting a bottle: the link, as text, QR and a share button. */
export function BottleShare({ link, amount, note }: { link: string; amount: bigint; note: string }) {
  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  return (
    <div className="bottle-share">
      <BottleArt stage="sea" />
      <p className="ok">Your bottle is at sea with {xlmText(amount)}.</p>
      <p className="muted small">
        Send this link any way you like: chat, email, a QR on a birthday card. Whoever opens it gets the money, even with no
        wallet. Until then you can sweep it back from your wallet.
      </p>
      <Qr text={link} size={170} />
      <code className="addr-big">{link}</code>
      <div className="row-actions center">
        <Copy text={link} label="Copy link" />
        {canShare && (
          <button className="chip" onClick={() => navigator.share({ title: "A message in a bottle", text: note || `${xlmText(amount)} for you`, url: link })}>
            Share…
          </button>
        )}
      </div>
    </div>
  );
}

/** The landing page for a bottle link: shows what's inside and lets anyone pull it ashore. */
export function BottlePage() {
  const [bottle, setBottle] = useState<Bottle | null>(null);
  const [code, setCode] = useState("");
  const [state, setState] = useState<BottleState | null>(null);
  const [stage, setStage] = useState<BottleStage>("sea");
  const [hasWallet, setHasWallet] = useState(false);
  const [to, setTo] = useState("");
  const [result, setResult] = useState<{ amount: bigint; hash: string; to: string } | null>(null);
  const { busy, error, run, setError } = useAction();

  useEffect(() => {
    const c = location.hash.slice(1);
    setCode(c);
    setHasWallet(!!loadVault());
    if (!c) return setError({ text: "This link has no bottle in it." });
    try {
      const b = decodeBottle(c);
      setBottle(b);
      bottleState(FACTORY, b)
        .then((s) => {
          setState(s);
          setTimeout(() => setStage(s.amount > 0n ? "shore" : "empty"), 600);
        })
        .catch((e) => setError({ text: "Couldn't reach Stellar testnet to look inside.", detail: String(e) }));
    } catch (e) {
      setError({ text: (e as Error).message });
    }
  }, [setError]);

  const claim = (dest: string) =>
    run(async () => {
      const r = await claimBottle({ factory: FACTORY, bottle: bottle!, to: dest, relayer: await sponsor() });
      setStage("open");
      setResult({ amount: r.amount, hash: r.swept.hash, to: dest });
      setState((s) => (s ? { ...s, amount: 0n, opened: true } : s));
    });

  const mine = hasWallet ? loadVault()!.account : null;
  const full = state && state.amount > 0n;
  const validTo = StrKey.isValidEd25519PublicKey(to.trim()) || StrKey.isValidContract(to.trim());

  return (
    <section className="bottle-page">
      <p className="bracket"><i>[</i> MESSAGE IN A BOTTLE <i>]</i></p>
      <h1 className="w-title">{result ? "Pulled ashore." : state && !full ? "This bottle is empty." : "Something washed up for you."}</h1>
      <BottleArt stage={stage} amount={state ? xlmText(result?.amount ?? state.amount) : undefined} />

      {bottle && (
        <div className="bottle-card">
          {bottle.note && <blockquote>“{bottle.note}”</blockquote>}
          {!state && !error && <p className="muted">Looking inside…</p>}
          {state && (
            <p className="inside">
              {result ? (
                <>
                  <b>{xlmText(result.amount)}</b> is now in {result.to === mine ? "your Lifeboat" : short(result.to)}. <Receipt hash={result.hash} />
                </>
              ) : full ? (
                <>
                  Inside: <b>{xlmText(state.amount)}</b> on Stellar testnet. Free to open: a sponsor pays the fees.
                </>
              ) : (
                "Someone already opened it (maybe the sender took it back)."
              )}
            </p>
          )}

          {full && !result && (
            <div className="claim-ways">
              {mine ? (
                <button className="cta solid" disabled={busy} onClick={() => claim(mine)}>
                  {busy ? "Opening…" : "Open it into my Lifeboat"} <i>→</i>
                </button>
              ) : (
                <a className="cta solid" href={`${BASE}/wallet/#claim=${code}`}>
                  Open a free wallet and take it <i>→</i>
                </a>
              )}
              <details>
                <summary>Send it to another Stellar address instead</summary>
                <div className="amount">
                  <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="G… or C…" spellCheck={false} autoComplete="off" />
                  <button className="chip" disabled={busy || !validTo} onClick={() => claim(to.trim())}>Open</button>
                </div>
                <small className="muted">A G-address must already exist on testnet.</small>
              </details>
            </div>
          )}
          {result && (
            <div className="row-actions center">
              <a className="cta solid" href={`${BASE}/wallet/`}>Go to my wallet <i>→</i></a>
            </div>
          )}
        </div>
      )}
      <ErrorNote error={error} />
      <p className="muted small fine-print">
        How it works: the sender paid into a Lifeboat that doesn&apos;t exist yet. Its address is fixed by keys that travel in
        this link after the #, which your browser never sends to any server. Opening it creates that Lifeboat and pours it
        into yours. Like cash in an envelope, whoever has the link can open it.
      </p>
    </section>
  );
}

