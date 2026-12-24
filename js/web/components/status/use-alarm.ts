"use client";

import { useCallback, useEffect, useState } from "react";

import { quantumAlarm, type QuantumAlarm } from "../../../src/canary.js";
import deployments from "../../../../deployments/testnet.json";

export const CANARY_IDS = deployments.canaries.map((c) => c.id);

/** The quantum alarm, re-checked every `everyMs` (and when the tab comes back into view). */
export function useAlarm(everyMs = 30_000) {
  const [alarm, setAlarm] = useState<QuantumAlarm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const check = useCallback(async () => {
    setChecking(true);
    try {
      setAlarm(await quantumAlarm(CANARY_IDS));
      setError(null);
    } catch (e) {
      setError(String((e as Error).message ?? e));
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void check();
    const t = setInterval(() => document.visibilityState === "visible" && void check(), everyMs);
    const onVisible = () => document.visibilityState === "visible" && void check();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [check, everyMs]);

  return { alarm, error, checking, check };
}
