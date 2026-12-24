"use client";

import { useEffect, useState } from "react";

import { formatXlm } from "../../../src/account.js";
import { canaryEvents, type CanaryEvent } from "../../../src/canary.js";
import { accountsOpened } from "../../../src/factory.js";
import { contractUrl, txUrl } from "../../../src/network.js";
import deployments from "../../../../deployments/testnet.json";
import { BASE } from "@/components/base";
import { Copy, short, timeAgo } from "@/components/wallet/ui";
import { CANARY_IDS, useAlarm } from "./use-alarm";

const FACTORY = deployments.factory!.id;

function Snippet({ label, code }: { label: string; code: string }) {
  return (
    <div className="snippet">
      <header>
        <span>{label}</span>
        <Copy text={code} label="Copy" />
      </header>
      <pre>{code}</pre>
    </div>
  );
}

export function StatusPage() {
  const { alarm, error, checking, check } = useAlarm();
  const [events, setEvents] = useState<CanaryEvent[] | null>(null);
  const [opened, setOpened] = useState<{ account: string; at: string }[] | null>(null);
  const [origin, setOrigin] = useState("https://dotandev.github.io");
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    setOrigin(location.origin);
    canaryEvents(CANARY_IDS).then(setEvents, () => setEvents([]));
    accountsOpened(FACTORY).then((o) => setOpened(o.reverse()), () => setOpened([]));
  }, []);

  const widget = `${origin}${BASE}/widget/`;
  const total = alarm?.canaries.reduce((n, c) => n + c.bounty.reduce((m, b) => m + b.amount, 0n), 0n) ?? 0n;
  const tripped = alarm?.tripped;

  return (
    <>
      <section className={`alarm-hero ${!alarm ? "wait" : tripped ? "tripped" : "quiet"}`}>
        <p className="bracket"><i>[</i> QUANTUM ALARM · LIVE ON STELLAR TESTNET <i>]</i></p>
        <div className="verdict">
          <span className="beacon" aria-hidden="true" />
          <h1>{!alarm ? (error ? "Can't reach Stellar right now." : "Checking the canaries…") : tripped ? "Q-day: a canary fell." : "Q-day: not yet."}</h1>
        </div>
        <p className="lede">
          {tripped
            ? "Someone forged a signature for a key nobody holds. Every Lifeboat watching these canaries now refuses classical signatures."
            : `Two keys that nobody holds guard a ${alarm ? formatXlm(total) : "…"} XLM bounty. The first quantum computer that can forge a classical signature can take it, and in doing so rings this bell for every Lifeboat on the network.`}
        </p>
        <p className="muted small">
          {alarm ? <>Checked {timeAgo(alarm.checkedAt.toISOString())} · re-checks every 30 s · </> : null}
          <button className="linkish" onClick={() => void check()} disabled={checking}>
            {checking ? "checking…" : "check now"}
          </button>
        </p>
      </section>

      <section className="canary-grid">
        {(alarm?.canaries ?? deployments.canaries.map(() => null)).map((c, i) => {
          const d = deployments.canaries[i];
          return (
            <article key={d.id} className={`panel canary-card ${c?.tripped ? "fell" : ""}`}>
              <header>
                <h3>{d.scheme === "Secp256r1" ? "P-256 canary" : "Ed25519 canary"}</h3>
                <span className={`pill ${c ? (c.tripped ? "bad" : "ok") : ""}`}>{!c ? "…" : c.tripped ? "fell" : "standing"}</span>
              </header>
              <p className="muted small">
                {d.scheme === "Secp256r1" ? "The curve behind passkeys, Face ID and most hardware keys." : "The curve behind every classic Stellar account."}
              </p>
              <dl>
                <dt>Bounty</dt>
                <dd><b>{c ? `${c.bounty.map((b) => formatXlm(b.amount)).join(" + ")} XLM` : "…"}</b></dd>
                <dt>Public key</dt>
                <dd><code>{c ? `${c.publicKeyHex.slice(0, 18)}…${c.publicKeyHex.slice(-8)}` : "…"}</code></dd>
                <dt>Nobody has the private key</dt>
                <dd>
                  {!c ? "…" : c.verified ? (
                    <span className="ok">✓ re-derived in your browser from the sentence below</span>
                  ) : (
                    <span className="bad">✗ doesn&apos;t match the sentence</span>
                  )}
                </dd>
                <dt>Seed sentence</dt>
                <dd><q>{d.seed}</q></dd>
                {c?.trip && (
                  <>
                    <dt>Claimed by</dt>
                    <dd>{short(c.trip.recipient)} at ledger {c.trip.ledger}</dd>
                  </>
                )}
              </dl>
              <a className="small" href={contractUrl(d.id)} target="_blank" rel="noreferrer">Contract on stellar.expert ↗</a>
            </article>
          );
        })}
      </section>

      <section className="two-col">
        <div className="panel">
          <header><h3>Recent canary activity</h3><span className="muted small">last ~7 days</span></header>
          {!events ? <p className="muted">Reading events…</p> : !events.length ? (
            <p className="muted">Quiet week: no new deposits and no claims. (RPC keeps about 7 days of events; the bounties were funded before that.)</p>
          ) : (
            <ul className="tx-list">
              {events.slice(0, 8).map((e) => (
                <li key={e.tx + e.kind}>
                  <span className="arrow">{e.kind === "tripped" ? "🚨" : "+"}</span>
                  <div><b>{e.kind === "tripped" ? "Canary claimed" : "Bounty added"}</b><small>{short(e.who)} · {timeAgo(e.at)}</small></div>
                  <a href={txUrl(e.tx)} target="_blank" rel="noreferrer">{e.amount ? `${formatXlm(e.amount)} XLM` : "tx"} ↗</a>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="panel">
          <header><h3>Lifeboats opened this week</h3><span className="muted small">via the factory</span></header>
          {!opened ? <p className="muted">Counting…</p> : (
            <>
              <p className="big-count">{opened.length}</p>
              <ul className="opened-list">
                {opened.slice(0, 6).map((o) => (
                  <li key={o.account}><a href={contractUrl(o.account)} target="_blank" rel="noreferrer">{short(o.account)}</a> <small className="muted">{timeAgo(o.at)}</small></li>
                ))}
              </ul>
            </>
          )}
          <a className="cta solid small-cta" href={`${BASE}/wallet/`}>Open yours, free <i>→</i></a>
        </div>
      </section>

      <section className="embed" id="embed">
        <p className="bracket"><i>[</i> PUT THE ALARM ON YOUR SITE <i>]</i></p>
        <h2 className="w-title small">Anyone can listen for Q-day.</h2>
        <p className="lede">
          Wallets, exchanges, block explorers, a status page: show the alarm with one line of HTML, read it from JavaScript, or
          make your own contract refuse classical keys the moment a canary falls.
        </p>
        <div className="embed-grid">
          <div className="widget-preview">
            <div className="tabs" role="tablist">
              <button role="tab" aria-selected={theme === "light"} className={theme === "light" ? "on" : ""} onClick={() => setTheme("light")}>Light</button>
              <button role="tab" aria-selected={theme === "dark"} className={theme === "dark" ? "on" : ""} onClick={() => setTheme("dark")}>Dark</button>
            </div>
            <div className={`frame-bg ${theme}`}>
              <iframe key={theme} src={`${BASE}/widget/?theme=${theme}`} title="Quantum alarm widget" width="340" height="120" />
            </div>
          </div>
          <div className="snippets">
            <Snippet label="HTML" code={`<iframe src="${widget}?theme=${theme}"\n  width="340" height="120" style="border:0"\n  title="Quantum alarm"></iframe>`} />
            <Snippet
              label="JavaScript (lifeboat SDK)"
              code={`import { quantumAlarm } from "lifeboat/js/src/index.js";\n\nconst alarm = await quantumAlarm([\n${CANARY_IDS.map((id) => `  "${id}",`).join("\n")}\n]);\nif (alarm.tripped) lockEverything();`}
            />
            <Snippet
              label="Rust (any Soroban contract)"
              code={`#[contractclient(name = "CanaryClient")]\npub trait Canary { fn tripped(env: Env) -> bool; }\n\nif CanaryClient::new(&env, &canary).tripped() {\n    panic_with_error!(&env, Error::QuantumLocked);\n}`}
            />
            <Snippet label="Watchtower (terminal, Slack, Discord)" code={`cd js && WATCH_WEBHOOK_URL=https://hooks.slack.com/... npm run watch`} />
          </div>
        </div>
      </section>
    </>
  );
}
