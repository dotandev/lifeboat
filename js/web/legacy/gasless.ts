/**
 * "Sign up free": open a Lifeboat with a passkey and no XLM, then pay with the fee sponsored.
 * Uses the sponsor at NEXT_PUBLIC_SPONSOR_URL if set (`npm run sponsor`), otherwise runs the same
 * sponsor code in the page with a friendbot-funded fee key.
 */
import { Keypair } from "@stellar/stellar-sdk";

import deployments from "../../../deployments/testnet.json";
import type { StepResult } from "../../src/drill.js";
import { GaslessDrill } from "../../src/gasless.js";
import type { ClassicSigner } from "../../src/keys.js";
import { fund } from "../../src/network.js";
import { browserPasskey, createBrowserPasskey, softwarePasskey, type StoredPasskey } from "../../src/passkey.js";
import { httpSponsor, localSponsor, type Relayer } from "../../src/sponsor.js";
import { reasonHtml } from "./plain.js";

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const list = $("#free-log");
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The shared drill narrates "Ada"; on this page it's you. */
const you = (t: string) =>
  t
    .replace(/^Ada's/, "Your")
    .replace(/Ada's/g, "your")
    .replace(/\bher\b/g, "your")
    .replace(/^Ada pays/, "You pay")
    .replace(/Ada/g, "you");

function log(r: StepResult | string) {
  const li = document.createElement("li");
  if (typeof r === "string") li.textContent = r;
  else {
    li.className = r.outcome;
    li.innerHTML = `<b>${r.outcome === "accepted" ? "done" : "stopped"}</b>${esc(you(r.step).replace(/: C[A-Z0-9]{55}$/, ""))}${reasonHtml(r.reason && you(r.reason), esc)}${r.url ? ` · <a href="${r.url}" target="_blank" rel="noreferrer">receipt</a>` : ""}`;
  }
  list.append(li);
}

/** Light up the path a request takes: you -> sponsor -> Stellar. */
async function travel() {
  const nodes = ["#n-you", "#n-sponsor", "#n-chain"].map((s) => $(s));
  const wires = Array.from(document.querySelectorAll<SVGElement>("#free .wire"));
  nodes[0].classList.add("lit");
  wires[0].classList.add("live");
  await pause(500);
  nodes[1].classList.add("lit");
  wires[1].classList.add("live");
  await pause(500);
  nodes[2].classList.add("lit");
}
function rest() {
  document.querySelectorAll("#free .lit").forEach((n) => n.classList.remove("lit"));
  document.querySelectorAll("#free .live").forEach((n) => n.classList.remove("live"));
}

function hint(text: string) {
  const h = $("#free-hint");
  h.textContent = text;
  h.classList.add("now");
}

function setMeter(id: string, text: string) {
  const el = $(id);
  el.textContent = text;
  el.classList.remove("bump");
  void el.offsetWidth;
  el.classList.add("bump");
}

let relayer: Relayer | null = null;
let drill: GaslessDrill | null = null;
let sponsorStart = 0n;
let created = false;

async function getRelayer(): Promise<Relayer> {
  if (relayer) return relayer;
  const url = process.env.NEXT_PUBLIC_SPONSOR_URL;
  if (url) {
    log(`Using the sponsor at ${url}.`);
    relayer = await httpSponsor(url);
  } else {
    if (!deployments.factory) throw new Error("no factory in deployments/testnet.json: run `npm run gasless` once");
    log("Getting the fee sponsor ready…");
    const key = Keypair.random();
    await fund(key.publicKey());
    relayer = localSponsor(key, { factory: deployments.factory.id, lifeboatWasm: deployments.wasm.lifeboat });
  }
  return relayer;
}

async function everydayKey(): Promise<ClassicSigner> {
  if (!window.PublicKeyCredential) {
    log("This browser has no passkeys; using a software passkey instead.");
    return softwarePasskey(undefined, location.origin);
  }
  const saved = localStorage.getItem("lifeboat-free-passkey");
  let stored: StoredPasskey;
  if (saved) stored = JSON.parse(saved) as StoredPasskey;
  else {
    hint("Your device is asking for Face ID, your fingerprint or PIN. That creates your key.");
    stored = await createBrowserPasskey("My Lifeboat");
    localStorage.setItem("lifeboat-free-passkey", JSON.stringify(stored));
  }
  return browserPasskey(stored, () => log("Confirm with your passkey…"));
}

async function refresh() {
  if (!drill || !relayer) return;
  const [bal, spons] = await Promise.all([drill.balance(), drill.balance(relayer.address)]);
  setMeter("#free-bal", `${Number(bal) / 1e7} XLM`);
  setMeter("#free-sponsor", `${(Number(sponsorStart - spons) / 1e7).toFixed(3)} XLM`);
}

async function signUp() {
  list.innerHTML = "";
  created = false;
  const r = await getRelayer();
  const everyday = await everydayKey();
  drill = new GaslessDrill({ factory: (r as Relayer & { factory?: string }).factory ?? deployments.factory!.id, relayer: r, everyday });
  sponsorStart = await drill.balance(r.address);
  const addr = $("#free-addr");
  addr.textContent = drill.account;
  addr.className = "ghost";
  hint("Making your account number and getting a friend to send you 25 test XLM…");
  log(await drill.predict());
  log(await drill.friendPaysFirst());
  hint("Opening your account. The sponsor pays the fee…");
  await refresh();
  await travel();
  try {
    log(await drill.sponsorCreates());
  } finally {
    rest();
  }
  addr.className = "real";
  await refresh();
  created = true;
  hint("Your account is open, with 25 test XLM in it and 0 fees paid. Now try step 2.");
}

async function pay() {
  if (!drill) return;
  hint("Confirm with Face ID, your fingerprint or PIN. The sponsor pays the fee…");
  await travel();
  try {
    log(await drill.payThroughAnyDapp());
  } finally {
    rest();
  }
  await refresh();
  hint("Paid. You still haven't spent anything on fees. That's it: you have a quantum-ready account.");
}

async function abuse() {
  if (!drill) return;
  log(await drill.drainSponsor());
  log(await drill.freeRide());
}

function wire(id: string, run: () => Promise<void>) {
  $(`#${id}`).addEventListener("click", async () => {
    const buttons = document.querySelectorAll<HTMLButtonElement>("#free-go, #free-pay, #free-abuse");
    buttons.forEach((b) => (b.disabled = true));
    try {
      await run();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      hint(/NotAllowed|cancel/i.test(msg) ? "Face ID was cancelled. Press the button to try again." : "Something went wrong. Press the button to try again.");
      log(`Error: ${msg}`);
    } finally {
      buttons.forEach((b) => (b.disabled = b.id !== "free-go" && !created));
    }
  });
}
wire("free-go", signUp);
wire("free-pay", pay);
wire("free-abuse", abuse);
