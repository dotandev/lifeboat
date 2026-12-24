/**
 * Lifeboat web app: an animated sea that acts out the Q-Day drill as real testnet transactions
 * happen, live canary status (with in-browser key verification), a printable 24-word Lifeboat
 * card, and a mainnet quantum-exposure scanner.
 */
import { Keypair } from "@stellar/stellar-sdk";

import deployments from "../../../deployments/testnet.json";
import { fromHex, toHex } from "../../src/bytes.js";
import { canaryEvents, canaryStatus, fundCanary, nothingUpMySleeveKey, type CanaryEvent, type CanaryStatus } from "../../src/canary.js";
import { QDayDrill, type StepResult } from "../../src/drill.js";
import { type ClassicSigner, quantumKeyFromPhrase, recoveryPhrase } from "../../src/keys.js";
import { Mode, nativeXlm } from "../../src/lifeboat.js";
import { contractUrl, fund, txUrl } from "../../src/network.js";
import { browserPasskey, createBrowserPasskey, type StoredPasskey } from "../../src/passkey.js";
import { plainReason } from "./plain.js";
import { Scene } from "./scene.js";

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const short = (id: string) => `${id.slice(0, 6)}…${id.slice(-6)}`;
const xlm = (stroops: bigint) => `${(Number(stroops) / 1e7).toLocaleString()} XLM`;

const viewer = Keypair.random();
const viewerReady = fund(viewer.publicKey());
/** Run `fn` on an element's event, if this page has the element. */
function on(sel: string, ev: string, fn: (e: Event) => unknown) {
  document.querySelector(sel)?.addEventListener(ev, fn as EventListener);
}

// Pages without a scene get a detached one, so the shared code below needs no checks.
const sceneHost = $("#scene") ?? document.createElement("div");
const scene = new Scene(sceneHost);
scene.reset("Ed25519");
const caption = document.createElement("div");
caption.className = "scene-caption";
caption.textContent = "Alice's account sails on. The canary sings: no quantum computer can break today's locks yet.";
if (sceneHost.isConnected) sceneHost.after(caption);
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
if (!passkeySupported && $("#pk-label")) {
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

/** True while "Play the whole story" runs: keep the scene in view instead of the log. */
let autoplay = false;

function note(text: string, cls = "progress") {
  const li = document.createElement("li");
  li.className = cls;
  li.textContent = text;
  timeline.append(li);
  if (!autoplay) li.scrollIntoView({ behavior: "smooth", block: "nearest" });
  return li;
}

function result(r: StepResult, label = "") {
  const li = document.createElement("li");
  li.className = r.outcome;
  const verdict = r.outcome === "accepted" ? "Worked" : "Stopped";
  const plain = plainReason(r.reason);
  li.innerHTML = `
    <span class="verdict">${verdict}</span>${esc(label || r.step)}
    ${label ? `<div class="reason"><small class="tech">${esc(r.step)}</small></div>` : ""}
    ${plain ? `<div class="reason"><b>${esc(plain)}</b></div>` : ""}
    ${r.reason ? `<div class="reason"><small class="tech">${r.tx ? "rejected on-chain by the contract" : "refused by the contract"}: ${esc(r.reason)}</small></div>` : ""}
    ${r.url ? `<div class="reason"><a class="mono" href="${r.url}" target="_blank" rel="noreferrer">receipt on stellar.expert (${short(r.tx!)})</a></div>` : ""}
    ${r.expected ? "" : `<div class="reason" style="color:var(--bad)">Unexpected outcome</div>`}`;
  timeline.append(li);
  if (!autoplay) li.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

async function refreshAccount() {
  if (!drill?.accountId) return;
  const s = await drill.status();
  const pq = s.effectiveMode === Mode.PqOnly;
  $("#acct-id").innerHTML = `<a href="${contractUrl(s.id)}" target="_blank" rel="noreferrer">${short(s.id)}</a>`;
  $("#acct-key").textContent = drill.alice.everyday.kind === "Passkey" ? "passkey (this device)" : "Ed25519";
  const mode = $("#acct-mode");
  mode.textContent = pq ? "ON for good" : s.effectiveMode === Mode.Hybrid ? "both keys" : "off (normal)";
  mode.className = `pill ${pq ? "pq" : "classic"}`;
  $("#acct-balance").textContent = xlm(s.balance);
  $("#acct-lock").textContent = s.lockdown ? (s.lockdown.startsWith("Canary") ? "went off" : "owner switched it on") : "quiet";
  if (pq) {
    $("#acct-cap").textContent = "everyday key retired";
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
    onProgress: () => {},
    everyday,
    // A real passkey can't be copied: the person's authenticator stands in for the forger.
    forger: everyday,
  });
  words = await recoveryPhrase(drill.alice.pq);
  note(
    `Alice's keys, made in this tab: an everyday key (${kind === "Passkey" ? "your device's Face ID / fingerprint" : "a demo key"}) and a quantum-safe backup key, written down as 24 words on her paper card.`,
  );
  say("Lowering Alice's Lifeboat…");
  const r = await drill.setup();
  scene.launch();
  say("Alice's account is open. Day to day she pays with her everyday key.");
  $("#show-card").removeAttribute("disabled");
  return r;
}

const actions: Record<StepName, () => Promise<StepResult>> = {
  setup,
  async payWithClassicKey() {
    say("Alice pays Bob, as usual.");
    const r = await drill!.payWithClassicKey();
    if (r.outcome === "accepted") await scene.pay(5, false);
    return r;
  },
  async silentThiefHitsCap() {
    say("A sneaky thief has copied Alice's key and tries to quietly take 50 XLM…");
    if (drill!.passkeyMode) note("Your Face ID now plays the thief (a real one can't be copied). Confirm it.", "prompt");
    const r = await drill!.silentThiefHitsCap();
    await scene.attack(r.reason ?? "rejected", r.outcome === "accepted");
    say("Stopped. Like a bank card, the everyday key can only spend 20 XLM a day.");
    return r;
  },
  async attackerSwapsQuantumKey() {
    say("The thief tries to swap Alice's backup key for his own…");
    if (drill!.passkeyMode) note("Your Face ID now plays the thief (a real one can't be copied). Confirm it.", "prompt");
    const r = await drill!.attackerSwapsQuantumKey();
    await scene.attack(r.reason ?? "rejected", r.outcome === "accepted");
    say("Stopped. Changing keys always needs the paper backup card.");
    return r;
  },
  async qDay() {
    say("Quantum computers arrive. Someone claims the public reward…");
    const r = await drill!.qDay();
    if (r.outcome === "accepted") {
      note("The alarm went off. Every Lifeboat now refuses the old kind of key.", "warn");
      await scene.qDay();
      say("Alarm! The Lifeboat cut loose and reached the quantum-safe harbour.");
    }
    return r;
  },
  async attackerDrains() {
    say("The thief goes for all of Alice's money…");
    if (drill!.passkeyMode) note("Your Face ID now plays the thief (a real one can't be copied). Confirm it.", "prompt");
    const r = await drill!.attackerDrains();
    await scene.attack(r.reason ?? "rejected", r.outcome === "accepted");
    say("Nothing moves. Only the quantum-safe card works now.");
    return r;
  },
  async payWithQuantumKey() {
    say("Alice takes her paper backup card out of the drawer…");
    const restored = await quantumKeyFromPhrase(words);
    const same = toHex(restored.publicKey) === toHex(drill!.alice.pq.publicKey);
    note(same ? "Typed in the 24 words from her card: the quantum-safe key is back, and it matches." : "Restored key does not match", same ? "progress" : "rejected");
    drill!.alice.pq = restored; // sign with the key rebuilt from paper
    const r = await drill!.payWithQuantumKey();
    if (r.outcome === "accepted") await scene.pay(5, true);
    say("Alice is safe, and still paying Bob.");
    return r;
  },
  async tryDowngrade() {
    const r = await drill!.tryDowngrade();
    scene.lock();
    say("Safe mode stays on for good. Nobody can switch it off, not even Alice.");
    return r;
  },
};

const errorText = (e: unknown) =>
  e instanceof Error ? e.message : typeof e === "object" ? JSON.stringify(e).slice(0, 200) : String(e);

async function runStep(name: StepName, button: HTMLButtonElement) {
  button.classList.add("busy");
  button.disabled = true;
  try {
    const pending = note(name === "setup" ? "Opening Alice's account on the test network (about 20 seconds)…" : "Sending to Stellar…");
    let r: StepResult;
    try {
      r = await actions[name]();
    } catch (e) {
      // The test network sometimes drops a request. Try once more before giving up.
      if (name === "setup") throw e;
      pending.textContent = "The test network is busy, trying again…";
      await new Promise((ok) => setTimeout(ok, 3000));
      r = await actions[name]();
    }
    pending.remove();
    result(r, button.querySelector("span")?.textContent ?? "");
    await refreshAccount();
    button.classList.add("done");
    const next = order[order.indexOf(name) + 1];
    if (next) ($(`[data-step="${next}"]`) as HTMLButtonElement).disabled = false;
    if (name === "setup") button.disabled = false; // allow a fresh run
  } catch (e) {
    note(`Something went wrong: ${errorText(e)}`, "rejected");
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

// ------------------------------------------------------------------ play the whole drill

on("#play-all", "click", async (e) => {
  const b = e.currentTarget as HTMLButtonElement;
  b.disabled = true;
  autoplay = true;
  const hint = $("#play-all-hint");
  try {
    for (const name of order) {
      const step = $(`[data-step="${name}"]`) as HTMLButtonElement;
      hint.textContent = `Playing: ${step.querySelector("span")!.textContent}`;
      if (name === "setup") {
        document.querySelectorAll<HTMLButtonElement>("[data-step]").forEach((o) => {
          o.classList.remove("done");
          if (o !== step) o.disabled = true;
        });
      }
      ($("#scene") as HTMLElement).scrollIntoView({ behavior: "smooth", block: "center" });
      await runStep(name, step);
      if (!step.classList.contains("done")) throw new Error("step failed");
      await wait(name === "qDay" ? 2500 : 1200);
    }
    hint.textContent = "Done. Every attack was stopped, and Alice can still pay. Open her paper backup card below.";
    $("#drill").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch {
    hint.textContent = "Something went wrong (the test network may be busy). Press play to try again.";
  } finally {
    autoplay = false;
    b.disabled = false;
  }
});

// ------------------------------------------------------------------ the story (animation only)

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
on("#play-story", "click", async (e) => {
  const b = e.currentTarget as HTMLButtonElement;
  b.disabled = true;
  scene.reset("Ed25519");
  say("Alice has an ordinary Stellar account, opened with an ordinary key.");
  await wait(2200);
  scene.launch();
  say("She adds a Lifeboat: a quantum-safe backup key that waits on a paper card.");
  await wait(2200);
  say("Day to day, she pays as usual.");
  await scene.pay(5, false);
  await wait(600);
  say("A thief copies her everyday key and tries to take over the Lifeboat…");
  await scene.attack("QuantumSignatureRequired");
  await wait(400);
  say("Quantum computers arrive. Someone claims the public reward, and the alarm goes off.");
  await scene.qDay();
  say("The Lifeboat cuts loose and sails to the quantum-safe harbour.");
  await wait(1800);
  say("The pirate tries again with the stolen key…");
  await scene.attack("QuantumSignatureRequired");
  say("Only the quantum-safe card works now. Alice keeps paying.");
  await scene.pay(5, true);
  await wait(800);
  scene.lock();
  say("Safe mode, for good. Easy today, safe tomorrow. That's Lifeboat.");
  b.disabled = false;
});

// ------------------------------------------------------------------ the Lifeboat card

on("#show-card", "click", async () => {
  if (!drill) return;
  const restored = await quantumKeyFromPhrase(words);
  const ok = toHex(restored.publicKey) === toHex(drill.alice.pq.publicKey);
  const fp = toHex(drill.alice.pq.publicKey).slice(0, 16);
  $("#paper").innerHTML = `
    <h3>Lifeboat card</h3>
    <div class="meta">account ${esc(drill.accountId)}<br/>quantum-safe key (ML-DSA-65) fingerprint ${fp} · Stellar testnet</div>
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

on("#scan-btn", "click", () => {
  const v = ($("#scan-input") as HTMLInputElement).value.trim();
  if (v) void scan(v);
});
on("#scan-input", "keydown", (e) => {
  if ((e as KeyboardEvent).key === "Enter") $("#scan-btn").click();
});
on("#scan-random", "click", async () => {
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

if ($("#canaries")) {
  loadCanaries().catch((e) => {
    $("#canaries").innerHTML = `<div class="card muted">Could not load canaries: ${esc(String(e))}</div>`;
  });
}
if ($("#netstat")) void networkStats();
if ($("#life")) void import("./family.js");
if ($("#free")) void import("./gasless.js");
