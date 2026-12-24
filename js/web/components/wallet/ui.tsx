"use client";

import qrcode from "qrcode-generator";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { formatXlm } from "../../../src/account.js";
import { contractUrl, txUrl } from "../../../src/network.js";
import { plainReason } from "@/legacy/plain";

export const short = (id: string) => `${id.slice(0, 5)}…${id.slice(-5)}`;
export const xlmText = (stroops: bigint) => `${formatXlm(stroops)} XLM`;

export function timeAgo(iso: string | number): string {
  const t = typeof iso === "number" ? iso * 1000 : Date.parse(iso);
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export function duration(seconds: number): string {
  const units: [number, string][] = [
    [31_536_000, "year"],
    [2_592_000, "month"],
    [86_400, "day"],
    [3600, "hour"],
    [60, "minute"],
  ];
  for (const [n, name] of units) if (seconds >= n) {
    const v = Math.round(seconds / n);
    return `${v} ${name}${v === 1 ? "" : "s"}`;
  }
  return `${seconds} seconds`;
}

/** A plain sentence for any error, with the technical detail kept for the curious. */
export function friendly(e: unknown): { text: string; detail?: string } {
  const raw = e instanceof Error ? e.message : String(e);
  if (/NotAllowed|cancel/i.test(raw)) return { text: "Face ID was cancelled. Nothing was sent." };
  if (/needs the Lifeboat card/.test(raw)) return { text: "This needs your Lifeboat card.", detail: raw };
  const plain = plainReason(raw);
  if (plain) return { text: plain, detail: raw };
  if (/Failed to fetch|NetworkError|ECONN/i.test(raw)) return { text: "Couldn't reach Stellar testnet. Check your connection and try again.", detail: raw };
  return { text: "Something went wrong.", detail: raw.slice(0, 300) };
}

/** A modal sheet: a <dialog> that opens when mounted and reports when it closes. */
export function Sheet({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  // No cleanup: unmounting removes the dialog, and calling close() there would fire `onClose`
  // (React runs effects twice in development, which would shut the sheet as it opens).
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} className={`sheet${wide ? " wide" : ""}`} onClose={onClose} onCancel={onClose} aria-label={title}>
      <header>
        <h3>{title}</h3>
        <button className="x" onClick={onClose} aria-label="Close">
          ×
        </button>
      </header>
      {children}
    </dialog>
  );
}

export function Copy({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="chip"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? "Copied ✓" : label}
    </button>
  );
}

export function Qr({ text, size = 200 }: { text: string; size?: number }) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const cells: string[] = [];
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) cells.push(`M${c} ${r}h1v1h-1z`);
  return (
    <svg className="qr" viewBox={`-2 -2 ${n + 4} ${n + 4}`} width={size} height={size} role="img" aria-label="QR code of your account number">
      <rect x="-2" y="-2" width={n + 4} height={n + 4} fill="#fff" />
      <path d={cells.join("")} fill="currentColor" shapeRendering="crispEdges" />
    </svg>
  );
}

export const Receipt = ({ hash }: { hash: string }) => (
  <a className="receipt" href={txUrl(hash)} target="_blank" rel="noreferrer">
    receipt ↗
  </a>
);

export const ContractLink = ({ id, children }: { id: string; children?: ReactNode }) => (
  <a className="mono" href={contractUrl(id)} target="_blank" rel="noreferrer">
    {children ?? short(id)}
  </a>
);

/** A button that shows progress while its action runs, and the outcome after. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; detail?: string } | null>(null);
  async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(friendly(e));
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run, setError };
}

export function ErrorNote({ error }: { error: { text: string; detail?: string } | null }) {
  if (!error) return null;
  return (
    <p className="err" role="alert">
      {error.text}
      {error.detail && <small>{error.detail}</small>}
    </p>
  );
}
