import type { Metadata } from "next";

import { BASE } from "@/components/base";
import { LegacyScript } from "@/components/legacy-script";

export const metadata: Metadata = { title: "Lifeboat · watch a quantum thief fail" };

/** Markup ported from the original story.html; `web/legacy/main.ts` brings it to life. */
export default function Page() {
  return (
    <>
      <main className="sub-page">
        <section className="band" id="drill">
          <p className="bracket"><i>[</i> SEE AN ATTACK FAIL <i>]</i></p>
          <h2>Watch a quantum thief try to rob Alice.</h2>
        <div className="scene-wrap"><div id="scene" className="scene"></div></div>
          <p className="sub">
            Press one button and the whole story plays out with real transactions, about two minutes.
            A thief steals Alice's key, then quantum computers arrive, and every attempt to take her
            money is blocked. Or click the steps one by one.
          </p>
          <div className="playall">
            <button className="cta solid" id="play-all">Play the whole story <i>▶</i></button>
            <span className="hint" id="play-all-hint">Uses a demo key. Pick "My Face ID" below to sign with your own device.</span>
          </div>

          <div className="picker" id="picker">
            <label><input type="radio" name="everyday" value="Ed25519" defaultChecked /> Demo key <small>fastest</small></label>
            <label id="pk-label"><input type="radio" name="everyday" value="Passkey" /> My Face ID <small>or fingerprint, Windows Hello</small></label>
          </div>

          <div className="drill">
            <ol className="steps">
              <li><button data-step="setup"><em>00</em><span>Open Alice's account</span></button></li>
              <li><button data-step="payWithClassicKey" disabled><em>01</em><span>Alice pays Bob, as usual</span></button></li>
              <li><button data-step="silentThiefHitsCap" disabled><em>02</em><span>A sneaky thief tries a big withdrawal</span></button></li>
              <li><button data-step="attackerSwapsQuantumKey" disabled><em>03</em><span>The thief tries to change her backup key</span></button></li>
              <li><button data-step="qDay" className="danger" disabled><em>04</em><span>Quantum computers arrive: the alarm goes off</span></button></li>
              <li><button data-step="attackerDrains" disabled><em>05</em><span>The thief tries again to take her money</span></button></li>
              <li><button data-step="payWithQuantumKey" disabled><em>06</em><span>Alice pays using her paper backup card</span></button></li>
              <li><button data-step="tryDowngrade" disabled><em>07</em><span>Can anyone turn safe mode off?</span></button></li>
              <li><button id="show-card" className="ghost" disabled><em>✎</em><span>See Alice's paper backup card</span></button></li>
            </ol>

            <aside className="account" id="account">
              <p className="bracket small"><i>[</i> ALICE'S ACCOUNT <i>]</i></p>
              <div className="row"><span>Account</span><span id="acct-id" className="mono">not opened yet</span></div>
              <div className="row"><span>Everyday key</span><span id="acct-key">–</span></div>
              <div className="row"><span>Safe mode</span><span id="acct-mode" className="pill">–</span></div>
              <div className="row"><span>Balance</span><span id="acct-balance" className="big">–</span></div>
              <div className="row"><span>Quantum alarm</span><span id="acct-lock">–</span></div>
              <div className="cap">
                <div className="row"><span>Spent today with Face ID / key</span><span id="acct-cap">–</span></div>
                <div className="meter"><i id="cap-meter"></i></div>
                <small>Like a bank card limit: bigger payments need the paper backup card, so a thief who copies the everyday key gets this much at most.</small>
              </div>
            </aside>
          </div>

          <ol id="timeline" className="timeline"></ol>
        </section>

        <section className="band nextup">
          <p>Next: what happens if you lose your backup card, or something happens to you.</p>
          <a className="cta solid" href={`${BASE}/family/`}>For families <i>→</i></a>
        </section>
      </main>

      <dialog id="card" className="cardmodal"><div className="paper" id="paper"></div></dialog>

      <LegacyScript />
    </>
  );
}
