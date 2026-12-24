import type { ReactNode } from "react";

import { Nav } from "@/components/nav";

/** Every page of the site: floating nav on top, footer below. The embeddable widget skips this. */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <div className="haze" aria-hidden="true" />
      <Nav />
      {children}
      <footer>
        <p className="big-foot">Quantum-ready Stellar accounts. Today.</p>
        <div className="foot-row">
          <span>Built for Stellar Hacks: Full Orbit · MIT · Stellar testnet</span>
          <a href="https://github.com/dotandev/lifeboat">Source on GitHub →</a>
        </div>
      </footer>
    </>
  );
}
