"use client";

// MOCKUP (exp/doodle-mockups), rounds 5 and 6: Doodle's page picture, as Stacked's (StackedPicture): one card that
// never changes size, silent, looping; off screen (or in a hidden tab) it stops and carries on from where it was; with
// less motion, one still picture (the finished drawing). Two pens in their colours with their names: lines appear as
// they draw, a bucket fills the house, a pasted picture turns with the angle showing; the finished drawing stays for
// 2.5 s, then it's rubbed out back to the blank page and the pens leave, so the loop starts again where it ended (no
// jump). Two ways to rub it out (the panel): one big sweep by you, or each of you rubbing out your own half.
import { COLOURS } from "@magnolia/shared";
import { Brush, Eraser, PaintBucket } from "lucide-react";
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";

const BLUE = COLOURS.find((c) => c.id === "blue")!;
const PINK = COLOURS.find((c) => c.id === "pink")!;

type Pt = [number, number];
/** The picture's clock: a tick is 50 ms. */
const TICK_MS = 50;
export type Erase = "sweep" | "both";

// --- What's drawn (in the page's units, 400 × 300) ---
const circle = (cx: number, cy: number, r: number, turns = 1, from = -Math.PI / 2): Pt[] =>
  Array.from({ length: Math.ceil(40 * turns) + 1 }, (_, i) => {
    const a = from + (i / (40 * turns)) * Math.PI * 2 * turns;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
const heart = (cx: number, cy: number, s: number): Pt[] =>
  Array.from({ length: 49 }, (_, i) => {
    const t = Math.PI + (i / 48) * Math.PI * 2;
    return [
      cx + (16 * Math.sin(t) ** 3 * s) / 16,
      cy -
        ((13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * s) / 16,
    ];
  });
const wave = (y: number, amp: number): Pt[] =>
  Array.from({ length: 41 }, (_, i) => [
    (i / 40) * 400,
    y + amp * Math.sin((i / 40) * Math.PI * 3),
  ]);

type Line = {
  who: "you" | "them";
  colour: string;
  width: number;
  pts: Pt[];
  from: number;
  to: number;
};
const LINES: Line[] = [
  // You: the house, its roof, then the door; then the hills.
  {
    who: "you",
    colour: "#2f62d6",
    width: 4,
    pts: [
      [70, 150],
      [70, 235],
      [170, 235],
      [170, 150],
      [70, 150],
    ],
    from: 20,
    to: 70,
  },
  {
    who: "you",
    colour: "#2f62d6",
    width: 4,
    pts: [
      [60, 155],
      [120, 105],
      [180, 155],
    ],
    from: 74,
    to: 92,
  },
  {
    who: "you",
    colour: "#f97316",
    width: 4,
    pts: [
      [108, 235],
      [108, 195],
      [132, 195],
      [132, 235],
    ],
    from: 96,
    to: 110,
  },
  { who: "you", colour: "#16a34a", width: 6, pts: wave(262, 7), from: 116, to: 140 },
  // Your partner: the sun and its ring, then a heart.
  { who: "them", colour: "#f97316", width: 4, pts: circle(318, 70, 30), from: 24, to: 58 },
  { who: "them", colour: "#ffd43b", width: 12, pts: circle(318, 70, 13, 1.5), from: 62, to: 82 },
  { who: "them", colour: "#e8579c", width: 5, pts: heart(250, 140, 22), from: 90, to: 122 },
];
const FILL_AT = 146; // (the bucket: the house fills from where you click)
const FILL_TO = 158;
const PIC_AT = 168; // (a picture pasted, then turned with the angle showing, then placed)
const TURN_FROM = 180;
const TURN_TO = 206;
const PLACED = 216;
const TURN_DEG = 18;
/** The finished drawing, shown off for 2.5 s; then rubbed out for 3 s; then the pens leave; then it starts again. */
const ERASE_FROM = PLACED + 50;
const ERASE_TO = ERASE_FROM + 60;
const GONE = ERASE_TO + 20;
const L = GONE + 4;
/** The eraser's width (page units: a quarter of the page's height, so 4 rows cover it). */
const RUB = 92;
const rows = (x0: number, x1: number): Pt[] =>
  [30, 105, 180, 255].flatMap(
    (y, i) =>
      (i % 2
        ? [
            [x1, y],
            [x0, y],
          ]
        : [
            [x0, y],
            [x1, y],
          ]) as Pt[],
  );
/** Where each eraser goes: one sweep (you, the whole page), or both (each your own half). */
const TRAILS: Record<Erase, { you: Pt[] | null; them: Pt[] | null }> = {
  // (The rows' ends stay on the page, so the eraser's ring is always in sight; its width still reaches the edges.)
  sweep: { you: rows(40, 360), them: null },
  both: { you: rows(40, 200), them: rows(200, 360) },
};
const REST_YOU: Pt = [-80, 120]; // (off the page, name tags too)
const REST_THEM: Pt = [480, 40];

const lenOf = (pts: Pt[]) =>
  pts.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - pts[i]![0], p[1] - pts[i]![1]), 0);
/** The first `k` (0–1) of a line, and where its end is. */
function partOf(pts: Pt[], k: number): { pts: Pt[]; end: Pt } {
  if (k >= 1) return { pts, end: pts[pts.length - 1]! };
  let left = lenOf(pts) * Math.max(0, k);
  const out: Pt[] = [pts[0]!];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d >= left) {
      const e: Pt = [
        a[0] + ((b[0] - a[0]) * left) / (d || 1),
        a[1] + ((b[1] - a[1]) * left) / (d || 1),
      ];
      out.push(e);
      return { pts: out, end: e };
    }
    out.push(b);
    left -= d;
  }
  return { pts: out, end: out[out.length - 1]! };
}
const mix = (a: Pt, b: Pt, k: number): Pt => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

type Stop = { from: number; to: number; at: (k: number) => Pt };
const hold = (from: number, p: Pt, len = 8): Stop => ({ from, to: from + len, at: () => p });
const along = (from: number, to: number, pts: Pt[]): Stop => ({
  from,
  to,
  at: (k: number) => partOf(pts, (k - from) / (to - from)).end,
});

/** Where a person's pen is at tick k: on what they're doing, or on its way to the next (from where they rest). */
function penAt(who: "you" | "them", k: number, rest: Pt, extra: Stop[]): Pt {
  const stops: Stop[] = [
    ...LINES.filter((l) => l.who === who).map((l) => along(l.from, l.to, l.pts)),
    ...extra,
    // (Back to where they rest by the end, so the loop starts where it ended.)
    hold(GONE, rest, L - GONE),
  ].sort((a, b) => a.from - b.from);
  let prev: Pt = rest;
  let prevEnd = 0;
  for (const s of stops) {
    if (k < s.from) {
      const start = s.at(s.from);
      return mix(prev, start, clamp01((k - prevEnd) / Math.max(1, s.from - prevEnd)));
    }
    if (k <= s.to) return s.at(k);
    prev = s.at(s.to);
    prevEnd = s.to;
  }
  return prev;
}

const path = (pts: Pt[]) =>
  pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join("");

/** The picture's clock (as Stacked's): runs while it's on screen and the tab is showing; with less motion, still. */
function useTicks(
  el: React.RefObject<HTMLElement | null>,
  still: number,
): { t: number; still: boolean } {
  const [t, setT] = useState(0);
  const [isStill, setStill] = useState(false);
  const [shown, setShown] = useState(true);
  const [tabShown, setTabShown] = useState(true);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStill(true);
      return;
    }
    if (typeof IntersectionObserver === "undefined" || !el.current) return;
    const watch = new IntersectionObserver((e) => setShown(e.some((x) => x.isIntersecting)));
    watch.observe(el.current);
    return () => watch.disconnect();
  }, [el]);
  useEffect(() => {
    const seen = () => setTabShown(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, []);
  useEffect(() => {
    if (isStill || !shown || !tabShown) return;
    const id = setInterval(() => setT((x) => x + 1), TICK_MS);
    return () => clearInterval(id);
  }, [isStill, shown, tabShown]);
  // (?pic=… : a screenshot can ask for a moment of the loop.)
  const [fixed] = useState(() =>
    typeof location === "undefined" ? null : new URLSearchParams(location.search).get("pic"),
  );
  if (fixed !== null) return { t: Number(fixed), still: true };
  return isStill ? { t: still, still: true } : { t, still: false };
}

export function DoodlePicture({ erase, name }: { erase: Erase; name: string }) {
  const el = useRef<HTMLDivElement>(null);
  const id = useId().replace(/:/g, "");
  // With less motion: the page all drawn, the picture placed (both pens resting).
  const { t, still } = useTicks(el, PLACED + 4);
  const k = t % L;
  const trail = TRAILS[erase];
  const rubbing = k >= ERASE_FROM && k <= ERASE_TO;
  const rubbed = (pts: Pt[] | null) =>
    pts && k >= ERASE_FROM ? partOf(pts, (k - ERASE_FROM) / (ERASE_TO - ERASE_FROM)) : null;
  const rubYou = rubbed(trail.you);
  const rubThem = rubbed(trail.them);
  const you = penAt("you", k, REST_YOU, [
    hold(FILL_AT - 4, [150, 185]),
    ...(trail.you ? [along(ERASE_FROM, ERASE_TO, trail.you)] : []),
  ]);
  const them = penAt("them", k, REST_THEM, [
    hold(PIC_AT - 6, [300, 205]),
    hold(TURN_FROM, [338, 168], TURN_TO - TURN_FROM),
    ...(trail.them ? [along(ERASE_FROM, ERASE_TO, trail.them)] : []),
    // (With one sweep, your partner steps aside while you rub it out.)
    ...(trail.them ? [] : [hold(ERASE_FROM, REST_THEM, GONE - ERASE_FROM)]),
  ]);
  // (Before the drawing starts again, everything drawn is gone: the next loop starts on a blank page.)
  const drawn = k < GONE;
  const turn = TURN_DEG * clamp01((k - TURN_FROM) / (TURN_TO - TURN_FROM));
  const turning = k >= TURN_FROM && k < PLACED;
  const fillR = 130 * clamp01((k - FILL_AT) / (FILL_TO - FILL_AT));

  const page = (big: boolean) => (
    <svg viewBox="0 0 400 300" className="block size-full" aria-hidden>
      <defs>
        {/* What the erasers have rubbed out so far. */}
        <mask id={`${id}-rub`} maskUnits="userSpaceOnUse" x="0" y="0" width="400" height="300">
          <rect width="400" height="300" fill="#fff" />
          {[rubYou, rubThem].map(
            (r, i) =>
              r && (
                <path
                  key={i}
                  d={path(r.pts)}
                  fill="none"
                  stroke="#000"
                  strokeWidth={RUB}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ),
          )}
        </mask>
        <clipPath id="dd-house">
          <rect x="72" y="152" width="96" height="81" />
        </clipPath>
        <linearGradient id="dd-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffb4a2" />
          <stop offset="0.55" stopColor="#ffd6a5" />
          <stop offset="0.56" stopColor="#5aa9e6" />
          <stop offset="1" stopColor="#3d7fc1" />
        </linearGradient>
      </defs>
      <rect width="400" height="300" fill="#ffffff" />
      {drawn && (
        <g mask={`url(#${id}-rub)`}>
          {k >= FILL_AT && (
            <g clipPath="url(#dd-house)">
              <circle cx="150" cy="185" r={fillR} fill="#ffe08a" />
            </g>
          )}
          {LINES.map((l, i) =>
            k > l.from ? (
              <path
                key={i}
                d={path(partOf(l.pts, (k - l.from) / (l.to - l.from)).pts)}
                fill="none"
                stroke={l.colour}
                strokeWidth={l.width}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null,
          )}
          {k >= PIC_AT && (
            <g transform={`rotate(${turn} 300 205)`}>
              <g
                className={big && k < PIC_AT + 8 && !still ? "cc-pop" : ""}
                style={{ transformOrigin: "center", transformBox: "fill-box" } as CSSProperties}
              >
                <rect x="262" y="178" width="76" height="54" rx="4" fill="url(#dd-sky)" />
                <circle cx="300" cy="204" r="9" fill="#ff9f43" />
                {big && k < PLACED && (
                  <>
                    <rect
                      x="258"
                      y="174"
                      width="84"
                      height="62"
                      fill="none"
                      stroke="#2f62d6"
                      strokeWidth="1.5"
                      strokeDasharray="5 4"
                    />
                    {[
                      [258, 174],
                      [342, 174],
                      [258, 236],
                      [342, 236],
                    ].map(([x, y]) => (
                      <rect
                        key={`${x}-${y}`}
                        x={x! - 4}
                        y={y! - 4}
                        width="8"
                        height="8"
                        rx="2"
                        fill="#fff"
                        stroke="#2f62d6"
                        strokeWidth="1.5"
                      />
                    ))}
                    <line x1="300" y1="174" x2="300" y2="160" stroke="#2f62d6" strokeWidth="1.5" />
                    <circle
                      cx="300"
                      cy="156"
                      r="5"
                      fill="#fff"
                      stroke="#2f62d6"
                      strokeWidth="1.5"
                    />
                  </>
                )}
              </g>
            </g>
          )}
        </g>
      )}
      {/* The erasers' rings while they rub out (the size they rub, as the real eraser's cursor). */}
      {rubbing &&
        [rubYou, rubThem].map(
          (r, i) =>
            r && (
              <circle
                key={i}
                cx={r.end[0]}
                cy={r.end[1]}
                r={RUB / 2}
                fill="none"
                stroke={i ? PINK.colour : BLUE.colour}
                strokeWidth="2"
                strokeDasharray="6 5"
              />
            ),
        )}
    </svg>
  );

  const pen = (p: Pt, col: { colour: string; ink: string }, label: string, icon: ReactNode) => (
    <div
      className="pointer-events-none absolute"
      style={{
        left: `${(p[0] / 400) * 100}%`,
        top: `${(p[1] / 300) * 100}%`,
        transition: still ? undefined : `left ${TICK_MS}ms linear, top ${TICK_MS}ms linear`,
      }}
    >
      <span
        className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white"
        style={{
          background: col.colour,
          boxShadow: `0 0 0 2px ${col.colour}, 0 2px 6px rgb(0 0 0 / 0.3)`,
        }}
      />
      <span
        className={`absolute top-2 ${p[0] > 300 ? "right-2.5" : "left-2.5"} inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-extrabold whitespace-nowrap text-white shadow-[0_2px_6px_rgb(0_0_0/0.25)]`}
        style={{ background: col.ink }}
      >
        {icon}
        {label}
      </span>
    </div>
  );
  const bucketing = k >= FILL_AT - 4 && k < FILL_TO + 4;

  return (
    <div
      ref={el}
      data-testid="doodle-picture"
      data-tick={k}
      aria-hidden
      className="flex h-[28rem] flex-col rounded-[28px] bg-card p-4 shadow-[0_0_0_2px_var(--border),0_6px_0_var(--edge)]"
    >
      <div className="cc-win-lilac relative grid min-h-0 flex-1 place-items-center overflow-hidden rounded-[20px] p-4">
        <div
          className="relative aspect-[4/3] max-h-full w-full overflow-hidden rounded-[14px] shadow-[0_0_0_2px_var(--border),0_4px_0_var(--edge)]"
          style={{ maxWidth: "calc((28rem - 4rem) * 4 / 3)" }}
        >
          {page(true)}
          {turning && (
            <span
              data-angle
              className="absolute rounded-full bg-foreground px-2 py-0.5 text-xs font-extrabold text-background tabular-nums"
              style={{ left: "76%", top: "44%" }}
            >
              {Math.round(turn)}°
            </span>
          )}
          {pen(
            you,
            BLUE,
            "You",
            bucketing ? (
              <PaintBucket className="size-3" />
            ) : rubbing && rubYou ? (
              <Eraser className="size-3" />
            ) : (
              <Brush className="size-3" />
            ),
          )}
          {pen(
            them,
            PINK,
            name,
            rubbing && rubThem ? <Eraser className="size-3" /> : <Brush className="size-3" />,
          )}
        </div>
      </div>
    </div>
  );
}
