"use client";

// MOCKUP (exp/doodle-mockups), rounds 5 to 7: Doodle's page picture, as Stacked's (StackedPicture): one card that
// never changes size, silent, looping; off screen (or in a hidden tab) it stops and carries on from where it was; with
// less motion, one still picture (the finished drawing).
//
// Round 7: drawn the way people draw. Each line speeds up and slows down (a hand's minimum-jerk curve), wobbles a
// little and lifts between lines; the pointers move like a hand between spots (quick, eased, overshooting a touch,
// slightly curved), never gliding. A whole drawing a couple might make: you draw the house and fill it with the bucket,
// then the hills; your partner draws the sun with its rays, a picture frame and two flowers (stem, leaves, petals,
// middle). You paste a photo (a made-up landscape), move it onto the frame, turn it (the angle showing) and fit it in.
// Both pointers leave; the finished piece stays for 2.5 s; then it's cleared, back to the blank page the loop starts
// on (no jump). Two endings (the panel): you rub the whole page out, or Clear page's ripple wipes it clean.
import { COLOURS } from "@magnolia/shared";
import { Brush, Eraser, MousePointer2, PaintBucket } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

const BLUE = COLOURS.find((c) => c.id === "blue")!;
const PINK = COLOURS.find((c) => c.id === "pink")!;

type Pt = [number, number];
export type Erase = "sweep" | "ripple";
/** The picture's clock ticks every 40 ms (25 frames a second); everything below is in milliseconds. */
const TICK_MS = 40;

// --- Shapes (the page is 400 × 300) ---
const ring = (cx: number, cy: number, rx: number, ry = rx, turns = 1, from = -Math.PI / 2, n = 48): Pt[] =>
  Array.from({ length: Math.ceil(n * turns) + 1 }, (_, i) => {
    const a = from + (i / (n * turns)) * Math.PI * 2 * turns;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  });
const turnPts = (pts: Pt[], c: Pt, deg: number): Pt[] => {
  const r = (deg * Math.PI) / 180;
  return pts.map(([x, y]) => [
    c[0] + (x - c[0]) * Math.cos(r) - (y - c[1]) * Math.sin(r),
    c[1] + (x - c[0]) * Math.sin(r) + (y - c[1]) * Math.cos(r),
  ]);
};
/** Corners to a line with points every few units (so a wobble and the speed curve have something to work on). */
const poly = (...corners: Pt[]): Pt[] =>
  corners.slice(1).flatMap((b, i) => {
    const a = corners[i]!;
    const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4));
    return Array.from({ length: n + (i === corners.length - 2 ? 1 : 0) }, (_, k) => [
      a[0] + ((b[0] - a[0]) * k) / n,
      a[1] + ((b[1] - a[1]) * k) / n,
    ]) as Pt[];
  });
/** A hand's wobble: a slow, small sideways drift, the same every loop. */
const wobble = (pts: Pt[], amp: number, seed: number): Pt[] =>
  pts.map(([x, y], i) => [
    x + amp * Math.sin(i * 0.31 + seed) * Math.sin(i * 0.07 + seed * 2),
    y + amp * Math.cos(i * 0.27 + seed * 1.7) * Math.sin(i * 0.05 + seed),
  ]);
const wave = (y: number, amp: number): Pt[] =>
  Array.from({ length: 81 }, (_, i) => [-6 + (i / 80) * 412, y + amp * Math.sin((i / 80) * Math.PI * 3 + 0.4)]);
/** Five petals round a middle, in one go. */
const petals = (cx: number, cy: number, r: number): Pt[] =>
  Array.from({ length: 121 }, (_, i) => {
    const a = -Math.PI / 2 + (i / 120) * Math.PI * 2;
    const rr = r * (0.45 + 0.55 * Math.abs(Math.cos(2.5 * a)));
    return [cx + rr * Math.cos(a), cy + rr * Math.sin(a)];
  });
const leaf = (at: Pt, dir: 1 | -1, len: number): Pt[] => {
  const tip: Pt = [at[0] + dir * len, at[1] - len * 0.45];
  const mid = (k: number, side: number): Pt => [
    at[0] + (tip[0] - at[0]) * k + side * dir * 4 * Math.sin(Math.PI * k) * 0.4,
    at[1] + (tip[1] - at[1]) * k - side * 4 * Math.sin(Math.PI * k),
  ];
  return [
    ...Array.from({ length: 9 }, (_, i) => mid(i / 8, 1)),
    ...Array.from({ length: 9 }, (_, i) => mid(1 - i / 8, -1)),
  ];
};

// The house and the frame (the photo fits the frame).
const HOUSE = { x0: 58, y0: 150, x1: 158, y1: 236 };
const DOOR = { x0: 96, y0: 198, x1: 120, y1: 236 };
const WIN = { x0: 128, y0: 166, x1: 146, y1: 184 };
const FRAME = { c: [300, 186] as Pt, w: 78, h: 58, deg: 9 };
const PHOTO = { w: FRAME.w - 10, h: FRAME.h - 10 };
const SUN: Pt = [326, 62];

// --- The timeline: each of you does one thing after another, in real time ---
type Tool = "brush" | "bucket" | "pointer" | "eraser";
type Seg = { t0: number; t1: number; at: (t: number) => Pt; tool: Tool };
type Line = { t0: number; t1: number; pts: Pt[]; cum: number[]; colour: string; width: number };
type Person = { segs: Seg[]; lines: Line[]; clock: number; pos: Pt; tool: Tool; marks: Record<string, number> };

/** A hand's speed curve (minimum jerk): starts slowly, quickest in the middle, slows to a stop. */
const mj = (k: number) => {
  const x = Math.max(0, Math.min(1, k));
  return x * x * x * (10 - 15 * x + 6 * x * x);
};
const cumOf = (pts: Pt[]) => {
  const c = [0];
  for (let i = 1; i < pts.length; i++)
    c.push(c[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  return c;
};
/** The point `d` along a line (and the line up to it). */
function upTo(pts: Pt[], cum: number[], d: number): { end: Pt; n: number } {
  if (d <= 0) return { end: pts[0]!, n: 1 };
  const total = cum[cum.length - 1]!;
  if (d >= total) return { end: pts[pts.length - 1]!, n: pts.length };
  let i = 1;
  while (cum[i]! < d) i++;
  const a = pts[i - 1]!;
  const b = pts[i]!;
  const k = (d - cum[i - 1]!) / (cum[i]! - cum[i - 1]! || 1);
  return { end: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], n: i };
}

function person(start: Pt): Person {
  return { segs: [], lines: [], clock: 0, pos: start, tool: "brush", marks: {} };
}
/** A hand moving to a spot: quick, eased, a touch past it and back, on a slight curve. */
function move(p: Person, to: Pt, tool: Tool = p.tool, extra = 0) {
  const from = p.pos;
  const d = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const ms = Math.min(620, 170 + d * 1.5) + extra;
  const bend = (Math.sin(from[0] * 0.13 + to[1] * 0.07) > 0 ? 1 : -1) * Math.min(14, d * 0.08);
  const nx = d ? -(to[1] - from[1]) / d : 0;
  const ny = d ? (to[0] - from[0]) / d : 0;
  const t0 = p.clock;
  p.segs.push({
    t0,
    t1: t0 + ms,
    tool,
    at: (t) => {
      const k = (t - t0) / ms;
      // (The overshoot: about 4 % past the spot near the end, then settling back.)
      const e = mj(k) + 0.04 * Math.sin(Math.PI * Math.max(0, Math.min(1, (k - 0.55) / 0.45)));
      const side = bend * Math.sin(Math.PI * Math.max(0, Math.min(1, k)));
      return [from[0] + (to[0] - from[0]) * e + nx * side, from[1] + (to[1] - from[1]) * e + ny * side];
    },
  });
  p.clock += ms;
  p.pos = to;
  p.tool = tool;
}
function pause(p: Person, ms: number) {
  const at = p.pos;
  p.segs.push({ t0: p.clock, t1: p.clock + ms, tool: p.tool, at: () => at });
  p.clock += ms;
}
/** A line drawn: to its start, then along it at a hand's speed, then the hand lifts (a short pause). */
function draw(p: Person, raw: Pt[], colour: string, width: number, speed = 0.19, seed = 1, lift = 110) {
  const pts = wobble(raw, 0.9, seed);
  move(p, pts[0]!, "brush");
  const cum = cumOf(pts);
  const total = cum[cum.length - 1]!;
  const ms = Math.max(140, total / speed);
  const t0 = p.clock;
  p.lines.push({ t0, t1: t0 + ms, pts, cum, colour, width });
  p.segs.push({ t0, t1: t0 + ms, tool: "brush", at: (t) => upTo(pts, cum, total * mj((t - t0) / ms)).end });
  p.clock += ms;
  p.pos = pts[pts.length - 1]!;
  pause(p, lift);
}
/** Dragging something (the photo): the hand moves, and what it holds follows. */
function drag(p: Person, to: Pt, mark: string) {
  p.marks[`${mark}0`] = p.clock;
  move(p, to, "pointer", 260);
  p.marks[`${mark}1`] = p.clock;
}
/** The pointer at time t (and what it's holding), or null when it's off the page. */
function pointerAt(p: Person, t: number): { at: Pt; tool: Tool } | null {
  for (const s of p.segs) if (t >= s.t0 && t < s.t1) return { at: s.at(t), tool: s.tool };
  return null;
}

// You: the house (walls, roof, door, window), the bucket, the hills; then the photo onto your partner's frame.
const you = person([-100, 210]);
pause(you, 260);
draw(you, poly([HOUSE.x0, HOUSE.y0], [HOUSE.x0, HOUSE.y1], [HOUSE.x1, HOUSE.y1], [HOUSE.x1, HOUSE.y0], [HOUSE.x0, HOUSE.y0]), BLUE.colour, 4, 0.3, 1);
draw(you, poly([HOUSE.x0 - 10, HOUSE.y0 + 4], [108, 104], [HOUSE.x1 + 10, HOUSE.y0 + 4]), BLUE.colour, 4, 0.26, 2, 180);
draw(you, poly([DOOR.x0, DOOR.y1], [DOOR.x0, DOOR.y0], [DOOR.x1, DOOR.y0], [DOOR.x1, DOOR.y1]), "#f97316", 4, 0.2, 3);
draw(you, poly([WIN.x0, WIN.y0], [WIN.x1, WIN.y0], [WIN.x1, WIN.y1], [WIN.x0, WIN.y1], [WIN.x0, WIN.y0]), "#f97316", 3, 0.18, 4, 220);
move(you, [80, 180], "bucket");
pause(you, 260);
you.marks.fill = you.clock;
pause(you, 380);
draw(you, wave(262, 7), "#16a34a", 6, 0.36, 5, 260);
// The photo: pasted beside the frame, moved onto it, turned, fitted.
move(you, [212, 118], "pointer");
pause(you, 200);
you.marks.paste = you.clock;
pause(you, 420);
drag(you, FRAME.c, "moved");
pause(you, 180);
// (The turn handle sits above the photo's top edge.)
const handle = (deg: number): Pt => {
  const r = (deg * Math.PI) / 180;
  const d = 38 / 2 + 12;
  return [FRAME.c[0] + d * Math.sin(r), FRAME.c[1] - d * Math.cos(r)];
};
move(you, handle(0), "pointer");
pause(you, 120);
you.marks.turn0 = you.clock;
// (Turning: the hand goes round the photo's middle.)
{
  const t0 = you.clock;
  const ms = 820;
  you.segs.push({
    t0,
    t1: t0 + ms,
    tool: "pointer",
    at: (t) => handle(FRAME.deg * mj((t - t0) / ms)),
  });
  you.clock += ms;
  you.pos = handle(FRAME.deg);
}
you.marks.turn1 = you.clock;
pause(you, 240);
// (Fitting: the bottom-right corner, pulled out to the frame's size.)
const corner = (w: number, h: number): Pt =>
  turnPts([[FRAME.c[0] + w / 2, FRAME.c[1] + h / 2]], FRAME.c, FRAME.deg)[0]!;
move(you, corner(52, 38), "pointer");
pause(you, 100);
drag(you, corner(PHOTO.w, PHOTO.h), "fit");
pause(you, 160);
move(you, [230, 270], "pointer");
pause(you, 120);
you.marks.placed = you.clock;
pause(you, 300);
move(you, [-100, 180], "pointer");

// Your partner: the sun and its rays, a picture frame, two flowers.
const them = person([500, 30]);
pause(them, 520);
draw(them, ring(SUN[0], SUN[1], 22), "#f97316", 4, 0.17, 6, 160);
// (Colouring the sun in: a quick spiral inwards.)
draw(
  them,
  Array.from({ length: 97 }, (_, i) => {
    const a = -Math.PI / 2 + (i / 96) * Math.PI * 2 * 3;
    const r = 15 - (i / 96) * 13;
    return [SUN[0] + r * Math.cos(a), SUN[1] + r * Math.sin(a)] as Pt;
  }),
  "#ffd43b",
  7,
  0.24,
  7,
  160,
);
for (let i = 0; i < 8; i++) {
  const a = (i / 8) * Math.PI * 2 - Math.PI / 2 + 0.2;
  draw(
    them,
    poly([SUN[0] + 30 * Math.cos(a), SUN[1] + 30 * Math.sin(a)], [SUN[0] + 42 * Math.cos(a), SUN[1] + 42 * Math.sin(a)]),
    "#f97316",
    4,
    0.13,
    8 + i,
    60 + (i % 3) * 30,
  );
}
pause(them, 200);
{
  const { c, w, h, deg } = FRAME;
  const rect = poly([c[0] - w / 2, c[1] - h / 2], [c[0] + w / 2, c[1] - h / 2], [c[0] + w / 2, c[1] + h / 2], [c[0] - w / 2, c[1] + h / 2], [c[0] - w / 2, c[1] - h / 2]);
  draw(them, turnPts(rect, c, deg), "#8b5a2b", 5, 0.26, 20, 240);
}
const flower = (x: number, colour: string, seed: number) => {
  draw(them, poly([x + 2, 262], [x - 1, 238], [x, 214]), "#16a34a", 4, 0.16, seed, 90);
  draw(them, leaf([x, 244], -1, 15), "#16a34a", 3, 0.15, seed + 1, 70);
  draw(them, leaf([x, 236], 1, 13), "#16a34a", 3, 0.15, seed + 2, 120);
  draw(them, petals(x, 202, 13), colour, 4, 0.2, seed + 3, 120);
  draw(them, ring(x, 202, 3, 3, 1.3, 0, 12), "#ffd43b", 5, 0.08, seed + 4, 200);
};
flower(212, PINK.colour, 30);
flower(372, "#a78bfa", 40);
pause(them, 200);
move(them, [500, 140]);

/** The drawing's done (both have left); then the finished piece shows for 2.5 s; then it's cleared. */
const DONE = Math.round(Math.max(you.clock, them.clock));
const CLEAR_AT = DONE + 2500;

// The endings. (a) You come back and rub the whole page out, quick strokes back and forth; (b) Clear page: a ripple
// from the middle wipes it clean.
const rubber = person([-100, 60]);
rubber.clock = CLEAR_AT;
const RUB = 84;
{
  const rows = [36, 108, 180, 252];
  move(rubber, [44, rows[0]!], "eraser");
  rows.forEach((y, i) => {
    const to: Pt = [i % 2 ? 44 : 356, y];
    const from = rubber.pos;
    const cum = cumOf([from, to]);
    const ms = 360;
    const t0 = rubber.clock;
    rubber.lines.push({ t0, t1: t0 + ms, pts: [from, to], cum, colour: "#000", width: RUB });
    rubber.segs.push({ t0, t1: t0 + ms, tool: "eraser", at: (t) => upTo([from, to], cum, cum[1]! * mj((t - t0) / ms)).end });
    rubber.clock += ms;
    rubber.pos = to;
    if (i < rows.length - 1) {
      const next: Pt = [to[0], rows[i + 1]!];
      const c2 = cumOf([to, next]);
      const t1 = rubber.clock;
      rubber.lines.push({ t0: t1, t1: t1 + 140, pts: [to, next], cum: c2, colour: "#000", width: RUB });
      rubber.segs.push({ t0: t1, t1: t1 + 140, tool: "eraser", at: (t) => upTo([to, next], c2, c2[1]! * mj((t - t1) / 140)).end });
      rubber.clock += 140;
      rubber.pos = next;
    }
  });
  pause(rubber, 120);
  move(rubber, [-100, 230], "eraser");
}
const RUB_END = rubber.clock;
const ripple = person([-100, 150]);
ripple.clock = CLEAR_AT;
move(ripple, [200, 150], "eraser");
pause(ripple, 160);
const RIPPLE_AT = ripple.clock;
const RIPPLE_MS = 900;
pause(ripple, 300);
move(ripple, [-100, 120], "eraser");
const RIPPLE_END = Math.max(ripple.clock, RIPPLE_AT + RIPPLE_MS);

const loop = (ms: number) => Math.ceil(ms / TICK_MS) * TICK_MS;
const ENDS: Record<Erase, number> = { sweep: loop(RUB_END + 400), ripple: loop(RIPPLE_END + 400) };
/** (For the tests and the screenshots.) */
export const PICTURE = { DONE, CLEAR_AT, ENDS, TICK_MS };

const path = (pts: Pt[]) =>
  pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join("");
const linePath = (l: Line, t: number) => {
  if (t <= l.t0) return null;
  const total = l.cum[l.cum.length - 1]!;
  const { end, n } = upTo(l.pts, l.cum, total * mj((t - l.t0) / (l.t1 - l.t0)));
  return path([...l.pts.slice(0, n), end]);
};

/** The picture's clock (as Stacked's): runs while it's on screen and the tab is showing; with less motion, still. */
function useClock(el: React.RefObject<HTMLElement | null>): { t: number; still: boolean; fixed: number | null } {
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
    const id = setInterval(() => setT((x) => x + TICK_MS), TICK_MS);
    return () => clearInterval(id);
  }, [isStill, shown, tabShown]);
  // (?pic=… : a screenshot or a test can ask for a moment of the loop, in milliseconds.)
  const [fixed] = useState(() => {
    if (typeof location === "undefined") return null;
    const v = new URLSearchParams(location.search).get("pic");
    return v === null ? null : Number(v);
  });
  return { t, still: isStill, fixed };
}

export function DoodlePicture({ erase, name }: { erase: Erase; name: string }) {
  const el = useRef<HTMLDivElement>(null);
  const id = useId().replace(/:/g, "");
  const { t: clock, still, fixed } = useClock(el);
  const L = ENDS[erase];
  // With less motion: the finished drawing, nobody on the page.
  const t = fixed !== null ? fixed % L : still ? DONE + 600 : clock % L;

  // The photo: where it is, how big and how far turned, from your hand's marks.
  const m = you.marks;
  const k = (a: string, b: string) => mj((t - m[a]!) / (m[b]! - m[a]!));
  const pasted = t >= m.paste!;
  const start = { c: [212, 118] as Pt, w: 52, h: 38 };
  const c = t < m.moved0! ? start.c : ([
    start.c[0] + (FRAME.c[0] - start.c[0]) * k("moved0", "moved1"),
    start.c[1] + (FRAME.c[1] - start.c[1]) * k("moved0", "moved1"),
  ] as Pt);
  const rot = t < m.turn0! ? 0 : FRAME.deg * k("turn0", "turn1");
  const fit = t < m.fit0! ? 0 : k("fit0", "fit1");
  const pw = start.w + (PHOTO.w - start.w) * fit;
  const ph = start.h + (PHOTO.h - start.h) * fit;
  const placing = pasted && t < m.placed!;
  const turning = t >= m.turn0! && t < m.turn1! + 200;
  const fillK = t < m.fill! ? -1 : mj((t - m.fill!) / 520);
  const cleared = t >= (erase === "sweep" ? RUB_END : RIPPLE_AT + RIPPLE_MS);
  const rippleK = erase === "ripple" && t >= RIPPLE_AT ? Math.min(1, (t - RIPPLE_AT) / RIPPLE_MS) : 0;
  const rippleR = 260 * (1 - (1 - rippleK) ** 3);

  const lines = [...you.lines, ...them.lines];
  const rubs = erase === "sweep" ? rubber.lines : [];
  const pointers: Array<{ p: { at: Pt; tool: Tool } | null; col: { colour: string; ink: string }; label: string }> = [
    { p: pointerAt(you, t), col: BLUE, label: "You" },
    { p: pointerAt(them, t), col: PINK, label: name },
    { p: pointerAt(erase === "sweep" ? rubber : ripple, t), col: BLUE, label: "You" },
  ];

  const page = (
    <svg viewBox="0 0 400 300" className="block size-full" aria-hidden>
      <defs>
        <clipPath id={`${id}-house`}>
          <path
            clipRule="evenodd"
            d={`M${HOUSE.x0} ${HOUSE.y0}H${HOUSE.x1}V${HOUSE.y1}H${HOUSE.x0}Z M${DOOR.x0} ${DOOR.y0}H${DOOR.x1}V${DOOR.y1}H${DOOR.x0}Z M${WIN.x0} ${WIN.y0}H${WIN.x1}V${WIN.y1}H${WIN.x0}Z`}
          />
        </clipPath>
        <linearGradient id={`${id}-sky`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#9fd3ff" />
          <stop offset="0.62" stopColor="#e7f4ff" />
          <stop offset="0.63" stopColor="#7cc46b" />
          <stop offset="1" stopColor="#4f9e47" />
        </linearGradient>
        <mask id={`${id}-wipe`} maskUnits="userSpaceOnUse" x="-20" y="-20" width="440" height="340">
          <rect x="-20" y="-20" width="440" height="340" fill="#fff" />
          {rubs.map((l, i) => {
            const d = linePath(l, t);
            return (
              d && (
                <path key={i} d={d} fill="none" stroke="#000" strokeWidth={l.width} strokeLinecap="round" strokeLinejoin="round" />
              )
            );
          })}
          {rippleK > 0 && (
            <path
              d={path(
                Array.from({ length: 73 }, (_, i) => {
                  const a = (i / 72) * Math.PI * 2;
                  const r = rippleR * (1 + 0.06 * Math.sin(a * 7 + rippleK * 9));
                  return [200 + r * Math.cos(a), 150 + r * Math.sin(a)] as Pt;
                }),
              )}
              fill="#000"
            />
          )}
        </mask>
      </defs>
      <rect width="400" height="300" fill="#ffffff" />
      {!cleared && (
        <g mask={`url(#${id}-wipe)`}>
          {fillK >= 0 && (
            <g clipPath={`url(#${id}-house)`}>
              <circle cx="80" cy="180" r={150 * fillK} fill="#ffe08a" />
            </g>
          )}
          {lines.map((l, i) => {
            const d = linePath(l, t);
            return (
              d && (
                <path key={i} d={d} fill="none" stroke={l.colour} strokeWidth={l.width} strokeLinecap="round" strokeLinejoin="round" />
              )
            );
          })}
          {pasted && (
            <g transform={`translate(${c[0]} ${c[1]}) rotate(${rot})`}>
              {/* A made-up landscape: sky, a sun, hills, a lake. */}
              <svg x={-pw / 2} y={-ph / 2} width={pw} height={ph} viewBox="0 0 60 44" preserveAspectRatio="none">
                <rect width="60" height="44" fill={`url(#${id}-sky)`} />
                <circle cx="44" cy="11" r="5" fill="#ffd166" />
                <path d="M0 30 L14 17 L24 26 L36 13 L52 28 L60 23 V44 H0Z" fill="#6aa86a" />
                <path d="M0 36 Q30 30 60 36 V44 H0Z" fill="#4c8fc9" />
              </svg>
              {placing && (
                <g fill="#fff" stroke={BLUE.colour} strokeWidth="1.3">
                  <rect x={-pw / 2 - 3} y={-ph / 2 - 3} width={pw + 6} height={ph + 6} fill="none" strokeDasharray="4 3" />
                  {[
                    [-1, -1],
                    [1, -1],
                    [-1, 1],
                    [1, 1],
                  ].map(([sx, sy]) => (
                    <rect key={`${sx}${sy}`} x={(sx! * (pw + 6)) / 2 - 3} y={(sy! * (ph + 6)) / 2 - 3} width="6" height="6" rx="1.5" />
                  ))}
                  <line x1="0" y1={-ph / 2 - 3} x2="0" y2={-ph / 2 - 10} />
                  <circle cx="0" cy={-ph / 2 - 13} r="3.5" />
                </g>
              )}
            </g>
          )}
        </g>
      )}
      {/* The eraser's ring, the size it rubs out (as the real eraser's cursor); the ripple's edge. */}
      {erase === "sweep" &&
        (() => {
          const p = pointerAt(rubber, t);
          return p && t >= CLEAR_AT ? (
            <circle cx={p.at[0]} cy={p.at[1]} r={RUB / 2} fill="none" stroke={BLUE.colour} strokeWidth="2" strokeDasharray="6 5" />
          ) : null;
        })()}
      {rippleK > 0 && rippleK < 1 && (
        <g fill="none" stroke={BLUE.colour}>
          <circle cx="200" cy="150" r={rippleR} strokeOpacity={0.5 * (1 - rippleK)} strokeWidth="6" />
          <circle cx="200" cy="150" r={rippleR * 0.72} strokeOpacity={0.28 * (1 - rippleK)} strokeWidth="3" />
          <circle cx="200" cy="150" r={rippleR * 0.48} strokeOpacity={0.16 * (1 - rippleK)} strokeWidth="2" />
        </g>
      )}
    </svg>
  );

  const tagIcon = (tool: Tool): ReactNode =>
    tool === "bucket" ? (
      <PaintBucket className="size-3" />
    ) : tool === "eraser" ? (
      <Eraser className="size-3" />
    ) : tool === "pointer" ? (
      <MousePointer2 className="size-3" />
    ) : (
      <Brush className="size-3" />
    );

  return (
    <div
      ref={el}
      data-testid="doodle-picture"
      data-tick={Math.round(t)}
      data-length={L}
      data-done={DONE}
      data-clear={CLEAR_AT}
      aria-hidden
      className="flex h-[28rem] flex-col rounded-[28px] bg-card p-4 shadow-[0_0_0_2px_var(--border),0_6px_0_var(--edge)]"
    >
      <div className="cc-win-lilac relative grid min-h-0 flex-1 place-items-center overflow-hidden rounded-[20px] p-4">
        <div
          className="relative aspect-[4/3] max-h-full w-full overflow-hidden rounded-[14px] shadow-[0_0_0_2px_var(--border),0_4px_0_var(--edge)]"
          style={{ maxWidth: "calc((28rem - 4rem) * 4 / 3)" }}
        >
          {page}
          {turning && (
            <span
              data-angle
              className="absolute -translate-x-1/2 rounded-full bg-foreground px-2 py-0.5 text-xs font-extrabold text-background tabular-nums"
              style={{ left: `${(c[0] / 400) * 100}%`, top: `${((c[1] - ph / 2 - 40) / 300) * 100}%` }}
            >
              {Math.round(rot)}°
            </span>
          )}
          {pointers.map(
            ({ p, col, label }, i) =>
              p && (
                <div
                  key={i}
                  data-pointer={i}
                  className="pointer-events-none absolute"
                  style={{ left: `${(p.at[0] / 400) * 100}%`, top: `${(p.at[1] / 300) * 100}%` }}
                >
                  <span
                    className="absolute size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white"
                    style={{ background: col.colour, boxShadow: `0 0 0 2px ${col.colour}, 0 2px 6px rgb(0 0 0 / 0.3)` }}
                  />
                  <span
                    className={`absolute top-2 ${p.at[0] > 300 ? "right-2.5" : "left-2.5"} inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-extrabold whitespace-nowrap text-white shadow-[0_2px_6px_rgb(0_0_0/0.25)]`}
                    style={{ background: col.ink }}
                  >
                    {tagIcon(p.tool)}
                    {label}
                  </span>
                </div>
              ),
          )}
        </div>
      </div>
    </div>
  );
}
