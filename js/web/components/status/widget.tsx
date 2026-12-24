"use client";

import { useEffect, useState } from "react";

import { formatXlm } from "../../../src/account.js";
import { BASE } from "@/components/base";
import { timeAgo } from "@/components/wallet/ui";
import { useAlarm } from "./use-alarm";

/** The embeddable alarm: `/widget/?theme=dark`. Small, no nav, links back to the full status. */
export function Widget() {
  const { alarm, error } = useAlarm(60_000);
  const [theme, setTheme] = useState("light");

  useEffect(() => {
    const t = new URLSearchParams(location.search).get("theme");
    setTheme(t === "dark" ? "dark" : t === "auto" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : "light");
  }, []);

  const total = alarm?.canaries.reduce((n, c) => n + c.bounty.reduce((m, b) => m + b.amount, 0n), 0n) ?? 0n;
  const state = !alarm ? "wait" : alarm.tripped ? "tripped" : "quiet";
  return (
    <a className={`q-widget ${theme} ${state}`} href={`${BASE}/status/`} target="_blank" rel="noreferrer">
      <span className="beacon" aria-hidden="true" />
      <span className="q-text">
        <small>Quantum alarm</small>
        <b>{!alarm ? (error ? "Can't reach Stellar" : "Checking…") : alarm.tripped ? "Q-day: a canary fell" : "Q-day: not yet"}</b>
        <small>
          {alarm
            ? `${alarm.canaries.length} canaries · ${formatXlm(total)} XLM bounty · ${timeAgo(alarm.checkedAt.toISOString())}`
            : "Stellar testnet"}
        </small>
      </span>
      <span className="q-brand">lifeboat ↗</span>
    </a>
  );
}
