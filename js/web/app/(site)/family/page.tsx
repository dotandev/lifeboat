import type { Metadata } from "next";

import { BASE } from "@/components/base";
import { LegacyScript } from "@/components/legacy-script";

export const metadata: Metadata = { title: "Lifeboat · for families" };

/** Markup ported from the original family.html; `web/legacy/main.ts` brings it to life. */
export default function Page() {
  return (
    <>
      <main className="sub-page">
        <section className="band" id="life">
          <p className="bracket"><i>[</i> REAL LIFE <i>]</i></p>
          <h2>Built for families, not just experts.</h2>
          <p className="sub">
            Paper gets lost. People get sick. Lifeboat has a plan for both. Press play on a story to see
            it happen for real. The waits are seconds here; in real life they'd be days, or a year.
          </p>
          <div className="stories">
            <article className="story" id="story-a">
              <p className="bracket small"><i>[</i> STORY A <i>]</i></p>
              <h3>"I lost my backup card."</h3>
              <p>Pick people you trust. Any 2 of 3 can approve a new card. It only takes effect after a waiting period, so if it wasn't you, cancel it with the card you still have.</p>
              <div className="cast" id="cast-a"></div>
              <div className="clock"><svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="18" className="track"/><circle cx="22" cy="22" r="18" className="hand" id="clock-a"/></svg><span id="clock-a-label">waiting period: not started</span></div>
              <button className="cta solid" id="play-a">Play this story <i>▶</i></button>
              <ol className="mini" id="log-a"></ol>
            </article>
            <article className="story" id="story-b">
              <p className="bracket small"><i>[</i> STORY B <i>]</i></p>
              <h3>"If something happens to me."</h3>
              <p>Name an heir. Every time you sign anything, the clock resets. If you go silent for the period you chose, your heir takes over with their own keys. No lawyer, no seed phrase in a will.</p>
              <div className="cast" id="cast-b"></div>
              <div className="clock"><svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="18" className="track"/><circle cx="22" cy="22" r="18" className="hand" id="clock-b"/></svg><span id="clock-b-label">silence clock: not started</span></div>
              <button className="cta solid" id="play-b">Play this story <i>▶</i></button>
              <ol className="mini" id="log-b"></ol>
            </article>
            <article className="story plain">
              <p className="bracket small"><i>[</i> STORY C <i>]</i></p>
              <h3>"A daily limit, like my bank card."</h3>
              <p>Your everyday key can only spend up to a daily limit you set. Bigger payments need your paper backup card. A thief who copies your key, even one with a quantum computer who never trips a canary, gets the limit and nothing more.</p>
              <a className="cta" href={`${BASE}/story/`}>See it in the attack story <i>→</i></a>
            </article>
          </div>
        </section>

        <section className="band nextup">
          <p>Ready to try it yourself?</p>
          <a className="cta solid" href={`${BASE}/try/`}>Open a free account <i>→</i></a>
        </section>
      </main>


      <LegacyScript />
    </>
  );
}
