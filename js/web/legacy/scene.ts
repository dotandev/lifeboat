/**
 * The animated sea. Pure SVG + CSS + Web Animations, no libraries.
 *
 * Cast: the big ship is an ordinary account (its sail says which classical key it trusts). Tied to
 * its side is the Lifeboat, ready to drop. A canary sings in a cage on the mast. On Q-Day a storm
 * rolls in, the canary falls, the ship takes on water, and the Lifeboat cuts loose and sails to
 * the post-quantum harbour. A pirate (the quantum attacker) tries his luck twice.
 */

const NS = "http://www.w3.org/2000/svg";

/** Where things sit in the 1000×380 viewBox. */
const P = {
  ship: { x: 300, y: 238 },
  lifeboatDocked: { x: 452, y: 262 },
  lifeboatSafe: { x: 870, y: 262 },
  bob: { x: 690, y: 236 },
  pirate: { x: 90, y: 246 },
};

const waveLine = (y: number, amp: number, len: number) => {
  let d = `M -1000 ${y}`;
  for (let x = -1000; x <= 2000; x += len) d += ` q ${len / 4} ${-amp} ${len / 2} 0 t ${len / 2} 0`;
  return d;
};

const svg = String.raw;

/** Viewfinder corner marks, like a camera framing the action. */
const corners = (x: number, y: number, w: number, h: number, l = 22) =>
  [
    `M ${x} ${y + l} V ${y} H ${x + l}`,
    `M ${x + w - l} ${y} H ${x + w} V ${y + l}`,
    `M ${x} ${y + h - l} V ${y + h} H ${x + l}`,
    `M ${x + w - l} ${y + h} H ${x + w} V ${y + h - l}`,
  ]
    .map((d) => `<path d="${d}" class="vf"/>`)
    .join("");

export const SCENE_SVG = svg`
<svg viewBox="0 0 1000 380" class="scene-svg" role="img" aria-label="Line drawing: a ship with a canary in a cage and a small lifeboat at its side, a lighthouse harbour on the right">
  <defs>
    <pattern id="dots" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1" class="dot"/></pattern>
    <linearGradient id="pinkline" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="var(--accent)"/><stop offset="1" stop-color="var(--accent-2)"/>
    </linearGradient>
    <linearGradient id="seafill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="var(--bg)" stop-opacity=".55"/><stop offset=".5" stop-color="var(--bg)" stop-opacity=".95"/>
    </linearGradient>
    <radialGradient id="glow"><stop offset="0" stop-color="var(--accent)" stop-opacity=".28"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></radialGradient>
    <radialGradient id="shieldfill"><stop offset=".55" stop-color="var(--accent)" stop-opacity="0"/><stop offset="1" stop-color="var(--accent)" stop-opacity=".25"/></radialGradient>
    <linearGradient id="beam" x1="1" x2="0"><stop offset="0" stop-color="var(--accent)" stop-opacity=".22"/><stop offset="1" stop-color="var(--accent)" stop-opacity="0"/></linearGradient>
  </defs>

  <rect width="1000" height="380" fill="url(#dots)"/>
  <rect class="stormsky" width="1000" height="380"/>

  <g class="stars">
    ${Array.from({ length: 16 }, (_, i) => {
      const x = 40 + ((i * 263) % 920), y = 24 + ((i * 89) % 120);
      return `<g style="animation-delay:${(i % 8) * 0.5}s">${[0, 8, 16].map((dy, k) => `<rect x="${x}" y="${y + dy}" width="5" height="5" opacity="${1 - k * 0.3}"/>`).join("")}</g>`;
    }).join("")}
  </g>
  <circle class="moon" cx="840" cy="70" r="24"/>

  <g class="clouds">
    <path class="cloud c1" d="M 90 78 h 230 a 26 26 0 0 0 -40 -30 a 40 40 0 0 0 -76 -6 a 30 30 0 0 0 -60 10 a 24 24 0 0 0 -54 26 Z"/>
    <path class="cloud c2" d="M 430 64 h 260 a 28 28 0 0 0 -44 -32 a 46 46 0 0 0 -88 -6 a 34 34 0 0 0 -70 12 a 26 26 0 0 0 -58 26 Z"/>
  </g>
  <g class="rain">${Array.from({ length: 60 }, (_, i) => `<rect x="${(i * 53) % 1000}" y="${(i * 31) % 200}" width="3" height="${6 + (i % 3) * 4}" style="animation-delay:${(i % 10) * 0.07}s"/>`).join("")}</g>
  <path class="bolt" d="M 470 70 L 440 140 L 466 140 L 430 220 L 500 120 L 472 120 L 500 70 Z"/>
  <rect class="flash" width="1000" height="380"/>

  <!-- harbour -->
  <g class="harbour">
    <path class="beam" d="M 952 150 L 640 112 L 640 190 Z" fill="url(#beam)"/>
    <path d="M 800 290 Q 860 238 940 244 Q 990 250 1010 290" class="stroke"/>
    <path d="M 942 250 L 946 150 H 958 L 962 250 Z" class="stroke fillbg"/>
    <path d="M 944 182 H 960 M 943 212 H 961" class="stroke accent"/>
    <rect x="938" y="136" width="28" height="14" rx="3" class="stroke accent fillbg"/>
    <path d="M 952 136 V 126" class="stroke accent"/>
    <text x="905" y="118" class="tag" text-anchor="middle">quantum-safe harbour</text>
  </g>

  <!-- Bob's jetty -->
  <g class="bob">
    <path d="M ${P.bob.x - 40} ${P.bob.y + 10} H ${P.bob.x + 40} M ${P.bob.x - 31} ${P.bob.y + 10} V ${P.bob.y + 54} M ${P.bob.x + 31} ${P.bob.y + 10} V ${P.bob.y + 54}" class="stroke"/>
    <circle cx="${P.bob.x}" cy="${P.bob.y - 16}" r="8" class="stroke fillbg"/>
    <path d="M ${P.bob.x - 10} ${P.bob.y + 10} V ${P.bob.y} a 10 10 0 0 1 20 0 V ${P.bob.y + 10}" class="stroke fillbg"/>
    <text x="${P.bob.x}" y="${P.bob.y - 32}" class="tag" text-anchor="middle">Bob</text>
    <text class="bobsum" x="${P.bob.x}" y="${P.bob.y - 50}" text-anchor="middle">0 XLM</text>
  </g>

  <path class="wave w3" d="${waveLine(268, 6, 120)}"/>

  <!-- pirate -->
  <g class="pirate" style="transform: translate(-260px, 0px)">
    <g class="bob-y">
      <path d="M ${P.pirate.x - 70} ${P.pirate.y} L ${P.pirate.x + 70} ${P.pirate.y} L ${P.pirate.x + 52} ${P.pirate.y + 30} L ${P.pirate.x - 52} ${P.pirate.y + 30} Z" class="stroke dark"/>
      <path d="M ${P.pirate.x} ${P.pirate.y} V ${P.pirate.y - 110}" class="stroke"/>
      <path d="M ${P.pirate.x + 2} ${P.pirate.y - 104} Q ${P.pirate.x + 60} ${P.pirate.y - 70} ${P.pirate.x + 4} ${P.pirate.y - 20} Z" class="stroke dark"/>
      <path d="M ${P.pirate.x + 14} ${P.pirate.y - 66} l 14 14 m 0 -14 l -14 14" class="stroke onDark"/>
      <text x="${P.pirate.x}" y="${P.pirate.y - 118}" class="tag" text-anchor="middle">quantum attacker</text>
    </g>
  </g>

  <!-- ship -->
  <g class="ship">
    <g class="bob-y">
      <path d="M ${P.ship.x - 130} ${P.ship.y} L ${P.ship.x + 140} ${P.ship.y} L ${P.ship.x + 110} ${P.ship.y + 44} L ${P.ship.x - 106} ${P.ship.y + 44} Z" class="stroke fillbg"/>
      <path d="M ${P.ship.x - 126} ${P.ship.y + 10} H ${P.ship.x + 136}" class="stroke thin"/>
      ${[-80, -40, 0, 40, 80].map((dx) => `<circle cx="${P.ship.x + dx}" cy="${P.ship.y + 25}" r="4" class="stroke thin"/>`).join("")}
      <path d="M ${P.ship.x} ${P.ship.y} V ${P.ship.y - 170} M ${P.ship.x - 70} ${P.ship.y - 150} H ${P.ship.x + 70}" class="stroke"/>
      <path class="sail stroke fillbg" d="M ${P.ship.x - 64} ${P.ship.y - 146} Q ${P.ship.x} ${P.ship.y - 120} ${P.ship.x + 64} ${P.ship.y - 146} L ${P.ship.x + 70} ${P.ship.y - 30} Q ${P.ship.x} ${P.ship.y - 10} ${P.ship.x - 70} ${P.ship.y - 30} Z"/>
      <text class="sailtext" x="${P.ship.x}" y="${P.ship.y - 82}" text-anchor="middle">Everyday key</text>
      <text class="sailsub" x="${P.ship.x}" y="${P.ship.y - 62}" text-anchor="middle">today's lock</text>
      <path d="M ${P.ship.x - 56} ${P.ship.y - 146} V ${P.ship.y - 130}" class="stroke accent"/>
      <g class="cage">
        <path d="M ${P.ship.x - 72} ${P.ship.y - 100} Q ${P.ship.x - 56} ${P.ship.y - 140} ${P.ship.x - 40} ${P.ship.y - 100} Z" class="stroke accent"/>
        ${[-66, -61, -56, -51, -46].map((dx) => `<path d="M ${P.ship.x + dx} ${P.ship.y - 128} V ${P.ship.y - 100}" class="stroke accent thin"/>`).join("")}
      </g>
      <g class="canary">
        <ellipse cx="${P.ship.x - 56}" cy="${P.ship.y - 110}" rx="8" ry="7" class="bird"/>
        <circle cx="${P.ship.x - 51}" cy="${P.ship.y - 117}" r="5" class="bird"/>
        <circle cx="${P.ship.x - 49}" cy="${P.ship.y - 118}" r="1.2" fill="var(--ink)"/>
        <path d="M ${P.ship.x - 46} ${P.ship.y - 117} l 5 1.5 l -5 1.5 Z" fill="var(--accent)"/>
        <path class="note" d="M ${P.ship.x - 40} ${P.ship.y - 132} v -10 l 7 -2 v 10" fill="none" stroke="var(--accent)" stroke-width="1.5"/>
      </g>
      <text x="${P.ship.x}" y="${P.ship.y - 180}" class="tag" text-anchor="middle">Alice's account</text>
    </g>
  </g>

  <!-- the Lifeboat -->
  <g class="lifeboat">
    <g class="bob-y">
      <circle class="halo" cx="${P.lifeboatDocked.x}" cy="${P.lifeboatDocked.y - 10}" r="74" fill="url(#glow)"/>
      <line class="rope" x1="${P.lifeboatDocked.x - 6}" y1="${P.lifeboatDocked.y - 40}" x2="${P.lifeboatDocked.x - 30}" y2="${P.lifeboatDocked.y - 70}" stroke="var(--accent)" stroke-width="1.5" stroke-dasharray="3 3"/>
      <path d="M ${P.lifeboatDocked.x - 38} ${P.lifeboatDocked.y - 8} L ${P.lifeboatDocked.x + 40} ${P.lifeboatDocked.y - 8} L ${P.lifeboatDocked.x + 26} ${P.lifeboatDocked.y + 14} L ${P.lifeboatDocked.x - 26} ${P.lifeboatDocked.y + 14} Z" class="hull"/>
      <path d="M ${P.lifeboatDocked.x} ${P.lifeboatDocked.y - 8} V ${P.lifeboatDocked.y - 70}" class="stroke"/>
      <path class="lbsail" d="M ${P.lifeboatDocked.x + 2} ${P.lifeboatDocked.y - 68} L ${P.lifeboatDocked.x + 40} ${P.lifeboatDocked.y - 14} L ${P.lifeboatDocked.x + 2} ${P.lifeboatDocked.y - 14} Z"/>
      <text x="${P.lifeboatDocked.x + 15}" y="${P.lifeboatDocked.y - 24}" class="lbtext" text-anchor="middle">Backup</text>
      <circle class="shield" cx="${P.lifeboatDocked.x}" cy="${P.lifeboatDocked.y - 20}" r="62" fill="url(#shieldfill)" stroke="var(--accent)" stroke-width="1.5" stroke-dasharray="4 4"/>
      <g class="lock" transform="translate(${P.lifeboatDocked.x - 12} ${P.lifeboatDocked.y - 124})">
        <rect x="0" y="12" width="24" height="18" rx="3" fill="var(--accent)"/>
        <path d="M 5 12 V 7 a 7 7 0 0 1 14 0 V 12" fill="none" stroke="var(--accent)" stroke-width="3"/>
      </g>
      <text x="${P.lifeboatDocked.x + 6}" y="${P.lifeboatDocked.y - 78}" class="tag" text-anchor="middle">Lifeboat</text>
    </g>
  </g>

  <rect class="seamask" x="0" y="276" width="1000" height="104" fill="url(#seafill)"/>
  <path class="wave w2" d="${waveLine(282, 8, 160)}"/>
  <path class="wave w1" d="${waveLine(300, 10, 200)}"/>
  <path class="wave w0" d="${waveLine(326, 6, 140)}"/>
  ${corners(14, 14, 972, 352)}
  <path d="M 500 14 v 10 M 500 356 v 10 M 14 190 h 10 M 976 190 h 10" class="vf"/>
  <g class="fx"></g>
</svg>`;

type Point = { x: number; y: number };

export class Scene {
  private readonly root: HTMLElement;
  private readonly svg: SVGSVGElement;
  private readonly fx: SVGGElement;
  private bobTotal = 0;
  sailed = false;

  constructor(root: HTMLElement) {
    this.root = root;
    root.innerHTML = SCENE_SVG;
    this.svg = root.querySelector("svg")!;
    this.fx = root.querySelector(".fx")!;
  }

  private q<T extends SVGElement>(sel: string) {
    return this.svg.querySelector(sel) as T;
  }

  reset(everyday: "Ed25519" | "Passkey") {
    this.root.className = "scene";
    this.sailed = false;
    this.bobTotal = 0;
    this.q<SVGTextElement>(".bobsum").textContent = "0 XLM";
    this.q<SVGTextElement>(".sailtext").textContent = everyday === "Passkey" ? "Face ID" : "Everyday key";
    this.q<SVGTextElement>(".sailsub").textContent = everyday === "Passkey" ? "your device" : "today's lock";
    this.q<SVGGElement>(".lifeboat").style.transform = "";
    this.q<SVGGElement>(".pirate").style.transform = "translate(-260px, 0px)";
    this.fx.innerHTML = "";
  }

  /** The Lifeboat is lowered alongside the ship. */
  launch() {
    this.root.classList.add("armed");
  }

  private lifeboatAt(): Point {
    const p = this.sailed ? P.lifeboatSafe : P.lifeboatDocked;
    return { x: p.x, y: p.y - 20 };
  }

  /** A coin arcs from the payer to Bob. */
  async pay(amount: number, quantum: boolean) {
    const from = quantum ? this.lifeboatAt() : { x: P.ship.x + 60, y: P.ship.y - 10 };
    const to = { x: P.bob.x, y: P.bob.y - 20 };
    await Promise.all(
      [0, 140, 280].map((delay) => this.arc(this.coin(quantum), from, to, 1100, delay, 120)),
    );
    this.bobTotal += amount;
    const sum = this.q<SVGTextElement>(".bobsum");
    sum.textContent = `${this.bobTotal} XLM`;
    sum.animate([{ transform: "scale(1)" }, { transform: "scale(1.5)" }, { transform: "scale(1)" }], {
      duration: 500,
    });
  }

  /** The pirate sails in, fires at the Lifeboat, and the shield bounces it off. */
  async attack(reason: string, accepted = false) {
    const pirate = this.q<SVGGElement>(".pirate");
    pirate.style.transform = "translate(0px, 0px)";
    await sleep(1300);
    const target = this.lifeboatAt();
    const ball = this.make("circle", { r: "6", fill: "var(--ink)" });
    const muzzle = { x: P.pirate.x + 60, y: P.pirate.y - 4 };
    this.puff(muzzle);
    await this.arc(ball, muzzle, { x: target.x - 50, y: target.y }, 900, 0, 90);
    ball.remove();
    if (accepted) {
      this.text(target, "breached", "var(--bad)");
    } else {
      this.root.classList.remove("shielded");
      void this.root.offsetWidth;
      this.root.classList.add("shielded");
      this.splash({ x: target.x - 54, y: target.y + 30 });
      this.text({ x: target.x, y: target.y - 70 }, `✕ ${reason}`, "var(--accent)");
    }
    await sleep(900);
    pirate.style.transform = "translate(-260px, 0px)";
  }

  /** Q-Day: storm, lightning, the canary falls, the ship takes water, the Lifeboat sails away. */
  async qDay() {
    this.root.classList.add("storm");
    await sleep(900);
    this.root.classList.add("lightning");
    await sleep(500);
    this.root.classList.add("canary-down");
    this.feathers({ x: P.ship.x - 56, y: P.ship.y - 112 });
    await sleep(1200);
    this.root.classList.add("sinking");
    await sleep(700);
    this.root.classList.add("cut-loose");
    const lb = this.q<SVGGElement>(".lifeboat");
    lb.style.transform = `translate(${P.lifeboatSafe.x - P.lifeboatDocked.x}px, 0px)`;
    this.sailed = true;
    await sleep(4200);
    this.root.classList.add("safe");
  }

  /** Nobody can switch the account back: the lock snaps shut. */
  lock() {
    this.root.classList.remove("locked");
    void this.root.offsetWidth;
    this.root.classList.add("locked");
    this.text({ x: this.lifeboatAt().x, y: this.lifeboatAt().y - 100 }, "✕ QuantumLocked", "var(--accent)");
  }

  // ---------------------------------------------------------------- effects

  private make(tag: string, attrs: Record<string, string>) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    this.fx.append(el);
    return el as SVGElement;
  }

  private coin(gold: boolean) {
    return this.make("circle", {
      r: "8",
      fill: gold ? "var(--accent)" : "var(--bg)",
      stroke: gold ? "var(--accent)" : "var(--ink)",
      "stroke-width": "1.6",
      cx: "0",
      cy: "0",
    });
  }

  private arc(el: SVGElement, from: Point, to: Point, duration: number, delay: number, height: number) {
    const frames: Keyframe[] = [];
    for (let i = 0; i <= 12; i++) {
      const t = i / 12;
      const x = from.x + (to.x - from.x) * t;
      const y = from.y + (to.y - from.y) * t - height * 4 * t * (1 - t);
      frames.push({ transform: `translate(${x}px, ${y}px)`, opacity: i === 12 ? 0 : 1 });
    }
    el.style.transform = `translate(${from.x}px, ${from.y}px)`;
    el.style.opacity = "0";
    return el
      .animate(frames, { duration, delay, easing: "ease-in-out", fill: "forwards" })
      .finished.then(() => el.remove());
  }

  private text(at: Point, label: string, color: string) {
    const t = this.make("text", { "text-anchor": "middle", class: "floater", fill: color });
    t.textContent = label;
    t.animate(
      [
        { transform: `translate(${at.x}px, ${at.y}px)`, opacity: 0 },
        { transform: `translate(${at.x}px, ${at.y - 16}px)`, opacity: 1, offset: 0.15 },
        { transform: `translate(${at.x}px, ${at.y - 46}px)`, opacity: 1, offset: 0.8 },
        { transform: `translate(${at.x}px, ${at.y - 60}px)`, opacity: 0 },
      ],
      { duration: 2600, easing: "ease-out", fill: "forwards" },
    ).finished.then(() => t.remove());
  }

  private puff(at: Point) {
    for (let i = 0; i < 6; i++) {
      const c = this.make("rect", { width: "6", height: "6", fill: "var(--muted)", opacity: ".8" });
      const dx = 10 + Math.random() * 30, dy = -10 - Math.random() * 20;
      c.animate(
        [
          { transform: `translate(${at.x}px, ${at.y}px) scale(.5)`, opacity: 0.9 },
          { transform: `translate(${at.x + dx}px, ${at.y + dy}px) scale(2)`, opacity: 0 },
        ],
        { duration: 900, delay: i * 40, fill: "forwards" },
      ).finished.then(() => c.remove());
    }
  }

  private splash(at: Point) {
    for (let i = 0; i < 10; i++) {
      const c = this.make("rect", { width: "4", height: "4", fill: "var(--accent)" });
      const dx = (Math.random() - 0.5) * 60, dy = -30 - Math.random() * 40;
      c.animate(
        [
          { transform: `translate(${at.x}px, ${at.y}px)`, opacity: 1 },
          { transform: `translate(${at.x + dx / 2}px, ${at.y + dy}px)`, opacity: 1, offset: 0.5 },
          { transform: `translate(${at.x + dx}px, ${at.y + 10}px)`, opacity: 0 },
        ],
        { duration: 800, fill: "forwards" },
      ).finished.then(() => c.remove());
    }
  }

  private feathers(at: Point) {
    for (let i = 0; i < 8; i++) {
      const f = this.make("rect", { width: "4", height: "4", fill: "var(--accent)" });
      const dx = (Math.random() - 0.5) * 80;
      f.animate(
        [
          { transform: `translate(${at.x}px, ${at.y}px) rotate(0deg)`, opacity: 1 },
          { transform: `translate(${at.x + dx}px, ${at.y + 120}px) rotate(${540 * (Math.random() - 0.5)}deg)`, opacity: 0 },
        ],
        { duration: 2400 + Math.random() * 800, easing: "ease-in", fill: "forwards" },
      ).finished.then(() => f.remove());
    }
  }
}

export const sleep = (ms: number) =>
  new Promise((r) => setTimeout(r, matchMedia("(prefers-reduced-motion: reduce)").matches ? ms / 4 : ms));
