/**
 * A message in a bottle, in the site's line-art style. `stage` drives the animation:
 * "sea"     bobbing on the waves (a bottle on its way, or waiting to be opened)
 * "shore"   washed up on the sand
 * "open"    cork out, the note unrolls, coins pour out
 * "empty"   lying on the sand, cork off: someone already opened it
 */
export type BottleStage = "sea" | "shore" | "open" | "empty";

export function BottleArt({ stage, amount }: { stage: BottleStage; amount?: string }) {
  return (
    <svg className={`bottle-art ${stage}`} viewBox="0 0 640 300" role="img" aria-label="A message in a bottle">
      <defs>
        <linearGradient id="glass" x1="0" x2="1">
          <stop offset="0" stopColor="#e9fbf4" />
          <stop offset="1" stopColor="#c9efe2" />
        </linearGradient>
        <linearGradient id="pinkline-b" x1="0" x2="1">
          <stop offset="0" stopColor="#e5197e" />
          <stop offset="1" stopColor="#9b5cff" />
        </linearGradient>
      </defs>

      {/* sun and sky */}
      <circle className="b-sun" cx="540" cy="70" r="30" />
      <g className="b-gulls">
        <path d="M120 60 q8 -8 16 0 q8 -8 16 0" />
        <path d="M170 40 q6 -6 12 0 q6 -6 12 0" />
      </g>

      {/* the beach on the right */}
      <path className="b-sand" d="M380 300 C 430 232, 520 214, 640 206 V 300 Z" />
      <g className="b-dots">
        <circle cx="520" cy="250" r="1.6" /><circle cx="560" cy="236" r="1.6" /><circle cx="600" cy="262" r="1.6" /><circle cx="470" cy="270" r="1.6" />
      </g>
      <g className="b-palm" transform="translate(590 120)">
        <path className="trunk" d="M0 100 C -6 60, 2 30, 14 0" />
        <path className="leaf" d="M14 0 C -10 -10, -30 0, -40 16" />
        <path className="leaf" d="M14 0 C 30 -16, 50 -10, 60 6" />
        <path className="leaf" d="M14 0 C 4 -26, 20 -40, 34 -38" />
      </g>

      {/* waves */}
      <g className="b-waves">
        <path className="w a" d="M-400 236 q 25 -12 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0" />
        <path className="w b" d="M-400 256 q 25 -10 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0" />
        <path className="w c" d="M-400 276 q 25 -8 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0 t 50 0" />
      </g>

      {/* the bottle: travels from sea to shore */}
      <g className="b-travel">
        <g className="b-bob">
          <g className="b-bottle" transform="rotate(-12)">
            <path className="glass" d="M-70 -18 h92 a18 18 0 0 1 18 18 v0 a18 18 0 0 1 -18 18 h-92 a18 18 0 0 1 -18 -18 v0 a18 18 0 0 1 18 -18 z" />
            <path className="glass" d="M40 -9 h26 v18 h-26 z" />
            <rect className="cork" x="64" y="-8" width="14" height="16" rx="3" />
            <g className="scroll">
              <rect x="-62" y="-9" width="70" height="18" rx="8" />
              <path d="M-50 -2 h46 M-50 3 h34" />
            </g>
            <path className="shine" d="M-60 -11 h60" />
          </g>
        </g>
        {/* the unrolled note and coins, shown when opened */}
        <g className="b-note">
          <path className="paper" d="M-60 -150 h120 v86 h-120 z" />
          <path className="lines" d="M-44 -130 h88 M-44 -116 h70 M-44 -102 h80" />
          {amount && (
            <text className="amt" x="0" y="-74" textAnchor="middle">
              {amount}
            </text>
          )}
        </g>
        <g className="b-coins">
          <circle cx="90" cy="-10" r="7" /><circle cx="106" cy="-24" r="6" /><circle cx="98" cy="-40" r="5" />
        </g>
      </g>
    </svg>
  );
}
