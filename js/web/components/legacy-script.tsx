"use client";

import { useEffect } from "react";

/**
 * Runs the original page script (`web/legacy/main.ts`) once the markup is on screen. It finds its
 * elements by id and wires them up, exactly as it did on the old static pages. Links between
 * these pages are plain <a>s, so every visit is a fresh page load and the script runs once.
 */
export function LegacyScript() {
  useEffect(() => {
    void import("@/legacy/main");
  }, []);
  return null;
}
