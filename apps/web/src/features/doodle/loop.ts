// #83 (#80 P27): the loop's script and its hands, carried over from the owner's mockup (exp/doodle-mockups 0beead6,
// mockup-doodle/Picture.tsx) as it is; drawn by DoodlePicture.tsx. (Its colours live here: the site's components
// use tokens, and a drawing's colours aren't the site's.)
import { COLOURS } from "@magnolia/shared";

export const BLUE = COLOURS.find((c) => c.id === "blue")!;
export const PINK = COLOURS.find((c) => c.id === "pink")!;

export type Pt = [number, number];
/** Round 8: the hands about 5 % slower (moves, lines, the turn), the pauses as they were. */
export const SLOW = 1.05;
/** The picture's clock ticks every 40 ms (25 frames a second); everything below is in milliseconds. */
export const TICK_MS = 40;

// --- Shapes (the page is 400 × 300) ---
export const ring = (
  cx: number,
  cy: number,
  rx: number,
  ry = rx,
  turns = 1,
  from = -Math.PI / 2,
  n = 48,
): Pt[] =>
  Array.from({ length: Math.ceil(n * turns) + 1 }, (_, i) => {
    const a = from + (i / (n * turns)) * Math.PI * 2 * turns;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
  });
export const turnPts = (pts: Pt[], c: Pt, deg: number): Pt[] => {
  const r = (deg * Math.PI) / 180;
  return pts.map(([x, y]) => [
    c[0] + (x - c[0]) * Math.cos(r) - (y - c[1]) * Math.sin(r),
    c[1] + (x - c[0]) * Math.sin(r) + (y - c[1]) * Math.cos(r),
  ]);
};
/** Corners to a line with points every few units (so a wobble and the speed curve have something to work on). */
export const poly = (...corners: Pt[]): Pt[] =>
  corners.slice(1).flatMap((b, i) => {
    const a = corners[i]!;
    const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4));
    return Array.from({ length: n + (i === corners.length - 2 ? 1 : 0) }, (_, k) => [
      a[0] + ((b[0] - a[0]) * k) / n,
      a[1] + ((b[1] - a[1]) * k) / n,
    ]) as Pt[];
  });
/** A hand's wobble: a slow, small sideways drift, the same every loop. */
export const wobble = (pts: Pt[], amp: number, seed: number): Pt[] =>
  pts.map(([x, y], i) => [
    x + amp * Math.sin(i * 0.31 + seed) * Math.sin(i * 0.07 + seed * 2),
    y + amp * Math.cos(i * 0.27 + seed * 1.7) * Math.sin(i * 0.05 + seed),
  ]);
export const wave = (y: number, amp: number): Pt[] =>
  Array.from({ length: 81 }, (_, i) => [
    -6 + (i / 80) * 412,
    y + amp * Math.sin((i / 80) * Math.PI * 3 + 0.4),
  ]);
/** Five petals round a middle, in one go. */
export const petals = (cx: number, cy: number, r: number): Pt[] =>
  Array.from({ length: 121 }, (_, i) => {
    const a = -Math.PI / 2 + (i / 120) * Math.PI * 2;
    const rr = r * (0.45 + 0.55 * Math.abs(Math.cos(2.5 * a)));
    return [cx + rr * Math.cos(a), cy + rr * Math.sin(a)];
  });
export const leaf = (at: Pt, dir: 1 | -1, len: number): Pt[] => {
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
export const HOUSE = { x0: 58, y0: 150, x1: 158, y1: 236 };
export const DOOR = { x0: 96, y0: 198, x1: 120, y1: 236 };
export const WIN = { x0: 128, y0: 166, x1: 146, y1: 184 };
export const FRAME = { c: [300, 186] as Pt, w: 78, h: 58, deg: 9 };
export const PHOTO = { w: FRAME.w - 10, h: FRAME.h - 10 };
export const SUN: Pt = [326, 62];

// --- The timeline: each of you does one thing after another, in real time ---
export type Tool = "brush" | "bucket" | "pointer" | "eraser";
export type Seg = { t0: number; t1: number; at: (t: number) => Pt; tool: Tool };
export type Line = {
  t0: number;
  t1: number;
  pts: Pt[];
  cum: number[];
  colour: string;
  width: number;
};
export type Person = {
  segs: Seg[];
  lines: Line[];
  clock: number;
  pos: Pt;
  tool: Tool;
  marks: Record<string, number>;
};

/** A hand's speed curve (minimum jerk): starts slowly, quickest in the middle, slows to a stop. */
export const mj = (k: number) => {
  const x = Math.max(0, Math.min(1, k));
  return x * x * x * (10 - 15 * x + 6 * x * x);
};
export const cumOf = (pts: Pt[]) => {
  const c = [0];
  for (let i = 1; i < pts.length; i++)
    c.push(c[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  return c;
};
/** The point `d` along a line (and the line up to it). */
export function upTo(pts: Pt[], cum: number[], d: number): { end: Pt; n: number } {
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

export function person(start: Pt): Person {
  return { segs: [], lines: [], clock: 0, pos: start, tool: "brush", marks: {} };
}
/** A hand moving to a spot: quick, eased, a touch past it and back, on a slight curve. */
export function move(p: Person, to: Pt, tool: Tool = p.tool, extra = 0) {
  const from = p.pos;
  const d = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const ms = (Math.min(620, 170 + d * 1.5) + extra) * SLOW;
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
      return [
        from[0] + (to[0] - from[0]) * e + nx * side,
        from[1] + (to[1] - from[1]) * e + ny * side,
      ];
    },
  });
  p.clock += ms;
  p.pos = to;
  p.tool = tool;
}
export function pause(p: Person, ms: number) {
  const at = p.pos;
  p.segs.push({ t0: p.clock, t1: p.clock + ms, tool: p.tool, at: () => at });
  p.clock += ms;
}
/** A line drawn: to its start, then along it at a hand's speed, then the hand lifts (a short pause). */
export function draw(
  p: Person,
  raw: Pt[],
  colour: string,
  width: number,
  speed = 0.19,
  seed = 1,
  lift = 110,
) {
  const pts = wobble(raw, 0.9, seed);
  move(p, pts[0]!, "brush");
  const cum = cumOf(pts);
  const total = cum[cum.length - 1]!;
  const ms = Math.max(140, total / speed) * SLOW;
  const t0 = p.clock;
  p.lines.push({ t0, t1: t0 + ms, pts, cum, colour, width });
  p.segs.push({
    t0,
    t1: t0 + ms,
    tool: "brush",
    at: (t) => upTo(pts, cum, total * mj((t - t0) / ms)).end,
  });
  p.clock += ms;
  p.pos = pts[pts.length - 1]!;
  pause(p, lift);
}
/** Dragging something (the photo): the hand moves, and what it holds follows. */
export function drag(p: Person, to: Pt, mark: string) {
  p.marks[`${mark}0`] = p.clock;
  move(p, to, "pointer", 260);
  p.marks[`${mark}1`] = p.clock;
}
/** The pointer at time t (and what it's holding), or null when it's off the page. */
export function pointerAt(p: Person, t: number): { at: Pt; tool: Tool } | null {
  for (const s of p.segs) if (t >= s.t0 && t < s.t1) return { at: s.at(t), tool: s.tool };
  return null;
}

// You: the house (walls, roof, door, window), the bucket, the hills; then the photo onto your partner's frame.
export const you = person([-100, 210]);
pause(you, 260);
draw(
  you,
  poly(
    [HOUSE.x0, HOUSE.y0],
    [HOUSE.x0, HOUSE.y1],
    [HOUSE.x1, HOUSE.y1],
    [HOUSE.x1, HOUSE.y0],
    [HOUSE.x0, HOUSE.y0],
  ),
  BLUE.colour,
  4,
  0.3,
  1,
);
draw(
  you,
  poly([HOUSE.x0 - 10, HOUSE.y0 + 4], [108, 104], [HOUSE.x1 + 10, HOUSE.y0 + 4]),
  BLUE.colour,
  4,
  0.26,
  2,
  180,
);
draw(
  you,
  poly([DOOR.x0, DOOR.y1], [DOOR.x0, DOOR.y0], [DOOR.x1, DOOR.y0], [DOOR.x1, DOOR.y1]),
  "#f97316",
  4,
  0.2,
  3,
);
draw(
  you,
  poly([WIN.x0, WIN.y0], [WIN.x1, WIN.y0], [WIN.x1, WIN.y1], [WIN.x0, WIN.y1], [WIN.x0, WIN.y0]),
  "#f97316",
  3,
  0.18,
  4,
  220,
);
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
export const handle = (deg: number): Pt => {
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
  const ms = 820 * SLOW;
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
export const corner = (w: number, h: number): Pt =>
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
export const them = person([500, 30]);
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
    poly(
      [SUN[0] + 30 * Math.cos(a), SUN[1] + 30 * Math.sin(a)],
      [SUN[0] + 42 * Math.cos(a), SUN[1] + 42 * Math.sin(a)],
    ),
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
  const rect = poly(
    [c[0] - w / 2, c[1] - h / 2],
    [c[0] + w / 2, c[1] - h / 2],
    [c[0] + w / 2, c[1] + h / 2],
    [c[0] - w / 2, c[1] + h / 2],
    [c[0] - w / 2, c[1] - h / 2],
  );
  draw(them, turnPts(rect, c, deg), "#8b5a2b", 5, 0.26, 20, 240);
}
export const flower = (x: number, colour: string, seed: number) => {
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
export const DONE = Math.round(Math.max(you.clock, them.clock));
export const CLEAR_AT = DONE + 2500;

// The endings. (a) You come back and rub the whole page out, quick strokes back and forth; (b) Clear page: a ripple
// from the middle wipes it clean.
export const ripple = person([-100, 150]);
ripple.clock = CLEAR_AT;
move(ripple, [200, 150], "eraser");
pause(ripple, 160);
export const RIPPLE_AT = ripple.clock;
export const RIPPLE_MS = 900;
pause(ripple, 300);
move(ripple, [-100, 120], "eraser");
export const RIPPLE_END = Math.max(ripple.clock, RIPPLE_AT + RIPPLE_MS);

export const loop = (ms: number) => Math.ceil(ms / TICK_MS) * TICK_MS;
export const LENGTH = loop(RIPPLE_END + 400);

export const path = (pts: Pt[]) =>
  pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join("");
export const linePath = (l: Line, t: number) => {
  if (t <= l.t0) return null;
  const total = l.cum[l.cum.length - 1]!;
  const { end, n } = upTo(l.pts, l.cum, total * mj((t - l.t0) / (l.t1 - l.t0)));
  return path([...l.pts.slice(0, n), end]);
};

/** The picture's own colours (a drawing's, not the site's: the same in light and dark), the mockup's. */
export const INK = {
  paper: "#ffffff",
  fill: "#ffe08a",
  sky: ["#9fd3ff", "#e7f4ff", "#7cc46b", "#4f9e47"] as const,
  photoSun: "#ffd166",
  photoHills: "#6aa86a",
  photoLake: "#4c8fc9",
  maskShow: "#fff",
  maskHide: "#000",
  handle: "#fff",
};
