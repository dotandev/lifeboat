"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { mergeActivity, type AccountDetails, type Activity, type LifeboatAccount } from "../../../src/account.js";
import { toHex } from "../../../src/bytes.js";
import type { QuantumKey } from "../../../src/keys.js";
import { Mode } from "../../../src/lifeboat.js";
import { BottlesPanel, ClaimSheet } from "@/components/bottle/bottles-panel";
import { Dashboard } from "./dashboard";
import { Welcome } from "./onboarding";
import { accountFor, addTestXlm, storedCard } from "./runtime";
import { CardPrompt, CardSheet, FamilySheet, HeirSheet, LimitSheet, ReceiveSheet, SecuritySheet, SendSheet, type SheetName } from "./sheets";
import { ErrorNote, friendly, Sheet } from "./ui";
import { forgetVault, fromStored, loadVault, saveVault, toStored, type SentBottle, type Vault } from "./vault";

/** What a link brought in: a bottle to open, or a payment request to fill in. */
type Incoming = { kind: "claim"; code: string } | { kind: "pay"; to: string; amount?: string; note?: string };

function readIncoming(): Incoming | null {
  const h = new URLSearchParams(location.hash.slice(1));
  if (h.get("claim")) return { kind: "claim", code: h.get("claim")! };
  if (h.get("pay")) return { kind: "pay", to: h.get("pay")!, amount: h.get("amount") ?? undefined, note: h.get("note") ?? undefined };
  return null;
}

/** The wallet: onboarding when there's no account in this browser, the dashboard when there is. */
export function WalletApp() {
  const [ready, setReady] = useState(false);
  const [vault, setVaultState] = useState<Vault | null>(null);
  const [acct, setAcct] = useState<LifeboatAccount | null>(null);
  const [details, setDetails] = useState<AccountDetails | null>(null);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [loadingActivity, setLoadingActivity] = useState(false);
  const [sheet, setSheet] = useState<SheetName | null>(null);
  const [prompt, setPrompt] = useState<string | null>(null);
  const [faceId, setFaceId] = useState(false);
  const [error, setError] = useState<{ text: string; detail?: string } | null>(null);
  const [cardAsk, setCardAsk] = useState<{ why: string; resolve: (k: QuantumKey) => void; reject: (e: Error) => void } | null>(null);
  const vaultRef = useRef<Vault | null>(null);
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  const [claiming, setClaiming] = useState<string | null>(null);
  const [prefill, setPrefill] = useState<{ to?: string; amount?: string; note?: string } | undefined>(undefined);

  const setVault = useCallback((v: Vault | null) => {
    vaultRef.current = v;
    setVaultState(v);
    if (v) saveVault(v);
  }, []);

  // localStorage only exists in the browser: read it after the first render.
  useEffect(() => {
    const v = loadVault();
    vaultRef.current = v;
    setVaultState(v);
    if (v) setActivity(fromStored(v.activity));
    const take = () => {
      const inc = readIncoming();
      if (!inc) return;
      setIncoming(inc);
      // Keep the secret out of history and out of anything copied from the address bar.
      history.replaceState(null, "", location.pathname);
    };
    take();
    setReady(true);
    // A link opened while the wallet is already on screen only changes the hash.
    addEventListener("hashchange", take);
    return () => removeEventListener("hashchange", take);
  }, []);

  // Act on a link once the account is ready: open the bottle, or fill in Send.
  useEffect(() => {
    if (!incoming || !acct || !details) return;
    if (incoming.kind === "claim") setClaiming(incoming.code);
    else {
      setPrefill({ to: incoming.to, amount: incoming.amount, note: incoming.note });
      setSheet("send");
    }
    setIncoming(null);
  }, [incoming, acct, details]);

  useEffect(() => {
    if (!vault) return setAcct(null);
    let live = true;
    accountFor(vault, () => setFaceId(true))
      .then((a) => live && setAcct(a))
      .catch((e) => setError(friendly(e)));
    return () => {
      live = false;
    };
    // Rebuild the client only when the account or its everyday key changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vault?.account, vault?.everyday]);

  const refreshDetails = useCallback(async () => {
    if (!acct) return;
    try {
      setDetails(await acct.details());
      setError(null);
    } catch (e) {
      setError(friendly(e));
    }
  }, [acct]);

  const refreshActivity = useCallback(async () => {
    const v = vaultRef.current;
    if (!acct || !v) return;
    setLoadingActivity(true);
    try {
      // Overlap the last few minutes: RPC can report a ledger before its events are indexed,
      // so a scan right after a payment may miss it. Duplicates are merged away.
      const page = await acct.activity(Math.max(v.sinceLedger, v.scannedTo - 60));
      const merged = mergeActivity(fromStored(v.activity), page.items);
      setActivity(merged);
      setVault({ ...v, activity: toStored(merged).slice(0, 200), scannedTo: page.scannedTo });
    } catch {
      /* history is a nice-to-have; the balance is authoritative */
    } finally {
      setLoadingActivity(false);
    }
  }, [acct, setVault]);

  useEffect(() => {
    if (!acct) return;
    void refreshDetails();
    void refreshActivity();
    const t = setInterval(() => void refreshDetails(), 30_000);
    return () => clearInterval(t);
  }, [acct, refreshDetails, refreshActivity]);

  /** Actions that need the card call this: the stored copy, or ask the owner for the 24 words. */
  const needCard = useCallback((why: string) => {
    const v = vaultRef.current;
    const stored = v && storedCard(v);
    if (stored) return Promise.resolve(stored);
    return new Promise<QuantumKey>((resolve, reject) => setCardAsk({ why, resolve, reject }));
  }, []);

  const afterTx = useCallback(() => {
    setFaceId(false);
    // Give RPC a moment to index the new ledger, then refresh.
    setTimeout(() => {
      void refreshDetails();
      void refreshActivity();
    }, 1500);
  }, [refreshDetails, refreshActivity]);

  if (!ready) return <div className="wallet-shell"><p className="muted">Loading…</p></div>;

  if (!vault)
    return (
      <div className="wallet-shell">
        {incoming?.kind === "claim" && (
          <div className="banner warn">
            <b>🍾 A message in a bottle is waiting for you.</b>
            <span>Open your free wallet first (about a minute). The bottle opens into it right after.</span>
          </div>
        )}
        <Welcome onDone={(v) => setVault(v)} />
      </div>
    );

  const common = acct && details ? { acct, details, needCard, onClose: () => { setSheet(null); setFaceId(false); }, onDone: afterTx } : null;

  return (
    <div className="wallet-shell">
      <div className="wallet-top">
        <div>
          <p className="bracket"><i>[</i> MY LIFEBOAT <i>]</i></p>
          <h1 className="w-title small">Hello. Your account is {details?.effectiveMode === Mode.PqOnly ? "locked safe." : "protected."}</h1>
        </div>
        <button className="link" onClick={() => setPrompt("forget")}>Remove from this browser</button>
      </div>
      <ErrorNote error={error} />
      <Dashboard
        vault={vault}
        details={details}
        activity={activity}
        loadingActivity={loadingActivity}
        cardOnDevice={!!vault.cardSeed}
        open={setSheet}
        onRefresh={() => {
          void refreshDetails();
          void refreshActivity();
        }}
        onCancelRecovery={async () => {
          if (!acct) return;
          try {
            await acct.cancelRecovery(await needCard("Cancelling a recovery needs your Lifeboat card."));
            afterTx();
          } catch (e) {
            setError(friendly(e));
          }
        }}
      />

      <BottlesPanel
        bottles={vault.bottles ?? []}
        account={vault.account}
        onSwept={(code) => {
          const v = vaultRef.current!;
          setVault({ ...v, bottles: (v.bottles ?? []).map((b) => (b.code === code ? { ...b, sweptBack: true } : b)) });
          afterTx();
        }}
      />

      {faceId && sheet && vault.everyday.kind === "passkey" && <div className="toast">Confirm with Face ID, your fingerprint or PIN…</div>}

      {sheet === "receive" && (
        <ReceiveSheet
          account={vault.account}
          onClose={() => setSheet(null)}
          onTopUp={async () => {
            await addTestXlm(vault.account);
            afterTx();
          }}
        />
      )}
      {common && sheet === "send" && (
        <SendSheet
          {...common}
          prefill={prefill}
          onClose={() => {
            common.onClose();
            setPrefill(undefined);
          }}
          onBottle={(b: SentBottle | null, code?: string) => {
            const v = vaultRef.current!;
            const rest = (v.bottles ?? []).filter((x) => x.code !== code);
            setVault({ ...v, bottles: b ? [...rest, b] : rest });
          }}
        />
      )}
      {claiming && (
        <ClaimSheet code={claiming} account={vault.account} onClose={() => setClaiming(null)} onDone={afterTx} />
      )}
      {common && sheet === "limit" && <LimitSheet {...common} />}
      {common && sheet === "family" && <FamilySheet {...common} />}
      {common && sheet === "heir" && <HeirSheet {...common} />}
      {common && sheet === "security" && <SecuritySheet {...common} />}
      {sheet === "card" && (
        <CardSheet
          vault={vault}
          card={storedCard(vault)}
          onClose={() => setSheet(null)}
          onForget={() => {
            setVault({ ...vault, cardSeed: undefined });
            setSheet(null);
          }}
        />
      )}
      {cardAsk && (
        <CardPrompt
          account={vault.account}
          why={cardAsk.why}
          onClose={() => {
            cardAsk.reject(new Error("You closed the card prompt. Nothing was changed."));
            setCardAsk(null);
          }}
          onCard={(k, keep) => {
            if (keep && vaultRef.current) setVault({ ...vaultRef.current, cardSeed: toHex(k.seed) });
            cardAsk.resolve(k);
            setCardAsk(null);
          }}
        />
      )}
      {prompt === "forget" && (
        <Sheet title="Remove from this browser?" onClose={() => setPrompt(null)}>
          <p className="sub">
            The account stays on Stellar with its money. To use it again you&apos;ll need your Lifeboat card (account number and
            24 words) to move it to a new key.
          </p>
          <div className="row-actions">
            <button className="link" onClick={() => setPrompt(null)}>Keep it</button>
            <button
              className="cta solid danger"
              onClick={() => {
                forgetVault();
                setVault(null);
                setDetails(null);
                setActivity([]);
                setPrompt(null);
              }}
            >
              Remove <i>✕</i>
            </button>
          </div>
        </Sheet>
      )}
    </div>
  );
}
