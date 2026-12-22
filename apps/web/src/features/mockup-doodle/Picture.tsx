"use client";

// MOCKUP (exp/doodle-mockups), round 5: Doodle's page picture, as Stacked's (StackedPicture): one card that never
// changes size, silent, looping; off screen (or in a hidden tab) it stops and carries on from where it was; with less
// motion, one still picture. Two pens in their colours with their names: lines appear as they draw, a bucket fills the
// house, a pasted picture turns with the angle showing, then (the "story" loop) the last look.
// Two loops to compare (the panel): "story" (about 16 s, ends on the last look) or "page" (about 12 s, the page only).
import { COLOURS } from "@magnolia/shared";
import { Brush, Download, PaintBucket } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { button } from "@/components/ui/styles";

const BLUE = COLOURS.find((c) => c.id === "blue")!;
const PINK = COLOURS.find((c) => c.id === "pink")!;

type Pt = [number, number];
/** The picture's clock: a tick is 50 ms. */
const TICK_MS = 50;
const LOOPS = { story: 316, page: 240 } as const;
export type Loop = keyof typeof LOOPS;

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
const LAST = 232; // (the story loop: the last look)
const TURN_DEG = 18;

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

/** Where a person's pen is at tick k: on the line they're drawing, or on its way to the next (or resting). */
function penAt(who: "you" | "them", k: number, rest: Pt, extra: Array<{ at: number; p: Pt }>): Pt {
  const stops: Array<{ from: number; to: number; at: (k: number) => Pt }> = [
    ...LINES.filter((l) => l.who === who).map((l) => ({
      from: l.from,
      to: l.to,
      at: (k: number) => partOf(l.pts, (k - l.from) / (l.to - l.from)).end,
    })),
    ...extra.map((e) => ({ from: e.at, to: e.at + 8, at: () => e.p })),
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

export function DoodlePicture({ loop, name }: { loop: Loop; name: string }) {
  const el = useRef<HTMLDivElement>(null);
  const L = LOOPS[loop];
  // With less motion: the page all drawn, the picture placed (both pens resting).
  const { t, still } = useTicks(el, PLACED + 4);
  const k = t % L;
  // (The "page" loop: everything fades away at its end, then starts again.)
  const fading = loop === "page" && k > L - 14 ? 1 - (k - (L - 14)) / 14 : 1;
  const last = loop === "story" && k >= LAST;
  const you = penAt("you", k, [-20, 120], [{ at: FILL_AT - 4, p: [150, 185] }]);
  const them = penAt(
    "them",
    k,
    [420, 40],
    [
      { at: PIC_AT - 6, p: [300, 205] },
      { at: TURN_FROM, p: [338, 168] },
    ],
  );
  const turn = TURN_DEG * clamp01((k - TURN_FROM) / (TURN_TO - TURN_FROM));
  const turning = k >= TURN_FROM && k < PLACED;
  const fillR = 130 * clamp01((k - FILL_AT) / (FILL_TO - FILL_AT));

  const page = (big: boolean) => (
    <svg viewBox="0 0 400 300" className="block size-full" aria-hidden>
      <defs>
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
                <circle cx="300" cy="156" r="5" fill="#fff" stroke="#2f62d6" strokeWidth="1.5" />
              </>
            )}
          </g>
        </g>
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
        {last ? (
          // The last look: the page on the left, the title and the buttons beside it (as the real one).
          <div
            key="last"
            className={`flex w-full items-center gap-3 ${still ? "" : "cc-pop"}`}
            style={{ animationDuration: "450ms" }}
          >
            <div className="aspect-[4/3] min-w-0 flex-[1.6] overflow-hidden rounded-[12px] shadow-[0_0_0_2px_var(--border),0_4px_0_var(--edge)]">
              {page(false)}
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <p className="text-base leading-tight font-extrabold">Your Doodle</p>
              <span
                className={`${button.secondary} pointer-events-none h-8 px-1.5 py-0 text-xs whitespace-nowrap`}
              >
                <Download aria-hidden className="size-3.5" /> Save
              </span>
              <span
                className={`${button.primary} pointer-events-none h-8 px-1.5 py-0 text-xs whitespace-nowrap`}
              >
                Keep drawing
              </span>
              <span
                className={`${button.secondary} pointer-events-none h-8 px-1.5 py-0 text-xs whitespace-nowrap`}
              >
                Lobby
              </span>
            </div>
          </div>
        ) : (
          <div
            className="relative aspect-[4/3] max-h-full w-full overflow-hidden rounded-[14px] shadow-[0_0_0_2px_var(--border),0_4px_0_var(--edge)]"
            style={{ opacity: fading, maxWidth: "calc((28rem - 4rem) * 4 / 3)" }}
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
              bucketing ? <PaintBucket className="size-3" /> : <Brush className="size-3" />,
            )}
            {pen(them, PINK, name, <Brush className="size-3" />)}
          </div>
        )}
      </div>
    </div>
  );
}
