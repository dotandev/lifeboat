import type { Metadata } from "next";

import { LegacyScript } from "@/components/legacy-script";

export const metadata: Metadata = { title: "Lifeboat · under the hood" };

/** Markup ported from the original tech.html; `web/legacy/main.ts` brings it to life. */
export default function Page() {
  return (
    <>
          <main className="sub-page">
            <section className="band under" id="under">
              <p className="bracket"><i>[</i> UNDER THE HOOD <i>]</i></p>
              <h2>For the curious and the technical.</h2>
              <p className="sub">
                You don't need any of this to use Lifeboat. It's here so anyone can check the alarm is
                real, see whether their own account is exposed, and see exactly what is and isn't simulated.
              </p>
            </section>

            <section className="band reveal" id="canaries-sec">
              <p className="bracket"><i>[</i> CANARIES <i>]</i></p>
              <h2>Live on testnet. Verified in your browser.</h2>
              <p className="sub">
                Each key is the hash of a public sentence, mapped onto the curve with RFC 9380. Your
                browser re-derives it right now and checks it matches the key stored on-chain.
              </p>
              <div id="canaries" className="grid"><div className="card muted">Loading canaries…</div></div>
              <div className="watch">
                <div>
                  <p className="bracket small"><i>[</i> WATCHTOWER <i>]</i></p>
                  <h3>Get the alarm the moment a canary falls.</h3>
                  <p>Run <code>npm run watch</code> and it polls every canary and your Lifeboats, and posts to any Slack or Discord webhook the second one is claimed.</p>
                </div>
                <pre><code>{`$ WATCH_WEBHOOK_URL=https://hooks… npm run watch
      🛟 Lifeboat watchtower: 2 canaries, 1 Lifeboat(s), webhook on
      08:03:55  🐤 Ed25519   CB53LLEO…  alive   bounty 4010 XLM
      08:03:55  🐤 Secp256r1 CDZHJSFX…  alive   bounty 4000 XLM
       🚨 QUANTUM ALARM  The Ed25519 canary CCW477LE… has been claimed…`}</code></pre>
              </div>
            </section>

            <section className="band reveal" id="exposure">
              <p className="bracket"><i>[</i> EXPOSURE <i>]</i></p>
              <h2>Is your account quantum&#8209;exposed?</h2>
              <p className="sub">
                On Stellar, an address <em>is</em> its Ed25519 public key, so every key has been public
                since the day its account was made. Paste any <b>mainnet</b> address to see what sits behind
                classical keys.
              </p>
              <div className="scan">
                <input id="scan-input" placeholder="G… mainnet account" spellCheck="false" autoComplete="off" />
                <button id="scan-btn" className="cta solid">Scan <i>→</i></button>
                <button id="scan-random" className="cta">Random active account <i>↻</i></button>
              </div>
              <div id="scan-report" className="report"></div>
              <div className="stat" id="netstat"></div>
            </section>

            <section className="band reveal" id="honest">
              <p className="bracket"><i>[</i> WHAT'S REAL <i>]</i></p>
              <h2>Nothing faked except the quantum computer.</h2>
              <div className="road">
                <div><h4>Real</h4><p>Both contracts, and on-chain Ed25519, passkey (WebAuthn) and ML-DSA-65 verification. Every transaction and rejection links to stellar.expert.</p></div>
                <div><h4>Real</h4><p>The official canaries. Nobody, including us, holds their private keys.</p></div>
                <div><h4>Real</h4><p>The 24-word Lifeboat card. Step 05 rebuilds the ML-DSA key from those words before it signs.</p></div>
                <div className="sim"><h4>Simulated</h4><p>The quantum attacker. The drill canary's key was made by this page, and the attacker is handed Alice's everyday key, which is exactly what Shor's algorithm would give them. A real passkey can't be copied, so in passkey mode your own authenticator stands in for the forgery, and it asks you to confirm.</p></div>
              </div>
            </section>
          </main>


      <LegacyScript />
    </>
  );
}
