import type { Metadata } from "next";

import { BASE } from "@/components/base";
import deployments from "../../../../../deployments/testnet.json";

export const metadata: Metadata = {
  title: "Developers · Lifeboat",
  description: "Add quantum-ready accounts, money-as-a-link and the quantum alarm to your Stellar app with the Lifeboat SDK.",
};

const FACTORY = deployments.factory!.id;
const [ED, P256] = deployments.canaries.map((c) => c.id);

const sections: { id: string; title: string; text: string; code: string }[] = [
  {
    id: "open",
    title: "Open an account, with zero XLM",
    text: "The address is fixed by the keys, so anyone can pay for the sign-up and nobody has to be trusted with it. The sponsor only pays the fee; it never signs for the user. The card is the post-quantum key: show it as 24 words.",
    code: `import { Keypair } from "@stellar/stellar-sdk";
import { ed25519Signer, localSponsor, openAccount, recoveryPhrase } from "./src/index.js";

const FACTORY = "${FACTORY}";
const relayer = localSponsor(sponsorKeypair, { factory: FACTORY, lifeboatWasm: WASM_HASH });
// or: const relayer = await httpSponsor("https://your-sponsor.example");   (npm run sponsor)

const everyday = ed25519Signer(Keypair.random());   // or browserPasskey(credential): Face ID
const { account, card } = await openAccount({ factory: FACTORY, everyday, relayer });

const words = await recoveryPhrase(card);           // the Lifeboat card: 24 words, on paper`,
  },
  {
    id: "pay",
    title: "Pay, and let the account decide when the card is needed",
    text: "Everyday payments need only the everyday key, up to a daily limit the contract enforces. Above it, or once the account is quantum-locked, the card has to sign too. needsCard() tells your UI in advance; send() throws CardRequired instead of failing on-chain.",
    code: `import { CardRequired, LifeboatAccount, needsCard, quantumKeyFromPhrase, xlm } from "./src/index.js";

const acct = new LifeboatAccount({ account, everyday, relayer });
const d = await acct.details();      // balance, mode, capLeft, guardians, heir, alarms…

await acct.send("GB…", xlm("5"));    // within the limit: everyday key only, fee sponsored

if (needsCard(d, xlm("500"))) {
  const card = await quantumKeyFromPhrase(words);
  await acct.send("GB…", xlm("500"), { card });
}`,
  },
  {
    id: "protect",
    title: "Protection settings",
    text: "Every setting is a call the account makes to itself, so the contract demands the post-quantum card for all of them. A stolen phone or a broken curve can't loosen the rules.",
    code: `import { Mode } from "./src/index.js";

await acct.setDailyCap(xlm("50"), card);                   // a thief with the everyday key gets 50/day, max
await acct.setGuardians(["G…", "G…", "G…"], 2, 86_400, card); // 2 of 3 can replace a lost card, after a day
await acct.setHeir("G…", 365 * 86_400, card);                 // inherits after a year of silence
await acct.setMode(Mode.PqOnly, card);                        // quantum-safe now: card signs everything
await acct.declareEmergency(card);                            // lock it, one way`,
  },
  {
    id: "bottle",
    title: "Money as a link (message in a bottle)",
    text: "Pay into a Lifeboat that doesn't exist yet and put its keys in a link. The recipient needs no wallet and no XLM: opening the link creates the bottle (sponsored) and pours it into their account. Unopened bottles can be swept back by the sender.",
    code: `import { bottleAddress, claimBottle, decodeBottle, encodeBottle, newBottle } from "./src/index.js";

const bottle = newBottle("Happy birthday 🎂");
await acct.send(bottleAddress(FACTORY, bottle), xlm("10"));
const link = \`https://yourapp.example/bottle/#\${encodeBottle(bottle)}\`;   // the # part never reaches a server

// …on the other side:
await claimBottle({ factory: FACTORY, bottle: decodeBottle(code), to: theirAccount, relayer });`,
  },
  {
    id: "alarm",
    title: "Listen for Q-day",
    text: "Two canary contracts hold bounties for keys nobody has (derived from public sentences by hash-to-curve). A valid signature for one can only come from breaking the curve. quantumAlarm() re-derives the keys itself before trusting the chain.",
    code: `import { canaryEvents, quantumAlarm } from "./src/index.js";

const alarm = await quantumAlarm(["${ED}", "${P256}"]);
alarm.tripped;                       // false, until someone forges a signature
alarm.canaries[0].verified;          // true: key re-derived from its seed sentence here

// In a contract:
//   if CanaryClient::new(&env, &canary).tripped() { /* refuse classical signatures */ }`,
  },
  {
    id: "wallets",
    title: "Use it from any dapp (SEP-43)",
    text: "lifeboatWallet() speaks the same interface as Freighter and the Stellar Wallets Kit, so dapps can ask a Lifeboat to sign without knowing what it is.",
    code: `import { lifeboatWallet } from "./src/index.js";

const wallet = lifeboatWallet({ account, keys: { everyday, pq: card }, relayer, approve: async (what) => confirm(what) });
const { address } = await wallet.getAddress();
const { signedTxXdr } = await wallet.signTransaction(xdr, { networkPassphrase, submit: true });`,
  },
  {
    id: "watch",
    title: "Watchtower",
    text: "Poll the canaries (and your Lifeboats) and get told the moment one falls: in the terminal, a Slack or Discord webhook, or a CI job that fails.",
    code: `cd js
npm run watch                                   # every 30 s
npm run watch -- --once                         # exit code 2 if a canary fell (cron / CI)
npm run watch -- --lifeboat C…                  # also report an account's mode
WATCH_WEBHOOK_URL=https://hooks.slack.com/… npm run watch`,
  },
];

export default function Page() {
  return (
    <main className="sub-page dev-page">
      <section className="dev-hero">
        <p className="bracket"><i>[</i> DEVELOPERS <i>]</i></p>
        <h1 className="w-title">Quantum-ready accounts in a few lines.</h1>
        <p className="lede">
          The SDK in <code>js/src/index.ts</code> is what this site runs on: open sponsored accounts, pay with passkeys, send
          money as links, set guardians and heirs, and read the quantum alarm. TypeScript, browser and Node, Stellar testnet.
        </p>
        <div className="row-actions center">
          <a className="cta solid" href="https://github.com/dotandev/lifeboat" target="_blank" rel="noreferrer">Source on GitHub <i>→</i></a>
          <a className="cta" href={`${BASE}/status/#embed`}>Embed the alarm</a>
        </div>
        <pre className="quick">{`git clone https://github.com/dotandev/lifeboat && cd lifeboat/js
npm install
npm run demo        # the whole Q-day drill on testnet, no keys needed
npm test            # offline unit tests
npm run web         # this site on http://localhost:3000`}</pre>
      </section>

      <div className="dev-layout">
        <nav className="dev-toc" aria-label="On this page">
          {sections.map((s) => (
            <a key={s.id} href={`#${s.id}`}>{s.title.split(",")[0].split(" (")[0]}</a>
          ))}
          <a href="#contracts">Contracts</a>
        </nav>
        <div className="dev-body">
          {sections.map((s) => (
            <section key={s.id} id={s.id} className="dev-section">
              <h2>{s.title}</h2>
              <p>{s.text}</p>
              <pre>{s.code}</pre>
            </section>
          ))}
          <section id="contracts" className="dev-section">
            <h2>Deployed on testnet</h2>
            <table className="dev-table">
              <tbody>
                <tr><th>Factory</th><td><code>{FACTORY}</code></td></tr>
                <tr><th>Ed25519 canary</th><td><code>{ED}</code></td></tr>
                <tr><th>P-256 canary</th><td><code>{P256}</code></td></tr>
                <tr><th>Lifeboat wasm</th><td><code>{deployments.wasm.lifeboat}</code></td></tr>
              </tbody>
            </table>
            <p className="muted small">
              The rules live in <code>contracts/lifeboat/src/lib.rs</code> (<code>__check_auth</code>); <code>cargo test</code> runs the
              contract tests with no other setup.
            </p>
          </section>
        </div>
      </div>
    </main>
  );
}
