import type { Metadata } from "next";

import { StatusPage } from "@/components/status/status-page";

export const metadata: Metadata = {
  title: "Quantum alarm · Lifeboat",
  description: "Is Q-day here? Live status of the Lifeboat quantum canaries on Stellar, plus a widget for your own site.",
};

export default function Page() {
  return (
    <main className="sub-page status-page">
      <StatusPage />
    </main>
  );
}
