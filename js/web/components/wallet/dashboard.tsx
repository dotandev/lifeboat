"use client";

import type { AccountDetails, Activity } from "../../../src/account.js";
import { Mode } from "../../../src/lifeboat.js";
import { BASE } from "@/components/base";
import type { SheetName } from "./sheets";
import { ContractLink, Copy, duration, Receipt, short, timeAgo, xlmText } from "./ui";
import type { Vault } from "./vault";

interface Props {
  vault: Vault;
  details: AccountDetails | null;
  activity: Activity[];
  loadingActivity: boolean;
  cardOnDevice: boolean;
  open: (s: SheetName) => void;
  onCancelRecovery: () => void;
  onRefresh: () => void;
}

const MODE_NAME: Record<Mode, string> = {
  [Mode.Classic]: "Everyday",
  [Mode.Hybrid]: "Maximum",
  [Mode.PqOnly]: "Quantum-safe lock",
};

function Item({ ok, title, body, action, onAction, tone }: { ok: boolean | "warn"; title: string; body: React.ReactNode; action?: string; onAction?: () => void; tone?: "alarm" }) {
  return (
    <li className={`prot ${ok === true ? "ok" : ok === "warn" ? "warn" : "todo"}${tone ? ` ${tone}` : ""}`}>
      <span className="dot" aria-hidden="true">{ok === true ? "✓" : ok === "warn" ? "!" : "·"}</span>
      <div>
        <b>{title}</b>
        <p>{body}</p>
      </div>
      {action && (
        <button className="chip" onClick={onAction}>
          {action}
        </button>
      )}
    </li>
  );
}

function Score({ n, of }: { n: number; of: number }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <div className="score" aria-label={`Protection ${n} of ${of}`}>
      <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
        <circle cx="32" cy="32" r={r} className="track" />
        <circle cx="32" cy="32" r={r} className="fill" strokeDasharray={`${(c * n) / of} ${c}`} transform="rotate(-90 32 32)" />
      </svg>
      <b>
        {n}/{of}
      </b>
    </div>
  );
}

export function Dashboard({ vault, details: d, activity, loadingActivity, cardOnDevice, open, onCancelRecovery, onRefresh }: Props) {
  const tripped = d?.alarms.find((a) => a.tripped);
  const locked = d?.effectiveMode === Mode.PqOnly;
  const bounty = d?.alarms.reduce((s, a) => s + a.bounty.reduce((t, b) => t + b.amount, 0n), 0n) ?? 0n;
  const now = Date.now() / 1000;
  const checks = d ? [true, vault.cardBackedUp, d.classicLimit !== null, !!d.guardians, !!d.heir] : [];
  const score = checks.filter(Boolean).length;

  return (
    <div className="dash">
      {locked && (
        <div className="banner alarm" role="alert">
          <b>{tripped ? "A quantum alarm went off." : "Emergency lock is on."}</b>
          <span>
            Your account switched itself to quantum-safe mode: old keys no longer work, and every payment needs your Lifeboat
            card. Your money is safe.
          </span>
        </div>
      )}
      {d?.recovery && (
        <div className="banner warn" role="alert">
          <b>Someone started recovering your account.</b>
          <span>
            {d.recovery.approvers.length} helper{d.recovery.approvers.length === 1 ? "" : "s"} approved a new card. It takes over{" "}
            {d.recovery.readyAt > now ? `in ${duration(Math.ceil(d.recovery.readyAt - now))}` : "now, once anyone finishes it"}. Not you?
          </span>
          <button className="cta solid" onClick={onCancelRecovery}>Cancel it <i>✕</i></button>
        </div>
      )}

      <div className="dash-grid">
        <section className="panel balance">
          <p className="label">Balance</p>
          <p className="big-bal">{d ? xlmText(d.balance) : <span className="skeleton">0000 XLM</span>}</p>
          <div className="acct-line">
            <span className="mono">{short(vault.account)}</span>
            <Copy text={vault.account} />
            <ContractLink id={vault.account}>explorer ↗</ContractLink>
          </div>
          <div className="actions">
            <button className="act" onClick={() => open("send")} disabled={!d}><i>↑</i>Send</button>
            <button className="act" onClick={() => open("receive")}><i>↓</i>Receive</button>
            <button className="act" onClick={() => open("security")} disabled={!d}><i>⛨</i>Security</button>
          </div>
          {d && (
            <dl className="facts">
              <div><dt>Unlocks with</dt><dd>{vault.everyday.kind === "passkey" ? "Face ID / fingerprint (passkey)" : "Browser key"}</dd></div>
              <div><dt>Security level</dt><dd>{MODE_NAME[d.effectiveMode as Mode]}</dd></div>
              <div><dt>Fees</dt><dd>Paid by the sponsor</dd></div>
              <div><dt>Last signature</dt><dd>{timeAgo(d.lastActive)}</dd></div>
            </dl>
          )}
        </section>

        <section className="panel protection">
          <header>
            <div>
              <p className="label">Your protection</p>
              <h3>{!d ? "Checking…" : score === 5 ? "Fully protected." : `${5 - score} thing${5 - score === 1 ? "" : "s"} left to set up.`}</h3>
            </div>
            {d && <Score n={score} of={5} />}
          </header>
          {d ? (
            <ul className="prots">
              <Item
                ok={tripped ? "warn" : true}
                tone={tripped ? "alarm" : undefined}
                title={tripped ? "Quantum alarm: went off" : "Quantum alarm: quiet"}
                body={
                  <>
                    Watching {d.alarms.length} public canaries with {xlmText(bounty)} in bounties. <a href={`${BASE}/status/`}>Live status →</a>
                  </>
                }
              />
              <Item
                ok={vault.cardBackedUp ? true : "warn"}
                title="Lifeboat card"
                body={
                  vault.cardBackedUp
                    ? cardOnDevice
                      ? "Written down. A copy is also kept in this browser (testnet convenience)."
                      : "Written down, and kept off this device."
                    : "You skipped checking that you wrote it down."
                }
                action="Manage"
                onAction={() => open("card")}
              />
              <Item
                ok={d.classicLimit !== null}
                title="Daily Face ID limit"
                body={
                  d.classicLimit !== null ? (
                    <>
                      {xlmText(d.classicLimit)} a day · {xlmText(d.classicSpent)} used today
                      <span className="meter"><i style={{ width: `${Math.min(100, Number((d.classicSpent * 100n) / (d.classicLimit || 1n)))}%` }} /></span>
                    </>
                  ) : (
                    "Not set: anyone with your everyday key could move everything."
                  )
                }
                action={d.classicLimit !== null ? "Change" : "Set up"}
                onAction={() => open("limit")}
              />
              <Item
                ok={!!d.guardians}
                title="Family helpers"
                body={
                  d.guardians
                    ? `${d.guardians.threshold} of ${d.guardians.guardians.length} can approve a new card, after ${duration(d.guardians.delaySeconds)}.`
                    : "Not set: losing your card would mean losing settings access."
                }
                action={d.guardians ? "Change" : "Set up"}
                onAction={() => open("family")}
              />
              <Item
                ok={!!d.heir}
                title="If something happens to me"
                body={
                  d.heir
                    ? `${short(d.heir.heir)} inherits after ${duration(d.heir.inactiveSeconds)} of silence. Your clock reset ${timeAgo(d.lastActive)}.`
                    : "No heir named."
                }
                action={d.heir ? "Change" : "Set up"}
                onAction={() => open("heir")}
              />
            </ul>
          ) : (
            <p className="muted">Reading your account from Stellar testnet…</p>
          )}
        </section>
      </div>

      <section className="panel activity">
        <header>
          <h3>Activity</h3>
          <button className="chip" onClick={onRefresh} disabled={loadingActivity}>{loadingActivity ? "Checking…" : "Refresh"}</button>
        </header>
        {activity.length === 0 ? (
          <p className="muted">{loadingActivity ? "Looking for payments…" : "No payments yet. Use Receive to get some test XLM."}</p>
        ) : (
          <ul className="tx-list">
            {activity.map((a) => (
              <li key={`${a.tx}:${a.direction}:${a.counterparty}`} className={a.direction}>
                <span className="arrow" aria-hidden="true">{a.direction === "in" ? "↓" : "↑"}</span>
                <div>
                  <b>{a.direction === "in" ? "Received from" : "Sent to"} <span className="mono">{short(a.counterparty)}</span></b>
                  <small>{timeAgo(a.at)} · <Receipt hash={a.tx} /></small>
                </div>
                <span className="amt">{a.direction === "in" ? "+" : "−"}{xlmText(a.amount)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
