"use client";

import { useEffect, useState } from "react";

import { bottleState, claimBottle, decodeBottle, type BottleState } from "../../../src/bottle.js";
import { bottleLink, FACTORY, sponsor } from "@/components/wallet/runtime";
import { Copy, ErrorNote, Receipt, Sheet, timeAgo, useAction, xlmText } from "@/components/wallet/ui";
import type { SentBottle } from "@/components/wallet/vault";
import { BottleArt, type BottleStage } from "./bottle-art";

/** Bottles this wallet sent: still at sea (share again, or sweep back) or opened. */
export function BottlesPanel({ bottles, account, onSwept }: { bottles: SentBottle[]; account: string; onSwept: (code: string) => void }) {
  const [states, setStates] = useState<Record<string, BottleState | "error">>({});
  const [sweeping, setSweeping] = useState<string | null>(null);
  const { error, run } = useAction();

  // Check every bottle now and every 10 s, so "on its way" turns into "at sea", and "at sea"
  // into "opened" while the owner watches.
  useEffect(() => {
    let live = true;
    const check = () => {
      for (const b of bottles)
        bottleState(FACTORY, decodeBottle(b.code))
          .then((s) => live && setStates((x) => ({ ...x, [b.code]: s })))
          .catch(() => live && setStates((x) => (x[b.code] ? x : { ...x, [b.code]: "error" })));
    };
    check();
    const t = setInterval(check, 10_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [bottles]);

  if (!bottles.length) return null;
  const sweep = (b: SentBottle) =>
    run(async () => {
      setSweeping(b.code);
      try {
        await claimBottle({ factory: FACTORY, bottle: decodeBottle(b.code), to: account, relayer: await sponsor() });
        setStates((x) => ({ ...x, [b.code]: { address: b.address, amount: 0n, opened: true } }));
        onSwept(b.code);
      } finally {
        setSweeping(null);
      }
    });

  return (
    <section className="panel bottles">
      <header>
        <h3>Bottles at sea</h3>
        <span className="muted small">Money you sent as links</span>
      </header>
      <ul className="tx-list">
        {[...bottles].reverse().map((b) => {
          const s = states[b.code];
          const atSea = s && s !== "error" && s.amount > 0n;
          // Never created and empty: the payment into it hasn't landed yet.
          const onItsWay = s && s !== "error" && s.amount === 0n && !s.opened;
          return (
            <li key={b.code} className={atSea ? "sea" : "opened"}>
              <span className="arrow" aria-hidden="true">🍾</span>
              <div>
                <b>{b.note ? `“${b.note}”` : "A bottle"}</b>
                <small>
                  Cast {timeAgo(new Date(b.sentAt).toISOString())} ·{" "}
                  {!s ? "checking…" : s === "error" ? "couldn't check" : atSea ? "still at sea" : onItsWay ? "on its way…" : b.sweptBack ? "you took it back" : "opened ✓"}
                </small>
              </div>
              <div className="bottle-acts">
                <span className="amt">{xlmText(BigInt(b.amount))}</span>
                {atSea && (
                  <>
                    <Copy text={bottleLink(b.code)} label="Copy link" />
                    <button className="chip" disabled={sweeping !== null} onClick={() => sweep(b)}>
                      {sweeping === b.code ? "Sweeping…" : "Sweep back"}
                    </button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <ErrorNote error={error} />
    </section>
  );
}

/** Someone opened a bottle link with a wallet already in this browser: pull it in. */
export function ClaimSheet({ code, account, onClose, onDone }: { code: string; account: string; onClose: () => void; onDone: () => void }) {
  const [state, setState] = useState<BottleState | null>(null);
  const [stage, setStage] = useState<BottleStage>("sea");
  const [hash, setHash] = useState("");
  const { busy, error, run, setError } = useAction();
  const bottle = (() => {
    try {
      return decodeBottle(code);
    } catch {
      return null;
    }
  })();

  useEffect(() => {
    if (!bottle) return setError({ text: "This bottle link is damaged." });
    bottleState(FACTORY, bottle)
      .then((s) => {
        setState(s);
        setTimeout(() => setStage(s.amount > 0n ? "shore" : "empty"), 500);
      })
      .catch((e) => setError({ text: "Couldn't look inside.", detail: String(e) }));
    // decode once per code
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  const claim = () =>
    run(async () => {
      const r = await claimBottle({ factory: FACTORY, bottle: bottle!, to: account, relayer: await sponsor() });
      setStage("open");
      setHash(r.swept.hash);
      onDone();
    });

  return (
    <Sheet title="Message in a bottle" onClose={onClose}>
      <BottleArt stage={stage} amount={state ? xlmText(state.amount) : undefined} />
      {bottle?.note && <blockquote className="bottle-quote">“{bottle.note}”</blockquote>}
      {state && (
        <p className="sub">
          {hash ? (
            <>
              Pulled ashore: it&apos;s in your Lifeboat. <Receipt hash={hash} />
            </>
          ) : state.amount > 0n ? (
            <>Inside: <b>{xlmText(state.amount)}</b>. Free to open: the sponsor pays the fees.</>
          ) : (
            "This bottle is empty: someone already opened it."
          )}
        </p>
      )}
      <ErrorNote error={error} />
      <div className="row-actions">
        {hash || (state && state.amount === 0n) ? (
          <button className="cta solid" onClick={onClose}>Done <i>✓</i></button>
        ) : (
          <button className="cta solid" disabled={busy || !state} onClick={claim}>{busy ? "Opening…" : "Pull it ashore"} <i>→</i></button>
        )}
      </div>
    </Sheet>
  );
}
