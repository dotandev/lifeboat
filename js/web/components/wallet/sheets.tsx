"use client";

import { StrKey } from "@stellar/stellar-sdk";
import { useState } from "react";

import { cardMatches, formatXlm, needsCard, xlm, type AccountDetails, type LifeboatAccount } from "../../../src/account.js";
import { quantumKeyFromPhrase, recoveryPhrase, type QuantumKey } from "../../../src/keys.js";
import { Mode } from "../../../src/lifeboat.js";
import { MAX_NOTE, bottleAddress, encodeBottle, newBottle } from "../../../src/bottle.js";
import { BottleShare } from "@/components/bottle/bottle-page";
import { CardWords } from "./onboarding";
import { bottleLink, FACTORY, requestLink } from "./runtime";
import { Copy, duration, ErrorNote, Qr, Receipt, Sheet, short, useAction, xlmText } from "./ui";
import type { SentBottle, Vault } from "./vault";

/** Ask for the Lifeboat card when an action needs it. Resolves with the key, rejects if cancelled. */
export type NeedCard = (why: string) => Promise<QuantumKey>;

interface Common {
  acct: LifeboatAccount;
  details: AccountDetails;
  needCard: NeedCard;
  onClose: () => void;
  /** Called after a successful transaction so the dashboard refreshes. */
  onDone: (hash: string) => void;
}

const validAddress = (a: string) => StrKey.isValidEd25519PublicKey(a) || StrKey.isValidContract(a);

function parse(amount: string): bigint | null {
  try {
    const v = xlm(amount);
    return v > 0n ? v : null;
  } catch {
    return null;
  }
}

function Done({ hash, text, onClose }: { hash: string; text: string; onClose: () => void }) {
  return (
    <div className="done-note">
      <p className="ok">✓ {text}</p>
      <p className="muted">
        Recorded on Stellar testnet. <Receipt hash={hash} />
      </p>
      <button className="cta solid" onClick={onClose}>Done <i>✓</i></button>
    </div>
  );
}

// ------------------------------------------------------------------ send / receive

export function SendSheet({ acct, details, needCard, onClose, onDone, onBottle, prefill }: Common & { onBottle: (b: SentBottle | null, code?: string) => void; prefill?: { to?: string; amount?: string; note?: string } }) {
  const [mode, setMode] = useState<"address" | "bottle">("address");
  const [to, setTo] = useState(prefill?.to ?? "");
  const [amount, setAmount] = useState(prefill?.amount ?? "");
  const [note, setNote] = useState("");
  const [hash, setHash] = useState("");
  const [cast, setCast] = useState<{ link: string; amount: bigint; note: string } | null>(null);
  const { busy, error, run } = useAction();
  const value = parse(amount);
  const toOk = mode === "bottle" || validAddress(to.trim());
  const card = value !== null && needsCard(details, value);
  const tooMuch = value !== null && value > details.balance;

  const send = () =>
    run(async () => {
      const c = card ? await needCard(details.effectiveMode === Mode.Classic ? "This is over today's limit for Face ID." : "Your account is in quantum-safe mode.") : undefined;
      if (mode === "bottle") {
        const b = newBottle(note);
        const code = encodeBottle(b);
        const address = bottleAddress(FACTORY, b);
        // Remember the bottle before paying into it, so a crash can never lose the link.
        onBottle({ code, address, amount: value!.toString(), note: b.note, sentAt: Date.now() });
        let tx;
        try {
          tx = await acct.send(address, value!, { card: c });
        } catch (e) {
          onBottle(null, code); // never paid into: forget it
          throw e;
        }
        setCast({ link: bottleLink(code), amount: value!, note: b.note });
        onDone(tx.hash);
        return;
      }
      const tx = await acct.send(to.trim(), value!, { card: c });
      setHash(tx.hash);
      onDone(tx.hash);
    });

  if (cast) return <Sheet title="Message in a bottle" onClose={onClose}><BottleShare {...cast} /></Sheet>;
  if (hash) return <Sheet title="Send" onClose={onClose}><Done hash={hash} text={`Sent ${xlmText(value!)} to ${short(to.trim())}.`} onClose={onClose} /></Sheet>;
  return (
    <Sheet title="Send" onClose={onClose}>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={mode === "address"} className={mode === "address" ? "on" : ""} onClick={() => setMode("address")}>To an address</button>
        <button role="tab" aria-selected={mode === "bottle"} className={mode === "bottle" ? "on" : ""} onClick={() => setMode("bottle")}>As a bottle link 🍾</button>
      </div>
      {mode === "address" ? (
        <label className="field">
          <span>To</span>
          <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="G… or C… address" spellCheck={false} autoComplete="off" autoFocus />
          {to && !validAddress(to.trim()) && <small className="bad">That isn&apos;t a Stellar address.</small>}
          {validAddress(to.trim()) && to.trim() === acct.id && <small className="bad">That&apos;s your own account.</small>}
        </label>
      ) : (
        <>
          <p className="sub">
            Send money to anyone, even someone with no wallet: you get a link, they open it and the money is theirs. Like cash in
            an envelope, whoever holds the link can open it.
          </p>
          <label className="field">
            <span>A note <small>(optional, travels inside the link only)</small></span>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={MAX_NOTE} placeholder="Happy birthday! 🎂" />
          </label>
        </>
      )}
      <label className="field">
        <span>
          Amount <small>(you have {xlmText(details.balance)})</small>
        </span>
        <div className="amount">
          <input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" inputMode="decimal" autoComplete="off" />
          <b>XLM</b>
          <button className="chip" onClick={() => setAmount(formatXlm(details.balance).replace(/,/g, ""))}>Max</button>
        </div>
      </label>
      {prefill?.note && mode === "address" && <p className="signal">Note from the request: “{prefill.note}”</p>}
      {value !== null && !tooMuch && (
        <p className={`signal ${card ? "warn" : "fine"}`}>
          {card
            ? details.effectiveMode === Mode.Classic
              ? `Over today's Face ID limit (${xlmText(details.capLeft ?? 0n)} left). Your Lifeboat card signs this one too.`
              : "Your account is in quantum-safe mode: your Lifeboat card signs every payment."
            : details.capLeft !== null
              ? `Within today's Face ID limit (${xlmText(details.capLeft)} left). Fee: paid for you.`
              : "Face ID signs it. Fee: paid for you."}
        </p>
      )}
      {tooMuch && <p className="signal bad">That&apos;s more than you have.</p>}
      <ErrorNote error={error} />
      <div className="row-actions">
        <button className="cta solid" disabled={busy || !toOk || !value || tooMuch || (mode === "address" && to.trim() === acct.id)} onClick={send}>
          {busy ? (mode === "bottle" ? "Corking…" : "Sending…") : mode === "bottle" ? `Cast a bottle${value ? ` with ${xlmText(value)}` : ""}` : `Send${value ? ` ${xlmText(value)}` : ""}`} <i>→</i>
        </button>
      </div>
    </Sheet>
  );
}

export function ReceiveSheet({ account, onClose, onTopUp }: { account: string; onClose: () => void; onTopUp: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const [ask, setAsk] = useState(false);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const link = requestLink(account, parse(amount) ? amount.trim() : undefined, note.trim() || undefined);
  return (
    <Sheet title="Receive" onClose={onClose}>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={!ask} className={!ask ? "on" : ""} onClick={() => setAsk(false)}>My account number</button>
        <button role="tab" aria-selected={ask} className={ask ? "on" : ""} onClick={() => setAsk(true)}>Request an amount</button>
      </div>
      {!ask ? (
        <div className="receive">
          <Qr text={account} />
          <p className="muted">Anyone can pay this account from any Stellar wallet or exchange that supports contract addresses.</p>
          <code className="addr-big">{account}</code>
          <div className="row-actions center">
            <Copy text={account} label="Copy account number" />
            <button className="chip" disabled={busy} onClick={() => run(onTopUp)}>
              {busy ? "Asking friendbot…" : "Get 100 test XLM"}
            </button>
          </div>
        </div>
      ) : (
        <div className="receive">
          <p className="muted">A link (or QR) that opens Send in the payer&apos;s Lifeboat, already filled in. Splitting dinner? Send it to the table.</p>
          <div className="two">
            <label className="field">
              <span>Amount</span>
              <div className="amount"><input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="12.50" inputMode="decimal" /><b>XLM</b></div>
            </label>
            <label className="field">
              <span>What for</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={80} placeholder="Pizza 🍕" />
            </label>
          </div>
          <Qr text={link} size={170} />
          <code className="addr-big">{link}</code>
          <div className="row-actions center"><Copy text={link} label="Copy request link" /></div>
        </div>
      )}
      <ErrorNote error={error} />
    </Sheet>
  );
}

// ------------------------------------------------------------------ protection settings

export function LimitSheet({ acct, details, needCard, onClose, onDone }: Common) {
  const [amount, setAmount] = useState(details.classicLimit !== null ? formatXlm(details.classicLimit).replace(/,/g, "") : "50");
  const [hash, setHash] = useState("");
  const { busy, error, run } = useAction();
  const value = parse(amount);
  const save = (limit: bigint | null) =>
    run(async () => {
      const tx = await acct.setDailyCap(limit, await needCard("Changing the daily limit needs your Lifeboat card."));
      setHash(tx.hash);
      onDone(tx.hash);
    });
  if (hash) return <Sheet title="Daily limit" onClose={onClose}><Done hash={hash} text="Daily limit saved on-chain." onClose={onClose} /></Sheet>;
  return (
    <Sheet title="Daily limit" onClose={onClose}>
      <p className="sub">
        Like a bank card limit. Face ID alone can move at most this much per day. Anything bigger needs your card too, so a
        thief who copies your everyday key (or a quantum computer that forges it quietly) can only take this much.
      </p>
      <div className="presets">
        {["20", "50", "200", "1000"].map((p) => (
          <button key={p} className={`chip${amount === p ? " on" : ""}`} onClick={() => setAmount(p)}>{p} XLM</button>
        ))}
      </div>
      <label className="field">
        <span>Per day</span>
        <div className="amount">
          <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
          <b>XLM</b>
        </div>
      </label>
      <ErrorNote error={error} />
      <div className="row-actions">
        {details.classicLimit !== null && (
          <button className="link danger" disabled={busy} onClick={() => save(null)}>Remove the limit</button>
        )}
        <button className="cta solid" disabled={busy || !value} onClick={() => save(value)}>{busy ? "Saving…" : "Save limit"} <i>→</i></button>
      </div>
    </Sheet>
  );
}

const WAITS = [
  { label: "10 minutes (try it out)", s: 600 },
  { label: "2 days", s: 2 * 86_400 },
  { label: "7 days", s: 7 * 86_400 },
  { label: "30 days", s: 30 * 86_400 },
];

export function FamilySheet({ acct, details, needCard, onClose, onDone }: Common) {
  const g = details.guardians;
  const [people, setPeople] = useState<string[]>(g ? g.guardians : ["", "", ""]);
  const [threshold, setThreshold] = useState(g?.threshold ?? 2);
  const [wait, setWait] = useState(g?.delaySeconds ?? 7 * 86_400);
  const [hash, setHash] = useState("");
  const { busy, error, run } = useAction();
  const list = people.map((p) => p.trim()).filter(Boolean);
  const valid = list.length > 0 && list.every(validAddress) && new Set(list).size === list.length && !list.includes(acct.id);
  const save = (clear = false) =>
    run(async () => {
      const card = await needCard("Choosing your family helpers needs your Lifeboat card.");
      const tx = clear ? await acct.clearGuardians(card) : await acct.setGuardians(list, Math.min(threshold, list.length), wait, card);
      setHash(tx.hash);
      onDone(tx.hash);
    });
  if (hash) return <Sheet title="Family helpers" onClose={onClose}><Done hash={hash} text="Family helpers saved on-chain." onClose={onClose} /></Sheet>;
  return (
    <Sheet title="Family helpers" onClose={onClose} wide>
      <p className="sub">
        If you lose your card, people you trust can approve a new one. It only takes effect after a waiting period, and you
        can cancel it at any time with the card you still have, so nobody can quietly take over.
      </p>
      {people.map((p, i) => (
        <label className="field" key={i}>
          <span>Helper {i + 1} <small>their Stellar address (G… or a Lifeboat C…)</small></span>
          <div className="amount">
            <input value={p} onChange={(e) => setPeople((xs) => xs.map((x, j) => (j === i ? e.target.value : x)))} spellCheck={false} autoComplete="off" placeholder="G…" />
            {people.length > 1 && <button className="chip" onClick={() => setPeople((xs) => xs.filter((_, j) => j !== i))} aria-label={`Remove helper ${i + 1}`}>×</button>}
          </div>
          {p.trim() && !validAddress(p.trim()) && <small className="bad">Not a Stellar address.</small>}
        </label>
      ))}
      {people.length < 5 && <button className="link" onClick={() => setPeople((xs) => [...xs, ""])}>+ Add a helper</button>}
      <div className="two">
        <label className="field">
          <span>How many must agree</span>
          <select value={threshold} onChange={(e) => setThreshold(Number(e.target.value))}>
            {Array.from({ length: Math.max(1, list.length) }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>{n} of {Math.max(1, list.length)}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Waiting period</span>
          <select value={wait} onChange={(e) => setWait(Number(e.target.value))}>
            {[...WAITS, ...(WAITS.some((w) => w.s === wait) ? [] : [{ label: duration(wait), s: wait }])].map((w) => (
              <option key={w.s} value={w.s}>{w.label}</option>
            ))}
          </select>
        </label>
      </div>
      <p className="muted small">
        After a quantum break, helpers must use quantum-safe accounts too (a Lifeboat), or the contract ignores them.
      </p>
      <ErrorNote error={error} />
      <div className="row-actions">
        {g && <button className="link danger" disabled={busy} onClick={() => save(true)}>Remove all helpers</button>}
        <button className="cta solid" disabled={busy || !valid} onClick={() => save()}>{busy ? "Saving…" : "Save helpers"} <i>→</i></button>
      </div>
    </Sheet>
  );
}

const SILENCES = [
  { label: "1 hour (try it out)", s: 3600 },
  { label: "6 months", s: 182 * 86_400 },
  { label: "1 year", s: 365 * 86_400 },
  { label: "2 years", s: 730 * 86_400 },
];

export function HeirSheet({ acct, details, needCard, onClose, onDone }: Common) {
  const [heir, setHeir] = useState(details.heir?.heir ?? "");
  const [after, setAfter] = useState(details.heir?.inactiveSeconds ?? 365 * 86_400);
  const [hash, setHash] = useState("");
  const { busy, error, run } = useAction();
  const ok = validAddress(heir.trim()) && heir.trim() !== acct.id;
  const save = (remove = false) =>
    run(async () => {
      const tx = await acct.setHeir(remove ? null : heir.trim(), remove ? 0 : after, await needCard("Naming an heir needs your Lifeboat card."));
      setHash(tx.hash);
      onDone(tx.hash);
    });
  if (hash) return <Sheet title="If something happens to me" onClose={onClose}><Done hash={hash} text="Saved on-chain." onClose={onClose} /></Sheet>;
  return (
    <Sheet title="If something happens to me" onClose={onClose}>
      <p className="sub">
        Name someone to inherit the account. Every time you sign anything, a silence clock resets. If you go quiet for the
        whole period, they can take over with their own keys. While you&apos;re active, they can&apos;t touch it.
      </p>
      <label className="field">
        <span>Heir&apos;s Stellar address</span>
        <input value={heir} onChange={(e) => setHeir(e.target.value)} placeholder="G… or C…" spellCheck={false} autoComplete="off" />
      </label>
      <label className="field">
        <span>Take over after I&apos;ve been inactive for</span>
        <select value={after} onChange={(e) => setAfter(Number(e.target.value))}>
          {[...SILENCES, ...(SILENCES.some((w) => w.s === after) ? [] : [{ label: duration(after), s: after }])].map((w) => (
            <option key={w.s} value={w.s}>{w.label}</option>
          ))}
        </select>
      </label>
      <ErrorNote error={error} />
      <div className="row-actions">
        {details.heir && <button className="link danger" disabled={busy} onClick={() => save(true)}>Remove heir</button>}
        <button className="cta solid" disabled={busy || !ok} onClick={() => save()}>{busy ? "Saving…" : "Save heir"} <i>→</i></button>
      </div>
    </Sheet>
  );
}

export function SecuritySheet({ acct, details, needCard, onClose, onDone }: Common) {
  const locked = details.effectiveMode === Mode.PqOnly;
  const [choice, setChoice] = useState<Mode>(details.mode);
  const [confirm, setConfirm] = useState("");
  const [hash, setHash] = useState("");
  const { busy, error, run } = useAction();
  const apply = () =>
    run(async () => {
      const card = await needCard("Changing the security level needs your Lifeboat card.");
      const tx = choice === Mode.PqOnly ? await acct.declareEmergency(card) : await acct.setMode(choice, card);
      setHash(tx.hash);
      onDone(tx.hash);
    });
  if (hash) return <Sheet title="Security level" onClose={onClose}><Done hash={hash} text="Security level changed on-chain." onClose={onClose} /></Sheet>;
  if (locked)
    return (
      <Sheet title="Security level" onClose={onClose}>
        <p className="sub">
          Your account is locked to quantum-safe mode{details.lockdown?.startsWith("Canary") ? " because a quantum alarm went off" : " (you declared an emergency)"}.
          Every payment and setting needs your Lifeboat card. This can&apos;t be undone, by design: not even a thief with
          your phone can switch it back.
        </p>
      </Sheet>
    );
  const opts = [
    { m: Mode.Classic, t: "Everyday", d: "Face ID pays, up to your daily limit. Your card is for settings, big payments and Q-day." },
    { m: Mode.Hybrid, t: "Maximum", d: "Every payment needs Face ID and your card. For savings you rarely touch." },
    { m: Mode.PqOnly, t: "Emergency lock", d: "Phone stolen, or news of a quantum breakthrough? Lock to the card only, for good." },
  ];
  return (
    <Sheet title="Security level" onClose={onClose}>
      <div className="radio-cards">
        {opts.map((o) => (
          <label key={o.m} className={`${choice === o.m ? "on" : ""}${o.m === Mode.PqOnly ? " danger" : ""}`}>
            <input type="radio" name="mode" checked={choice === o.m} onChange={() => setChoice(o.m)} />
            <b>{o.t}{details.mode === o.m && <small> · current</small>}</b>
            <span>{o.d}</span>
          </label>
        ))}
      </div>
      {choice === Mode.PqOnly && (
        <label className="field">
          <span>This can&apos;t be undone. Type LOCK to confirm.</span>
          <input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
        </label>
      )}
      <ErrorNote error={error} />
      <div className="row-actions">
        <button className="cta solid" disabled={busy || choice === details.mode || (choice === Mode.PqOnly && confirm !== "LOCK")} onClick={apply}>
          {busy ? "Saving…" : choice === Mode.PqOnly ? "Lock my account" : "Change level"} <i>→</i>
        </button>
      </div>
    </Sheet>
  );
}

// ------------------------------------------------------------------ the card

export function CardPrompt({ account, why, onCard, onClose }: { account: string; why: string; onCard: (k: QuantumKey, keep: boolean) => void; onClose: () => void }) {
  const [phrase, setPhrase] = useState("");
  const [keep, setKeep] = useState(false);
  const { busy, error, run } = useAction();
  const count = phrase.trim() ? phrase.trim().split(/\s+/).length : 0;
  const check = () =>
    run(async () => {
      const k = await quantumKeyFromPhrase(phrase).catch(() => {
        throw new Error("Those words aren't a valid card. Check the spelling and order.");
      });
      if (!(await cardMatches(account, k))) throw new Error("This card belongs to a different account.");
      onCard(k, keep);
    });
  return (
    <Sheet title="Your Lifeboat card" onClose={onClose}>
      <p className="sub">{why} Type the 24 words. They stay in this tab: only a signature leaves it.</p>
      <label className="field">
        <span>The 24 words, in order {count > 0 && <small>({count}/24)</small>}</span>
        <textarea rows={4} value={phrase} onChange={(e) => setPhrase(e.target.value)} spellCheck={false} autoComplete="off" autoFocus />
      </label>
      <label className="check">
        <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
        <span>Remember it in this browser <small>(testnet convenience)</small></span>
      </label>
      <ErrorNote error={error} />
      <div className="row-actions">
        <button className="cta solid" disabled={busy || count !== 24} onClick={check}>{busy ? "Checking…" : "Use my card"} <i>→</i></button>
      </div>
    </Sheet>
  );
}

export function CardSheet({ vault, card, onForget, onClose }: { vault: Vault; card: QuantumKey | null; onForget: () => void; onClose: () => void }) {
  const [words, setWords] = useState<string[] | null>(null);
  return (
    <Sheet title="Lifeboat card" onClose={onClose} wide>
      {card ? (
        <>
          <p className="sub">A copy of your card is kept in this browser. For real money you&apos;d keep it on paper only.</p>
          {words ? (
            <CardWords words={words} account={vault.account} />
          ) : (
            <button className="cta" onClick={async () => setWords(await recoveryPhrase(card))}>Show the 24 words <i>👁</i></button>
          )}
          <div className="row-actions">
            {words && <button className="cta" onClick={() => window.print()}>Print <i>⎙</i></button>}
            <button className="link danger" onClick={onForget}>Forget the copy on this device</button>
          </div>
        </>
      ) : (
        <p className="sub">
          Your card isn&apos;t stored on this device. Good: that&apos;s the safest place for it. When an action needs it,
          the wallet asks you to type the 24 words.
        </p>
      )}
    </Sheet>
  );
}

export type SheetName = "send" | "receive" | "limit" | "family" | "heir" | "security" | "card";
