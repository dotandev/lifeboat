/**
 * Lifeboat web app: live canary status (with in-browser key verification) and an interactive
 * Q-Day drill that sends real testnet transactions from the browser.
 */
import { Keypair } from "@stellar/stellar-sdk";

import deployments from "../../deployments/testnet.json";
import { fromHex, toHex } from "../src/bytes.js";
import { canaryStatus, nothingUpMySleeveKey, type CanaryStatus } from "../src/canary.js";
import { QDayDrill, type StepResult } from "../src/drill.js";
import { Mode } from "../src/lifeboat.js";
import { contractUrl, fund } from "../src/network.js";

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const short = (id: string) => `${id.slice(0, 6)}…${id.slice(-6)}`;
const xlm = (stroops: bigint) => `${(Number(stroops) / 1e7).toLocaleString()} XLM`;

const viewer = Keypair.random();
const viewerReady = fund(viewer.publicKey());

// ------------------------------------------------------------------ canaries

function canaryCard(s: CanaryStatus, verified: boolean): string {
  const name = s.scheme === "Ed25519" ? "Ed25519 canary" : "P-256 (passkey) canary";
  const guards = s.scheme === "Ed25519" ? "Stellar accounts & most smart wallets" : "passkey / WebAuthn smart wallets";
  const bounty = s.bounty.map((b) => xlm(b.amount)).join(" + ") || "–";
  return `
    <div class="card">
      <h3>${name} <span class="pill ${s.tripped ? "dead" : "alive"}">${s.tripped ? "FALLEN" : "🐤 alive"}</span></h3>
      <dl class="kv">
        <dt>Guards</dt><dd>${guards}</dd>
        <dt>Bounty</dt><dd><b>${bounty}</b> to whoever forges a signature</dd>
        <dt>Seed</dt><dd class="mono">"${esc(s.seed)}"</dd>
        <dt>Key</dt><dd class="mono">${s.publicKeyHex.slice(0, 40)}…</dd>
        <dt>Check</dt><dd>${verified ? "✅ re-derived in your browser: nobody knows the private key" : "❌ key does not match seed"}</dd>
        <dt>Contract</dt><dd><a class="mono" href="${contractUrl(s.id)}" target="_blank" rel="noreferrer">${short(s.id)}</a></dd>
      </dl>
    </div>`;
}

async function loadCanaries() {
  await viewerReady;
  const cards = await Promise.all(
    deployments.canaries.map(async (c) => {
      const s = await canaryStatus(viewer.publicKey(), c.id);
      const verified = toHex(nothingUpMySleeveKey(s.scheme, s.seed)) === s.publicKeyHex;
      return canaryCard(s, verified);
    }),
  );
  $("#canaries").innerHTML = cards.join("");
}

// ------------------------------------------------------------------ drill

const timeline = $("#timeline");
let drill: QDayDrill | null = null;

function note(text: string, cls = "progress") {
  const li = document.createElement("li");
  li.className = cls;
  li.textContent = text;
  timeline.append(li);
  li.scrollIntoView({ behavior: "smooth", block: "nearest" });
  return li;
}

function result(r: StepResult) {
  const li = document.createElement("li");
  li.className = r.outcome;
  const verdict = r.outcome === "accepted" ? "✔ accepted" : r.tx ? "✘ rejected on-chain" : "✘ rejected";
  li.innerHTML = `
    <span class="verdict">${verdict}</span>${esc(r.step)}
    ${r.reason ? `<div class="reason">contract said: <b>${esc(r.reason)}</b></div>` : ""}
    ${r.url ? `<div class="reason"><a class="mono" href="${r.url}" target="_blank" rel="noreferrer">${short(r.tx!)} on stellar.expert</a></div>` : ""}
    ${r.expected ? "" : `<div class="reason" style="color:var(--bad)">⚠ unexpected outcome</div>`}`;
  timeline.append(li);
  li.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function refreshAccount() {
  if (!drill?.accountId) return;
  const s = await drill.status();
  const pq = s.effectiveMode === Mode.PqOnly;
  $("#acct-id").innerHTML = `<a href="${contractUrl(s.id)}" target="_blank" rel="noreferrer">${short(s.id)}</a>`;
  const mode = $("#acct-mode");
  mode.textContent = pq ? "post-quantum only" : Mode[s.effectiveMode];
  mode.className = `pill ${pq ? "pq" : "classic"}`;
  $("#acct-balance").textContent = xlm(s.balance);
  $("#acct-lock").textContent = s.lockdown ? (s.lockdown.startsWith("Canary") ? "🐤 canary fell" : "owner") : "none";
  $("#account").classList.toggle("locked", pq);
}

type StepName = "setup" | "payWithClassicKey" | "attackerSwapsQuantumKey" | "qDay" | "attackerDrains" | "payWithQuantumKey" | "tryDowngrade";
const order: StepName[] = ["setup", "payWithClassicKey", "attackerSwapsQuantumKey", "qDay", "attackerDrains", "payWithQuantumKey", "tryDowngrade"];

async function runStep(name: StepName, button: HTMLButtonElement) {
  button.classList.add("busy");
  button.disabled = true;
  try {
    if (name === "setup") {
      timeline.innerHTML = "";
      drill = new QDayDrill({
        lifeboatWasm: fromHex(deployments.wasm.lifeboat),
        canaryWasm: fromHex(deployments.wasm.canary),
        officialCanaries: deployments.canaries.map((c) => c.id),
        onProgress: (m) => note(m),
      });
      note(`Alice's keys generated in this tab: Ed25519 ${short(drill.alice.classic.publicKey())}, ML-DSA-65 (1,952-byte public key)`);
    }
    const pending = name === "setup" ? null : note("Signing and submitting…");
    const r = await (drill![name] as () => Promise<StepResult>).call(drill);
    pending?.remove();
    result(r);
    if (name === "qDay") note("🐤 The canary has fallen. Every Lifeboat watching it now refuses Ed25519.", "warn");
    await refreshAccount();
    button.classList.add("done");
    const next = order[order.indexOf(name) + 1];
    if (next) ($(`[data-step="${next}"]`) as HTMLButtonElement).disabled = false;
    if (name === "setup") button.disabled = false; // allow a fresh run
  } catch (e) {
    note(`Error: ${e instanceof Error ? e.message : String(e)}`, "rejected");
    button.disabled = false;
  } finally {
    button.classList.remove("busy");
  }
}

document.querySelectorAll<HTMLButtonElement>("[data-step]").forEach((b) => {
  b.addEventListener("click", () => {
    if (b.dataset.step === "setup") {
      document.querySelectorAll<HTMLButtonElement>("[data-step]").forEach((o) => {
        o.classList.remove("done");
        if (o !== b) o.disabled = true;
      });
    }
    void runStep(b.dataset.step as StepName, b);
  });
});

loadCanaries().catch((e) => {
  $("#canaries").innerHTML = `<div class="card muted">Could not load canaries: ${esc(String(e))}</div>`;
});
