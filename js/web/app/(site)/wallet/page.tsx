import type { Metadata } from "next";

import { WalletApp } from "@/components/wallet/wallet-app";

export const metadata: Metadata = {
  title: "Lifeboat · your wallet",
  description: "Open a free quantum-ready Stellar wallet with Face ID, or manage the one you have.",
};

export default function WalletPage() {
  return (
    <main className="sub-page wallet-page">
      <WalletApp />
    </main>
  );
}
