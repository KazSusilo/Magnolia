/**
 * MOCKUP ONLY (exp/room-time-warning-mockups, never merged): five ways for the note ("5 minutes remaining in this
 * room") to turn into the top bar's timer. Web Animations on throwaway elements in a fixed layer over the page (and one
 * SVG filter for the goo); each is done within `TRANSITION_MS`. With reduced motion, every one is a plain fade.
 */

export const TRANSITIONS = [
  { id: "drip", label: "Drip" },
  { id: "goo", label: "Goo" },
  { id: "ripple", label: "Ripple" },
  { id: "slide", label: "Slide" },
  { id: "bubble", label: "Bubble" },
] as const;
export type TransitionId = (typeof TRANSITIONS)[number]["id"];
/** Every transition is over by this. */
export const TRANSITION_MS = 1200;

/** The note's lilac, as a liquid (light and dark: it follows the tokens). */
const LIQUID = "color-mix(in srgb, var(--ring) 45%, var(--secondary))";
const RING = "var(--ring)";
const EASE_OUT = "cubic-bezier(0.33, 1, 0.68, 1)";
const EASE_IN = "cubic-bezier(0.55, 0, 1, 0.45)";
const POP = "cubic-bezier(0.34, 1.56, 0.64, 1)";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
const centre = (r: DOMRect): Box => ({
  x: r.left + r.width / 2,
  y: r.top + r.height / 2,
  w: r.width,
  h: r.height,
});

/** A point on the quadratic curve from a to b, bowed by `lift` px upwards (the arc the liquid travels). */
function arc(a: Box, b: Box, t: number, lift: number) {
  const cx = (a.x + b.x) / 2;
  const cy = Math.min(a.y, b.y) - lift;
  const u = 1 - t;
  return {
    x: u * u * a.x + 2 * u * t * cx + t * t * b.x,
    y: u * u * a.y + 2 * u * t * cy + t * t * b.y,
  };
}

export interface Running {
  animations: Animation[];
  cleanup: () => void;
}

/**
 * Plays transition `id` from the note (`note`) to the timer (`pill`), both already laid out. Returns its animations (to
 * hold at a moment, for the screenshots) and a cleanup that removes what it added.
 */
export function runTransition(id: TransitionId, note: HTMLElement, pill: HTMLElement): Running {
  const N = centre(note.getBoundingClientRect());
  const P = centre(pill.getBoundingClientRect());
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:55;overflow:visible";
  document.body.appendChild(layer);
  const extra: Element[] = [layer];
  const anims: Animation[] = [];
  const play = (el: Element, frames: Keyframe[], o: KeyframeAnimationOptions) => {
    const a = el.animate(frames, { fill: "both", ...o });
    anims.push(a);
    return a;
  };
  /** A blob centred on (x, y), w × h. */
  const blob = (w: number, h: number, css = "") => {
    const d = document.createElement("div");
    d.style.cssText = `position:absolute;left:0;top:0;width:${w}px;height:${h}px;border-radius:999px;background:${LIQUID};${css}`;
    layer.appendChild(d);
    return d;
  };
  const at = (x: number, y: number, w: number, h: number) =>
    `translate(${x - w / 2}px, ${y - h / 2}px)`;
  const done = { animations: anims, cleanup: () => extra.forEach((e) => e.remove()) };

  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    play(note, [{ opacity: 1 }, { opacity: 0 }], { duration: 300 });
    play(pill, [{ opacity: 0 }, { opacity: 1 }], { duration: 300 });
    return done;
  }
  // The note's words go first in every one but Slide (the liquid takes its place).
  const noteOut = (ms = 140) =>
    play(note, [{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: "linear" });

  if (id === "slide") {
    // The baseline: the note's box shrinks to the timer's (clipped, words sharp) and slides into its spot.
    const inX = Math.max(0, (N.w - P.w) / 2);
    const inY = Math.max(0, (N.h - P.h) / 2);
    const R = 4;
    play(
      note,
      [
        {
          transform: "translate(0, 0)",
          clipPath: `inset(${-R}px ${-R}px ${-R - 3}px ${-R}px round 20px)`,
          opacity: 1,
        },
        { opacity: 1, offset: 0.25 },
        {
          transform: `translate(${P.x - N.x}px, ${P.y - N.y}px)`,
          clipPath: `inset(${inY - R}px ${inX - R}px ${inY - R - 3}px ${inX - R}px round 999px)`,
          opacity: 0,
        },
      ],
      { duration: 600, easing: EASE_OUT },
    );
    play(
      pill,
      [
        { transform: `translate(${N.x - P.x}px, ${N.y - P.y}px)`, opacity: 0 },
        { opacity: 0, offset: 0.3 },
        { transform: "translate(0, 0)", opacity: 1 },
      ],
      { duration: 600, easing: EASE_OUT },
    );
    return done;
  }

  if (id === "drip") {
    // The note's box thins and pulls into a drop, which is flung up along an arc (stretched as it flies), splashes into
    // the timer's spot (a few droplets scatter and fade) as the timer pops in.
    noteOut();
    const D = 18;
    const drop = blob(N.w, N.h);
    const path = [0, 0.25, 0.5, 0.75, 1].map((t) => arc(N, P, t, 70));
    const angle = (i: number) => {
      const a = path[Math.max(0, i - 1)]!;
      const b = path[Math.min(path.length - 1, i + 1)]!;
      return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 90;
    };
    play(
      drop,
      [
        { transform: at(N.x, N.y, N.w, N.h), width: `${N.w}px`, height: `${N.h}px`, offset: 0 },
        {
          transform: at(N.x, N.y + 6, D * 0.8, D * 1.6),
          width: `${D * 0.8}px`,
          height: `${D * 1.6}px`,
          borderRadius: "50% 50% 50% 50% / 62% 62% 38% 38%",
          offset: 0.3,
        },
        ...path.slice(1).map((p, i) => ({
          transform: `${at(p.x, p.y, D * 0.75, D * 1.7)} rotate(${angle(i + 1)}deg)`,
          width: `${D * 0.75}px`,
          height: `${D * (i === path.length - 2 ? 1 : 1.7)}px`,
          borderRadius: "50% 50% 50% 50% / 62% 62% 38% 38%",
          offset: 0.3 + ((i + 1) / (path.length - 1)) * 0.38,
        })),
        {
          transform: `${at(P.x, P.y, P.w * 0.9, 10)}`,
          width: `${P.w * 0.9}px`,
          height: "10px",
          borderRadius: "999px",
          opacity: 0.9,
          offset: 0.76,
        },
        {
          transform: `${at(P.x, P.y, P.w, P.h)}`,
          width: `${P.w}px`,
          height: `${P.h}px`,
          opacity: 0,
          offset: 1,
        },
      ],
      { duration: 1000, easing: "linear" },
    );
    // The splash: droplets thrown out and falling.
    const spray = [-165, -140, -115, -90, -65, -40, -15, 195, 345];
    spray.forEach((deg, i) => {
      const s = 5 + (i % 3) * 2;
      const d = blob(s, s);
      const r = (deg * Math.PI) / 180;
      const far = 28 + (i % 2) * 18;
      const x = P.x + Math.cos(r) * (P.w / 2 + far);
      const y = P.y + Math.sin(r) * (P.h / 2 + far * 0.6);
      play(
        d,
        [
          { transform: `${at(P.x, P.y, s, s)} scale(0.4)`, opacity: 0 },
          { transform: `${at(P.x, P.y, s, s)} scale(1)`, opacity: 1, offset: 0.05 },
          { transform: `${at(x, y, s, s)} scale(1)`, opacity: 1, offset: 0.6 },
          { transform: `${at(x, y + 14, s, s)} scale(0.3)`, opacity: 0 },
        ],
        { duration: 420, delay: 740, easing: EASE_OUT },
      );
    });
    play(
      pill,
      [
        { transform: "scale(0.55, 0.3)", opacity: 0 },
        { transform: "scale(1.12, 0.9)", opacity: 1, offset: 0.55 },
        { transform: "scale(0.96, 1.04)", offset: 0.8 },
        { transform: "scale(1)", opacity: 1 },
      ],
      { duration: 420, delay: 740, easing: EASE_OUT },
    );
    return done;
  }

  if (id === "goo") {
    // Metaballs (an SVG goo filter): the note's blob drains into a stream of drops that flow along a curve, pinching off
    // and merging again, and pool into the timer's shape, which then shows through.
    noteOut(160);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "0");
    svg.setAttribute("height", "0");
    svg.style.position = "absolute";
    svg.innerHTML = `<defs><filter id="rt-goo"><feGaussianBlur in="SourceGraphic" stdDeviation="7" result="b"/><feColorMatrix in="b" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -9"/></filter></defs>`;
    document.body.appendChild(svg);
    extra.push(svg);
    layer.style.filter = "url(#rt-goo)";
    const source = blob(N.w, N.h);
    play(
      source,
      [
        { transform: at(N.x, N.y, N.w, N.h), width: `${N.w}px`, height: `${N.h}px` },
        { transform: at(N.x, N.y, N.w * 0.9, N.h), width: `${N.w * 0.9}px`, offset: 0.15 },
        {
          transform: at(N.x + N.w * 0.25, N.y, 30, 26),
          width: "30px",
          height: "26px",
          offset: 0.55,
        },
        { transform: at(N.x + N.w * 0.35, N.y, 6, 6), width: "6px", height: "6px", opacity: 0 },
      ],
      { duration: 700, easing: EASE_IN },
    );
    const pool = blob(P.w, P.h);
    play(
      pool,
      [
        { transform: `${at(P.x, P.y, P.w, P.h)} scale(0.1)`, opacity: 1 },
        { transform: `${at(P.x, P.y, P.w, P.h)} scale(0.1)`, offset: 0.35 },
        { transform: `${at(P.x, P.y, P.w, P.h)} scale(1.08, 0.92)`, offset: 0.8 },
        { transform: `${at(P.x, P.y, P.w, P.h)} scale(1)`, opacity: 1 },
      ],
      { duration: 900, delay: 200, easing: EASE_OUT },
    );
    for (let i = 0; i < 5; i++) {
      const s = 26 - i * 3;
      const d = blob(s, s);
      const pts = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) =>
        arc({ ...N, x: N.x + N.w * 0.3 }, P, t, 46 - i * 4),
      );
      play(
        d,
        pts.map((p, k) => ({
          transform: at(p.x, p.y, s, s),
          opacity: k === pts.length - 1 ? 0.6 : 1,
        })),
        { duration: 620, delay: 180 + i * 70, easing: "cubic-bezier(0.45, 0, 0.35, 1)" },
      );
    }
    // The layer goes as the timer shows through.
    play(layer, [{ opacity: 1 }, { opacity: 1, offset: 0.55 }, { opacity: 0 }], {
      duration: 1150,
      easing: "linear",
    });
    play(pill, [{ opacity: 0 }, { opacity: 0, offset: 0.62 }, { opacity: 1 }], {
      duration: 1150,
      easing: "linear",
    });
    return done;
  }

  if (id === "ripple") {
    // The note collapses to a dot, which hops to the timer's spot; landing, it sends a ring out while the timer grows
    // from its centre.
    const dotS = 12;
    const inX = N.w / 2 - dotS / 2;
    const inY = N.h / 2 - dotS / 2;
    play(
      note,
      [
        { clipPath: "inset(-4px -4px -7px -4px round 20px)", opacity: 1 },
        { clipPath: `inset(${inY}px ${inX}px ${inY}px ${inX}px round 999px)`, opacity: 0 },
      ],
      { duration: 260, easing: EASE_IN },
    );
    const dot = blob(dotS, dotS, `background:${RING}`);
    const path = [0, 0.25, 0.5, 0.75, 1].map((t) => arc(N, P, t, 40));
    play(
      dot,
      [
        { transform: `${at(N.x, N.y, dotS, dotS)} scale(0.6)`, opacity: 0 },
        { transform: `${at(N.x, N.y, dotS, dotS)} scale(1)`, opacity: 1, offset: 0.32 },
        ...path.slice(1).map((p, i) => ({
          transform: `${at(p.x, p.y, dotS, dotS)} scale(1)`,
          offset: 0.32 + ((i + 1) / (path.length - 1)) * 0.5,
        })),
        { transform: `${at(P.x, P.y, dotS, dotS)} scale(0.2)`, opacity: 0 },
      ],
      { duration: 650, easing: "linear" },
    );
    for (const [k, delay] of [
      [1, 620],
      [1.5, 720],
    ] as const) {
      const ring = blob(P.h, P.h, `background:transparent;border:2px solid ${RING}`);
      play(
        ring,
        [
          { transform: `${at(P.x, P.y, P.h, P.h)} scale(0.2)`, opacity: 0 },
          { transform: `${at(P.x, P.y, P.h, P.h)} scale(0.25)`, opacity: 0.9, offset: 0.04 },
          {
            transform: `${at(P.x, P.y, P.h, P.h)} scale(${(P.w / P.h) * 1.2 * k}, ${1.5 * k})`,
            opacity: 0,
          },
        ],
        { duration: 520, delay, easing: EASE_OUT },
      );
    }
    play(
      pill,
      [
        { transform: "scale(0.08)", opacity: 0 },
        { transform: "scale(0.3)", opacity: 1, offset: 0.15 },
        { transform: "scale(1)", opacity: 1 },
      ],
      { duration: 420, delay: 630, easing: POP },
    );
    return done;
  }

  // "bubble": the note rounds into a bubble (a lilac ring with a shine), which wobbles as it rises to the timer's spot
  // and pops: a burst of specks, and the timer.
  noteOut();
  const B = Math.max(30, N.h * 1.15);
  const bubble = blob(
    B,
    B,
    `background:radial-gradient(circle at 32% 30%, color-mix(in srgb, white 85%, transparent) 0 14%, transparent 16%), color-mix(in srgb, var(--ring) 18%, transparent);border:2px solid ${RING}`,
  );
  const rise = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => arc(N, P, t, 30));
  play(
    bubble,
    [
      { transform: `${at(N.x, N.y, B, B)} scale(0.4)`, opacity: 0 },
      { transform: `${at(N.x, N.y, B, B)} scale(1)`, opacity: 1, offset: 0.18 },
      ...rise.slice(1).map((p, i) => ({
        transform: `${at(p.x + (i % 2 ? 5 : -5), p.y, B, B)} scale(${i % 2 ? "1.08, 0.93" : "0.93, 1.08"})`,
        opacity: 1,
        offset: 0.18 + ((i + 1) / (rise.length - 1)) * 0.6,
      })),
      { transform: `${at(P.x, P.y, B, B)} scale(1.35)`, opacity: 0 },
    ],
    { duration: 900, easing: "cubic-bezier(0.4, 0, 0.6, 1)" },
  );
  for (let i = 0; i < 10; i++) {
    const r = (i / 10) * Math.PI * 2;
    const s = i % 2 ? 4 : 6;
    const d = blob(s, s, `background:${i % 3 ? RING : LIQUID}`);
    const far = B * 0.9 + (i % 3) * 6;
    play(
      d,
      [
        { transform: `${at(P.x, P.y, s, s)}`, opacity: 0 },
        {
          transform: `${at(P.x + Math.cos(r) * B * 0.5, P.y + Math.sin(r) * B * 0.5, s, s)}`,
          opacity: 1,
          offset: 0.2,
        },
        {
          transform: `${at(P.x + Math.cos(r) * far, P.y + Math.sin(r) * far, s, s)} scale(0.3)`,
          opacity: 0,
        },
      ],
      { duration: 380, delay: 800, easing: EASE_OUT },
    );
  }
  play(
    pill,
    [
      { transform: "scale(0.6)", opacity: 0 },
      { transform: "scale(1.1)", opacity: 1, offset: 0.6 },
      { transform: "scale(1)", opacity: 1 },
    ],
    { duration: 360, delay: 810, easing: EASE_OUT },
  );
  return done;
}
