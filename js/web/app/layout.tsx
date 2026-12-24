import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

import "../style.css";

export const metadata: Metadata = {
  title: "Lifeboat · a safer Stellar wallet",
  description:
    "A Stellar wallet you unlock with Face ID that switches itself to post-quantum signatures the moment anyone proves they can break today's crypto. Live on testnet.",
  icons: { icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>🛟</text></svg>" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#fbfafd" };

const FONTS =
  "https://fonts.googleapis.com/css2?family=Inter+Tight:wght@500;600&family=Public+Sans:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link rel="stylesheet" href={FONTS} />
      </head>
      <body>{children}</body>
    </html>
  );
}
