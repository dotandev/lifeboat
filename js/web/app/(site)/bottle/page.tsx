import type { Metadata } from "next";

import { BottlePage } from "@/components/bottle/bottle-page";

export const metadata: Metadata = {
  title: "A message in a bottle · Lifeboat",
  description: "Someone sent you money as a link. Open it, free, even with no wallet.",
  robots: { index: false },
};

export default function Page() {
  return (
    <main className="sub-page">
      <BottlePage />
    </main>
  );
}
