"use client";

import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { useMemo, useState } from "react";

import { LifeboatAccount, addressFor, cardMatches, isDeployed, openAccount } from "../../../src/account.js";
import { toHex } from "../../../src/bytes.js";
import { quantumKey, quantumKeyFromPhrase, recoveryPhrase, type QuantumKey } from "../../../src/keys.js";
import { createBrowserPasskey } from "../../../src/passkey.js";
import { addTestXlm, everydaySigner, FACTORY, hasPasskeys, latestLedger, sponsor } from "./runtime";
import { ErrorNote, Receipt, useAction } from "./ui";
import type { EverydayKey, Vault } from "./vault";

type Done = (v: Vault) => void;

export function Welcome({ onDone }: { onDone: Done }) {
  const [mode, setMode] = useState<"pick" | "new" | "restore">("pick");
  if (mode === "new") return <NewWallet onDone={onDone} onBack={() => setMode("pick")} />;
  if (mode === "restore") return <Restore onDone={onDone} onBack={() => setMode("pick")} />;
  return (
    <section className="welcome">
      <p className="bracket"><i>[</i> YOUR WALLET <i>]</i></p>
      <h1 className="w-title">A wallet that sees quantum computers coming.</h1>
      <p className="sub">
        Pay with Face ID. Keep a paper card in a drawer. If anyone ever breaks today&apos;s crypto, your account locks itself
        to the card before they can touch it. Free to open: no crypto, no fees. Stellar testnet.
      </p>
      <div className="choices">
        <button className="choice main" onClick={() => setMode("new")}>
          <b>Open a new wallet</b>
          <span>About a minute. Face ID or fingerprint, and a 24-word card you write down.</span>
          <i>→</i>
        </button>
        <button className="choice" onClick={() => setMode("restore")}>
          <b>I have a Lifeboat card</b>
          <span>New phone or lost passkey? Your card moves the account to this device.</span>
          <i>→</i>
        </button>
      </div>
    </section>
  );
}

/** Make the everyday key: a passkey, or a key in this browser on devices without passkeys. */
async function makeEveryday(kind: "passkey" | "device"): Promise<EverydayKey> {
  if (kind === "passkey") return { kind: "passkey", ...(await createBrowserPasskey("My Lifeboat wallet")) };
  return { kind: "device", seed: toHex(Keypair.random().rawSecretKey()) };
}

function KeyChoice({ onKey, busy }: { onKey: (k: "passkey" | "device") => void; busy: boolean }) {
  const passkeys = hasPasskeys();
  return (
    <div className="choices">
      <button className="choice main" disabled={!passkeys || busy} onClick={() => onKey("passkey")}>
        <b>Use Face ID / fingerprint</b>
        <span>{passkeys ? "Creates a passkey on this device. Its private key never leaves it." : "This browser doesn't support passkeys."}</span>
        <i>→</i>
      </button>
      <button className="choice" disabled={busy} onClick={() => onKey("device")}>
        <b>Use a browser key</b>
        <span>For devices without passkeys. The key lives in this browser&apos;s storage.</span>
        <i>→</i>
      </button>
    </div>
  );
}

export function CardWords({ words, account }: { words: string[]; account: string }) {
  return (
    <div className="paper card-print">
      <h3>🛟 Lifeboat card</h3>
      <p className="meta">
        Account <b>{account}</b>
        <br />
        Post-quantum key (ML-DSA-65), Stellar testnet
      </p>
      <ol className="words">
        {words.map((w, i) => (
          <li key={i}>{w}</li>
        ))}
      </ol>
      <p className="steps-qday">
        Keep this somewhere safe, like a passport. You need it to change settings, to pay over your daily limit, to move
        the account to a new phone, and after a quantum break. Anyone with these words <i>and</i> your phone controls the account.
      </p>
    </div>
  );
}

const pick3 = () => {
  const s = new Set<number>();
  while (s.size < 3) s.add(Math.floor(Math.random() * 24));
  return [...s].sort((a, b) => a - b);
};

function NewWallet({ onDone, onBack }: { onDone: Done; onBack: () => void }) {
  const [step, setStep] = useState<"key" | "card" | "check" | "open">("key");
  const [everyday, setEveryday] = useState<EverydayKey | null>(null);
  const [card, setCard] = useState<QuantumKey | null>(null);
  const [words, setWords] = useState<string[]>([]);
  const [keep, setKeep] = useState(true);
  const [answers, setAnswers] = useState(["", "", ""]);
  const [log, setLog] = useState<{ text: string; hash?: string; done?: boolean }[]>([]);
  const check = useMemo(pick3, []);
  const { busy, error, run } = useAction();

  const account = everyday && card ? addressFor(FACTORY, { everyday: everydaySigner(everyday), pq: card }) : "";

  const chooseKey = (kind: "passkey" | "device") =>
    run(async () => {
      const k = await makeEveryday(kind);
      const c = quantumKey();
      setEveryday(k);
      setCard(c);
      setWords(await recoveryPhrase(c));
      setStep("card");
    });

  const say = (text: string, hash?: string) => setLog((l) => [...l.map((x) => ({ ...x, done: true })), { text, hash }]);

  const open = (backedUp: boolean) =>
    run(async () => {
      setStep("open");
      setLog([]);
      say("Getting the fee sponsor ready…");
      const relayer = await sponsor();
      const since = await latestLedger();
      say("A friend sends you 100 test XLM. Your account doesn't exist yet: the money waits at its address.");
      const gift = await addTestXlm(account);
      say("Opening your account. The sponsor pays the fee, you pay nothing…", gift.hash);
      const opened = await openAccount({ factory: FACTORY, everyday: everydaySigner(everyday!), relayer, card: card! });
      if (opened.account !== account) throw new Error("the factory opened a different address");
      say("Your Lifeboat is open.", opened.tx?.hash);
      onDone({
        v: 1,
        account,
        factory: FACTORY,
        everyday: everyday!,
        cardSeed: keep ? toHex(card!.seed) : undefined,
        cardBackedUp: backedUp,
        sinceLedger: since,
        activity: [],
        scannedTo: since - 1,
      });
    });

  const correct = check.every((n, i) => answers[i].trim().toLowerCase() === words[n]);

  return (
    <section className="onboard">
      <ol className="progress" aria-label="Steps">
        {(["Your key", "Your card", "Check", "Open"] as const).map((s, i) => (
          <li key={s} className={["key", "card", "check", "open"].indexOf(step) >= i ? "on" : ""}>
            {s}
          </li>
        ))}
      </ol>

      {step === "key" && (
        <>
          <h2>How do you want to unlock it?</h2>
          <p className="sub">This is the everyday key: what you use to pay, like unlocking your phone.</p>
          <KeyChoice onKey={chooseKey} busy={busy} />
          <button className="link" onClick={onBack}>← Back</button>
        </>
      )}

      {step === "card" && (
        <>
          <h2>Write down your Lifeboat card.</h2>
          <p className="sub">
            Your second key is quantum-safe. It&apos;s 24 words, best kept on paper. You won&apos;t need it to pay day to day.
          </p>
          <CardWords words={words} account={account} />
          <label className="check">
            <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
            <span>
              Also keep a copy in this browser, so settings don&apos;t ask for the words. <small>Fine for testnet. For real money, keep the card on paper only.</small>
            </span>
          </label>
          <div className="row-actions">
            <button className="cta" onClick={() => window.print()}>Print card <i>⎙</i></button>
            <button className="cta solid" onClick={() => setStep("check")}>I&apos;ve written it down <i>→</i></button>
          </div>
        </>
      )}

      {step === "check" && (
        <>
          <h2>Quick check.</h2>
          <p className="sub">Type these three words from your card, so we know you can read it back.</p>
          <div className="word-check">
            {check.map((n, i) => (
              <label key={n}>
                <span>Word {n + 1}</span>
                <input
                  value={answers[i]}
                  autoComplete="off"
                  spellCheck={false}
                  autoFocus={i === 0}
                  onChange={(e) => setAnswers((a) => a.map((x, j) => (j === i ? e.target.value : x)))}
                  className={answers[i] && answers[i].trim().toLowerCase() !== words[n] ? "bad" : ""}
                />
              </label>
            ))}
          </div>
          <div className="row-actions">
            <button className="link" onClick={() => setStep("card")}>← See the card again</button>
            {keep && (
              <button className="link" onClick={() => open(false)}>Skip for now (testnet)</button>
            )}
            <button className="cta solid" disabled={!correct || busy} onClick={() => open(true)}>
              Open my wallet <i>→</i>
            </button>
          </div>
        </>
      )}

      {step === "open" && (
        <>
          <h2>Opening your Lifeboat…</h2>
          <ol className="openlog">
            {log.map((l, i) => (
              <li key={i} className={l.done ? "done" : "now"}>
                {l.text} {l.hash && <Receipt hash={l.hash} />}
              </li>
            ))}
          </ol>
          {error && (
            <div className="row-actions">
              <button className="cta solid" onClick={() => open(correct)}>Try again <i>↻</i></button>
            </div>
          )}
        </>
      )}
      <ErrorNote error={error} />
    </section>
  );
}

function Restore({ onDone, onBack }: { onDone: Done; onBack: () => void }) {
  const [account, setAccount] = useState("");
  const [phrase, setPhrase] = useState("");
  const [card, setCard] = useState<QuantumKey | null>(null);
  const [status, setStatus] = useState("");
  const { busy, error, run, setError } = useAction();
  const count = phrase.trim() ? phrase.trim().split(/\s+/).length : 0;

  const verify = () =>
    run(async () => {
      const id = account.trim();
      if (!StrKey.isValidContract(id)) throw new Error("That isn't a Lifeboat account number (it starts with C).");
      setStatus("Checking the card against your account…");
      if (!(await isDeployed(id))) throw new Error("No Lifeboat at that account number on testnet.");
      const c = await quantumKeyFromPhrase(phrase).catch(() => {
        throw new Error("Those words aren't a valid card. Check the spelling and order.");
      });
      if (!(await cardMatches(id, c))) throw new Error("This card belongs to a different account.");
      setCard(c);
      setStatus("");
    });

  const move = (kind: "passkey" | "device") =>
    run(async () => {
      const id = account.trim();
      const k = await makeEveryday(kind);
      setStatus("Your card signs the move. The sponsor pays the fee…");
      const acct = new LifeboatAccount({ account: id, everyday: everydaySigner(k), relayer: await sponsor() });
      await acct.replaceEverydayKey(everydaySigner(k), card!);
      const since = await latestLedger();
      onDone({
        v: 1,
        account: id,
        factory: FACTORY,
        everyday: k,
        cardSeed: toHex(card!.seed),
        cardBackedUp: true,
        sinceLedger: since - 100_000,
        activity: [],
        scannedTo: since - 17_280,
      });
    });

  return (
    <section className="onboard">
      <h2>Move your Lifeboat to this device.</h2>
      {!card ? (
        <>
          <p className="sub">Your account number and the 24 words are both on your Lifeboat card.</p>
          <label className="field">
            <span>Account number</span>
            <input value={account} onChange={(e) => setAccount(e.target.value)} placeholder="C…" spellCheck={false} autoComplete="off" />
          </label>
          <label className="field">
            <span>The 24 words, in order {count > 0 && <small>({count}/24)</small>}</span>
            <textarea rows={4} value={phrase} onChange={(e) => { setPhrase(e.target.value); setError(null); }} spellCheck={false} autoComplete="off" />
          </label>
          <div className="row-actions">
            <button className="link" onClick={onBack}>← Back</button>
            <button className="cta solid" disabled={busy || count !== 24 || !account} onClick={verify}>Check my card <i>→</i></button>
          </div>
        </>
      ) : (
        <>
          <p className="sub ok">✓ The card matches this account. Now pick a new everyday key for this device; the old one stops working.</p>
          <KeyChoice onKey={move} busy={busy} />
        </>
      )}
      {status && busy && <p className="hint now">{status}</p>}
      <ErrorNote error={error} />
    </section>
  );
}
