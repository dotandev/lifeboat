/**
 * Canary watchtower: the quantum alarm bell. Polls the official canaries (and any Lifeboats you
 * name) and shouts the moment one falls: in the terminal, and to a webhook if you set one.
 *
 *   npm run watch                         # watch the official canaries, poll every 30 s
 *   npm run watch -- --once               # check once and exit (exit code 2 if any canary fell)
 *   npm run watch -- --lifeboat C...      # also report a Lifeboat's effective mode
 *   WATCH_WEBHOOK_URL=https://... npm run watch   # Slack / Discord / any JSON webhook
 */
import { Keypair } from "@stellar/stellar-sdk";

import { canaryEvents, canaryStatus } from "./canary.js";
import { loadDeployments } from "./deployments.js";
import { Mode, lifeboatStatus } from "./lifeboat.js";
import { contractUrl, fund, txUrl } from "./network.js";

const args = process.argv.slice(2);
const once = args.includes("--once");
const lifeboats = args.flatMap((a, i) => (a === "--lifeboat" && args[i + 1] ? [args[i + 1]] : []));
const extra = args.flatMap((a, i) => (a === "--canary" && args[i + 1] ? [args[i + 1]] : []));
const every = Number(process.env.WATCH_INTERVAL_SECONDS ?? 30) * 1000;
const webhook = process.env.WATCH_WEBHOOK_URL;

async function alarm(text: string) {
  console.log(`\x1b[41m\x1b[97m 🚨 QUANTUM ALARM \x1b[0m ${text}`);
  process.stdout.write("\x07");
  if (!webhook) return;
  try {
    await fetch(webhook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, content: text }), // Slack uses text, Discord uses content
    });
  } catch (e) {
    console.error(`webhook failed: ${e}`);
  }
}

async function main() {
  const d = loadDeployments();
  const canaries = [...(d?.canaries.map((c) => c.id) ?? []), ...extra];
  const viewer = Keypair.random();
  await fund(viewer.publicKey());
  const fallen = new Set<string>();
  console.log(`🛟 Lifeboat watchtower: ${canaries.length} canar${canaries.length === 1 ? "y" : "ies"}, ${lifeboats.length} Lifeboat(s)${webhook ? ", webhook on" : ""}`);

  for (;;) {
    const stamp = new Date().toISOString().slice(11, 19);
    for (const id of canaries) {
      const s = await canaryStatus(viewer.publicKey(), id);
      const bounty = s.bounty.map((b) => `${Number(b.amount) / 1e7} XLM`).join(" + ");
      if (s.tripped && !fallen.has(id)) {
        fallen.add(id);
        const ev = (await canaryEvents(id).catch(() => [])).find((e) => e.kind === "tripped");
        await alarm(
          `The ${s.scheme === "Ed25519" ? "Ed25519" : "P-256"} canary ${id} has been claimed${s.trip ? ` at ledger ${s.trip.ledger}` : ""}. ` +
            `Someone can forge ${s.scheme === "Ed25519" ? "Ed25519" : "P-256"} signatures. Lifeboats watching it are now post-quantum only. ` +
            `${ev ? txUrl(ev.tx) : contractUrl(id)}`,
        );
      } else if (!s.tripped) {
        console.log(`${stamp}  🐤 ${s.scheme.padEnd(9)} ${id.slice(0, 8)}…  alive   bounty ${bounty}`);
      }
    }
    for (const id of lifeboats) {
      const l = await lifeboatStatus(viewer.publicKey(), id);
      console.log(`${stamp}  🛟 Lifeboat  ${id.slice(0, 8)}…  ${Mode[l.effectiveMode]}${l.lockdown ? ` (lockdown: ${l.lockdown})` : ""}`);
    }
    if (once) process.exit(fallen.size ? 2 : 0);
    await new Promise((r) => setTimeout(r, every));
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
