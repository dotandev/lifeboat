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

const waves = (y: number, amp: number, len: number) => {
  let d = `M -1000 ${y}`;
  for (let x = -1000; x <= 2000; x += len) d += ` q ${len / 4} ${-amp} ${len / 2} 0 t ${len / 2} 0`;
  return `${d} V 400 H -1000 Z`;
};

const svg = String.raw;

export const SCENE_SVG = svg`
<svg viewBox="0 0 1000 380" class="scene-svg" role="img" aria-label="Animated scene: a ship with a lifeboat and a canary">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#071a33"/><stop offset="1" stop-color="#17497a"/>
    </linearGradient>
    <linearGradient id="stormsky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0d0a18"/><stop offset="1" stop-color="#3b2a4a"/>
    </linearGradient>
    <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0f5c8c"/><stop offset="1" stop-color="#052b47"/>
    </linearGradient>
    <radialGradient id="glow"><stop offset="0" stop-color="#f6c945" stop-opacity=".9"/><stop offset="1" stop-color="#f6c945" stop-opacity="0"/></radialGradient>
    <radialGradient id="shieldfill"><stop offset=".6" stop-color="#f6c945" stop-opacity="0"/><stop offset="1" stop-color="#f6c945" stop-opacity=".55"/></radialGradient>
    <linearGradient id="beam" x1="0" x2="1"><stop offset="0" stop-color="#fff6c2" stop-opacity=".55"/><stop offset="1" stop-color="#fff6c2" stop-opacity="0"/></linearGradient>
  </defs>

  <rect width="1000" height="380" fill="url(#sky)"/>
  <rect class="stormsky" width="1000" height="380" fill="url(#stormsky)"/>

  <g class="stars">
    ${Array.from({ length: 40 }, (_, i) => {
      const x = (i * 241) % 1000, y = (i * 97) % 170, r = (i % 3) * 0.5 + 0.6;
      return `<circle cx="${x}" cy="${y}" r="${r}" style="animation-delay:${(i % 7) * 0.4}s"/>`;
    }).join("")}
  </g>
  <circle class="moon" cx="840" cy="70" r="26" fill="#fdf3c4"/>

  <g class="clouds">
    <g class="cloud c1"><ellipse cx="200" cy="60" rx="120" ry="34"/><ellipse cx="270" cy="44" rx="80" ry="30"/><ellipse cx="140" cy="48" rx="70" ry="26"/></g>
    <g class="cloud c2"><ellipse cx="520" cy="50" rx="150" ry="38"/><ellipse cx="600" cy="34" rx="90" ry="30"/></g>
    <g class="cloud c3"><ellipse cx="380" cy="90" rx="110" ry="26"/></g>
  </g>
  <g class="rain">${Array.from({ length: 70 }, (_, i) => `<line x1="${(i * 53) % 1000}" y1="${(i * 31) % 200}" x2="${((i * 53) % 1000) - 8}" y2="${((i * 31) % 200) + 22}" style="animation-delay:${(i % 10) * 0.07}s"/>`).join("")}</g>
  <path class="bolt" d="M 470 70 L 440 140 L 466 140 L 430 220 L 500 120 L 472 120 L 500 70 Z"/>
  <rect class="flash" width="1000" height="380"/>

  <!-- harbour -->
  <g class="harbour">
    <path d="M 800 290 Q 860 236 940 244 Q 990 250 1010 290 Z" fill="#1d4a2f"/>
    <path class="beam" d="M 952 150 L 640 112 L 640 190 Z" fill="url(#beam)"/>
    <rect x="940" y="150" width="24" height="100" fill="#f3efe6"/>
    <rect x="940" y="170" width="24" height="12" fill="#d9483b"/><rect x="940" y="200" width="24" height="12" fill="#d9483b"/>
    <rect x="936" y="138" width="32" height="14" rx="3" fill="#f6c945"/>
    <text x="905" y="128" class="tag" text-anchor="middle">post-quantum harbour</text>
  </g>

  <!-- Bob's jetty -->
  <g class="bob">
    <rect x="${P.bob.x - 40}" y="${P.bob.y + 8}" width="80" height="8" fill="#6b4a2b"/>
    <rect x="${P.bob.x - 34}" y="${P.bob.y + 14}" width="6" height="40" fill="#4a321d"/><rect x="${P.bob.x + 28}" y="${P.bob.y + 14}" width="6" height="40" fill="#4a321d"/>
    <circle cx="${P.bob.x}" cy="${P.bob.y - 16}" r="9" fill="#ffd7b0"/><rect x="${P.bob.x - 9}" y="${P.bob.y - 7}" width="18" height="16" rx="4" fill="#3ddc97"/>
    <text x="${P.bob.x}" y="${P.bob.y - 32}" class="tag" text-anchor="middle">Bob</text>
    <text class="bobsum" x="${P.bob.x}" y="${P.bob.y - 50}" text-anchor="middle">0 XLM</text>
  </g>

  <path class="wave w3" d="${waves(268, 8, 120)}" fill="#0b4a73" opacity=".8"/>

  <!-- pirate -->
  <g class="pirate" style="transform: translate(-260px, 0px)">
    <g class="bob-y">
      <path d="M ${P.pirate.x - 70} ${P.pirate.y} L ${P.pirate.x + 70} ${P.pirate.y} L ${P.pirate.x + 52} ${P.pirate.y + 30} L ${P.pirate.x - 52} ${P.pirate.y + 30} Z" fill="#1b1b22"/>
      <rect x="${P.pirate.x - 3}" y="${P.pirate.y - 110}" width="5" height="112" fill="#2b2b33"/>
      <path d="M ${P.pirate.x + 2} ${P.pirate.y - 104} Q ${P.pirate.x + 60} ${P.pirate.y - 70} ${P.pirate.x + 4} ${P.pirate.y - 20} Z" fill="#111"/>
      <text x="${P.pirate.x + 22}" y="${P.pirate.y - 56}" font-size="22" text-anchor="middle">☠</text>
      <text x="${P.pirate.x}" y="${P.pirate.y - 118}" class="tag" text-anchor="middle">quantum attacker</text>
    </g>
  </g>

  <!-- ship -->
  <g class="ship">
    <g class="bob-y">
      <path d="M ${P.ship.x - 130} ${P.ship.y} L ${P.ship.x + 140} ${P.ship.y} L ${P.ship.x + 110} ${P.ship.y + 44} L ${P.ship.x - 106} ${P.ship.y + 44} Z" fill="#6d4c35"/>
      <rect x="${P.ship.x - 130}" y="${P.ship.y + 6}" width="270" height="6" fill="#8b6447"/>
      ${[-80, -40, 0, 40, 80].map((dx) => `<circle cx="${P.ship.x + dx}" cy="${P.ship.y + 24}" r="5" fill="#2c1d12"/>`).join("")}
      <rect x="${P.ship.x - 4}" y="${P.ship.y - 170}" width="8" height="172" fill="#4a321d"/>
      <rect x="${P.ship.x - 70}" y="${P.ship.y - 150}" width="140" height="5" fill="#4a321d"/>
      <path class="sail" d="M ${P.ship.x - 64} ${P.ship.y - 146} Q ${P.ship.x} ${P.ship.y - 120} ${P.ship.x + 64} ${P.ship.y - 146} L ${P.ship.x + 70} ${P.ship.y - 30} Q ${P.ship.x} ${P.ship.y - 10} ${P.ship.x - 70} ${P.ship.y - 30} Z" fill="#f1ece1"/>
      <text class="sailtext" x="${P.ship.x}" y="${P.ship.y - 82}" text-anchor="middle">Ed25519</text>
      <text class="sailsub" x="${P.ship.x}" y="${P.ship.y - 62}" text-anchor="middle">classical key</text>
      <!-- canary cage -->
      <line x1="${P.ship.x - 56}" y1="${P.ship.y - 146}" x2="${P.ship.x - 56}" y2="${P.ship.y - 130}" stroke="#c9a54a" stroke-width="2"/>
      <g class="cage">
        <path d="M ${P.ship.x - 72} ${P.ship.y - 100} Q ${P.ship.x - 56} ${P.ship.y - 140} ${P.ship.x - 40} ${P.ship.y - 100} Z" fill="none" stroke="#c9a54a" stroke-width="2"/>
        ${[-66, -61, -56, -51, -46].map((dx) => `<line x1="${P.ship.x + dx}" y1="${P.ship.y - 128}" x2="${P.ship.x + dx}" y2="${P.ship.y - 100}" stroke="#c9a54a" stroke-width="1"/>`).join("")}
        <line x1="${P.ship.x - 74}" y1="${P.ship.y - 100}" x2="${P.ship.x - 38}" y2="${P.ship.y - 100}" stroke="#c9a54a" stroke-width="3"/>
      </g>
      <g class="canary">
        <ellipse cx="${P.ship.x - 56}" cy="${P.ship.y - 110}" rx="8" ry="7" fill="#ffd400"/>
        <circle cx="${P.ship.x - 51}" cy="${P.ship.y - 117}" r="5" fill="#ffd400"/>
        <circle cx="${P.ship.x - 49}" cy="${P.ship.y - 118}" r="1.2" fill="#222"/>
        <path d="M ${P.ship.x - 46} ${P.ship.y - 117} l 5 1.5 l -5 1.5 Z" fill="#ff8a00"/>
        <path class="note" d="M ${P.ship.x - 40} ${P.ship.y - 132} v -10 l 7 -2 v 10" fill="none" stroke="#ffd400" stroke-width="1.5"/>
      </g>
      <text x="${P.ship.x}" y="${P.ship.y - 180}" class="tag" text-anchor="middle">Alice's account</text>
    </g>
  </g>

  <!-- the Lifeboat -->
  <g class="lifeboat">
    <g class="bob-y">
      <circle class="halo" cx="${P.lifeboatDocked.x}" cy="${P.lifeboatDocked.y - 10}" r="70" fill="url(#glow)"/>
      <line class="rope" x1="${P.lifeboatDocked.x - 6}" y1="${P.lifeboatDocked.y - 40}" x2="${P.lifeboatDocked.x - 30}" y2="${P.lifeboatDocked.y - 70}" stroke="#c9a54a" stroke-width="2"/>
      <path d="M ${P.lifeboatDocked.x - 38} ${P.lifeboatDocked.y - 8} L ${P.lifeboatDocked.x + 40} ${P.lifeboatDocked.y - 8} L ${P.lifeboatDocked.x + 26} ${P.lifeboatDocked.y + 14} L ${P.lifeboatDocked.x - 26} ${P.lifeboatDocked.y + 14} Z" fill="#ff7a3d"/>
      <rect x="${P.lifeboatDocked.x - 38}" y="${P.lifeboatDocked.y - 4}" width="78" height="4" fill="#fff"/>
      <rect class="lbmast" x="${P.lifeboatDocked.x - 2}" y="${P.lifeboatDocked.y - 70}" width="4" height="62" fill="#4a321d"/>
      <path class="lbsail" d="M ${P.lifeboatDocked.x + 2} ${P.lifeboatDocked.y - 68} L ${P.lifeboatDocked.x + 40} ${P.lifeboatDocked.y - 14} L ${P.lifeboatDocked.x + 2} ${P.lifeboatDocked.y - 14} Z" fill="#f6c945"/>
      <text x="${P.lifeboatDocked.x + 15}" y="${P.lifeboatDocked.y - 24}" class="lbtext" text-anchor="middle">ML-DSA</text>
      <circle class="shield" cx="${P.lifeboatDocked.x}" cy="${P.lifeboatDocked.y - 20}" r="62" fill="url(#shieldfill)" stroke="#f6c945" stroke-width="2"/>
      <text class="lock" x="${P.lifeboatDocked.x}" y="${P.lifeboatDocked.y - 100}" text-anchor="middle" font-size="30">🔒</text>
      <text x="${P.lifeboatDocked.x + 6}" y="${P.lifeboatDocked.y - 78}" class="tag" text-anchor="middle">Lifeboat</text>
    </g>
  </g>

  <path class="wave w2" d="${waves(282, 10, 160)}" fill="#0f5c8c" opacity=".85"/>
  <path class="wave w1" d="${waves(300, 12, 200)}" fill="url(#sea)"/>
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
    this.q<SVGTextElement>(".sailtext").textContent = everyday === "Passkey" ? "Passkey" : "Ed25519";
    this.q<SVGTextElement>(".sailsub").textContent = everyday === "Passkey" ? "Face ID · P-256" : "classical key";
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
    const ball = this.make("circle", { r: "7", fill: "#111", stroke: "#555" });
    const muzzle = { x: P.pirate.x + 60, y: P.pirate.y - 4 };
    this.puff(muzzle);
    await this.arc(ball, muzzle, { x: target.x - 50, y: target.y }, 900, 0, 90);
    ball.remove();
    if (accepted) {
      this.text(target, "⚠ breached", "#ff5a6a");
    } else {
      this.root.classList.remove("shielded");
      void this.root.offsetWidth;
      this.root.classList.add("shielded");
      this.splash({ x: target.x - 54, y: target.y + 30 });
      this.text({ x: target.x, y: target.y - 70 }, `✘ ${reason}`, "#ff5a6a");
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
    this.text({ x: this.lifeboatAt().x, y: this.lifeboatAt().y - 100 }, "✘ QuantumLocked", "#f6c945");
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
      fill: gold ? "#f6c945" : "#c9d6e6",
      stroke: gold ? "#b8860b" : "#7d8fa6",
      "stroke-width": "2",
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
      const c = this.make("circle", { r: "6", fill: "#ddd", opacity: ".8" });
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
      const c = this.make("circle", { r: "3", fill: "#bfe6ff" });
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
      const f = this.make("ellipse", { rx: "4", ry: "1.6", fill: "#ffd400" });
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
