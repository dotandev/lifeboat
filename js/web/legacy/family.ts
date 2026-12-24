/**
 * "Real life" stories on the page: a lost card recovered by family, and inheritance. Each runs
 * the shared FamilyDrill on testnet and animates the people involved.
 */
import deployments from "../../../deployments/testnet.json";
import { fromHex } from "../../src/bytes.js";
import type { StepResult } from "../../src/drill.js";
import { FamilyDrill } from "../../src/family.js";
import { reasonHtml } from "./plain.js";

const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const person = (id: string, name: string) => `
  <div class="person" id="p-${id}">
    <svg viewBox="0 0 52 52" aria-hidden="true"><circle class="head" cx="26" cy="17" r="9"/><path class="body" d="M10 48 a16 16 0 0 1 32 0 Z"/></svg>
    <span>${name}</span><span class="badge"></span>
  </div>`;

$("#cast-a").innerHTML = [["alice-a", "Alice"], ["mum", "Mum"], ["brother", "Brother"], ["aunt", "Aunt"]].map(([i, n]) => person(i, n)).join("");
$("#cast-b").innerHTML = [["alice-b", "Alice"], ["daughter", "Daughter"]].map(([i, n]) => person(i, n)).join("");

function mark(id: string, cls: "on" | "no" | "gone" | "", badge = "") {
  const el = $(`#p-${id}`);
  el.classList.remove("on", "no", "gone");
  if (cls) {
    void el.offsetWidth;
    el.classList.add(cls);
  }
  (el.querySelector(".badge") as HTMLElement).textContent = badge;
}

function log(list: HTMLElement, r: StepResult | string) {
  const li = document.createElement("li");
  if (typeof r === "string") {
    li.textContent = r;
  } else {
    li.className = r.outcome;
    li.innerHTML = `<b>${r.outcome === "accepted" ? "done" : "stopped"}</b>${esc(r.step)}${reasonHtml(r.reason, esc)}${r.url ? ` · <a href="${r.url}" target="_blank" rel="noreferrer">receipt</a>` : ""}`;
  }
  list.append(li);
}

/** Run the countdown ring for `seconds`, then resolve. */
function clock(which: "a" | "b", seconds: number, label: string) {
  const hand = $(`#clock-${which}`) as unknown as SVGCircleElement;
  const text = $(`#clock-${which}-label`);
  hand.style.transition = "none";
  hand.style.strokeDashoffset = "113.1";
  void hand.getBoundingClientRect();
  hand.style.transition = `stroke-dashoffset ${seconds}s linear`;
  hand.style.strokeDashoffset = "0";
  const end = Date.now() + seconds * 1000;
  return new Promise<void>((done) => {
    const t = setInterval(() => {
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      text.textContent = `${label}: ${left} s left`;
      if (left === 0) {
        clearInterval(t);
        text.textContent = `${label}: over`;
        done();
      }
    }, 250);
  });
}

let drill: FamilyDrill | null = null;

async function ensureSetup(list: HTMLElement) {
  if (drill?.accountId) return drill;
  drill = new FamilyDrill({
    lifeboatWasm: fromHex(deployments.wasm.lifeboat),
    canaries: deployments.canaries.map((c) => c.id),
    onProgress: (m) => log(list, m),
  });
  const r = await drill.setup();
  log(list, r);
  return drill;
}

async function storyA() {
  const list = $("#log-a");
  list.innerHTML = "";
  ["alice-a", "mum", "brother", "aunt"].forEach((p) => mark(p, ""));
  drill = null;
  const d = await ensureSetup(list);
  mark("alice-a", "gone", "lost card");
  log(list, "Alice's Lifeboat card went through the wash.");
  mark("mum", "on", "approves");
  const alone = await d.mumAloneTries();
  log(list, alone);
  mark("mum", "no", "not enough");
  await pause(700);
  mark("mum", "on", "approves");
  mark("brother", "on", "approves");
  log(list, await d.mumAndBrotherApprove());
  log(list, await d.finishTooEarly());
  await clock("a", (await d.secondsUntilReady("recovery")) + 8, "waiting period");
  const [done, paid] = await d.finishAndPay();
  log(list, done);
  log(list, paid);
  mark("alice-a", "on", "new card");
}

async function storyB() {
  const list = $("#log-b");
  list.innerHTML = "";
  ["alice-b", "daughter"].forEach((p) => mark(p, ""));
  const d = await ensureSetup(list);
  mark("alice-b", "on", "names heir");
  log(list, await d.nameHeir());
  mark("daughter", "no", "too early");
  log(list, await d.daughterTooEarly());
  mark("alice-b", "gone", "silent");
  await clock("b", (await d.secondsUntilReady("inheritance")) + 8, "silence clock");
  const [claimed, paid] = await d.daughterInherits();
  log(list, claimed);
  log(list, paid);
  mark("daughter", "on", "inherits");
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function wire(id: string, run: () => Promise<void>, list: string) {
  const b = $(`#${id}`) as HTMLButtonElement;
  b.addEventListener("click", async () => {
    document.querySelectorAll<HTMLButtonElement>("#play-a, #play-b").forEach((x) => (x.disabled = true));
    try {
      await run();
    } catch (e) {
      log($(list), `Error: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      document.querySelectorAll<HTMLButtonElement>("#play-a, #play-b").forEach((x) => (x.disabled = false));
    }
  });
}
wire("play-a", storyA, "#log-a");
wire("play-b", storyB, "#log-b");
