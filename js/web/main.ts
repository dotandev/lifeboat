/**
 * Lifeboat web app: an animated sea that acts out the Q-Day drill as real testnet transactions
 * happen, live canary status (with in-browser key verification), a printable 24-word Lifeboat
 * card, and a mainnet quantum-exposure scanner.
 */
import { Keypair } from "@stellar/stellar-sdk";

import deployments from "../../deployments/testnet.json";
import { fromHex, toHex } from "../src/bytes.js";
import { canaryEvents, canaryStatus, fundCanary, nothingUpMySleeveKey, type CanaryEvent, type CanaryStatus } from "../src/canary.js";
import { QDayDrill, type StepResult } from "../src/drill.js";
import { type ClassicSigner, quantumKeyFromPhrase, recoveryPhrase } from "../src/keys.js";
import { Mode, nativeXlm } from "../src/lifeboat.js";
import { contractUrl, fund, txUrl } from "../src/network.js";
import { browserPasskey, createBrowserPasskey, type StoredPasskey } from "../src/passkey.js";
import { Scene } from "./scene.js";

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const short = (id: string) => `${id.slice(0, 6)}…${id.slice(-6)}`;
const xlm = (stroops: bigint) => `${(Number(stroops) / 1e7).toLocaleString()} XLM`;

const viewer = Keypair.random();
const viewerReady = fund(viewer.publicKey());
const scene = new Scene($("#scene"));
scene.reset("Ed25519");
const caption = document.createElement("div");
caption.className = "scene-caption";
caption.textContent = "Alice's account sails on. The canary sings: nobody can forge Ed25519 or P-256 yet.";
$("#scene").after(caption);
const say = (t: string) => {
  caption.style.opacity = "0";
  setTimeout(() => {
    caption.textContent = t;
    caption.style.opacity = "1";
  }, 250);
};

// Fade sections in as they scroll into view.
const io = new IntersectionObserver((entries) =>
  entries.forEach((e) => e.isIntersecting && e.target.classList.add("in")),
);
document.querySelectorAll(".reveal").forEach((el) => io.observe(el));

// ------------------------------------------------------------------ canaries

function feed(events: CanaryEvent[]): string {
  if (!events.length) return `<li class="muted">No deposits yet in the RPC's event window. Be the first.</li>`;
  return events
    .slice(0, 5)
    .map((e) =>
      e.kind === "tripped"
        ? `<li class="trip">Claimed by <span class="mono">${short(e.who)}</span> · <a href="${txUrl(e.tx)}" target="_blank" rel="noreferrer">tx</a></li>`
        : `<li>+${xlm(e.amount ?? 0n)} from <span class="mono">${short(e.who)}</span> · <a href="${txUrl(e.tx)}" target="_blank" rel="noreferrer">tx</a></li>`,
    )
    .join("");
}

function canaryCard(s: CanaryStatus, verified: boolean, events: CanaryEvent[]): string {
  const name = s.scheme === "Ed25519" ? "Ed25519 canary" : "P-256 (passkey) canary";
  const guards = s.scheme === "Ed25519" ? "Stellar accounts & most smart wallets" : "passkey / WebAuthn smart wallets";
  const bounty = s.bounty.map((b) => xlm(b.amount)).join(" + ") || "–";
  return `
    <div class="card" data-canary="${s.id}">
      <h3>${name} <span class="pill ${s.tripped ? "dead" : "alive"}">${s.tripped ? "fallen" : "alive"}</span></h3>
      <dl class="kv">
        <dt>Guards</dt><dd>${guards}</dd>
        <dt>Bounty</dt><dd><b class="bounty">${bounty}</b> to whoever forges a signature</dd>
        <dt>Seed</dt><dd class="mono">"${esc(s.seed)}"</dd>
        <dt>Key</dt><dd class="mono">${s.publicKeyHex.slice(0, 40)}…</dd>
        <dt>Check</dt><dd>${verified ? "Re-derived in your browser: nobody knows the private key" : "Key does not match seed"}</dd>
        <dt>Contract</dt><dd><a class="mono" href="${contractUrl(s.id)}" target="_blank" rel="noreferrer">${short(s.id)}</a></dd>
      </dl>
      <div class="fund">
        <button class="cta solid" data-fund="${s.id}" ${s.tripped ? "disabled" : ""}><span>Grow the bounty by 100 XLM</span> <i>+</i></button>
        <small>A bigger bounty pays a quantum attacker to go public instead of stealing quietly. Testnet XLM, from a throwaway account.</small>
      </div>
      <p class="bracket small"><i>[</i> RECENT <i>]</i></p>
      <ul class="feed">${feed(events)}</ul>
    </div>`;
}

async function loadCanaries() {
  await viewerReady;
  const cards = await Promise.all(
    deployments.canaries.map(async (c) => {
      const [s, events] = await Promise.all([
        canaryStatus(viewer.publicKey(), c.id),
        canaryEvents(c.id).catch(() => [] as CanaryEvent[]),
      ]);
      const verified = toHex(nothingUpMySleeveKey(s.scheme, s.seed)) === s.publicKeyHex;
      return canaryCard(s, verified, events);
    }),
  );
  $("#canaries").innerHTML = cards.join("");
  document.querySelectorAll<HTMLButtonElement>("[data-fund]").forEach((b) =>
    b.addEventListener("click", () => void growBounty(b)),
  );
}

async function growBounty(b: HTMLButtonElement) {
  const id = b.dataset.fund!;
  const card = b.closest(".card") as HTMLElement;
  const label = b.querySelector("span") as HTMLElement;
  b.disabled = true;
  label.textContent = "Sending 100 XLM…";
  try {
    await viewerReady;
    await fundCanary({ source: viewer, canaryId: id, token: nativeXlm(), amount: 100n * 10_000_000n });
    const [s, events] = await Promise.all([canaryStatus(viewer.publicKey(), id), canaryEvents(id).catch(() => [])]);
    const el = card.querySelector(".bounty") as HTMLElement;
    el.textContent = s.bounty.map((x) => xlm(x.amount)).join(" + ");
    el.animate([{ transform: "scale(1)" }, { transform: "scale(1.35)", color: "var(--accent)" }, { transform: "scale(1)" }], { duration: 700 });
    (card.querySelector(".feed") as HTMLElement).innerHTML = feed(events);
    label.textContent = "Thanks! Add another 100 XLM";
  } catch (e) {
    label.textContent = `Failed: ${e instanceof Error ? e.message.slice(0, 60) : String(e)}`;
  } finally {
    b.disabled = false;
  }
}

// ------------------------------------------------------------------ everyday key picker

const passkeySupported = typeof window.PublicKeyCredential !== "undefined" && window.isSecureContext;
if (!passkeySupported) {
  const l = $("#pk-label");
  l.classList.add("off");
  l.title = "This browser can't make passkeys here";
  (l.querySelector("input") as HTMLInputElement).disabled = true;
}
const chosenKey = () =>
  (document.querySelector('input[name="everyday"]:checked') as HTMLInputElement).value as "Ed25519" | "Passkey";

async function passkeySigner(): Promise<ClassicSigner> {
  const saved = localStorage.getItem("lifeboat-passkey");
  let stored: StoredPasskey;
  if (saved) {
    stored = JSON.parse(saved) as StoredPasskey;
    note("Using the Lifeboat passkey you made on this device earlier.");
  } else {
    note("Create a passkey for Alice (your device will ask for Face ID, Touch ID or PIN)…", "prompt");
    stored = await createBrowserPasskey("Alice (Lifeboat demo)");
    localStorage.setItem("lifeboat-passkey", JSON.stringify(stored));
  }
  return browserPasskey(stored, () => note("Confirm with your passkey…", "prompt"));
}

// ------------------------------------------------------------------ drill

const timeline = $("#timeline");
let drill: QDayDrill | null = null;
let words: string[] = [];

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
  const verdict = r.outcome === "accepted" ? "Accepted" : r.tx ? "Rejected on-chain" : "Rejected";
  li.innerHTML = `
    <span class="verdict">${verdict}</span>${esc(r.step)}
    ${r.reason ? `<div class="reason">contract said: <b>${esc(r.reason)}</b></div>` : ""}
    ${r.url ? `<div class="reason"><a class="mono" href="${r.url}" target="_blank" rel="noreferrer">${short(r.tx!)} on stellar.expert</a></div>` : ""}
    ${r.expected ? "" : `<div class="reason" style="color:var(--bad)">Unexpected outcome</div>`}`;
  timeline.append(li);
  li.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function refreshAccount() {
  if (!drill?.accountId) return;
  const s = await drill.status();
  const pq = s.effectiveMode === Mode.PqOnly;
  $("#acct-id").innerHTML = `<a href="${contractUrl(s.id)}" target="_blank" rel="noreferrer">${short(s.id)}</a>`;
  $("#acct-key").textContent = drill.alice.everyday.kind === "Passkey" ? "passkey (this device)" : "Ed25519";
  const mode = $("#acct-mode");
  mode.textContent = pq ? "post-quantum only" : Mode[s.effectiveMode];
  mode.className = `pill ${pq ? "pq" : "classic"}`;
  $("#acct-balance").textContent = xlm(s.balance);
  $("#acct-lock").textContent = s.lockdown ? (s.lockdown.startsWith("Canary") ? "canary fell" : "owner") : "none";
  if (pq) {
    $("#acct-cap").textContent = "off: post-quantum only";
    ($("#cap-meter") as HTMLElement).style.width = "100%";
  } else if (s.classicLimit !== null) {
    $("#acct-cap").textContent = `${xlm(s.classicSpent)} of ${xlm(s.classicLimit)}`;
    ($("#cap-meter") as HTMLElement).style.width = `${Math.min(100, (Number(s.classicSpent) / Number(s.classicLimit)) * 100)}%`;
  }
  $("#account").classList.toggle("locked", pq);
}

type StepName = "setup" | "payWithClassicKey" | "silentThiefHitsCap" | "attackerSwapsQuantumKey" | "qDay" | "attackerDrains" | "payWithQuantumKey" | "tryDowngrade";
const order: StepName[] = ["setup", "payWithClassicKey", "silentThiefHitsCap", "attackerSwapsQuantumKey", "qDay", "attackerDrains", "payWithQuantumKey", "tryDowngrade"];

async function setup() {
  timeline.innerHTML = "";
  const kind = chosenKey();
  scene.reset(kind);
  document.querySelectorAll(".kname").forEach((el) => (el.textContent = kind === "Passkey" ? "passkey" : "Ed25519 key"));
  const everyday = kind === "Passkey" ? await passkeySigner() : undefined;
  drill = new QDayDrill({
    lifeboatWasm: fromHex(deployments.wasm.lifeboat),
    canaryWasm: fromHex(deployments.wasm.canary),
    officialCanaries: deployments.canaries.map((c) => c.id),
    onProgress: (m) => note(m),
    everyday,
    // A real passkey can't be copied: the person's authenticator stands in for the forger.
    forger: everyday,
  });
  words = await recoveryPhrase(drill.alice.pq);
  note(
    `Alice's keys made in this tab: ${kind === "Passkey" ? "passkey (P-256, on your device)" : `Ed25519 ${short(drill.alice.everyday.label)}`} + ML-DSA-65 (1,952-byte public key, backed up as 24 words).`,
  );
  say("Lowering Alice's Lifeboat…");
  const r = await drill.setup();
  scene.launch();
  say("The Lifeboat rides alongside, ready. Everyday payments still use the cheap classical key.");
  $("#show-card").removeAttribute("disabled");
  return r;
}

const actions: Record<StepName, () => Promise<StepResult>> = {
  setup,
  async payWithClassicKey() {
    say(`Alice pays Bob with her ${drill!.passkeyMode ? "passkey" : "Ed25519 key"}.`);
    const r = await drill!.payWithClassicKey();
    if (r.outcome === "accepted") await scene.pay(5, false);
    return r;
  },
  async silentThiefHitsCap() {
    say("A silent thief forges Alice's key but never touches a canary, so no alarm goes off…");
    if (drill!.passkeyMode) note("Your passkey now plays the thief's forged signature. Confirm it.", "prompt");
    const r = await drill!.silentThiefHitsCap();
    await scene.attack(r.reason ?? "rejected", r.outcome === "accepted");
    say("Capped. The classical key alone can move only 20 XLM a day. More needs ML-DSA.");
    return r;
  },
  async attackerSwapsQuantumKey() {
    say("A thief with Alice's classical key tries to replace her post-quantum key…");
    if (drill!.passkeyMode) note("Your passkey now plays the thief's forged signature. Confirm it.", "prompt");
    const r = await drill!.attackerSwapsQuantumKey();
    await scene.attack(r.reason ?? "rejected", r.outcome === "accepted");
    say("Bounced. Changing keys always needs the ML-DSA key.");
    return r;
  },
  async qDay() {
    say("Q-Day. Someone builds a machine that forges classical signatures…");
    const r = await drill!.qDay();
    if (r.outcome === "accepted") {
      note("The canary has fallen. Every Lifeboat watching it now refuses classical signatures.", "warn");
      await scene.qDay();
      say("The canary fell. The Lifeboat cut loose and reached the post-quantum harbour.");
    }
    return r;
  },
  async attackerDrains() {
    say("The pirate goes for Alice's money with a forged classical signature…");
    if (drill!.passkeyMode) note("Your passkey now plays the attacker's forged signature. Confirm it.", "prompt");
    const r = await drill!.attackerDrains();
    await scene.attack(r.reason ?? "rejected", r.outcome === "accepted");
    say("Nothing moves. After Q-Day only ML-DSA signatures count.");
    return r;
  },
  async payWithQuantumKey() {
    say("Alice takes her Lifeboat card out of the drawer…");
    const restored = await quantumKeyFromPhrase(words);
    const same = toHex(restored.publicKey) === toHex(drill!.alice.pq.publicKey);
    note(same ? "Rebuilt Alice's ML-DSA-65 key from the 24 words on her Lifeboat card: it matches." : "Restored key does not match", same ? "progress" : "rejected");
    drill!.alice.pq = restored; // sign with the key rebuilt from paper
    const r = await drill!.payWithQuantumKey();
    if (r.outcome === "accepted") await scene.pay(5, true);
    say("Alice is safe, and still paying Bob, with post-quantum signatures.");
    return r;
  },
  async tryDowngrade() {
    const r = await drill!.tryDowngrade();
    scene.lock();
    say("Locked for good. Nobody can switch the account back to classical keys.");
    return r;
  },
};

async function runStep(name: StepName, button: HTMLButtonElement) {
  button.classList.add("busy");
  button.disabled = true;
  try {
    const pending = name === "setup" ? null : note("Signing and submitting…");
    const r = await actions[name]();
    pending?.remove();
    result(r);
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

// ------------------------------------------------------------------ the story (animation only)

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
$("#play-story").addEventListener("click", async (e) => {
  const b = e.currentTarget as HTMLButtonElement;
  b.disabled = true;
  scene.reset("Ed25519");
  say("Alice has an ordinary Stellar account, guarded by an Ed25519 key.");
  await wait(2200);
  scene.launch();
  say("She adds a Lifeboat: a post-quantum ML-DSA-65 key that waits alongside.");
  await wait(2200);
  say("Day to day, she pays with her cheap Ed25519 key.");
  await scene.pay(5, false);
  await wait(600);
  say("A thief steals her Ed25519 key and tries to take over the Lifeboat…");
  await scene.attack("QuantumSignatureRequired");
  await wait(400);
  say("Q-Day: someone can forge Ed25519. They claim a canary's bounty to prove it.");
  await scene.qDay();
  say("The canary fell, so the Lifeboat cut loose to the post-quantum harbour.");
  await wait(1800);
  say("The pirate fires again with forged Ed25519 signatures…");
  await scene.attack("QuantumSignatureRequired");
  say("Only ML-DSA signatures count now. Alice keeps paying, post-quantum.");
  await scene.pay(5, true);
  await wait(800);
  scene.lock();
  say("Locked for good. Cheap today, safe on Q-Day. That's Lifeboat.");
  b.disabled = false;
});

// ------------------------------------------------------------------ the Lifeboat card

$("#show-card").addEventListener("click", async () => {
  if (!drill) return;
  const restored = await quantumKeyFromPhrase(words);
  const ok = toHex(restored.publicKey) === toHex(drill.alice.pq.publicKey);
  const fp = toHex(drill.alice.pq.publicKey).slice(0, 16);
  $("#paper").innerHTML = `
    <h3>Lifeboat card</h3>
    <div class="meta">account ${esc(drill.accountId)}<br/>ML-DSA-65 key fingerprint ${fp} · Stellar testnet</div>
    <ol class="words">${words.map((w) => `<li>${w}</li>`).join("")}</ol>
    <p class="${ok ? "ok" : ""}">${ok ? "Checked just now: these 24 words rebuild this account's post-quantum key." : "Check failed"}</p>
    <div class="steps-qday">
      <b>Keep this offline. You won't need it until Q-Day.</b> When a canary falls, your account stops
      accepting your everyday key. Type these words into any Lifeboat wallet to rebuild your ML-DSA-65
      key and keep paying, post-quantum.
      <br/>Watching: ${deployments.canaries.map((c) => `${c.scheme === "Ed25519" ? "Ed25519" : "P-256"} canary ${short(c.id)}`).join(", ")}${drill.drillCanaryId ? `, drill canary ${short(drill.drillCanaryId)}` : ""}.
    </div>
    <p class="warn">Demo card for a throwaway testnet account. A real card is the only copy of your post-quantum key.</p>
    <div class="actions"><button class="cta solid" id="print">Print or save as PDF <i>→</i></button><button class="cta" id="close">Close <i>×</i></button></div>`;
  const dlg = $("#card") as HTMLDialogElement;
  dlg.showModal();
  $("#print").onclick = () => window.print();
  $("#close").onclick = () => dlg.close();
});

// ------------------------------------------------------------------ mainnet exposure scanner

const HORIZON = "https://horizon.stellar.org";

interface HorizonAccount {
  id: string;
  balances: { asset_type: string; asset_code?: string; balance: string }[];
  signers: { key: string; type: string; weight: number }[];
  thresholds: { med_threshold: number };
}

async function scan(id: string) {
  const out = $("#scan-report");
  out.innerHTML = `<div class="card muted">Scanning ${esc(short(id))} on mainnet…</div>`;
  try {
    const res = await fetch(`${HORIZON}/accounts/${encodeURIComponent(id)}`);
    if (res.status === 404) throw new Error("no such account on mainnet");
    if (!res.ok) throw new Error(`Horizon said ${res.status}`);
    const a = (await res.json()) as HorizonAccount;
    const xlmBal = Number(a.balances.find((b) => b.asset_type === "native")?.balance ?? 0);
    const others = a.balances.filter((b) => b.asset_type !== "native" && Number(b.balance) > 0);
    const classical = a.signers.filter((s) => s.weight > 0 && s.type === "ed25519_public_key");
    const exposed = classical.length;
    const pct = exposed ? 100 : 0;
    out.innerHTML = `
      <div class="card">
        <div class="verdict-big" style="color:${exposed ? "var(--bad)" : "var(--ok)"}">
          ${exposed ? "Quantum-exposed" : "No classical signers"}
        </div>
        <div class="meter"><i id="meter"></i></div>
        <dl class="kv">
          <dt>Account</dt><dd class="mono">${esc(a.id)}</dd>
          <dt>At risk</dt><dd><b>${xlmBal.toLocaleString(undefined, { maximumFractionDigits: 2 })} XLM</b>${others.length ? ` + ${others.length} other asset${others.length > 1 ? "s" : ""}` : ""}</dd>
          <dt>Signers</dt><dd>${classical.length} Ed25519 key${classical.length === 1 ? "" : "s"}, every one already public on-chain${a.signers.length > classical.length ? `, plus ${a.signers.length - classical.length} other signer type(s)` : ""}</dd>
          <dt>Why</dt><dd>A Stellar G-address <em>is</em> an Ed25519 public key. Shor's algorithm turns it into the private key, so Q-Day needs no mistake from the owner.</dd>
          <dt>Fix</dt><dd>Move long-term funds to a Lifeboat account: same everyday key, plus a post-quantum key that takes over the moment a canary falls.</dd>
        </dl>
      </div>`;
    requestAnimationFrame(() => (($("#meter") as HTMLElement).style.width = `${pct}%`));
  } catch (e) {
    out.innerHTML = `<div class="card muted">Couldn't scan: ${esc(e instanceof Error ? e.message : String(e))}</div>`;
  }
}

$("#scan-btn").addEventListener("click", () => {
  const v = ($("#scan-input") as HTMLInputElement).value.trim();
  if (v) void scan(v);
});
($("#scan-input") as HTMLInputElement).addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("#scan-btn").click();
});
$("#scan-random").addEventListener("click", async () => {
  try {
    const res = await fetch(`${HORIZON}/payments?order=desc&limit=20`);
    const body = (await res.json()) as { _embedded: { records: { from?: string; source_account: string }[] } };
    const recs = body._embedded.records;
    const pick = recs[Math.floor(Math.random() * recs.length)];
    const id = pick.from ?? pick.source_account;
    ($("#scan-input") as HTMLInputElement).value = id;
    void scan(id);
  } catch (e) {
    $("#scan-report").innerHTML = `<div class="card muted">Couldn't reach mainnet Horizon: ${esc(String(e))}</div>`;
  }
});

async function networkStats() {
  try {
    const res = await fetch(`${HORIZON}/ledgers?order=desc&limit=1`);
    const body = (await res.json()) as { _embedded: { records: { total_coins: string; sequence: number }[] } };
    const l = body._embedded.records[0];
    const coins = Number(l.total_coins);
    let shown = 0;
    $("#netstat").innerHTML = `
      <div><b id="coins">0</b><span>XLM in existence (mainnet ledger ${l.sequence.toLocaleString()})</span></div>
      <div><b>100%</b><span>of G-accounts have a public Ed25519 key</span></div>
      <div><b>0</b><span>of them switch to post-quantum on their own. Lifeboat does.</span></div>`;
    const el = $("#coins");
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / 1800);
      shown = coins * (1 - Math.pow(1 - p, 3));
      el.textContent = `${(shown / 1e9).toFixed(2)}B`;
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  } catch {
    /* mainnet stats are a nice-to-have */
  }
}

loadCanaries().catch((e) => {
  $("#canaries").innerHTML = `<div class="card muted">Could not load canaries: ${esc(String(e))}</div>`;
});
void networkStats();
import "./family.js";
import "./gasless.js";
