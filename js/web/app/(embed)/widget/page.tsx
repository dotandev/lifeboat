import type { Metadata } from "next";

import { Widget } from "@/components/status/widget";

export const metadata: Metadata = { title: "Quantum alarm", robots: { index: false } };

export default function Page() {
  return (
    <main className="widget-root">
      <Widget />
    </main>
  );
}
