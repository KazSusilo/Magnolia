"use client";
/* eslint-disable react-hooks/refs, react-hooks/set-state-in-effect, react-hooks/exhaustive-deps, react-hooks/purity, @next/next/no-img-element -- (a mockup: the panel's jumps set state directly, and the drawing lives in refs) */

// Round 8 (final): no name by default ("Your partner wants to …", "Partner" on the tile and pointer); a partner's request
// is two lines tinted in their colour, and a newer one just replaces it; the panel sets both people's room colours.
// Round 7: a pressed Finish (and Keep drawing) always turns lilac, "Not yet"; select always takes everything in the box,
// your partner's lines too (no switches for either).
// MOCKUP (exp/doodle-mockups), rounds 4 and 5: Doodle in a room: the glass bar, both cameras stacked in the left column with
// the controls under them, and one shared 4:3 page on the right (its own pixels 1,600 × 1,200, shown scaled to fit;
// the saved picture is always 1,600 × 1,200). A pretend partner ("Sam", or "Your partner" without a name: the panel switches it) draws
// live, and fills with the bucket. Nothing here touches the camera, the microphone or sound.
//
// Round 4: no start card (both come in to a blank White page); a colour picker and a magic wand; Clear, the paper
// and Finish each need both to agree (as do the last look's Keep drawing and Lobby); no help bar under a selection
// on a computer (Enter places, Delete deletes, Esc cancels, a click outside places), a small one on touch screens.
//
// Round 5: the wand and the bucket take a line's soft edge too (no faint outline left, no halo: paint.ts growEdge),
// with no tolerance setting; the colours locked inside the brush's pop-over (a badge in the colour on the brush);
// every request reads "Sam wants to …" ("Your partner wants to …" without a name) with Not now, then Agree on the
// right; one paper request for the colour and the pattern (a newer one replaces it, and says so); new toolbar rows;
// zoom is − % + Fit. And Doodle everywhere else (Surfaces.tsx): the home page, its own page, the lobby.
//
// Locked in: clear needs both; Finish (both) then a last look; the wheel from the rainbow box; cameras stacked; 4:3;
// the partner's pen while it's over the page, dimming after 3 s; zoom and select kept.
//
// Same on both screens: everything is an action in one order (in the real one, the room numbers them as they arrive
// and both screens apply them in that order). A bucket fill is worked out once, by whoever fills, and the action
// carries the filled pixels (as runs), so both screens paint exactly the same pixels even where two browsers draw a
// line's soft edge differently. A lifted selection travels as its picture, for the same reason.
import { Brush, Check, ImagePlus, LogOut, RotateCw, Trash2, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { useSearchParams } from "next/navigation";
import { button } from "@/components/ui/styles";
import { RoomChip } from "@/features/rooms/RoomChip";
import { ThemeToggle } from "@/features/theme/theme";
import { LastLook, type EndChoice } from "./Cards";
import { firstMoment, isSurface, JUMP_EVENT, useOption, usePeople, type Moment } from "./options";
import { Surfaces } from "./Surfaces";
import {
  BASE_H,
  BASE_W,
  computeFill,
  drawLayer,
  maskAt,
  maskBox,
  pixelsOf,
  samePaper,
  toRuns,
  hexToHsv,
  hsvToHex,
  INK,
  opBox,
  paperName,
  partnerScript,
  patchFrom,
  PRESETS,
  render,
  runBytes,
  samplePhoto,
  seed,
  SIZES,
  WHITE,
  type Box,
  type CutOp,
  type FillOp,
  type Hsv,
  type Op,
  type Paper,
  type PicOp,
  type Pt,
  type StrokeOp,
  type Tool,
} from "./paint";
import { Chip, Tile } from "./parts";
import { Toolbar, type Kind, type Popover } from "./Toolbar";

/** The pretend partner's name, when they've given one (the panel switches it off: then "Your partner"). */
const NAME = "Sam";
const RATIO = 4 / 3;
const WHITE_PAPER: Paper = { tone: "white", pattern: "blank" };

/** A pasted picture or a selection, being placed. A selection starts as just its box ("lifted" false: nothing has
 * moved yet); the first drag of it, a corner or the turn handle lifts what's inside into a picture. */
type Placing = {
  kind: "pic" | "sel";
  src: string | null;
  img: CanvasImageSource | null;
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;
  lifted: boolean;
  /** (Lifted, "only yours": the lines and pictures it took.) */
  took?: Op[];
  /** (Lifted, "everything": what it rubbed out: its box, or the magic wand's pixels.) */
  cut?: CutOp;
  /** (The magic wand's selection: the pixels it picked, and a tinted picture of them to show until it's lifted.) */
  mask?: Uint8Array;
  hint?: string;
};
type Ask<T> = { me: T | null; partner: T | null };
type Geom = Pick<Placing, "x" | "y" | "w" | "h" | "rot">;
type Both = { me: boolean; partner: boolean };
const NOBODY: Both = { me: false, partner: false };
type Screen = "draw" | "done";
type View = { s: number; tx: number; ty: number };
type Action =
  | { t: "add"; op: Op }
  | { t: "del"; items: { op: Op; i: number }[] }
  | { t: "multi"; acts: Action[] };

/** A touch screen (likely no keyboard): the selection gets its small bar of buttons. */
function useTouch(): boolean {
  return useSyncExternalStore(
    (changed) => {
      const m = matchMedia("(any-pointer: coarse)");
      m.addEventListener("change", changed);
      return () => m.removeEventListener("change", changed);
    },
    () => matchMedia("(any-pointer: coarse)").matches || navigator.maxTouchPoints > 0,
    () => false,
  );
}

function useMedia(q: string): boolean {
  return useSyncExternalStore(
    (changed) => {
      const m = matchMedia(q);
      m.addEventListener("change", changed);
      return () => m.removeEventListener("change", changed);
    },
    () => matchMedia(q).matches,
    () => true,
  );
}

/** An element's size (its border box), kept up to date. */
function useSize<T extends HTMLElement>(): [React.RefObject<T | null>, { w: number; h: number }] {
  const ref = useRef<T>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setBox((b) => (b.w === r.width && b.h === r.height ? b : { w: r.width, h: r.height }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  });
  return [ref, box];
}

const params = () =>
  typeof location === "undefined" ? new URLSearchParams() : new URLSearchParams(location.search);

// --- The layout's sizes: the page as big as it can be, then the cameras as big as what's left allows ---

const GAP = 16;
const COL_MIN = 240;
const COL_MAX = 420;
export type Geo = {
  pw: number;
  ph: number;
  camW: number;
  camH: number;
  centre: number;
  col: number;
};

export function geometry(kind: Kind, W: number, H: number, bar: { w: number; h: number }): Geo {
  const r = RATIO;
  if (kind === "phone") {
    let pw = W;
    let ph = W / r;
    let camH = Math.min(H - bar.h - ph - 2 * 12, ((W - 12) / 2) * (4 / 3));
    if (camH < 110) {
      camH = 110;
      ph = H - bar.h - camH - 2 * 12;
      pw = Math.min(W, ph * r);
      ph = pw / r;
    }
    return { pw, ph, camW: (camH * 3) / 4, camH, centre: W, col: W };
  }
  let ph = H;
  let pw = H * r;
  let col = W - pw - GAP;
  if (col < COL_MIN) {
    col = COL_MIN;
    pw = W - col - GAP;
    ph = pw / r;
  }
  col = Math.min(col, COL_MAX);
  const camH = Math.max(80, Math.min((col * 4) / 3, (H - bar.h - 2 * GAP) / 2));
  const camW = Math.min(col, (camH * 4) / 3);
  return { pw, ph, camW, camH, centre: W - col - GAP, col };
}

const normBox = (b: Box): Box => ({
  x0: Math.min(b.x0, b.x1),
  y0: Math.min(b.y0, b.y1),
  x1: Math.max(b.x0, b.x1),
  y1: Math.max(b.y0, b.y1),
});
const boxOf = (p: Geom): Box => ({ x0: p.x, y0: p.y, x1: p.x + p.w, y1: p.y + p.h });
const inside = (p: Pt, b: Box) => p[0] >= b.x0 && p[0] <= b.x1 && p[1] >= b.y0 && p[1] <= b.y1;
const deg = (rad: number) => ((Math.round((rad * 180) / Math.PI) % 360) + 360) % 360;
const isPreset = (hex: string) => PRESETS.some(([h]) => h === hex);

/** Round 5: the room, or (from the panel's Jump to) Doodle everywhere else: the home page, its own page, the lobby.
 * Which one is in the address (?at=…), so a link or a reload keeps it. */
export function DoodleMockup() {
  const at = useSearchParams().get("at");
  const name = useOption("name") === "named" ? NAME : "";
  const [mounted, setMounted] = useState(false);
  // (The address is only known in the browser: nothing until then.)
  useEffect(() => setMounted(true), []);
  if (!mounted) return null;
  if (isSurface(at)) return <Surfaces at={at} name={name} />;
  return <DoodleRoom />;
}

function DoodleRoom() {
  const { ME, THEM } = usePeople();
  // Round 7, locked in: select picks up everything inside the box, your partner's lines too. (The "only yours" code
  // below stays for the record; it's never used.)
  const pickMode = "all" as "all" | "mine";
  const partnerName = useOption("name") === "named" ? NAME : "";
  /** "Sam", or "Your partner" at the start of a sentence and "your partner" inside one; "Partner" on a tag. */
  const Who = partnerName || "Your partner";
  const whoIn = partnerName || "your partner";
  const tag = partnerName || "Partner";
  // Round 7, locked in: a pressed Finish (and the last look's Keep drawing) turns lilac, "Not yet".
  const notYet = "lilac" as const;
  const touch = useTouch();
  const desktop = useMedia("(min-width: 1024px)");
  const kind: Kind = desktop ? "stack" : "phone";

  const [screen, setScreen] = useState<Screen>("draw");
  const [tool, setToolState] = useState<Tool>("brush");
  // Round 6: your brush starts in your own colour (the room's, as on your camera's tile); Ink and White are in the boxes.
  const [colour, setColour] = useState<string>(ME.colour);
  const [hsv, setHsv] = useState<Hsv>(hexToHsv(ME.colour));
  const [recent, setRecent] = useState<string[]>([]);
  // (After round 8, a panel switch: Recent as today's (hidden until used, 6), or 9 slots from the start, empty or
  // with 4 filled. Newest first; the oldest drops off when it's full.)
  const recentMode = useOption("recent");
  const eraserBadge = useOption("eraserBadge");
  const RECENT_MAX = recentMode === "today" ? 6 : 9;
  const SAMPLE_RECENT = ["#a78bfa", "#7cc4f5", "#0f766e", "#f4a6c0"];
  useEffect(() => {
    if (recentMode === "slots4") setRecent(SAMPLE_RECENT);
    else setRecent((r) => r.slice(0, recentMode === "today" ? 6 : 9));
  }, [recentMode]);
  // (After round 8: the brush and the eraser each keep their own size; the eraser starts on the middle preset. The
  // size pop-over, the cursor, the keys [ and ] and a new line all use the size of whichever is picked.)
  const [brushSize, setBrushSize] = useState(18);
  const [eraserSize, setEraserSize] = useState<number>(SIZES[1][0]);
  const size = tool === "eraser" ? eraserSize : brushSize;
  const setSize = (n: number) => (tool === "eraser" ? setEraserSize(n) : setBrushSize(n));
  const [paper, setPaper] = useState<Paper>(WHITE_PAPER);
  const [pop, setPop] = useState<Popover>(null);
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [turnShown, setTurnShown] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [clearAsk, setClearAsk] = useState<Both>(NOBODY);
  const [endAsk, setEndAsk] = useState<Both>(NOBODY);
  const [paperAsk, setPaperAsk] = useState<Ask<Paper>>({ me: null, partner: null });
  const [, setPaperChanged] = useState(false);
  const [doneAsk, setDoneAsk] = useState<Ask<EndChoice>>({ me: null, partner: null });
  const [toast, setToast] = useState<{ text: string; theirs?: boolean } | null>(null);
  const [view, setView] = useState<View>({ s: 1, tx: 0, ty: 0 });
  const [, setVersion] = useState(0);
  const bump = () => setVersion((v) => v + 1);
  const [lastLook, setLastLook] = useState<string | null>(null);

  const frozen = params().get("freeze") === "1";
  const ops = useRef<Op[]>([]);
  const done = useRef<Action[]>([]);
  const undone = useRef<Action[]>([]);
  const seeded = useRef(false);
  if (!seeded.current) {
    // (First render: the drawing already on the page; your part of it can be undone.)
    seeded.current = true;
    const first = seed(RATIO);
    ops.current = first;
    done.current = first.filter((o) => o.who === "me").map((op) => ({ t: "add", op }));
  }
  const script = useRef<StrokeOp[]>(partnerScript(RATIO));
  const mine = useRef<StrokeOp | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLCanvasElement | null>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const pageBox = useRef<HTMLDivElement>(null);
  const placingRef = useRef(placing);
  placingRef.current = placing;

  const [mainRef, main] = useSize<HTMLElement>();
  const [barRef, bar] = useSize<HTMLDivElement>();
  const geo = geometry(kind, main.w, main.h, bar);
  const { pw, ph } = geo;

  // The panel's note: the page's own size and the size it's shown at here.
  useEffect(() => {
    if (!main.w) return;
    const detail = {
      kind,
      window: `${innerWidth}×${innerHeight}`,
      shown: [Math.round(pw), Math.round(ph)],
      zoom: view.s,
    };
    mainRef.current?.setAttribute("data-areas", JSON.stringify(detail));
    window.dispatchEvent(new CustomEvent("doodle-areas", { detail }));
  }, [main.w, main.h, bar.w, bar.h, kind, view.s]);

  // --- History: your own actions only (drawing, a fill, a placed picture or selection, a delete) ---
  const apply = (a: Action) => {
    if (a.t === "add") ops.current.push(a.op);
    else if (a.t === "del")
      ops.current = ops.current.filter((o) => !a.items.some((x) => x.op === o));
    else a.acts.forEach(apply);
  };
  const unapply = (a: Action) => {
    if (a.t === "add") ops.current = ops.current.filter((o) => o !== a.op);
    else if (a.t === "del")
      for (const { op, i } of a.items) ops.current.splice(Math.min(i, ops.current.length), 0, op);
    else [...a.acts].reverse().forEach(unapply);
  };
  const act = (a: Action) => {
    apply(a);
    done.current.push(a);
    undone.current = [];
    bump();
  };
  const undo = useCallback(() => {
    const a = done.current.pop();
    if (!a) return;
    unapply(a);
    undone.current.push(a);
    setPlacing(null);
    bump();
  }, []);
  const redo = useCallback(() => {
    const a = undone.current.pop();
    if (!a) return;
    apply(a);
    done.current.push(a);
    setPlacing(null);
    bump();
  }, []);
  const remember = (hex: string) => {
    if (!isPreset(hex)) setRecent((r) => [hex, ...r.filter((x) => x !== hex)].slice(0, RECENT_MAX));
  };

  // --- The bucket: worked out on the filler's screen, sent as runs, painted from the runs on both ---
  const fillStats = (who: string, runs: Uint32Array, ms: number) =>
    window.dispatchEvent(
      new CustomEvent("doodle-fill", {
        detail: { who, runs: runs.length, bytes: runBytes(runs), ms: Math.round(ms) },
      }),
    );
  /** What arrives on a screen: the action. Both screens (yours, and in the real one theirs) run this. */
  const receiveFill = (a: {
    who: "me" | "partner";
    colour: string;
    at: Pt;
    box?: Box;
    runs: Uint32Array;
    under: boolean;
  }) => {
    const op: FillOp = { kind: "fill", ...a, patch: patchFrom(a.runs, a.colour) };
    return op;
  };
  const fillAt = (p: Pt, box?: Box, within?: Uint8Array) => {
    const t0 = performance.now();
    const { runs, under } = computeFill(ops.current, p, box, within);
    if (runs.length < 2) return say("Nothing to fill there");
    fillStats("You", runs, performance.now() - t0);
    remember(colour);
    act({ t: "add", op: receiveFill({ who: "me", colour, at: p, box, runs, under }) });
  };

  // --- The pretend partner: draws its little show (and fills the heart), wanders, keeps still, leaves, comes back ---
  type Mode = "travel" | "draw" | "wander" | "still" | "away";
  const pt = useRef({
    i: 0,
    n: 0,
    mode: "travel" as Mode,
    t: 0,
    from: [1.04, 0.35] as Pt,
    pos: [1.04, 0.35] as Pt,
    live: null as StrokeOp | null,
  });
  const step = useCallback((dt: number) => {
    const p = pt.current;
    const s = script.current;
    p.t += dt;
    if (p.mode === "travel") {
      const to = s[p.i]!.pts[0]!;
      const k = Math.min(1, p.t / 520);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      p.pos = [p.from[0] + (to[0] - p.from[0]) * e, p.from[1] + (to[1] - p.from[1]) * e];
      if (k >= 1) {
        const full = s[p.i]!;
        if (full.bucket) {
          // Their screen works the fill out on its copy of the page and sends the action; yours paints the runs.
          const t0 = performance.now();
          const { runs, under } = computeFill(ops.current, full.pts[0]!);
          fillStats(tag, runs, performance.now() - t0);
          const op = receiveFill({
            who: "partner",
            colour: full.colour,
            at: full.pts[0]!,
            runs,
            under,
          });
          ops.current.push({ ...op, scripted: true });
          p.i++;
          p.t = -400;
          p.from = p.pos;
          p.mode = p.i >= s.length ? "wander" : "travel";
          return;
        }
        p.mode = "draw";
        p.t = 0;
        p.n = 1;
        p.live = { ...full, pts: [] };
      }
    } else if (p.mode === "draw") {
      const full = s[p.i]!;
      p.n += dt * 0.14;
      const n = Math.min(full.pts.length, Math.ceil(p.n));
      p.live = { ...full, pts: full.pts.slice(0, n) };
      p.pos = full.pts[n - 1]!;
      if (n >= full.pts.length) {
        ops.current.push({ ...full, pts: full.pts.map(([x, y]) => [x, y] as Pt) });
        p.live = null;
        p.i++;
        p.t = 0;
        p.from = p.pos;
        p.mode = p.i >= s.length ? "wander" : "travel";
      }
    } else if (p.mode === "wander") {
      const a = p.t / 600;
      p.pos = [p.from[0] - 0.12 * Math.sin(a), p.from[1] + 0.1 * Math.sin(a * 1.7)];
      if (p.t > 2600) {
        p.mode = "still";
        p.t = 0;
      }
    } else if (p.mode === "still") {
      if (p.t > 4500) {
        p.mode = "away";
        p.t = 0;
        p.pos = [1.1, p.pos[1]];
      }
    } else if (p.t > 2800) {
      ops.current = ops.current.filter((o) => !("scripted" in o && o.scripted));
      p.i = 0;
      p.t = 0;
      p.mode = "travel";
      p.from = [1.04, 0.4];
    }
  }, []);
  const partnerOn = screen === "draw";

  useEffect(() => {
    if (!layer.current) layer.current = document.createElement("canvas");
    const ahead = Number(params().get("t") ?? 0);
    for (let k = 0; k < ahead; k += 16) step(16);
  }, []);
  // The drawing loop: every frame, the partner's next bit, then the page and their pen.
  useEffect(() => {
    let last = performance.now();
    let id = 0;
    const frame = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      if (partnerOn && !frozen) step(dt);
      const c = canvas.current;
      if (c && layer.current) {
        const pl = placingRef.current;
        const list = pl?.took ? ops.current.filter((o) => !pl.took!.includes(o)) : ops.current;
        const live: Op[] = [pt.current.live, mine.current].filter(Boolean) as StrokeOp[];
        if (pl?.cut) live.push(pl.cut);
        render(c, layer.current, list, paper, live);
      }
      const el = cursor.current;
      if (el) {
        const p = pt.current;
        el.style.left = `${p.pos[0] * 100}%`;
        el.style.top = `${p.pos[1] * 100}%`;
        const s = p.live ?? script.current[p.i];
        el.style.setProperty("--pen", s?.colour ?? THEM.colour);
        el.dataset.state =
          p.mode === "away" ? "hidden" : p.mode === "still" && p.t > 3000 ? "dim" : "on";
        el.dataset.flip = p.pos[0] > 0.78 ? "yes" : "no";
      }
      id = requestAnimationFrame(frame);
    };
    id = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(id);
  }, [partnerOn, paper, frozen]);

  // A check the tests (and anyone curious, in the console) can run: replay the log the way the other screen gets
  // it (fills from their runs only) on a fresh page, and count the pixels that differ from this screen.
  useEffect(() => {
    (window as unknown as { __doodle: unknown }).__doodle = {
      check() {
        const wire = ops.current.map((o) =>
          o.kind === "fill"
            ? receiveFill({
                who: o.who,
                colour: o.colour,
                at: o.at,
                box: o.box,
                runs: o.runs,
                under: !!o.under,
              })
            : o,
        );
        const a = document.createElement("canvas");
        const b = document.createElement("canvas");
        for (const c of [a, b]) {
          c.width = BASE_W;
          c.height = BASE_H;
        }
        render(a, document.createElement("canvas"), ops.current, paper);
        render(b, document.createElement("canvas"), wire, paper);
        const da = a.getContext("2d")!.getImageData(0, 0, BASE_W, BASE_H).data;
        const db = b.getContext("2d")!.getImageData(0, 0, BASE_W, BASE_H).data;
        let diff = 0;
        for (let i = 0; i < da.length; i += 4)
          if (da[i] !== db[i] || da[i + 1] !== db[i + 1] || da[i + 2] !== db[i + 2]) diff++;
        // And each fill worked out again from the ops before it: the same runs (in one browser).
        let recomputed = 0;
        let same = 0;
        ops.current.forEach((o, i) => {
          if (o.kind !== "fill") return;
          recomputed++;
          const { runs: r } = computeFill(ops.current.slice(0, i), o.at, o.box);
          if (r.length === o.runs.length && r.every((n, k) => n === o.runs[k])) same++;
        });
        return {
          fills: recomputed,
          sameRuns: same,
          diffPixels: diff,
          width: a.width,
          height: a.height,
        };
      },
      fills: () => ops.current.filter((o) => o.kind === "fill").map((o) => (o as FillOp).who),
      count: () => ops.current.length,
      /** (For the pixel scans: the drawing's own layer, and what you see, paper included, at 1600×1200.) */
      raw(without?: string) {
        const c = document.createElement("canvas");
        c.width = BASE_W;
        c.height = BASE_H;
        const l = document.createElement("canvas");
        // (`without`: as if the lines in that colour had never been drawn, to compare with.)
        const list = without
          ? ops.current.filter((o) => !(o.kind === "stroke" && o.colour === without))
          : ops.current;
        render(c, l, list, paper);
        return {
          layer: l.getContext("2d")!.getImageData(0, 0, BASE_W, BASE_H).data,
          shown: c.getContext("2d")!.getImageData(0, 0, BASE_W, BASE_H).data,
        };
      },
      pixel(x: number, y: number) {
        const d = canvas
          .current!.getContext("2d")!
          .getImageData(Math.floor(x * BASE_W), Math.floor(y * BASE_H), 1, 1).data;
        return [d[0], d[1], d[2]];
      },
    };
  });

  // --- Pictures: paste (Ctrl/Cmd+V), drop, or Add picture; move, resize and turn until you click away ---
  const placeImage = useCallback(
    (src: string, img: HTMLImageElement | HTMLCanvasElement, iw: number, ih: number) => {
      const ia = iw / ih;
      let w = 0.44;
      let h = (w * RATIO) / ia;
      if (h > 0.66) {
        h = 0.66;
        w = (h * ia) / RATIO;
      }
      setPlacing({
        kind: "pic",
        src,
        img,
        x: (1 - w) / 2,
        y: (1 - h) / 2,
        w,
        h,
        rot: 0,
        lifted: true,
      });
    },
    [],
  );
  const placeFile = useCallback(
    (file: File | null | undefined) => {
      if (!file || !file.type.startsWith("image/")) return;
      const src = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => placeImage(src, img, img.naturalWidth, img.naturalHeight);
      img.src = src;
    },
    [placeImage],
  );

  /** What a selection would take: "everything" is the pixels in its box; "only yours" is your own lines and
   * pictures fully inside it. */
  const mineInside = (b: Box) =>
    ops.current.filter((o) => {
      if (o.who !== "me" || o.kind === "cut") return false;
      const ob = opBox(o, RATIO);
      return ob.x0 >= b.x0 && ob.y0 >= b.y0 && ob.x1 <= b.x1 && ob.y1 <= b.y1;
    });
  /** Lifts what's in the selection into a picture (on its first drag), leaving its place empty. */
  const lift = (pl: Placing): Placing | null => {
    if (pl.kind !== "sel" || pl.lifted) return pl;
    const b = boxOf(pl);
    const took = pl.took ?? (pickMode === "mine" ? mineInside(b) : undefined);
    if (took && !took.length) {
      say("None of your own lines are fully inside the box");
      return null;
    }
    const full = document.createElement("canvas");
    full.width = BASE_W;
    full.height = BASE_H;
    drawLayer(full.getContext("2d")!, took ?? ops.current, BASE_W, BASE_H);
    const sx = Math.round(b.x0 * BASE_W);
    const sy = Math.round(b.y0 * BASE_H);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round((b.x1 - b.x0) * BASE_W));
    c.height = Math.max(1, Math.round((b.y1 - b.y0) * BASE_H));
    const g = c.getContext("2d")!;
    g.drawImage(full, -sx, -sy);
    let cut: CutOp | undefined;
    if (!took && pl.mask) {
      // The magic wand: only its pixels, and only they are rubbed out (sent as runs, like a fill).
      const runs = toRuns(pl.mask);
      const m = patchFrom(runs, "#000000");
      g.globalCompositeOperation = "destination-in";
      g.drawImage(m, -sx, -sy);
      cut = { kind: "cut", who: "me", box: b, runs, mask: m };
    } else if (!took) cut = { kind: "cut", who: "me", box: b };
    return { ...pl, lifted: true, img: c, src: c.toDataURL(), took, cut, hint: undefined };
  };
  const removal = (pl: Placing): Action | null => {
    if (pl.kind !== "sel") return null;
    const took = pl.lifted
      ? pl.took
      : (pl.took ?? (pickMode === "mine" ? mineInside(boxOf(pl)) : undefined));
    if (took) {
      const items = took
        .map((op) => ({ op, i: ops.current.indexOf(op) }))
        .filter((x) => x.i >= 0)
        .sort((a, b) => a.i - b.i);
      return { t: "del", items };
    }
    if (pl.cut) return { t: "add", op: pl.cut };
    if (pl.mask) {
      const runs = toRuns(pl.mask);
      return {
        t: "add",
        op: { kind: "cut", who: "me", box: boxOf(pl), runs, mask: patchFrom(runs, "#000000") },
      };
    }
    return { t: "add", op: { kind: "cut", who: "me", box: boxOf(pl) } };
  };
  const commit = useCallback(() => {
    const p = placingRef.current;
    setPlacing(null);
    setTurnShown(false);
    if (!p || !p.lifted || !p.img) return;
    const op: PicOp = {
      kind: "pic",
      who: "me",
      img: p.img,
      x: p.x,
      y: p.y,
      w: p.w,
      h: p.h,
      rot: p.rot,
    };
    const rm = removal(p);
    act(rm ? { t: "multi", acts: [rm, { t: "add", op }] } : { t: "add", op });
  }, [pickMode]);
  const deleteSel = () => {
    const p = placingRef.current;
    if (p?.kind === "pic") return setPlacing(null);
    if (!p || p.kind !== "sel") return;
    const rm = removal(p);
    setPlacing(null);
    if (rm) act(rm);
  };
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith("image/"));
      if (!item) return;
      e.preventDefault();
      placeFile(item.getAsFile());
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [placeFile]);

  const setTool = (t: Tool) => {
    setToolState(t);
    // (A size pop-over belongs to its tool: switching closes it.)
    if (t !== tool) setPop((k) => (k === "brush" || k === "eraser" ? null : k));
    const p = placingRef.current;
    if (!p) return;
    // A selection's box stays for the bucket (to fill it); anything lifted is placed; an unmoved box goes.
    if (p.lifted) commit();
    else if (t !== "bucket" && t !== "select" && t !== "wand") setPlacing(null);
  };

  // --- Toasts, clear (both agree), save, paper ---
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = (text: string, theirs = false) => {
    setToast({ text, theirs });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3000);
  };
  const clearAll = () => {
    ops.current = [];
    done.current = [];
    undone.current = [];
    setPlacing(null);
    pt.current = { ...pt.current, mode: "still", t: 3000, live: null, i: script.current.length };
    setClearAsk(NOBODY);
    say("Cleared for both of you");
    bump();
  };
  const snapshot = useCallback(() => {
    const c = document.createElement("canvas");
    c.width = BASE_W;
    c.height = BASE_H;
    render(c, document.createElement("canvas"), ops.current, paper);
    return c;
  }, [paper]);
  const save = useCallback(() => {
    snapshot().toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `magnolia-doodle-${new Date().toISOString().slice(0, 10)}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }, "image/png");
    say(`Saved as a picture (${BASE_W}×${BASE_H})`);
  }, [snapshot]);

  const pickColour = (hex: string) => {
    setColour(hex);
    setHsv(hexToHsv(hex));
    if (tool === "eraser" || tool === "select") setTool("brush");
  };
  const pickHsv = (v: Hsv) => {
    setHsv(v);
    setColour(hsvToHex(v));
    if (tool === "eraser" || tool === "select") setTool("brush");
  };
  /** A new paper; the default ink flips so you can see it (White on Night, Ink on White). */
  const applyPaper = (k: Paper) => {
    setPaper(k);
    setColour((c) => {
      const next =
        k.tone === "night" && c === INK ? WHITE : k.tone === "white" && c === WHITE ? INK : c;
      setHsv(hexToHsv(next));
      return next;
    });
  };
  /** Picking a paper (the colour and the pattern together) asks for it: one request, it changes once your partner
   * agrees. A newer request replaces one that's waiting (yours or theirs). */
  const pickPaper = (k: Paper) => {
    setPop(null);
    setPaperChanged(false);
    if (samePaper(k, paper)) return setPaperAsk({ me: null, partner: null });
    setPaperAsk({ me: k, partner: null });
  };
  /** (The pretend partner asks; asking again while it's waiting changes their request, and it says so.) */
  const partnerAsksPaper = (k: Paper) =>
    setPaperAsk((a) => {
      setPaperChanged(!!a.partner && !samePaper(a.partner, k));
      return { me: null, partner: k };
    });
  const agreePaper = (k: Paper) => {
    applyPaper(k);
    setPaperChanged(false);
    setPaperAsk({ me: null, partner: null });
    say(`Changed the paper to ${paperName(k)} for both of you`);
  };
  useEffect(() => {
    const k = paperAsk.me;
    if (!k || frozen) return;
    const id = setTimeout(() => agreePaper(k), 2600);
    return () => clearTimeout(id);
  }, [paperAsk]);
  // The last look: Keep drawing and Lobby each need both (your partner picks yours a moment after you).
  useEffect(() => {
    const { me, partner } = doneAsk;
    if (me && me === partner) {
      const id = setTimeout(() => {
        setDoneAsk({ me: null, partner: null });
        setScreen("draw");
        if (me === "lobby") say("Back to the lobby (in the real one)");
      }, 400);
      return () => clearTimeout(id);
    }
    if (!me || frozen) return;
    const id = setTimeout(() => setDoneAsk((a) => ({ ...a, partner: me })), 2500);
    return () => clearTimeout(id);
  }, [doneAsk]);

  useEffect(() => {
    if (clearAsk.me && clearAsk.partner) return clearAll();
    if (!clearAsk.me || frozen) return;
    const id = setTimeout(() => setClearAsk((a) => ({ ...a, partner: true })), 2600);
    return () => clearTimeout(id);
  }, [clearAsk]);
  useEffect(() => {
    if (endAsk.me && endAsk.partner) {
      setLastLook(snapshot().toDataURL());
      setScreen("done");
      setEndAsk(NOBODY);
      return;
    }
    if (!endAsk.me || frozen) return;
    const id = setTimeout(() => setEndAsk((a) => ({ ...a, partner: true })), 3000);
    return () => clearTimeout(id);
  }, [endAsk]);
  // --- Zoom: your own view only; the page stays the same for your partner ---
  const clampView = useCallback(
    (v: View): View => {
      const s = Math.min(4, Math.max(1, v.s));
      return {
        s,
        tx: Math.min(0, Math.max(pw * (1 - s), v.tx)),
        ty: Math.min(0, Math.max(ph * (1 - s), v.ty)),
      };
    },
    [pw, ph],
  );
  const zoomAt = useCallback(
    (f: number, cx: number, cy: number) =>
      setView((v) => {
        const s = Math.min(4, Math.max(1, v.s * f));
        return clampView({ s, tx: cx - ((cx - v.tx) * s) / v.s, ty: cy - ((cy - v.ty) * s) / v.s });
      }),
    [clampView],
  );
  const fit = () => setView({ s: 1, tx: 0, ty: 0 });
  useEffect(() => {
    const el = pageBox.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const r = el.getBoundingClientRect();
      e.preventDefault();
      if (e.ctrlKey || e.metaKey)
        zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
      else setView((v) => clampView({ ...v, tx: v.tx - e.deltaX, ty: v.ty - e.deltaY }));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt, clampView, screen]);

  // --- Pop-overs close on a click outside them (the page itself keeps them open), or Esc ---
  useEffect(() => {
    if (!pop) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element;
      if (t.closest("[data-pop], [data-pop-toggle], [data-page-area]")) return;
      setPop(null);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [pop]);

  // --- A click outside what's being placed (the page's border too) places it; the toolbar and pop-overs don't ---
  const hasPlacing = !!placing;
  useEffect(() => {
    if (!hasPlacing) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element;
      if (
        t.closest(
          "[data-placed], [data-toolbar], [data-pop], [data-mockup-panel], canvas[data-page], [data-chip]",
        )
      )
        return;
      commit();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [hasPlacing, commit]);

  // --- The page's pointer: draw, rub out, fill, pick a colour, select, pinch or Space-drag to pan ---
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  type Gesture =
    | { kind: "pinch"; d0: number; m0: [number, number]; v0: View }
    | { kind: "pan"; x: number; y: number; v0: View }
    | { kind: "marquee"; box: Box }
    | null;
  const gesture = useRef<Gesture>(null);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const space = useRef(false);
  const at = (e: { clientX: number; clientY: number }): Pt => {
    const r = canvas.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  const boxPt = (x: number, y: number): [number, number] => {
    const r = pageBox.current!.getBoundingClientRect();
    return [x - r.left, y - r.top];
  };
  const startSelection = (b: Box) => {
    const n = normBox(b);
    if (pickMode === "mine" && !mineInside(n).length)
      say("None of your own lines are fully inside: only yours would move");
    setPlacing({
      kind: "sel",
      src: null,
      img: null,
      x: n.x0,
      y: n.y0,
      w: n.x1 - n.x0,
      h: n.y1 - n.y0,
      rot: 0,
      lifted: false,
    });
  };

  /** The magic wand: the connected area like the pixel you clicked (the bucket's flood fill, the same tolerance).
   * "Everything": exactly those pixels. "Only yours": your own lines and fills that the area touches. */
  const wandAt = (p: Pt): Placing | null => {
    if (pickMode === "mine") {
      const mineOps = ops.current.filter((o) => o.who === "me" && o.kind !== "cut");
      const { mask: area } = maskAt(mineOps, p);
      const ab = maskBox(area);
      const took = ab
        ? mineOps.filter((o) => {
            const ob = opBox(o, RATIO);
            if (ob.x1 < ab.x0 || ob.x0 > ab.x1 || ob.y1 < ab.y0 || ob.y0 > ab.y1) return false;
            const d = pixelsOf([o]);
            for (let i = 0; i < area.length; i++) if (area[i] && d[i * 4 + 3]! > 0) return true;
            return false;
          })
        : [];
      if (!took.length) {
        say("None of your own lines there");
        return null;
      }
      const b = took
        .map((o) => opBox(o, RATIO))
        .reduce((u, v) => ({
          x0: Math.min(u.x0, v.x0),
          y0: Math.min(u.y0, v.y0),
          x1: Math.max(u.x1, v.x1),
          y1: Math.max(u.y1, v.y1),
        }));
      const c = {
        x0: Math.max(0, b.x0),
        y0: Math.max(0, b.y0),
        x1: Math.min(1, b.x1),
        y1: Math.min(1, b.y1),
      };
      const sel: Placing = {
        kind: "sel",
        src: null,
        img: null,
        x: c.x0,
        y: c.y0,
        w: c.x1 - c.x0,
        h: c.y1 - c.y0,
        rot: 0,
        lifted: false,
        took,
      };
      setPlacing(sel);
      return sel;
    }
    const { mask } = maskAt(ops.current, p);
    const b = maskBox(mask);
    if (!b) {
      say("Nothing to select there");
      return null;
    }
    // A tinted picture of what it picked, cropped to its box.
    const tint = patchFrom(toRuns(mask), "#2f62d6");
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round((b.x1 - b.x0) * BASE_W));
    c.height = Math.max(1, Math.round((b.y1 - b.y0) * BASE_H));
    const g = c.getContext("2d")!;
    g.globalAlpha = 0.45;
    g.drawImage(tint, -Math.round(b.x0 * BASE_W), -Math.round(b.y0 * BASE_H));
    const sel: Placing = {
      kind: "sel",
      src: null,
      img: null,
      x: b.x0,
      y: b.y0,
      w: b.x1 - b.x0,
      h: b.y1 - b.y0,
      rot: 0,
      lifted: false,
      mask,
      hint: c.toDataURL(),
    };
    setPlacing(sel);
    return sel;
  };
  /** The colour picker: the colour you see there (the paper too), as your brush's colour. */
  const pickAt = (p: Pt) => {
    const d = canvas
      .current!.getContext("2d")!
      .getImageData(Math.floor(p[0] * BASE_W), Math.floor(p[1] * BASE_H), 1, 1).data;
    const hex = `#${[d[0]!, d[1]!, d[2]!].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    setColour(hex);
    setHsv(hexToHsv(hex));
    setRecent((r) => [hex, ...r.filter((x) => x !== hex)].slice(0, RECENT_MAX));
    setToolState("brush");
    say(`Picked ${hex.toUpperCase()}`);
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = at(e);
    const pl = placingRef.current;
    if (pl) {
      // The bucket inside a selection's box fills the selection (up to the lines in it); a click anywhere else
      // places what's being placed.
      if (tool === "bucket" && pl.kind === "sel" && !pl.lifted && inside(p, boxOf(pl)))
        return fillAt(p, boxOf(pl), pl.mask);
      commit();
      if (tool !== "bucket" && tool !== "wand" && tool !== "picker") return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      mine.current = null;
      const [a, b] = [...pointers.current.values()] as [
        { x: number; y: number },
        { x: number; y: number },
      ];
      gesture.current = {
        kind: "pinch",
        d0: Math.hypot(a.x - b.x, a.y - b.y),
        m0: boxPt((a.x + b.x) / 2, (a.y + b.y) / 2),
        v0: view,
      };
      return;
    }
    if (space.current || e.button === 1) {
      gesture.current = { kind: "pan", x: e.clientX, y: e.clientY, v0: view };
      return;
    }
    if (tool === "bucket") return fillAt(p);
    if (tool === "picker") return pickAt(p);
    if (tool === "wand") return wandAt(p);
    if (tool === "select") {
      const box = { x0: p[0], y0: p[1], x1: p[0], y1: p[1] };
      gesture.current = { kind: "marquee", box };
      setMarquee(box);
      return;
    }
    mine.current = { kind: "stroke", who: "me", tool, colour, size, pts: [p] };
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointers.current.has(e.pointerId))
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (g?.kind === "pinch" && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()] as [
        { x: number; y: number },
        { x: number; y: number },
      ];
      const s = Math.min(4, Math.max(1, (g.v0.s * Math.hypot(a.x - b.x, a.y - b.y)) / g.d0));
      const m = boxPt((a.x + b.x) / 2, (a.y + b.y) / 2);
      const c = [(g.m0[0] - g.v0.tx) / g.v0.s, (g.m0[1] - g.v0.ty) / g.v0.s];
      setView(clampView({ s, tx: m[0] - c[0]! * s, ty: m[1] - c[1]! * s }));
      return;
    }
    if (g?.kind === "pan") {
      setView(clampView({ ...g.v0, tx: g.v0.tx + e.clientX - g.x, ty: g.v0.ty + e.clientY - g.y }));
      return;
    }
    const p = at(e);
    if (g?.kind === "marquee") {
      g.box = { ...g.box, x1: p[0], y1: p[1] };
      setMarquee(g.box);
      return;
    }
    const s = mine.current;
    if (!s) return;
    const q = s.pts[s.pts.length - 1]!;
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.0012 / view.s) s.pts.push(p);
  };
  const onUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (g?.kind === "pinch") {
      if (pointers.current.size === 0) gesture.current = null;
      return;
    }
    gesture.current = null;
    if (g?.kind === "marquee") {
      setMarquee(null);
      const n = normBox(g.box);
      if (n.x1 - n.x0 > 0.01 && n.y1 - n.y0 > 0.01) startSelection(n);
      return;
    }
    if (g) return;
    if (mine.current) {
      if (mine.current.tool === "brush") remember(mine.current.colour);
      act({ t: "add", op: mine.current });
    }
    mine.current = null;
  };

  // --- The moments the panel jumps to ---
  const runPartnerTo = (until: (i: number) => boolean) => {
    pt.current = { ...pt.current, i: 0, t: 0, mode: "travel", live: null, from: [1.04, 0.4] };
    ops.current = ops.current.filter((o) => !("scripted" in o && o.scripted));
    let guard = 0;
    while (!until(pt.current.i) && guard++ < 100000) step(16);
  };
  const jumpTo = useCallback(
    (m: Moment) => {
      setPop(null);
      setPlacing(null);
      setTurnShown(false);
      setDragOver(false);
      setClearAsk(NOBODY);
      setEndAsk(NOBODY);
      setPaperAsk({ me: null, partner: null });
      setPaperChanged(false);
      setDoneAsk({ me: null, partner: null });
      setToast(null);
      setView({ s: 1, tx: 0, ty: 0 });
      setScreen("draw");
      if (m === "start") {
        // Both just came in: a blank White page; your partner starts drawing.
        applyPaper(WHITE_PAPER);
        ops.current = [];
        done.current = [];
        undone.current = [];
        pt.current = { ...pt.current, i: 0, t: 0, mode: "travel", live: null, from: [1.04, 0.4] };
        bump();
      } else if (m === "pen-still") {
        pt.current = {
          ...pt.current,
          mode: "still",
          t: 3200,
          live: null,
          pos: [0.64, 0.3],
          i: script.current.length,
        };
      } else if (m === "brush") {
        setToolState("brush");
        setRecent(recentMode === "slots4" ? SAMPLE_RECENT : recentMode === "slots" ? [] : ["#a78bfa", "#7cc4f5"]);
        setPop("brush");
      } else if (m === "eraser") {
        setToolState("eraser");
        setPop("eraser");
      } else if (m === "picker") {
        setToolState("picker");
        say("Click the page to take a colour");
      } else if (m === "wand" || m === "wand-turn") {
        setToolState("wand");
        const sel = wandAt([0.172, 0.65]);
        if (m === "wand-turn" && sel) {
          const l = lift(sel);
          setPlacing(l && { ...l, x: l.x + 0.1, y: l.y - 0.04, rot: (24 * Math.PI) / 180 });
          setTurnShown(true);
        }
      } else if (m === "paper") setPop("paper");
      else if (m === "paper-ask")
        setPaperAsk({ me: { tone: "night", pattern: "grid" }, partner: null });
      else if (m === "paper-partner")
        // One request for both the colour and the pattern (White, blank → Night, grid): one Agree.
        setPaperAsk({ me: null, partner: { tone: "night", pattern: "grid" } });
      else if (m === "paper-changed") {
        // They asked for Night, then changed it to Night, grid before you answered: the newer one replaces it.
        setPaperAsk({ me: null, partner: { tone: "night", pattern: "blank" } });
        setTimeout(() => partnerAsksPaper({ tone: "night", pattern: "grid" }), 50);
      } else if (m === "zoom") {
        setView({ s: 2, tx: -pw * 0.2, ty: -ph * 0.55 });
        setPop("zoom");
      } else if (m === "bucket") {
        setToolState("bucket");
        pickColour("#ffe08a");
        setTimeout(() => {
          const { runs, under } = computeFill(ops.current, [0.3, 0.6]);
          fillStats("You", runs, 0);
          act({
            t: "add",
            op: receiveFill({ who: "me", colour: "#ffe08a", at: [0.3, 0.6], runs, under }),
          });
          say(`Filled the house: sent to ${whoIn} as the filled pixels`);
        });
      } else if (m === "bucket-partner") {
        runPartnerTo((i) => !!script.current[i - 1]?.bucket);
        pt.current.t = 0;
      } else if (m === "picture" || m === "picture-turn") {
        const c = samplePhoto();
        placeImage(c.toDataURL(), c, c.width, c.height);
        if (m === "picture-turn") {
          setPlacing((p) => (p ? { ...p, rot: (47 * Math.PI) / 180 } : p));
          setTurnShown(true);
        }
      } else if (m === "drop") setDragOver(true);
      else if (m === "select" || m === "select-turn") {
        setToolState("select");
        const b = { x0: 0.12, y0: 0.28, x1: 0.38, y1: 0.86 };
        const pl: Placing = {
          kind: "sel",
          src: null,
          img: null,
          x: b.x0,
          y: b.y0,
          w: b.x1 - b.x0,
          h: b.y1 - b.y0,
          rot: 0,
          lifted: false,
        };
        if (m === "select") setPlacing(pl);
        else {
          const l = lift(pl);
          setPlacing(l && { ...l, x: l.x + 0.08, y: l.y - 0.05, rot: (20 * Math.PI) / 180 });
          setTurnShown(true);
        }
      } else if (m === "select-partner") {
        setToolState("select");
        runPartnerTo((i) => i >= 10);
        startSelection({ x0: 0.66, y0: 0.0, x1: 1, y1: 0.42 });
      } else if (m === "clear") setClearAsk({ me: true, partner: false });
      else if (m === "clear-partner") setClearAsk({ me: false, partner: true });
      else if (m === "finish") setEndAsk({ me: true, partner: false });
      else if (m === "finish-partner") setEndAsk({ me: false, partner: true });
      else if (m === "done" || m === "done-keep" || m === "done-partner") {
        setLastLook(snapshot().toDataURL());
        setScreen("done");
        if (m === "done-keep") setDoneAsk({ me: "keep", partner: null });
        if (m === "done-partner") setDoneAsk({ me: null, partner: "lobby" });
      }
    },
    [placeImage, snapshot, pw, ph, pickMode, kind],
  );
  const pwKnown = pw > 0;
  useEffect(() => {
    if (!pwKnown) return;
    jumpTo(firstMoment());
    const on = (e: Event) => jumpTo((e as CustomEvent<Moment>).detail);
    window.addEventListener(JUMP_EVENT, on);
    return () => window.removeEventListener(JUMP_EVENT, on);
  }, [pwKnown]);

  // --- Keys ---
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && pop) {
        e.preventDefault();
        return setPop(null);
      }
      if ((e.target as HTMLElement).closest("input, select, textarea")) return;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && ((k === "z" && e.shiftKey) || k === "y")) {
        e.preventDefault();
        return redo();
      }
      if (mod && k === "z") {
        e.preventDefault();
        return undo();
      }
      if (mod && (k === "=" || k === "+" || k === "-" || k === "0")) {
        e.preventDefault();
        if (k === "0") return fit();
        return zoomAt(k === "-" ? 0.8 : 1.25, pw / 2, ph / 2);
      }
      if (mod || e.altKey) return;
      if (e.key === " ") {
        space.current = true;
        e.preventDefault();
      } else if (k === "b") setTool("brush");
      else if (k === "e") setTool("eraser");
      else if (k === "g") setTool("bucket");
      else if (k === "s") setTool("select");
      else if (k === "i") setTool("picker");
      else if (k === "w") setTool("wand");
      else if (e.key === "Enter" && placing) commit();
      else if (e.key === "Escape") {
        setPlacing(null);
        setTurnShown(false);
      } else if ((e.key === "Delete" || e.key === "Backspace") && placing) deleteSel();
      else if (e.key === "[" || e.key === "]") {
        const i = SIZES.findIndex(([s]) => s >= size);
        const next = SIZES[Math.max(0, Math.min(2, (i < 0 ? 2 : i) + (e.key === "]" ? 1 : -1)))]!;
        setSize(next[0]);
      }
    };
    const onUpKey = (e: KeyboardEvent) => {
      if (e.key === " ") space.current = false;
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onUpKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onUpKey);
    };
  }, [undo, redo, commit, placing, size, pop, pw, ph, tool]);

  // --- What's on the page, above the drawing ---
  const small = `${button.secondary} h-8 px-3 py-0`;
  // The agree pattern: you ask ("Waiting for Sam to agree to …", Cancel); your partner's ask reads "Sam wants to …"
  // (or "Your partner wants to …" without a name) with Not now and Agree, Agree on the right.
  const waiting = (key: string, what: string, cancel: () => void) => (
    <Chip key={key}>
      Waiting for {whoIn} to agree to {what}
      <button type="button" className="text-ink-soft underline" onClick={cancel}>
        Cancel
      </button>
    </Chip>
  );
  // Round 8 (final): a newer request just replaces the old one (the pop-up comes again with the new words, no note);
  // two lines, the words and then [Not now] [Agree], tinted in the asker's colour.
  const asked = (key: string, what: string, agree: () => void, notNow: () => void) => (
    <Chip key={`${key}:${what}`} ask={THEM}>
      <span data-ask-text>
        {Who} wants to {what}
      </span>
      {/* (The two buttons stay together, Agree on the right, when a narrow screen wraps the line.) */}
      <span className="flex shrink-0 gap-2">
        <button type="button" className={small} onClick={notNow}>
          Not now
        </button>
        <button type="button" className={`${button.primary} h-8 px-3 py-0 text-sm`} onClick={agree}>
          Agree
        </button>
      </span>
    </Chip>
  );
  const notices = [
    clearAsk.me
      ? waiting("clear", "clear the page", () => setClearAsk(NOBODY))
      : clearAsk.partner
        ? asked(
            "clear",
            "clear the page",
            () => setClearAsk((a) => ({ ...a, me: true })),
            () => setClearAsk(NOBODY),
          )
        : null,
    paperAsk.me
      ? waiting("paper", `change the paper to ${paperName(paperAsk.me)}`, () =>
          setPaperAsk({ me: null, partner: null }),
        )
      : paperAsk.partner
        ? asked(
            "paper",
            `change the paper to ${paperName(paperAsk.partner)}`,
            () => agreePaper(paperAsk.partner!),
            () => {
              setPaperChanged(false);
              setPaperAsk({ me: null, partner: null });
            },
          )
        : null,
    endAsk.me
      ? waiting("end", "finish", () => setEndAsk(NOBODY))
      : endAsk.partner
        ? asked(
            "end",
            "finish",
            () => setEndAsk((a) => ({ ...a, me: true })),
            () => setEndAsk(NOBODY),
          )
        : null,
  ].filter(Boolean);
  const notice = notices.length ? (
    <div className="flex flex-col items-center gap-1.5">{notices}</div>
  ) : null;

  const d = Math.max(4, Math.min(160, (size * pw * view.s) / BASE_W));
  const ring = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(d) + 4}" height="${Math.ceil(d) + 4}"><circle cx="${(d + 4) / 2}" cy="${(d + 4) / 2}" r="${d / 2}" fill="${tool === "eraser" ? "none" : colour}" fill-opacity="0.35" stroke="#2a2340" stroke-width="1.5"/><circle cx="${(d + 4) / 2}" cy="${(d + 4) / 2}" r="${d / 2 + 1.2}" fill="none" stroke="#fff" stroke-width="1"/></svg>`,
  );
  const bucketCursor = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 26 26"><path d="M4 4l2 0M3 3l4 4" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M3 3l4 4" stroke="#2a2340" stroke-width="2" stroke-linecap="round"/><path d="M9 9l8-3 6 6-3 8-9-1z" fill="${colour}" stroke="#fff" stroke-width="3" stroke-linejoin="round"/><path d="M9 9l8-3 6 6-3 8-9-1z" fill="${colour}" stroke="#2a2340" stroke-width="1.5" stroke-linejoin="round"/></svg>`,
  );
  const half = Math.round((d + 4) / 2);
  const pageCursor =
    tool === "select" || tool === "wand" || tool === "picker"
      ? "crosshair"
      : tool === "bucket"
        ? `url("data:image/svg+xml,${bucketCursor}") 3 3, cell`
        : `url("data:image/svg+xml,${ring}") ${half} ${half}, crosshair`;

  const onStart = () => {
    // A selection's first drag lifts what's inside.
    const p = placingRef.current;
    if (!p || p.lifted) return;
    const l = lift(p);
    placingRef.current = l;
    setPlacing(l);
  };
  const page = (
    <div
      ref={pageBox}
      className="relative shrink-0 overflow-hidden rounded-[18px] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]"
      style={{ width: pw, height: ph }}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        placeFile(e.dataTransfer.files[0]);
      }}
    >
      <div
        data-page-area
        className="absolute inset-0 origin-top-left"
        style={
          {
            transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.s})`,
            "--inv": 1 / view.s,
          } as CSSProperties
        }
      >
        <canvas
          ref={canvas}
          width={BASE_W}
          height={BASE_H}
          data-page
          aria-label="The page you both draw on"
          className="absolute inset-0 size-full touch-none"
          style={{ cursor: pageCursor }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={(e) => {
            pointers.current.delete(e.pointerId);
            gesture.current = null;
            mine.current = null;
          }}
        />
        {placing && (
          <Placed
            p={placing}
            passThrough={tool === "bucket" && placing.kind === "sel" && !placing.lifted}
            hint={placing.hint}
            onStart={onStart}
            onChange={(g) => setPlacing((cur) => (cur ? { ...cur, ...g } : cur))}
            angle={turnShown}
            onTurning={setTurnShown}
            rect={() => canvas.current!.getBoundingClientRect()}
          />
        )}
        {marquee && (
          <div
            className="pointer-events-none absolute border-2 border-dashed"
            style={{
              ...boxStyle(normBox(marquee)),
              borderColor: ME.colour,
              background: "rgb(47 98 214 / 0.06)",
            }}
          />
        )}
        {partnerOn && <PartnerPen el={cursor} name={tag} />}
      </div>
      {/* On a computer there's no bar: Enter places, Delete deletes, Esc cancels, a click outside places. On a
          touch screen (likely no keyboard), a small one: icons only. */}
      {placing && touch && (
        <div
          data-placed
          className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-3 [&>*]:pointer-events-auto"
        >
          <span className="dd-pop inline-flex items-center gap-1.5 rounded-full bg-card p-1 shadow-[0_0_0_2px_var(--border),0_3px_0_var(--edge)]">
            <button
              type="button"
              aria-label="Place it"
              onClick={commit}
              className="press press-primary grid size-9 place-items-center rounded-full bg-primary text-primary-foreground"
            >
              <Check aria-hidden className="size-4" />
            </button>
            <button
              type="button"
              aria-label={
                placing.kind === "sel" ? "Delete what's selected" : "Take the picture away"
              }
              onClick={deleteSel}
              className="grid size-9 place-items-center rounded-full bg-secondary"
            >
              <Trash2 aria-hidden className="size-4" />
            </button>
            {placing.kind === "sel" && (
              <button
                type="button"
                aria-label="Leave it where it was"
                onClick={() => setPlacing(null)}
                className="grid size-9 place-items-center rounded-full bg-secondary"
              >
                <X aria-hidden className="size-4" />
              </button>
            )}
          </span>
        </div>
      )}
      {view.s > 1 && (
        <div className="absolute top-3 left-3">
          <Chip>
            {Math.round(view.s * 100)}%, on your screen only
            <button type="button" className="underline" onClick={fit}>
              Fit
            </button>
          </Chip>
        </div>
      )}
      {dragOver && (
        <div className="pointer-events-none absolute inset-2 grid place-items-center rounded-[14px] border-[3px] border-dashed border-[var(--ring)] bg-[color-mix(in_oklch,var(--ring)_12%,transparent)]">
          <span className="inline-flex items-center gap-2 rounded-full bg-card px-4 py-2 text-sm font-bold shadow-[0_0_0_2px_var(--border),0_3px_0_var(--edge)]">
            <ImagePlus aria-hidden className="size-4" /> Drop to add the picture
          </span>
        </div>
      )}
      {notice && (
        <div
          data-chip
          className="pointer-events-none absolute inset-x-0 top-3 flex justify-center px-3 [&_button]:pointer-events-auto"
        >
          {notice}
        </div>
      )}
      {toast && !(placing && touch) && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-3">
          <Chip pal={toast.theirs ? THEM : undefined}>{toast.text}</Chip>
        </div>
      )}
    </div>
  );

  const drawing = screen === "draw";
  const barEl = (
    <Toolbar
      kind={kind}
      notYet={notYet}
      width={kind === "stack" ? geo.col : undefined}
      barRef={barRef}
      hidden={!drawing}
      tool={tool}
      setTool={setTool}
      colour={colour}
      pickColour={pickColour}
      hsv={hsv}
      pickHsv={pickHsv}
      recent={recent}
      recentSlots={recentMode === "today" ? 0 : 9}
      size={size}
      setSize={setSize}
      eraserSize={eraserSize}
      eraserBadge={eraserBadge}
      brushSize={brushSize}
      pop={pop}
      setPop={setPop}
      paper={paper}
      pickPaper={pickPaper}
      paperAsked={paperAsk.me}
      canUndo={done.current.length > 0}
      canRedo={undone.current.length > 0}
      undo={undo}
      redo={redo}
      onClear={() => setClearAsk((a) => ({ ...a, me: !a.me }))}
      clearPressed={clearAsk.me}
      onPicture={() => fileInput.current?.click()}
      save={save}
      finishPressed={endAsk.me}
      onFinish={() => setEndAsk((a) => ({ ...a, me: !a.me }))}
      zoom={view.s}
      zoomBy={(f) => zoomAt(f, pw / 2, ph / 2)}
      fit={fit}
    />
  );
  const card =
    screen === "done" ? (
      <LastLook
        src={lastLook}
        phone={kind === "phone"}
        w={kind === "phone" ? main.w : geo.centre}
        h={kind === "phone" ? main.h - geo.camH - 12 : main.h}
        onSave={save}
        ask={doneAsk}
        onChoose={(c) => setDoneAsk((a) => ({ ...a, me: a.me === c ? null : c }))}
        notYet={notYet}
        partner={partnerName}
        onNotNow={() => setDoneAsk((a) => ({ ...a, partner: null }))}
      />
    ) : null;
  // Where the last look goes: the space the page takes while drawing (on a phone, the toolbar's too), from its top.
  const stage = (w: number, h: number) => (
    <div className="flex shrink-0 items-start" style={{ width: w, height: h }}>
      {card}
    </div>
  );

  const you = <Tile who="You" pal={ME} w={geo.camW} h={geo.camH} small={geo.camW < 200} />;
  const them = <Tile who={tag} pal={THEM} w={geo.camW} h={geo.camH} small={geo.camW < 200} />;
  const body =
    kind === "phone" ? (
      <>
        <div className="flex justify-center gap-3">
          {you}
          {them}
        </div>
        {barEl}
        {drawing ? (
          <div className="flex justify-center">{page}</div>
        ) : (
          stage(main.w, main.h - geo.camH - 12)
        )}
      </>
    ) : (
      <>
        <div className="flex shrink-0 flex-col items-center gap-4" style={{ width: geo.col }}>
          {you}
          {them}
          {barEl}
        </div>
        <div className="flex min-w-0 flex-1 items-start justify-center">
          {drawing ? page : stage(geo.centre, main.h)}
        </div>
      </>
    );

  return (
    <div className="relative mx-auto flex h-dvh max-w-[90rem] flex-col overflow-hidden px-4 pt-3 pb-5 sm:px-8">
      <header className="glass-bar z-40 -mx-2 flex flex-wrap items-center justify-between gap-2 rounded-[28px] px-3 py-3 sm:-mx-5 sm:px-6 sm:py-3.5 lg:grid lg:grid-cols-[auto_1fr_auto]">
        <span className="pt-0.5 pb-1 font-hand text-[28px] leading-none font-bold sm:text-[34px]">
          Magnolia
        </span>
        <div className="order-last hidden w-full justify-center lg:order-none lg:flex lg:w-auto">
          <span className="rounded-full bg-foreground px-3 py-1 text-sm font-extrabold text-background">
            Doodle
          </span>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2.5 lg:justify-self-end">
          <span className="inline-flex h-10 items-center gap-1.5 px-2 text-sm font-bold text-muted-foreground">
            <LogOut aria-hidden className="size-4" />{" "}
            <span className="sr-only sm:not-sr-only">Leave</span>
          </span>
          <RoomChip code="MAG-NOLI" link="http://127.0.0.1:3001/room/MAGNOLI" />
          <ThemeToggle />
        </div>
      </header>
      <h1 className="sr-only">Doodle</h1>
      <main
        ref={mainRef}
        className={`relative flex min-h-0 flex-1 ${kind === "phone" ? "mt-4 flex-col gap-3" : "mt-6 items-start justify-center gap-4"}`}
      >
        {main.w > 0 && body}
      </main>
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          placeFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}

const boxStyle = (b: Box): CSSProperties => ({
  left: `${b.x0 * 100}%`,
  top: `${b.y0 * 100}%`,
  width: `${(b.x1 - b.x0) * 100}%`,
  height: `${(b.y1 - b.y0) * 100}%`,
});

/** Your partner's pen: a dot in their brush's colour, ringed in their own colour, their name beside it. It shows
 * while their pointer is over the page, dims after 3 s still, and stays the same size when you zoom. */
function PartnerPen({ el, name }: { el: React.RefObject<HTMLDivElement | null>; name: string }) {
  const { THEM } = usePeople();
  return (
    <div
      ref={el}
      aria-hidden
      className="doodle-pen pointer-events-none absolute z-20"
      data-state="hidden"
    >
      <div className="origin-top-left" style={{ transform: "scale(var(--inv))" }}>
        <span
          className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white"
          style={{
            background: "var(--pen)",
            boxShadow: `0 0 0 2px ${THEM.colour}, 0 2px 6px rgb(0 0 0 / 0.3)`,
          }}
        />
        <span
          className="doodle-tag absolute top-2 left-2.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-extrabold whitespace-nowrap text-white shadow-[0_2px_6px_rgb(0_0_0/0.25)]"
          style={{ background: THEM.ink }}
        >
          <Brush aria-hidden className="size-3" />
          {name}
        </span>
      </div>
    </div>
  );
}

/** A picture (or a selection) being placed: drag it to move, a corner to resize (round its middle, its shape kept),
 * the round handle to turn it, with the angle showing while you turn (it clicks to square near 0°, 90°, 180° and
 * 270°); click away or Place it. */
function Placed({
  p,
  passThrough,
  hint,
  onStart,
  onChange,
  angle,
  onTurning,
  rect,
}: {
  p: Placing;
  /** (The bucket over a selection's box: clicks go through to the page, to fill it.) */
  passThrough: boolean;
  /** (A magic-wand selection: a tinted picture of the pixels it picked.) */
  hint?: string;
  onStart: () => void;
  onChange: (g: Partial<Geom>) => void;
  angle: boolean;
  onTurning: (on: boolean) => void;
  rect: () => DOMRect;
}) {
  const { ME } = usePeople();
  const drag = useRef<{ kind: "move" | "size" | "turn"; x: number; y: number; g: Geom } | null>(
    null,
  );
  const start = (kind: "move" | "size" | "turn") => (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    onStart();
    drag.current = {
      kind,
      x: e.clientX,
      y: e.clientY,
      g: { x: p.x, y: p.y, w: p.w, h: p.h, rot: p.rot },
    };
    if (kind === "turn") onTurning(true);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const r = rect();
    const q = d.g;
    const cx = r.left + (q.x + q.w / 2) * r.width;
    const cy = r.top + (q.y + q.h / 2) * r.height;
    if (d.kind === "move")
      return onChange({
        x: q.x + (e.clientX - d.x) / r.width,
        y: q.y + (e.clientY - d.y) / r.height,
      });
    if (d.kind === "size") {
      const f =
        Math.hypot(e.clientX - cx, e.clientY - cy) / Math.max(1, Math.hypot(d.x - cx, d.y - cy));
      const w = Math.max(0.03, q.w * f);
      const h = (q.h * w) / q.w;
      return onChange({ w, h, x: q.x + q.w / 2 - w / 2, y: q.y + q.h / 2 - h / 2 });
    }
    let a = Math.atan2(e.clientY - cy, e.clientX - cx) + Math.PI / 2;
    const square = Math.round(a / (Math.PI / 2)) * (Math.PI / 2);
    if (Math.abs(a - square) < 0.07) a = square;
    onChange({ rot: a });
  };
  const end = () => {
    if (drag.current?.kind === "turn") onTurning(false);
    drag.current = null;
  };
  const on = { onPointerMove: move, onPointerUp: end, onPointerCancel: end };
  const corner = (cls: string, cur: string) => (
    <span
      onPointerDown={start("size")}
      {...on}
      className={`pointer-events-auto absolute size-4 rounded-[5px] border-2 bg-white ${cls}`}
      style={{ borderColor: ME.colour, cursor: cur, transform: "scale(var(--inv))" }}
    />
  );
  const sel = p.kind === "sel";
  return (
    <>
      <div
        data-placed
        className={`absolute z-10 touch-none ${passThrough ? "pointer-events-none" : ""}`}
        style={{
          left: `${p.x * 100}%`,
          top: `${p.y * 100}%`,
          width: `${p.w * 100}%`,
          height: `${p.h * 100}%`,
          transform: `rotate(${p.rot}rad)`,
        }}
      >
        {p.src ? (
          <img
            src={p.src}
            alt={sel ? "What you selected" : "The picture you're adding"}
            draggable={false}
            onPointerDown={start("move")}
            {...on}
            className="size-full cursor-move select-none"
            style={{ outline: sel ? `2px dashed ${ME.colour}` : `2.5px solid ${ME.colour}` }}
          />
        ) : (
          <div
            onPointerDown={start("move")}
            {...on}
            className={`size-full border-2 border-dashed ${passThrough ? "" : "cursor-move"}`}
            style={{
              borderColor: ME.colour,
              background: hint ? `url(${hint}) 0 0 / 100% 100%` : "rgb(47 98 214 / 0.05)",
            }}
          />
        )}
        {!passThrough && (
          <>
            {corner("-top-2 -left-2", "nwse-resize")}
            {corner("-top-2 -right-2", "nesw-resize")}
            {corner("-bottom-2 -left-2", "nesw-resize")}
            {corner("-right-2 -bottom-2", "nwse-resize")}
            <span
              aria-hidden
              className="absolute -top-6 left-1/2 h-6 w-0.5 -translate-x-1/2"
              style={{ background: ME.colour }}
            />
            <span
              role="button"
              aria-label={sel ? "Turn the selection" : "Turn the picture"}
              onPointerDown={start("turn")}
              {...on}
              className="absolute -top-11 left-1/2 grid size-7 -translate-x-1/2 cursor-grab place-items-center rounded-full border-2 bg-white text-[#2a2340]"
              style={{ borderColor: ME.colour }}
            >
              <RotateCw aria-hidden className="size-4" />
            </span>
          </>
        )}
      </div>
      {angle && (
        <span
          data-angle
          className="pointer-events-none absolute z-20 rounded-full bg-foreground px-2.5 py-1 text-sm font-extrabold text-background tabular-nums shadow-[0_2px_8px_rgb(0_0_0/0.3)]"
          style={{
            left: `${(p.x + p.w / 2) * 100}%`,
            top: `${(p.y + p.h / 2) * 100}%`,
            transform: "translate(-50%, -50%) scale(var(--inv))",
          }}
        >
          {deg(p.rot)}°
        </span>
      )}
    </>
  );
}
