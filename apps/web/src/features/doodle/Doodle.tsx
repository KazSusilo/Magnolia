"use client";

// #80 part 1: Doodle's screen, carried over from the mockup's Doodle.tsx (exp/doodle-mockups 38525f7): the room's
// main area under the glass bar; both cameras stacked in the left column with the toolbar under them, and one shared
// 4:3 page on the right (its own pixels 1,600 × 1,200, shown scaled to fit; the saved picture is always
// 1,600 × 1,200). On a phone the cameras sit side by side, then the toolbar, then the page.
//
// What's on the page comes from the sync (slice c: the numbered list, the live strokes, your partner's pointer) and
// is drawn by the page engine (slice b); this screen only shows it and takes your input. Left behind from the mockup:
// the pretend partner, its panel, Jump to and the "only yours" select. Parts 2 and 3 switch on the rest of the tools
// (the pixel tools and pictures; Paper, Clear and Finish).
//
// #82 part 2: the paint bucket, the colour picker, the magic wand, select (with its handles) and pictures in (Add
// picture, paste, drop), carried over from the mockup (exp/doodle-mockups 0beead6). What they make is worked out here,
// from the page as you see it, and goes to the sync as pixel actions (`sync.pixels`): the same pixels on both screens.
import {
  areaBox,
  BRUSH_PRESETS,
  BRUSH_SIZES,
  DOODLE_H,
  DOODLE_W,
  INK,
  LIMITS,
  paperName,
  WHITE,
  POINT_SCALE,
  ROT_MAX,
  ROT_SCALE,
  type HeavyAction,
  type Paper,
  type PixelBox,
  type Pt,
} from "@magnolia/shared";
import { Check, ImagePlus, Trash2, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from "react";
import { button } from "@/components/ui/styles";
import type { Palette } from "@/features/call/CallTiles";
import { saveFileInBrowser } from "@/features/photobooth/cardImage";
import { track } from "@/lib/analytics";
import { geometry, type Kind } from "./geometry";
import { Pen } from "./Pen";
import { e2eSignals } from "./e2e";
import { LastLook, type EndChoice } from "./LastLook";
import { AskedLine, Chip, hexToHsv, hsvToHex, WaitingLine, type Hsv } from "./parts";
// MOCKUP ONLY (exp/room-time-warning-mockups): option A, in Doodle's own notice line.
import { NoticeA, useRoomTimeMock } from "@/features/mockup-room-time/RoomTime";
import { CANT_ADD, preparePicture } from "./picture";
import { encodeArea, fillChanges, floodArea } from "./pixels";
import { MIN_BOX, Placed, type Geom } from "./Placed";
import { PART3_OFF, Toolbar, type Popover, type Tool } from "./Toolbar";

/** #83: with the room, every tool is on (Finish is the room's). */
const NOTHING_OFF: readonly never[] = [];
import { stepSize } from "./stepSize";
import type {
  DoodleSyncLike,
  DoodleView,
  Ink,
  PixelSelection,
  PageEngineLike,
  StrokeClip,
} from "./types";

/** Toasts show this long (the mockup's 3 s). */
export const TOAST_MS = 3000;
/** A new stroke point only after it moves this far (page units), ÷ the zoom (the mockup's). */
export const POINT_STEP = 0.0012;
/** Zoom: 100 % to 400 %; the keys and buttons step ×1.25 and ×0.8 (P9). */
export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;
const ZOOM_IN = 1.25;
const ZOOM_OUT = 0.8;
/** Ctrl/Cmd+wheel: e^(−deltaY × this) (the mockup's). */
const WHEEL_ZOOM = 0.01;
/** Recent: 9 slots, the last 9 colours that aren't presets (P4; 6, hidden until used, before the owner tried part 1). */
const RECENT = 9;
/** The brush starts Medium (18 page px); the eraser too, on its own size (P5). */
const START_SIZE = 18;
const ERASER_START = BRUSH_SIZES[1][0];

/** The page's shape (width ÷ height): a picture's height in page units is its width × this ÷ its own shape. */
const RATIO = DOODLE_W / DOODLE_H;
/** A new picture lands this wide (of the page), at most this tall (P19, the mockup's). */
const PICTURE_W = 0.44;
const PICTURE_MAX_H = 0.66;
/** At most this many pages wide or tall, placed (the wire's limit). */
const PLACE_MAX = 4;
/**
 * The wand's selection shows tinted, until it's lifted, at the mockup's 45 % (in your room colour, as the box and its
 * handles: the mockup's were all its one blue).
 */
const WAND_ALPHA = 0.45;
/** The toasts the mockup didn't need (D11) and the part-2 tools' own (P15–P18). */
export const BUSY = "One moment, your last pictures are still on their way";
const NOTHING_TO_FILL = "Nothing to fill there";
const NOTHING_TO_SELECT = "Nothing to select there";

type View = { s: number; tx: number; ty: number };
type Box = { x0: number; y0: number; x1: number; y1: number };
type Gesture =
  | { kind: "pinch"; d0: number; m0: [number, number]; v0: View }
  | { kind: "pan"; x: number; y: number; v0: View }
  | { kind: "marquee"; box: Box }
  | null;

/**
 * A picture or a selection being placed (in page units). A selection starts as just its box (`lifted` false: nothing
 * has moved yet); its first drag (body, corner or turn handle) lifts what's inside into a picture (`png`), and its
 * place shows empty on your screen until it's placed.
 */
type Placing = Geom & {
  kind: "pic" | "sel";
  lifted: boolean;
  /** What it shows: the picture, or the lifted pixels (an object URL; null until lifted). */
  src: string | null;
  /** The picture's bytes (a picture's re-saved ones; a lifted selection's PNG). */
  png?: Promise<Uint8Array>;
  /** A selection's box, whole page px (a wand's: its area's box). */
  box?: PixelBox;
  /** A magic-wand selection: its pixels, and them as they travel. */
  mask?: Uint8Array;
  area?: Promise<Uint8Array | null>;
  hint?: string;
  /** Lifted: the selection as it was before the drag (Undo puts it back; Esc puts the pixels back and clears it). */
  before?: Placing;
  /** Placed by a move: the selection before it, and that move's id (Undo of exactly that move puts it back). */
  undoTo?: Placing;
  madeBy?: number;
};

/** A wand selection's area as it travels, once it's ready (a clipped stroke carries it: the owner, after part 2). */
const areaBytes = new WeakMap<Uint8Array, Uint8Array | null>();
function selectionArea(mask: Uint8Array): Promise<Uint8Array | null> {
  const a = encodeArea(mask);
  void a.then(
    (b) => areaBytes.set(mask, b),
    () => areaBytes.set(mask, null),
  );
  return a;
}

/**
 * Where a placed selection's pixels went (the owner, after part 2: it stays round them): the box they cover, and, when
 * that isn't just a box (turned, or a wand's), exactly which pixels. A pixel is in it when its middle, taken back
 * through the turn and the resize, lands in the old box (or on one of the wand's pixels).
 */
export function placedFootprint(
  g: Geom,
  from: PixelBox,
  mask?: Uint8Array,
): { box: PixelBox; mask?: Uint8Array } | null {
  const cx = (g.x + g.w / 2) * DOODLE_W;
  const cy = (g.y + g.h / 2) * DOODLE_H;
  const hw = (g.w * DOODLE_W) / 2;
  const hh = (g.h * DOODLE_H) / 2;
  const turned = Math.abs(Math.sin(g.rot)) > 1e-9 || Math.cos(g.rot) < 0;
  if (!turned && !mask) {
    const x0 = Math.max(0, Math.round(cx - hw));
    const y0 = Math.max(0, Math.round(cy - hh));
    const x1 = Math.min(DOODLE_W, Math.round(cx + hw));
    const y1 = Math.min(DOODLE_H, Math.round(cy + hh));
    return x1 > x0 && y1 > y0 ? { box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } } : null;
  }
  const c = Math.cos(g.rot);
  const sn = Math.sin(g.rot);
  const ex = Math.abs(hw * c) + Math.abs(hh * sn);
  const ey = Math.abs(hw * sn) + Math.abs(hh * c);
  const bx0 = Math.max(0, Math.floor(cx - ex));
  const by0 = Math.max(0, Math.floor(cy - ey));
  const bx1 = Math.min(DOODLE_W, Math.ceil(cx + ex));
  const by1 = Math.min(DOODLE_H, Math.ceil(cy + ey));
  const out = new Uint8Array(DOODLE_W * DOODLE_H);
  let any = false;
  for (let y = by0; y < by1; y++)
    for (let x = bx0; x < bx1; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      // (Turned back, then as a share of the placed size: -0.5 to 0.5 is inside.)
      const u = (dx * c + dy * sn) / (2 * hw);
      const v = (-dx * sn + dy * c) / (2 * hh);
      if (u < -0.5 || u >= 0.5 || v < -0.5 || v >= 0.5) continue;
      if (mask) {
        const sx = from.x + Math.floor((u + 0.5) * from.w);
        const sy = from.y + Math.floor((v + 0.5) * from.h);
        if (!mask[sy * DOODLE_W + sx]) continue;
      }
      out[y * DOODLE_W + x] = 1;
      any = true;
    }
  if (!any) return null;
  const box = areaBox(out);
  return box ? { box, mask: out } : null;
}

const normBox = (b: Box): Box => ({
  x0: Math.max(0, Math.min(b.x0, b.x1)),
  y0: Math.max(0, Math.min(b.y0, b.y1)),
  x1: Math.min(1, Math.max(b.x0, b.x1)),
  y1: Math.min(1, Math.max(b.y0, b.y1)),
});
/** A box in page units as whole page pixels. */
const pixelBox = (b: Box): PixelBox => {
  const x = Math.round(b.x0 * DOODLE_W);
  const y = Math.round(b.y0 * DOODLE_H);
  return {
    x,
    y,
    w: Math.max(1, Math.round(b.x1 * DOODLE_W) - x),
    h: Math.max(1, Math.round(b.y1 * DOODLE_H) - y),
  };
};
/** Is anything drawn in the box (or the area)? */
function drawnIn(data: Uint8ClampedArray, b: PixelBox, mask?: Uint8Array): boolean {
  for (let y = b.y; y < b.y + b.h; y++)
    for (let x = b.x; x < b.x + b.w; x++) {
      const i = y * DOODLE_W + x;
      if ((!mask || mask[i]) && data[i * 4 + 3]! > 0) return true;
    }
  return false;
}
/**
 * Kept to what the wire takes (#82 review): at most 4 pages wide and tall (its shape kept), its middle within a page
 * of the page, so a picture pulled far off is still one your partner accepts.
 */
function withinWire<T extends Geom>(g: T): T {
  const f = Math.min(1, PLACE_MAX / g.w, PLACE_MAX / g.h);
  const w = g.w * f;
  const h = g.h * f;
  const mx = Math.min(2, Math.max(-1, g.x + g.w / 2));
  const my = Math.min(2, Math.max(-1, g.y + g.h / 2));
  return { ...g, w, h, x: mx - w / 2, y: my - h / 2 };
}
/** A turn as it travels: millionths of a radian, 0 to a whole turn. */
const wireRot = (rad: number) => ((Math.round(rad * ROT_SCALE) % ROT_MAX) + ROT_MAX) % ROT_MAX;
/** Where it was put, as it travels: its middle, width and height in 1/32 page px, and its turn. */
const wirePlace = (g: Geom) => ({
  x: Math.round((g.x + g.w / 2) * DOODLE_W * POINT_SCALE),
  y: Math.round((g.y + g.h / 2) * DOODLE_H * POINT_SCALE),
  w: Math.max(1, Math.round(g.w * DOODLE_W * POINT_SCALE)),
  h: Math.max(1, Math.round(g.h * DOODLE_H * POINT_SCALE)),
  rot: wireRot(g.rot),
});
function joined(...parts: (Uint8Array | null | undefined)[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + (p?.byteLength ?? 0), 0));
  let o = 0;
  for (const p of parts)
    if (p) {
      out.set(p, o);
      o += p.byteLength;
    }
  return out;
}
const objectUrl = (bytes: Uint8Array, type: string) =>
  URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
/** The wand's tinted picture of what it picked, cropped to its box (none where there's no canvas). */
function tintOf(mask: Uint8Array, b: PixelBox, hex: string): string | undefined {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  try {
    const c = document.createElement("canvas");
    c.width = b.w;
    c.height = b.h;
    const g = c.getContext("2d");
    if (!g) return undefined;
    const img = g.createImageData(b.w, b.h);
    for (let y = 0; y < b.h; y++)
      for (let x = 0; x < b.w; x++) {
        if (!mask[(b.y + y) * DOODLE_W + b.x + x]) continue;
        const k = (y * b.w + x) * 4;
        img.data[k] = rgb[0]!;
        img.data[k + 1] = rgb[1]!;
        img.data[k + 2] = rgb[2]!;
        img.data[k + 3] = Math.round(WAND_ALPHA * 255);
      }
    g.putImageData(img, 0, 0);
    return c.toDataURL();
  } catch {
    return undefined;
  }
}

/** A touch screen (likely no keyboard): what's being placed gets its small bar of buttons (the mockup's). */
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

/**
 * #83 (#80 P21, P24): what the room says about Finish and the last look, and how to answer it (the room's Readys).
 * Without it (a test, or before the room's state), Finish stays off.
 */
export interface DoodleRoom {
  /** The page, or the last look. */
  screen: "draw" | "done";
  /** Who pressed Finish. */
  finish: { me: boolean; partner: boolean };
  /** The last look's picks. */
  end: { me: EndChoice | null; partner: EndChoice | null };
  /** You both picked, different ones. */
  clash: boolean;
  /** Finish, or (false) Cancel / Not now. */
  onFinish: (ready: boolean) => void;
  /** Keep drawing or Lobby, or (false) taking it back / Not now to your partner's. */
  onEnd: (c: EndChoice, ready: boolean) => void;
}

export interface DoodleProps {
  sync: DoodleSyncLike;
  engine: PageEngineLike;
  /** Your partner's name from the room ("" when they haven't given one: "Partner" on the pointer's tag). */
  partnerName: string;
  /** Your room colour and your partner's. */
  colours: { mine: Palette; theirs: Palette };
  /** The real call tiles (each fills the box it's given). */
  cameras: { you: ReactNode; partner: ReactNode };
  /** A new step: keyboard focus goes to its heading. */
  headingRef?: Ref<HTMLHeadingElement>;
  /** The clock your partner's pointer's `movedAt` is on (the sync's: Date.now()). */
  now?: () => number;
  /** #83: Finish and the last look (the room's). */
  room?: DoodleRoom;
}

const pageClock = () => Date.now();
const isPreset = (hex: string) => BRUSH_PRESETS.some(([h]) => h === hex);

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
    const measure = () => {
      const r = el.getBoundingClientRect();
      setBox((b) => (b.w === r.width && b.h === r.height ? b : { w: r.width, h: r.height }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  });
  return [ref, box];
}

/** Today in your own time zone, as YYYY-MM-DD (the saved picture's name). */
function today(): string {
  const d = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

export function Doodle({
  sync,
  engine,
  partnerName,
  colours,
  cameras,
  headingRef,
  now = pageClock,
  room,
}: DoodleProps) {
  const ME = colours.mine;
  const THEM = colours.theirs;
  /** "Partner" on a tag, or their name. */
  const tag = partnerName || "Partner";
  /** #83 P21: who a request names: their name, or "Your partner" / "your partner" (the mockup's). */
  const Who = partnerName || "Your partner";
  const whoIn = partnerName || "your partner";
  const desktop = useMedia("(min-width: 1024px)");
  const kind: Kind = desktop ? "stack" : "phone";
  const touch = useTouch();

  const [sv, setSv] = useState<DoodleView>(() => sync.getView());
  const [tool, setToolState] = useState<Tool>("brush");
  // Round 6: your brush starts in your own colour (the room's, as on your camera's tile).
  const [colour, setColour] = useState<string>(ME.colour);
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(ME.colour));
  const [recent, setRecent] = useState<string[]>([]);
  // P5 (the mockup, 7a7ea94): the brush and the eraser each keep their own size. The size pop-over, the cursor, the
  // keys [ and ] and a new line all use the size of whichever is picked.
  const [brushSize, setBrushSize] = useState(START_SIZE);
  const [eraserSize, setEraserSize] = useState<number>(ERASER_START);
  const size = tool === "eraser" ? eraserSize : brushSize;
  const setSize = useCallback(
    (n: number) => (tool === "eraser" ? setEraserSize(n) : setBrushSize(n)),
    [tool],
  );
  const [pop, setPop] = useState<Popover>(null);
  const roomTimeMock = useRoomTimeMock();
  const [toast, setToast] = useState<string | null>(null);
  const [view, setView] = useState<View>({ s: 1, tx: 0, ty: 0 });
  // #82: what's being placed (a picture, or a selection), the angle chip while turning, a file dragged over the page,
  // and the box being dragged out with Select.
  const [placing, setPlacingState] = useState<Placing | null>(null);
  const placingRef = useRef<Placing | null>(null);
  const [turnShown, setTurnShown] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [marquee, setMarquee] = useState<Box | null>(null);
  /** While a selection is lifted, its place shows empty on your screen (the engine's `drawTo` hide). */
  const hide = useRef<PixelSelection | undefined>(undefined);
  const fileInput = useRef<HTMLInputElement>(null);

  const canvas = useRef<HTMLCanvasElement>(null);
  const pageBox = useRef<HTMLDivElement>(null);
  const [mainRef, main] = useSize<HTMLDivElement>();
  const [barRef, bar] = useSize<HTMLDivElement>();
  const geo = geometry(kind, main.w, main.h, bar);
  const { pw, ph } = geo;
  const ready = main.w > 0;
  /** #83 P24: the last look (the room's screen). */
  const done = room?.screen === "done";
  const doneRef = useRef(done);
  doneRef.current = done;

  // --- The page: the sync's view, drawn by the engine (one update at a time; the latest wins) ---
  const drawPage = useCallback(
    (c: HTMLCanvasElement) => (hide.current ? engine.drawTo(c, hide.current) : engine.drawTo(c)),
    [engine],
  );
  const paintRef = useRef<() => void>(() => {});
  const lookRef = useRef<() => void>(() => {});
  useEffect(() => {
    let busy = false;
    let again = false;
    let gone = false;
    const paint = async () => {
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      try {
        do {
          again = false;
          await engine.update(sync.getView());
          if (gone) return;
          if (canvas.current) drawPage(canvas.current);
          // #83 P24: the last look shows the page as it is (anything still arriving lands on it).
          if (doneRef.current) lookRef.current();
        } while (again);
      } finally {
        busy = false;
      }
    };
    paintRef.current = () => void paint();
    const off = sync.subscribe(() => {
      setSv(sync.getView());
      void paint();
    });
    // (Anything that changed between the first render and subscribing.)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSv(sync.getView());
    void paint();
    // (The catch-up and the device copy's picture is set where the sync and engine are made, DoodleStep.tsx: from the
    // numbered entries only, never your waiting strokes. #80 review.)
    return () => {
      gone = true;
      off();
    };
  }, [sync, engine, drawPage]);
  // (The canvas comes once the room's area is measured: drawn then.)
  useEffect(() => {
    if (ready) paintRef.current();
  }, [ready]);

  const remember = useCallback((hex: string) => {
    if (!isPreset(hex)) setRecent((r) => [hex, ...r.filter((x) => x !== hex)].slice(0, RECENT));
  }, []);

  // --- Toasts and save ---
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = useCallback((text: string) => {
    setToast(text);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
  }, []);
  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    [],
  );

  // --- #82: what's being placed. Its picture's object URL goes when it does; a lifted one's place shows empty ---
  const setPlacing = useCallback(
    (next: Placing | null) => {
      const was = placingRef.current;
      if (was?.src && was.src !== next?.src) URL.revokeObjectURL(was.src);
      placingRef.current = next;
      setPlacingState(next);
      if (!next) setTurnShown(false);
      const h: PixelSelection | undefined =
        next?.kind === "sel" && next.lifted
          ? next.mask
            ? { mask: next.mask }
            : { box: next.box! }
          : undefined;
      if (h !== hide.current) {
        hide.current = h;
        if (canvas.current) drawPage(canvas.current);
      }
    },
    [drawPage],
  );
  /** A selection of these pixels (a box, or a box and a mask: a wand's, or a placed one's), not lifted. */
  const selectionOf = useCallback(
    (at: { box: PixelBox; mask?: Uint8Array }, more: Partial<Placing> = {}): Placing => ({
      kind: "sel",
      lifted: false,
      src: null,
      x: at.box.x / DOODLE_W,
      y: at.box.y / DOODLE_H,
      w: at.box.w / DOODLE_W,
      h: at.box.h / DOODLE_H,
      rot: 0,
      box: at.box,
      ...(at.mask
        ? { mask: at.mask, area: selectionArea(at.mask), hint: tintOf(at.mask, at.box, ME.colour) }
        : {}),
      ...more,
    }),
    [ME.colour],
  );
  /** Gone from the screen: nothing more is shown (no object URL made after the last is revoked). */
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      if (placingRef.current?.src) URL.revokeObjectURL(placingRef.current.src);
    };
  }, []);
  /**
   * Sends a pixel action. Over the heavy allowance: D11's toast, and what's being placed stays (nothing lost). With
   * 8 MiB of yours waiting, nothing goes: the notice already says so.
   */
  const sendPixels = useCallback(
    (a: HeavyAction): boolean => {
      const r = sync.pixels(a);
      if (r === "busy") say(BUSY);
      return r === "ok";
    },
    [sync, say],
  );
  /** Redo (its button, Ctrl/Cmd+Shift+Z, Ctrl/Cmd+Y): a pixel action's over the heavy allowance says so (D11). */
  const redo = useCallback(() => {
    const r = sync.redo();
    if (r === "busy") say(BUSY);
  }, [sync, say]);
  /** Enter, a click outside, Place it, or another tool: a lifted selection is a `move`, a picture a `pic`. */
  /** Placed (or nothing to place): true; still being placed (over the allowance, or waiting): false. */
  const commit = useCallback(async (): Promise<boolean> => {
    const p = placingRef.current;
    if (!p) return true;
    if (!p.lifted || !p.png) {
      setPlacing(null);
      return true;
    }
    let img: Uint8Array;
    let area: Uint8Array | null;
    try {
      [img, area] = await Promise.all([p.png, p.area ?? Promise.resolve(null)]);
    } catch {
      // (Its pixels couldn't be lifted: back as it was.)
      if (placingRef.current === p) setPlacing(null);
      return true;
    }
    // (Still the same one: its picture may have shown meanwhile, so its latest place is the one sent.)
    const cur = placingRef.current;
    if (!cur || cur.png !== p.png) return true;
    const where = wirePlace(cur);
    let a: HeavyAction;
    if (p.kind === "pic") a = { k: "pic", img: img.byteLength, ...where, bin: img };
    else {
      // (A lifted selection over 2 MiB goes without its pixels: each screen lifts them from its own page, D10.)
      const pic = img.byteLength > 0 && img.byteLength <= LIMITS.doodlePictureBytes ? img : null;
      const from = p.mask && area ? { area: area.byteLength } : { box: p.box! };
      a = {
        k: "move",
        ...from,
        ...(pic ? { img: pic.byteLength } : {}),
        ...where,
        bin: joined(p.mask ? area : null, pic),
      };
    }
    if (!sendPixels(a)) return false;
    if (p.kind === "pic") {
      setPlacing(null);
      return true;
    }
    // (The owner, after part 2: the selection stays round the placed pixels; Undo of this move puts it back.)
    const before = p.before ?? null;
    const at = placedFootprint(cur, p.box!, p.mask);
    const madeBy = sync.undoNext() ?? undefined;
    setPlacing(at && before ? selectionOf(at, { undoTo: before, madeBy }) : null);
    return true;
  }, [sendPixels, setPlacing, selectionOf, sync]);
  /** Delete, Backspace, or the touch bar's: a selection is a `cut` (lifted or not); a picture just goes. */
  const deleteSel = useCallback(async () => {
    const p = placingRef.current;
    if (!p) return;
    if (p.kind === "pic") return setPlacing(null);
    const area = p.mask ? await p.area : null;
    if (placingRef.current?.box !== p.box) return;
    const a: HeavyAction =
      p.mask && area ? { k: "cut", area: area.byteLength, bin: area } : { k: "cut", box: p.box! };
    // (The selection stays where the cut was: a lifted one goes back there, unlifted.)
    if (sendPixels(a)) setPlacing(p.lifted ? (p.before ?? null) : p);
  }, [sendPixels, setPlacing]);
  /** A selection's first drag lifts what's inside (a PNG of it, from your page as you see it). */
  const lift = () => {
    const p = placingRef.current;
    if (!p || p.lifted || p.kind !== "sel") return;
    // (Nothing in it: the drag moves the empty box and lifts nothing; see `moveEmpty`. The owner, 2026-12-23.)
    if (!drawnIn(engine.drawingPixels(), p.box!, p.mask)) return;
    const from: PixelSelection = p.mask ? { mask: p.mask } : { box: p.box! };
    const png = engine.liftPng(from);
    const l: Placing = { ...p, lifted: true, png, hint: undefined, before: p };
    setPlacing(l);
    png.then(
      (bytes) => {
        const cur = placingRef.current;
        if (!gone.current && cur && cur.png === png)
          setPlacing({ ...cur, src: objectUrl(bytes, "image/png") });
      },
      () => {
        // (Its pixels couldn't be lifted: back as it was.)
        if (!gone.current && placingRef.current?.png === png) setPlacing(null);
      },
    );
  };
  /**
   * A drag on a selection with nothing in it (it didn't lift): the box itself moves or resizes, kept upright and whole
   * on the page (a clip must be inside it). Nothing is sent: it's only your selection (the owner, 2026-12-23).
   */
  const moveEmpty = (cur: Placing, g: Partial<Geom>) => {
    if (g.x === undefined && g.w === undefined) return; // (a turn: an empty box stays upright)
    const w = Math.min(1, g.w ?? cur.w);
    const h = Math.min(1, g.h ?? cur.h);
    const x0 = Math.min(1 - w, Math.max(0, g.x ?? cur.x));
    const y0 = Math.min(1 - h, Math.max(0, g.y ?? cur.y));
    const box = pixelBox({ x0, y0, x1: x0 + w, y1: y0 + h });
    setPlacing(selectionOf({ box }, { undoTo: cur.undoTo, madeBy: cur.madeBy }));
  };
  const setTool = useCallback(
    (t: Tool) => {
      setToolState(t);
      // (A size pop-over belongs to its tool: switching closes it.)
      if (t !== tool) setPop((k) => (k === "brush" || k === "eraser" ? null : k));
      if (t === "picker" && t !== tool) say("Click the page to take a colour");
      // Anything lifted is placed (the mockup's); a selection stays, whatever the tool (the owner, after part 2).
      if (placingRef.current?.lifted) void commit();
    },
    [tool, say, commit],
  );

  // --- #82 P19: pictures in (Add picture, paste, drop), checked and re-saved before anything shows ---
  const placeFile = useCallback(
    async (file: File | null | undefined) => {
      if (!file) return;
      const pic = await preparePicture(file);
      if (gone.current) return;
      if (!pic) return say(CANT_ADD);
      // (What's being placed goes first; if it can't yet, it stays and the new one isn't added.)
      if (placingRef.current?.lifted && !(await commit())) return;
      const ia = pic.w / pic.h;
      let w = PICTURE_W;
      let h = (w * RATIO) / ia;
      if (h > PICTURE_MAX_H) {
        h = PICTURE_MAX_H;
        w = (h * ia) / RATIO;
      }
      setPlacing({
        kind: "pic",
        lifted: true,
        src: objectUrl(pic.bytes, pic.type),
        png: Promise.resolve(pic.bytes),
        x: (1 - w) / 2,
        y: (1 - h) / 2,
        w,
        h,
        rot: 0,
      });
    },
    [say, commit, setPlacing],
  );
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const item = [...(e.clipboardData?.items ?? [])].find(
        (i) => i.kind === "file" && i.type.startsWith("image/"),
      );
      if (!item) return;
      e.preventDefault();
      void placeFile(item.getAsFile());
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [placeFile]);

  /** Deselect: Ctrl/Cmd+D, or a click off the page with Select or the wand. Something lifted is placed first (that's
   * the one Undo step); over the heavy allowance it stays lifted (nothing lost). */
  const deselect = useCallback(() => {
    const p = placingRef.current;
    if (!p) return;
    if (!p.lifted) return setPlacing(null);
    void commit().then((ok) => {
      if (ok && placingRef.current?.kind === "sel") setPlacing(null);
    });
  }, [commit, setPlacing]);

  // --- A click off the page (the grey round it, or anywhere but the bar and pop-overs): with Select or the wand it
  // clears your selection (the owner, 2026-12-23, after trying part 2); with another tool what's lifted is placed and
  // a selection stays ---
  const hasPlacing = !!placing;
  useEffect(() => {
    if (!hasPlacing) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element;
      if (t.closest?.("[data-placed], [data-toolbar], [data-pop], canvas[data-page], [data-chip]"))
        return;
      const p = placingRef.current;
      if (p?.kind === "sel" && (tool === "select" || tool === "wand")) return deselect();
      if (p?.lifted) void commit();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [hasPlacing, commit, deselect, tool]);
  const save = useCallback(() => {
    void engine.savePng().then((blob) => {
      saveFileInBrowser(blob, `magnolia-doodle-${today()}.png`);
      say(`Saved as a picture (${DOODLE_W}×${DOODLE_H})`);
      // #83 (#80 P28): the stats hear that a picture was kept, never what's in it.
      track("keepsake_saved", { activity: "draw", format: "picture" });
    });
  }, [engine, say]);

  // --- #83 P22, P23: a Clear or Paper agreed by both (at its place in the list, on both screens) ---
  /** The last one this screen has shown (one agreed before it opened isn't news). */
  const agreedSeen = useRef(sync.getView().agreed?.n ?? 0);
  const onAgreed = useCallback(
    (agreed: DoodleView["agreed"]) => {
      if (!agreed || agreed.n <= agreedSeen.current) return;
      agreedSeen.current = agreed.n;
      if (agreed.k === "clear") {
        // What you were placing (a selection or a picture) is dropped; nothing is sent. A line you're drawing
        // carries on.
        setPlacing(null);
        say("Cleared for both of you");
        return;
      }
      // The default ink flips so you can see it (White on Night, Ink on White), for your own brush (the mockup's).
      const k: Paper = agreed.paper;
      const flip = (c: string) =>
        k.tone === "night" && c === INK ? WHITE : k.tone === "white" && c === WHITE ? INK : c;
      setColour((c) => {
        const next = flip(c);
        if (next !== c) setHsv(hexToHsv(next));
        return next;
      });
      say(`Changed the paper to ${paperName(k)} for both of you`);
    },
    [setPlacing, say],
  );
  // (Called from the sync's subscription: it's news from the other browser, not this screen's own state.)
  const onAgreedRef = useRef(onAgreed);
  useEffect(() => {
    onAgreedRef.current = onAgreed;
  }, [onAgreed]);
  useEffect(() => sync.subscribe(() => onAgreedRef.current(sync.getView().agreed)), [sync]);
  /** Your partner isn't here (D11): the paper pop-over closes; Clear and Paper wait. */
  const partnerHere = sv.requests.ready;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!partnerHere) setPop((k) => (k === "paper" ? null : k));
  }, [partnerHere]);
  /** Clear: asks; while yours waits, takes it back (the mockup's toggle); while theirs waits, it's your Agree. */
  const onClear = useCallback(() => {
    if (sync.getView().requests.clear.mine) sync.cancel("clear");
    else sync.request({ k: "clear" });
  }, [sync]);
  /** "Change the paper" asks for the draft (the pop-over closes); the paper you already have takes yours back. */
  const pickPaper = useCallback(
    (p: Paper) => {
      const now = sync.getView().paper;
      // (Too soon after your last ask, "busy": the pop-over stays, your pick in it, to ask again. Review L3.)
      const r = sync.request({ k: "paper", paper: p });
      if (r !== "busy" && !(p.tone === now.tone && p.pattern === now.pattern)) setPop(null);
    },
    [sync],
  );

  // --- #83 P24: the last look. The page as a picture, drawn again whenever it changes; the newest only. ---
  const [lookSrc, setLookSrc] = useState<string | null>(null);
  const lookUrl = useRef<string | null>(null);
  const lookRun = useRef(0);
  useEffect(() => {
    // One picture at a time (a 1600 × 1200 PNG takes a moment): changes while one is made ask for one more, once.
    let making = false;
    let again = false;
    const make = () => {
      if (making) {
        again = true;
        return;
      }
      making = true;
      again = false;
      const run = ++lookRun.current;
      void engine
        .savePng()
        .then((blob) => {
          if (run !== lookRun.current || !doneRef.current) return;
          const url = URL.createObjectURL(blob);
          if (lookUrl.current) URL.revokeObjectURL(lookUrl.current);
          lookUrl.current = url;
          setLookSrc(url);
        })
        .catch(() => {})
        .finally(() => {
          making = false;
          if (again && doneRef.current) make();
        });
    };
    lookRef.current = make;
  }, [engine]);
  useEffect(() => {
    // Keep drawing: the page's canvas is a new one, drawn now (not left blank until the next change).
    if (!done) return void paintRef.current();
    // Nothing can be drawn on the last look: a line you were drawing is finished (it lands on both), what you were
    // placing is put back where it was (nothing sent), and the pop-overs close.
    if (stroke.current) {
      const s = stroke.current;
      stroke.current = null;
      sync.endStroke();
      if (s.tool === "brush") remember(s.colour);
    }
    gesture.current = null;
    pointers.current.clear();
    setPlacing(null);
    setPop(null);
    setMarquee(null);
    lookRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);
  useEffect(
    () => () => {
      lookRun.current++;
      if (lookUrl.current) URL.revokeObjectURL(lookUrl.current);
    },
    [],
  );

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

  // --- Zoom: your own view only; the page stays the same for your partner ---
  const clampView = useCallback(
    (v: View): View => {
      const s = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v.s));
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
        const s = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v.s * f));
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
        zoomAt(Math.exp(-e.deltaY * WHEEL_ZOOM), e.clientX - r.left, e.clientY - r.top);
      else setView((v) => clampView({ ...v, tx: v.tx - e.deltaX, ty: v.ty - e.deltaY }));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomAt, clampView, ready]);

  // --- Pop-overs close on a click outside them (the page itself keeps them open), or Esc ---
  useEffect(() => {
    if (!pop) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Element;
      if (t.closest?.("[data-pop], [data-pop-toggle], [data-page-area]")) return;
      setPop(null);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [pop]);

  // --- The page's pointer: draw, rub out, pinch or Space-drag to pan ---
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<Gesture>(null);
  /** Your stroke while you draw it (what it started with, and its last point). */
  const stroke = useRef<{ tool: Ink; colour: string; last: Pt } | null>(null);
  const space = useRef(false);
  const ink: Ink = tool === "eraser" ? "eraser" : "brush";
  const at = (e: { clientX: number; clientY: number }): Pt => {
    const r = canvas.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  const boxPt = (x: number, y: number): [number, number] => {
    const r = pageBox.current!.getBoundingClientRect();
    return [x - r.left, y - r.top];
  };
  const drop = () => {
    if (!stroke.current) return;
    stroke.current = null;
    sync.dropStroke();
  };

  /** Page units to the page pixel under them (whole numbers). */
  const pixelAt = (p: Pt): [number, number] => [
    Math.floor(p[0] * DOODLE_W),
    Math.floor(p[1] * DOODLE_H),
  ];
  /** Your pixels can't go yet (P10's 300 waiting, or 8 MiB of pixels waiting): the notice says so. */
  const pixelsWait = sv.waitingFull || sv.pixelsFull;

  /** P15 the paint bucket: the flood at the pixel, from the page as you see it; only inside `clip`/`within`. */
  const fillAt = async (p: Pt, clip?: PixelBox, within?: Uint8Array) => {
    if (pixelsWait) return;
    const data = engine.drawingPixels();
    const { mask, empty } = floodArea(data, pixelAt(p), { clip, within });
    const under = empty;
    if (!fillChanges(data, mask, colour, under)) return say(NOTHING_TO_FILL);
    const area = await encodeArea(mask);
    if (!area) return say(NOTHING_TO_FILL);
    if (sendPixels({ k: "fill", colour, under, area: area.byteLength, bin: area }))
      remember(colour);
  };
  /** P16 the colour picker: the colour you see there (the paper too) is your brush's; back to the brush. */
  const pickAt = (p: Pt) => {
    const hex = engine.seenColourAt(...pixelAt(p)).toLowerCase();
    setColour(hex);
    setHsv(hexToHsv(hex));
    remember(hex);
    setTool("brush");
    say(`Picked ${hex.toUpperCase()}`);
  };
  /**
   * P17 the magic wand: exactly the flood's pixels, a selection shown tinted until it's lifted. With a selection, only
   * the flood's pixels inside it (the owner, after part 2), and a click outside it selects nothing (it stays).
   */
  const wandAt = (p: Pt, within?: Placing) => {
    if (within && !insideSel(p, within)) return say(NOTHING_TO_SELECT);
    const data = engine.drawingPixels();
    const { mask } = floodArea(data, pixelAt(p));
    if (within) {
      const b = within.box!;
      for (let i = 0; i < mask.length; i++) {
        if (!mask[i]) continue;
        const x = i % DOODLE_W;
        const y = (i - x) / DOODLE_W;
        const inBox = x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h;
        if (!inBox || (within.mask && !within.mask[i])) mask[i] = 0;
      }
    }
    const box = areaBox(mask);
    if (!box || !drawnIn(data, box, mask)) return say(NOTHING_TO_SELECT);
    setPlacing(selectionOf({ box, mask }));
  };
  /** P18 a box dragged out with Select: at least 1 % of the page each way, and something drawn in it. */
  const selectBox = (b: Box) => {
    const n = normBox(b);
    // (Smaller: a click, which clears the selection: the owner, after part 2.)
    if (!(n.x1 - n.x0 > MIN_BOX && n.y1 - n.y0 > MIN_BOX)) return setPlacing(null);
    // (An empty box is a selection too, to paint inside: the owner, 2026-12-23.)
    setPlacing(selectionOf({ box: pixelBox(n) }));
  };
  const insideBox = (p: Pt, b: PixelBox) => {
    const [x, y] = pixelAt(p);
    return x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h;
  };
  /** In the selection: its box, and its mask's pixels if it has one. */
  function insideSel(p: Pt, sel: Placing) {
    const [x, y] = pixelAt(p);
    return insideBox(p, sel.box!) && (!sel.mask || sel.mask[y * DOODLE_W + x] === 1);
  }

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = at(e);
    const pl = placingRef.current;
    // Something lifted (or a picture): this click only places it; the page under it is about to change.
    if (pl?.lifted) return void commit();
    /** Your selection (the owner, after part 2): your tools work only inside it. */
    const sel = pl?.kind === "sel" ? pl : undefined;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // (A pointer the browser no longer has: nothing to capture.)
    }
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      // A second finger: the stroke is dropped (on both screens) and it's a pinch.
      drop();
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
    if (tool === "bucket")
      return void (sel
        ? insideSel(p, sel)
          ? fillAt(p, sel.box, sel.mask)
          : say(NOTHING_TO_FILL)
        : fillAt(p));
    if (tool === "picker") return pickAt(p);
    if (tool === "wand") return wandAt(p, sel);
    if (tool === "select") {
      const box = { x0: p[0], y0: p[1], x1: p[0], y1: p[1] };
      gesture.current = { kind: "marquee", box };
      setMarquee(box);
      return;
    }
    // (P10: with 300 of yours waiting, the tools wait.)
    if (sv.waitingFull) return;
    // (A selection: the stroke is clipped to it, on both screens. A wand's goes with its pixels, once they're ready.)
    let clip: StrokeClip | undefined;
    if (sel) {
      if (sel.mask) {
        const area = areaBytes.get(sel.mask);
        if (!area) return;
        clip = { box: sel.box!, area };
      } else clip = { box: sel.box! };
    }
    const r = clip
      ? sync.startStroke(tool, colour, size, p, clip)
      : sync.startStroke(tool, colour, size, p);
    if (r === "busy") return say(BUSY);
    if (r === "full") return;
    stroke.current = { tool, colour, last: p };
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointers.current.has(e.pointerId))
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = at(e);
    sync.pointer(p, colour, ink);
    const g = gesture.current;
    if (g?.kind === "pinch" && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()] as [
        { x: number; y: number },
        { x: number; y: number },
      ];
      const s = Math.min(
        ZOOM_MAX,
        Math.max(ZOOM_MIN, (g.v0.s * Math.hypot(a.x - b.x, a.y - b.y)) / g.d0),
      );
      const m = boxPt((a.x + b.x) / 2, (a.y + b.y) / 2);
      const c = [(g.m0[0] - g.v0.tx) / g.v0.s, (g.m0[1] - g.v0.ty) / g.v0.s];
      setView(clampView({ s, tx: m[0] - c[0]! * s, ty: m[1] - c[1]! * s }));
      return;
    }
    if (g?.kind === "pan") {
      setView(clampView({ ...g.v0, tx: g.v0.tx + e.clientX - g.x, ty: g.v0.ty + e.clientY - g.y }));
      return;
    }
    if (g?.kind === "marquee") {
      g.box = { ...g.box, x1: p[0], y1: p[1] };
      setMarquee(g.box);
      return;
    }
    if (g) return;
    const s = stroke.current;
    if (!s) return;
    if (Math.hypot(p[0] - s.last[0], p[1] - s.last[1]) > POINT_STEP / view.s) {
      s.last = p;
      sync.addPoint(p);
    }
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
      return selectBox(g.box);
    }
    if (g) return;
    const s = stroke.current;
    if (!s) return;
    stroke.current = null;
    sync.endStroke();
    if (s.tool === "brush") remember(s.colour);
  };

  // --- Keys (P14): all ignored while typing in a box and with Alt ---
  const canUndo = sv.canUndo;
  const canRedo = sv.canRedo;
  /**
   * Undo (Ctrl/Cmd+Z, its button). Your selection changes only when what's undone made it (the owner, after part 2):
   * something lifted goes back where it was, still selected (nothing undone); the move that just placed it is undone and
   * it goes back where it was before; anything else is undone and the selection stays.
   */
  const undo = useCallback(() => {
    const p = placingRef.current;
    if (p?.lifted) return setPlacing(p.kind === "sel" ? (p.before ?? null) : null);
    if (!canUndo) return;
    const undone = sync.undo();
    if (p?.undoTo && p.madeBy !== undefined && undone === p.madeBy) setPlacing(p.undoTo);
  }, [canUndo, sync, setPlacing]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey) return;
      if (e.key === "Escape" && pop) {
        e.preventDefault();
        return setPop(null);
      }
      if ((e.target as HTMLElement).closest?.("input, select, textarea")) return;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (mod && ((k === "z" && e.shiftKey) || k === "y")) {
        e.preventDefault();
        if (canRedo) redo();
        return;
      }
      if (mod && k === "z") {
        e.preventDefault();
        return undo();
      }
      if (mod && k === "d") {
        // Deselect (the owner, after part 2): something lifted is placed first.
        e.preventDefault();
        return deselect();
      }
      if (mod && (k === "=" || k === "+" || k === "-" || k === "0")) {
        e.preventDefault();
        if (k === "0") return fit();
        return zoomAt(k === "-" ? ZOOM_OUT : ZOOM_IN, pw / 2, ph / 2);
      }
      if (mod) return;
      if (e.key === " ") {
        space.current = true;
        e.preventDefault();
      } else if (k === "b") setTool("brush");
      else if (k === "e") setTool("eraser");
      else if (k === "g") setTool("bucket");
      else if (k === "s") setTool("select");
      else if (k === "i") setTool("picker");
      else if (k === "w") setTool("wand");
      else if (e.key === "Enter" && placingRef.current?.lifted) {
        e.preventDefault();
        void commit();
      } else if (e.key === "Escape" && placingRef.current) setPlacing(null);
      else if ((e.key === "Delete" || e.key === "Backspace") && placingRef.current) {
        e.preventDefault();
        void deleteSel();
      } else if (e.key === "[" || e.key === "]") setSize(stepSize(size, e.key === "]" ? 1 : -1));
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
  }, [
    canRedo,
    redo,
    undo,
    size,
    setSize,
    setTool,
    pop,
    pw,
    ph,
    zoomAt,
    commit,
    deleteSel,
    deselect,
    setPlacing,
  ]);

  // --- What's on the page, above the drawing: the lines the mockup never needed (D11) ---
  const small = `${button.primary} h-8 px-3 py-0 text-sm`;
  // #83 P21: the requests (the mockup's order: Clear, Paper, then Finish). Yours: one line and Cancel; theirs: two
  // lines, Not now and Agree. (The room's Finish goes after these: `WaitingLine` "finish" / `AskedLine` "finish".)
  const rq = sv.requests;
  const requestLines = [
    rq.clear.mine ? (
      <WaitingLine
        key="clear"
        who={whoIn}
        what="clear the page"
        onCancel={() => sync.cancel("clear")}
      />
    ) : rq.clear.theirs ? (
      <AskedLine
        key="clear:asked"
        who={Who}
        what="clear the page"
        pal={THEM}
        onAgree={() => sync.agree("clear")}
        onNotNow={() => sync.notNow("clear")}
      />
    ) : null,
    rq.paper.mine ? (
      <WaitingLine
        key="paper"
        who={whoIn}
        what={`change the paper to ${paperName(rq.paper.mine)}`}
        onCancel={() => sync.cancel("paper")}
      />
    ) : rq.paper.theirs ? (
      <AskedLine
        key={`paper:${paperName(rq.paper.theirs)}`}
        who={Who}
        what={`change the paper to ${paperName(rq.paper.theirs)}`}
        pal={THEM}
        onAgree={() => sync.agree("paper")}
        onNotNow={() => sync.notNow("paper")}
      />
    ) : null,
  ];
  // #83 P21, P24: Finish, through the room (after Clear and Paper: the mockup's order).
  const fin = room?.screen === "draw" ? room.finish : null;
  const finishLine = fin?.me ? (
    <WaitingLine key="end" who={whoIn} what="finish" onCancel={() => room!.onFinish(false)} />
  ) : fin?.partner ? (
    <AskedLine
      key="end:asked"
      who={Who}
      what="finish"
      pal={THEM}
      onAgree={() => room!.onFinish(true)}
      onNotNow={() => room!.onFinish(false)}
      agreeOff={!sv.requests.ready}
    />
  ) : null;
  const notices = [
    roomTimeMock === "A" ? <NoticeA key="room-time" /> : null,
    ...requestLines,
    finishLine,
    sv.status === "new-person" ? (
      <Chip key="new-person">
        Someone new took your partner&apos;s seat
        <button type="button" className={small} onClick={() => sync.drawWithThem()}>
          Draw with them
        </button>
      </Chip>
    ) : sv.status === "failed" ? (
      <Chip key="failed">
        Couldn&apos;t connect to your partner to draw together
        <button type="button" className={small} onClick={() => sync.retry()}>
          Try again
        </button>
      </Chip>
    ) : null,
    pixelsWait ? <Chip key="waiting">Waiting for your partner to come back</Chip> : null,
    sv.cutOff ? (
      <Chip key="cut-off">Drawing paused: too much came from your partner&apos;s browser</Chip>
    ) : null,
  ].filter(Boolean);
  const notice = notices.length ? (
    <div className="flex flex-col items-center gap-1.5">{notices}</div>
  ) : null;

  // The brush's cursor: a ring its size on screen (in its colour; the eraser's empty).
  const d = Math.max(4, Math.min(160, (size * pw * view.s) / DOODLE_W));
  const ring = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(d) + 4}" height="${Math.ceil(d) + 4}"><circle cx="${(d + 4) / 2}" cy="${(d + 4) / 2}" r="${d / 2}" fill="${tool === "eraser" ? "none" : colour}" fill-opacity="0.35" stroke="${INK}" stroke-width="1.5"/><circle cx="${(d + 4) / 2}" cy="${(d + 4) / 2}" r="${d / 2 + 1.2}" fill="none" stroke="white" stroke-width="1"/></svg>`,
  );
  const bucketCursor = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 26 26"><path d="M4 4l2 0M3 3l4 4" stroke="white" stroke-width="4" stroke-linecap="round"/><path d="M3 3l4 4" stroke="${INK}" stroke-width="2" stroke-linecap="round"/><path d="M9 9l8-3 6 6-3 8-9-1z" fill="${colour}" stroke="white" stroke-width="3" stroke-linejoin="round"/><path d="M9 9l8-3 6 6-3 8-9-1z" fill="${colour}" stroke="${INK}" stroke-width="1.5" stroke-linejoin="round"/></svg>`,
  );
  const half = Math.round((d + 4) / 2);
  const pageCursor =
    tool === "select" || tool === "wand" || tool === "picker"
      ? "crosshair"
      : tool === "bucket"
        ? `url("data:image/svg+xml,${bucketCursor}") 3 3, cell`
        : `url("data:image/svg+xml,${ring}") ${half} ${half}, crosshair`;

  const page = (
    <div
      ref={pageBox}
      data-page-box
      className="relative shrink-0 overflow-hidden rounded-[18px] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]"
      style={{ width: pw, height: ph }}
      onDragOver={(e) => {
        if (!e.dataTransfer?.types?.includes("Files")) return;
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        if (!e.dataTransfer?.types?.includes("Files")) return;
        e.preventDefault();
        setDragOver(false);
        void placeFile(e.dataTransfer.files[0]);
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
          width={DOODLE_W}
          height={DOODLE_H}
          data-page
          aria-label="The page you both draw on"
          className="absolute inset-0 size-full touch-none"
          style={{ cursor: pageCursor }}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerLeave={() => sync.pointer(null, colour, ink)}
          onPointerCancel={(e) => {
            pointers.current.delete(e.pointerId);
            gesture.current = null;
            drop();
          }}
        />
        {placing && (
          <Placed
            p={placing}
            sel={placing.kind === "sel"}
            src={placing.src}
            passThrough={placing.kind === "sel" && !placing.lifted && tool !== "select"}
            hint={placing.hint}
            colour={ME.colour}
            onStart={lift}
            onChange={(g) => {
              const cur = placingRef.current;
              if (cur?.kind === "sel" && !cur.lifted) moveEmpty(cur, g);
              else if (cur) setPlacing(withinWire({ ...cur, ...g }));
            }}
            angle={turnShown}
            onTurning={setTurnShown}
            rect={() => canvas.current!.getBoundingClientRect()}
          />
        )}
        {marquee && (
          <div
            className="pointer-events-none absolute border-2 border-dashed"
            style={{
              left: `${Math.min(marquee.x0, marquee.x1) * 100}%`,
              top: `${Math.min(marquee.y0, marquee.y1) * 100}%`,
              width: `${Math.abs(marquee.x1 - marquee.x0) * 100}%`,
              height: `${Math.abs(marquee.y1 - marquee.y0) * 100}%`,
              borderColor: ME.colour,
              background: `color-mix(in srgb, ${ME.colour} 6%, transparent)`,
            }}
          />
        )}
        <Pen pointer={sv.pointer} name={tag} ring={THEM.colour} ink={THEM.ink} now={now} />
      </div>
      {/* On a computer there's no bar: Enter places, Delete deletes, Esc cancels, a click outside places. On a
          touch screen (likely no keyboard), a small one: icons only (the mockup's). */}
      {placing && touch && (
        <div
          data-placed
          className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-3 [&>*]:pointer-events-auto"
        >
          <span className="dd-pop inline-flex items-center gap-1.5 rounded-full bg-card p-1 shadow-[0_0_0_2px_var(--border),0_3px_0_var(--edge)]">
            <button
              type="button"
              aria-label="Place it"
              onClick={() => (placing.lifted ? void commit() : setPlacing(null))}
              className="press press-primary grid size-9 place-items-center rounded-full bg-primary text-primary-foreground"
            >
              <Check aria-hidden className="size-4" />
            </button>
            <button
              type="button"
              aria-label={
                placing.kind === "sel" ? "Delete what's selected" : "Take the picture away"
              }
              onClick={() => void deleteSel()}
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
          <Chip>{toast}</Chip>
        </div>
      )}
    </div>
  );

  const barEl = (
    <Toolbar
      kind={kind}
      notYet="lilac"
      width={kind === "stack" ? geo.col : undefined}
      barRef={barRef}
      hidden={done}
      tool={tool}
      setTool={setTool}
      colour={colour}
      pickColour={pickColour}
      hsv={hsv}
      pickHsv={pickHsv}
      recent={recent}
      size={size}
      setSize={setSize}
      eraserSize={eraserSize}
      brushSize={brushSize}
      pop={pop}
      setPop={setPop}
      paper={sv.paper}
      pickPaper={pickPaper}
      paperAsked={sv.requests.paper.mine}
      canUndo={sv.canUndo}
      canRedo={sv.canRedo}
      undo={undo}
      redo={redo}
      onClear={onClear}
      clearPressed={sv.requests.clear.mine}
      onPicture={() => fileInput.current?.click()}
      save={save}
      finishPressed={!!fin?.me}
      onFinish={() => room?.onFinish(!fin?.me)}
      zoom={view.s}
      zoomBy={(f) => zoomAt(f, pw / 2, ph / 2)}
      fit={fit}
      unavailable={room ? NOTHING_OFF : PART3_OFF}
      needPartner={!sv.requests.ready}
    />
  );

  // #83 P24: where the last look goes: the space the page takes while drawing (on a phone, the toolbar's too), from
  // its top (the mockup's `stage`).
  const lastLook = (w: number, h: number) =>
    room ? (
      <div className="flex shrink-0 items-start" style={{ width: w, height: h }}>
        <LastLook
          src={lookSrc}
          phone={kind === "phone"}
          w={w}
          h={h}
          onSave={save}
          ask={room.end}
          clash={room.clash}
          onChoose={room.onEnd}
          onNotNow={() => room.end.partner && room.onEnd(room.end.partner, false)}
          partner={partnerName}
          ink={THEM.ink}
        />
      </div>
    ) : null;

  const camera = (who: "you" | "partner") => (
    <div
      data-testid={`doodle-camera-${who}`}
      className="relative flex shrink-0"
      style={{ width: geo.camW, height: geo.camH }}
    >
      {cameras[who]}
    </div>
  );
  const body =
    kind === "phone" ? (
      <>
        <div className="flex justify-center gap-3">
          {camera("you")}
          {camera("partner")}
        </div>
        {/* (On the last look the toolbar takes no room: the picture sits right under the cameras, the mockup's.) */}
        <div data-testid="doodle-toolbar-box" className={done ? "hidden" : undefined}>
          {barEl}
        </div>
        {done ? (
          lastLook(main.w, main.h - geo.camH - 12)
        ) : (
          <div className="flex justify-center">{page}</div>
        )}
      </>
    ) : (
      <>
        <div className="flex shrink-0 flex-col items-center gap-4" style={{ width: geo.col }}>
          {camera("you")}
          {camera("partner")}
          <div data-testid="doodle-toolbar-box">{barEl}</div>
        </div>
        <div className="flex min-w-0 flex-1 items-start justify-center">
          {done ? lastLook(geo.centre, main.h) : page}
        </div>
      </>
    );

  return (
    <>
      <h1 ref={headingRef} tabIndex={-1} className="sr-only">
        Doodle
      </h1>
      {/* P19: Add picture's file chooser (images only; checked by their bytes, whatever the name or type says). */}
      <input
        ref={fileInput}
        type="file"
        accept="image/png, image/jpeg, image/gif, image/webp"
        className="hidden"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          void placeFile(f);
        }}
      />
      <div
        ref={mainRef}
        data-testid="doodle"
        // (Test-only, e2e.ts: absent in a real build.)
        data-e2e-link={e2eSignals() ? sv.status : undefined}
        className={`relative flex min-h-0 flex-1 ${kind === "phone" ? "mt-4 flex-col gap-3" : "mt-6 items-start justify-center gap-4"}`}
      >
        {ready && body}
      </div>
    </>
  );
}
