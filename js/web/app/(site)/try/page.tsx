import type { Metadata } from "next";

import { BASE } from "@/components/base";
import { LegacyScript } from "@/components/legacy-script";

export const metadata: Metadata = { title: "Try Lifeboat free · open an account in 30 seconds" };

/** Markup ported from the original try.html; `web/legacy/main.ts` brings it to life. */
export default function Page() {
  return (
    <>
          <main className="sub-page">
            <section className="band" id="free">
              <p className="bracket"><i>[</i> TRY IT FREE <i>]</i></p>
              <h2>Open an account in 30 seconds.</h2>
              <p className="sub">
                No crypto needed and no fees. Press the button, confirm with Face ID or your fingerprint,
                and you have a real account on Stellar's test network with 25 test XLM a friend sent you.
                Then pay a shop with one tap. (Test money only, nothing real is spent.)
              </p>
              <div className="free">
                <div className="phone">
                  <div className="flow" aria-hidden="true">
                    <div className="node" id="n-you"><b>You</b><span>Face ID</span></div>
                    <svg viewBox="0 0 120 20" className="wire"><path d="M2 10 H118" id="w-1"/></svg>
                    <div className="node" id="n-sponsor"><b>Sponsor</b><span>pays your fees</span></div>
                    <svg viewBox="0 0 120 20" className="wire"><path d="M2 10 H118" id="w-2"/></svg>
                    <div className="node" id="n-chain"><b>Stellar</b><span>testnet</span></div>
                  </div>
                  <div className="addr"><span>Your account number</span><code id="free-addr">appears here in step 1</code></div>
                  <div className="meters">
                    <div><span>Balance</span><b id="free-bal">0 XLM</b></div>
                    <div><span>Fees you paid</span><b id="free-fees" className="zero">0 XLM</b></div>
                    <div><span>Fees covered for you</span><b id="free-sponsor">0 XLM</b></div>
                  </div>
                  <div className="free-actions">
                    <button className="cta solid" id="free-go"><em className="num">1</em> Create my account <i>▶</i></button>
                    <button className="cta" id="free-pay" disabled><em className="num">2</em> Pay a shop 5 XLM <i>▶</i></button>
                  </div>
                  <p className="hint" id="free-hint">Step 1 takes about 20 seconds. Your phone or laptop will ask for Face ID, your fingerprint or your PIN.</p>
                  <ol className="mini" id="free-log"></ol>
                </div>
                <aside className="explain">
                  <h3>What's happening?</h3>
                  <ol>
                    <li><b>Step 1</b> makes a key that never leaves your device, plus a quantum-safe backup. A friend sends you 25 test XLM, even before your account exists.</li>
                    <li><b>The sponsor</b> pays the tiny network fee, so you don't need any crypto to start. It only delivers what you signed; it can't touch your money.</li>
                    <li><b>Step 2</b> pays a shop. You confirm with Face ID and the fee is covered again.</li>
                  </ol>
                </aside>
                <details className="free-side dev"><summary>For developers: wallet standard and sponsor rules</summary>
                  <article>
                    <p className="bracket small"><i>[</i> WORKS WITH YOUR DAPP <i>]</i></p>
                    <h3>A standard Stellar wallet.</h3>
                    <p>Lifeboat speaks <b>SEP-43</b>, the interface Stellar Wallets Kit uses, and signs for any stellar-sdk contract client. The payment button here uses an unmodified generated client for the XLM token.</p>
      <pre><code>{`// any stellar-sdk contract client
      const tx = await xlm.transfer(
        { from: lifeboat, to: shop, amount });
      await tx.signAuthEntries({
        address: lifeboat,
        authorizeEntry: wallet.authorizeEntry });
      await sponsor.submit(op(tx));`}</code></pre>
                  </article>
                  <article>
                    <p className="bracket small"><i>[</i> SPONSOR GUARDRAILS <i>]</i></p>
                    <ul className="ticks">
                      <li>Pays only for the factory's sign-up or for calls signed by a real Lifeboat, checked by on-chain code hash.</li>
                      <li>Never signs anything itself, so nobody can spend its XLM.</li>
                      <li>Fee caps, per-account daily limits and a sign-up rate limit.</li>
                      <li>Self-host it: <code>npm run sponsor</code>.</li>
                    </ul>
                  </article>
                  <button className="cta" id="free-abuse" disabled>Try to trick the sponsor <i>▶</i></button>
                </details>
              </div>
            </section>

            <section className="band nextup">
              <p>Next: see why this account is safer than the one you have now.</p>
              <a className="cta solid" href={`${BASE}/story/`}>See an attack fail <i>→</i></a>
            </section>
          </main>


      <LegacyScript />
    </>
  );
}
