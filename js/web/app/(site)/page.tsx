import type { Metadata } from "next";

import { BASE } from "@/components/base";
import { LegacyScript } from "@/components/legacy-script";

export const metadata: Metadata = { title: "Lifeboat · a safer Stellar wallet" };

/** Markup ported from the original index.html; `web/legacy/main.ts` brings it to life. */
export default function Page() {
  return (
    <>
      <header className="hero" id="top">
        <p className="eyebrow">A safer Stellar wallet</p>
        <h1>Your money stays safe,<br />even from quantum computers.</h1>
        <p className="lede">
          Use it like any wallet: unlock with Face ID or your fingerprint. If quantum computers ever
          break the locks crypto uses today, Lifeboat notices by itself and switches your account to
          a quantum-safe lock before thieves can get in.
        </p>
        <div className="ctas">
          <a className="cta solid" href={`${BASE}/wallet/`}>Open your wallet, free <i>→</i></a>
          <button className="cta" id="play-story">Watch the 1-minute story <i>▶</i></button>
        </div>
        <p className="techline">For the technical: Ed25519 or passkey (P-256) today, ML-DSA-65 after, triggered by on-chain quantum canaries. <a href={`${BASE}/tech/`}>Details</a></p>
        <div id="scene" className="scene"></div>
      </header>

      <section className="numbers four reveal">
        <div><b>2</b><span>keys: Face ID for every day, plus a backup on a paper card</span></div>
        <div><b>1</b><span>public alarm that goes off if quantum computers arrive</span></div>
        <div><b>0</b><span>fees to open an account and to pay</span></div>
        <div><b>2 of 3</b><span>family members can help if you lose your card</span></div>
      </section>

      <main>
        <section className="band reveal" id="how">
          <p className="bracket"><i>[</i> HOW IT WORKS <i>]</i></p>
          <h2>How it keeps you safe.</h2>
          <div className="three">
            <article>
              <svg viewBox="0 0 120 80" className="art" aria-hidden="true"><rect x="10" y="22" width="44" height="34" rx="6"/><path d="M20 22v-8a12 12 0 0 1 24 0v8"/><rect x="66" y="22" width="44" height="34" rx="6" className="pk"/><path d="M76 22v-8a12 12 0 0 1 24 0v8" className="pk"/></svg>
              <h3>Two keys</h3>
              <p>Pay with Face ID, like any app. A second, quantum-safe key lives on a paper card in your drawer. You won't need it unless quantum computers arrive.</p>
            </article>
            <article>
              <svg viewBox="0 0 120 80" className="art" aria-hidden="true"><path d="M40 70 Q60 10 80 70 Z"/><path d="M48 70V40M56 70V30M64 70V30M72 70V40" className="thin"/><ellipse cx="60" cy="52" rx="8" ry="7" className="pk"/></svg>
              <h3>A public alarm</h3>
              <p>We locked a cash reward behind today's crypto. Only a quantum computer could claim it, so the moment someone does, every Lifeboat knows. Like a canary in a coal mine.</p>
            </article>
            <article>
              <svg viewBox="0 0 120 80" className="art" aria-hidden="true"><path d="M10 60 q 15 -10 30 0 t 30 0 t 30 0"/><path d="M60 54 L 92 54 L 84 66 L 68 66 Z" className="pk"/><path d="M76 54V24 L 96 50 H 76" className="pk"/></svg>
              <h3>Automatic safe mode</h3>
              <p>When the alarm goes off, your account stops accepting the old key and only opens with your quantum-safe card. Nobody, not even a thief with your phone, can switch it back.</p>
            </article>
          </div>
        </section>

        <section className="band reveal" id="doors">
          <p className="bracket"><i>[</i> START HERE <i>]</i></p>
          <h2>Pick what you'd like to see.</h2>
          <div className="doors">
            <a className="door" href={`${BASE}/wallet/`}><em>1</em><h3>Open a wallet</h3><p>A real test account with Face ID in under a minute. No crypto needed, no fees. Daily limit, family helpers, an heir.</p><span>Open yours →</span></a>
            <a className="door" href={`${BASE}/wallet/`}><em>2</em><h3>Send money as a link</h3><p>Put XLM in a bottle and send the link to anyone, even with no wallet. They open it, it&apos;s theirs. Not opened? Take it back.</p><span>Cast a bottle →</span></a>
            <a className="door" href={`${BASE}/story/`}><em>3</em><h3>See an attack fail</h3><p>Press play and watch a thief, then a quantum computer, try to rob Alice. Every attempt is blocked.</p><span>Watch it happen →</span></a>
            <a className="door muted" href={`${BASE}/status/`}><em>4</em><h3>Is Q-day here?</h3><p>The live quantum alarm: two bounties nobody can claim without breaking the curve. Put it on your own site.</p><span>Check the alarm →</span></a>
          </div>
        </section>
      </main>


      <LegacyScript />
    </>
  );
}
