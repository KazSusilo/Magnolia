"use client";
/* eslint-disable react-hooks/refs, react-hooks/immutability, react-hooks/set-state-in-effect, react-hooks/exhaustive-deps, @next/next/no-img-element -- (a mockup: the panel's jumps set state directly, and the drawing lives in refs) */

// MOCKUP (exp/doodle-mockups), round 2: Doodle in a room: the glass bar, the cameras as big as the layout allows,
// one shared page (its shape the biggest for the layout unless the panel says otherwise), the controls, and a
// pretend partner ("Partner": the real one shows their name) whose pen moves over the page and draws live.
// Nothing here touches the camera, the microphone or sound.
//
// Locked in after round 1: clear needs both; Finish (both) then a last look; the colour wheel opens from the
// rainbow box.
import { Brush, ImagePlus, LogOut, RotateCw, Trash2, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { COLOURS } from "@magnolia/shared";
import { button } from "@/components/ui/styles";
import { RoomChip } from "@/features/rooms/RoomChip";
import { ThemeToggle } from "@/features/theme/theme";
import { LastLook, StartCard } from "./Cards";
import { askedMoment, firstMoment, JUMP_EVENT, useOption, type Moment } from "./options";
import {
  BASE_W,
  hexToHsv,
  hsvToHex,
  moveOp,
  opBox,
  PAPERS,
  partnerScript,
  render,
  samplePhoto,
  seed,
  SIZES,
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

const PARTNER = "Partner";
const ME = COLOURS.find((c) => c.id === "blue")!;
const THEM = COLOURS.find((c) => c.id === "pink")!;

export const RATIOS = {
  "4:3": 4 / 3,
  "16:10": 16 / 10,
  "3:2": 3 / 2,
  "1:1": 1,
  "16:9": 16 / 9,
} as const;
export type RatioKey = keyof typeof RATIOS;
/** The biggest page for each layout, measured at 1280 × 800 and 1200 × 800 (the panel's note has the numbers):
 * cameras beside with the toolbar above or under, 4:3 (3:2 is bigger at 1280 but smaller at 1200); with the toolbar
 * down the left, 1:1; cameras stacked, 4:3 (a near tie with 3:2 at 1280, clearly bigger at 1200). */
export const BEST: Record<"row" | "left" | "stack", RatioKey> = {
  row: "4:3",
  left: "1:1",
  stack: "4:3",
};

type Placing = {
  src: string;
  img: CanvasImageSource;
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;
};
type Both = { me: boolean; partner: boolean };
const NOBODY: Both = { me: false, partner: false };
type Screen = "start" | "draw" | "done";
type Box = { x0: number; y0: number; x1: number; y1: number };
type View = { s: number; tx: number; ty: number };
type Action =
  | { t: "add"; op: Op }
  | { t: "del"; items: { op: Op; i: number }[] }
  | { t: "move"; ops: Op[]; dx: number; dy: number };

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

// --- The layouts' sizes: the page as big as it can be, then the cameras as big as what's left allows ---

const GAP = 16;
const CAM_MIN = 168;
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

export function geometry(
  kind: Kind,
  W: number,
  H: number,
  bar: { w: number; h: number },
  r: number,
): Geo {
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
  if (kind === "stack") {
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
  const row = kind === "row";
  const extraW = row ? 0 : bar.w + GAP;
  let ph = row ? H - bar.h - GAP : H;
  let pw = ph * r;
  let centre = Math.max(pw, row ? bar.w : 0);
  let camW = Math.min((W - extraW - centre - 2 * GAP) / 2, (H * 3) / 4);
  if (camW < CAM_MIN) {
    camW = CAM_MIN;
    pw = Math.min(pw, W - extraW - 2 * camW - 2 * GAP);
    ph = pw / r;
    centre = Math.max(pw, row ? bar.w : 0);
  }
  return { pw, ph, camW, camH: Math.min((camW * 4) / 3, H), centre, col: 0 };
}

export function DoodleMockup() {
  const cams = useOption("cams");
  const tools = useOption("tools");
  const shape = useOption("shape");
  const ratioKey: RatioKey =
    shape === "best" ? BEST[cams === "stack" ? "stack" : tools === "left" ? "left" : "row"] : shape;
  // (A new page shape starts the pretend drawing again, at that shape.)
  return <DoodleRoom key={ratioKey} ratioKey={ratioKey} />;
}

function DoodleRoom({ ratioKey }: { ratioKey: RatioKey }) {
  const ratio = RATIOS[ratioKey];
  const cams = useOption("cams");
  const tools = useOption("tools");
  const penLook = useOption("pen");
  const startLook = useOption("start");
  const zoomOn = useOption("zoom") === "on";
  const selectOn = useOption("select") === "on";
  const desktop = useMedia("(min-width: 1024px)");
  const kind: Kind = !desktop
    ? "phone"
    : cams === "stack"
      ? "stack"
      : tools === "left"
        ? "col"
        : "row";

  const [screen, setScreen] = useState<Screen>("draw");
  const [tool, setToolState] = useState<Tool>("brush");
  const [colour, setColour] = useState<string>("#2f62d6");
  const [hsv, setHsv] = useState<Hsv>(hexToHsv("#2f62d6"));
  const [size, setSize] = useState(14);
  const [paper, setPaper] = useState<Paper>("white");
  const [pop, setPop] = useState<Popover>(null);
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [clearAsk, setClearAsk] = useState<Both>(NOBODY);
  const [endAsk, setEndAsk] = useState<Both>(NOBODY);
  const [toast, setToast] = useState<{ text: string; theirs?: boolean } | null>(null);
  const [view, setView] = useState<View>({ s: 1, tx: 0, ty: 0 });
  const [sel, setSel] = useState<{ ops: Op[]; box: Box } | null>(null);
  const [, setVersion] = useState(0);
  const bump = () => setVersion((v) => v + 1);
  const [myPaper, setMyPaper] = useState<Paper>("white");
  const [theirPaper, setTheirPaper] = useState<Paper>("white");
  const [ready, setReady] = useState({ host: false, guest: false });
  const [lastLook, setLastLook] = useState<string | null>(null);

  const frozen = params().get("freeze") === "1";
  const H = Math.round(BASE_W / ratio);
  const ops = useRef<Op[]>([]);
  const done = useRef<Action[]>([]);
  const undone = useRef<Action[]>([]);
  const seeded = useRef(false);
  if (!seeded.current) {
    // (First render: the drawing already on the page; your part of it can be undone.)
    seeded.current = true;
    const first = seed(ratio);
    ops.current = first;
    done.current = first.filter((o) => o.who === "me").map((op) => ({ t: "add", op }));
  }
  const script = useRef<StrokeOp[]>(partnerScript(ratio));
  const mine = useRef<StrokeOp | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLCanvasElement | null>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const pageBox = useRef<HTMLDivElement>(null);
  const penLookRef = useRef(penLook);
  penLookRef.current = penLook;

  const [mainRef, main] = useSize<HTMLElement>();
  const [barRef, bar] = useSize<HTMLDivElement>();
  const geo = geometry(kind, main.w, main.h, bar, ratio);
  const { pw, ph } = geo;

  // The panel's note: how big the page would be at each shape, in this window and layout.
  useEffect(() => {
    if (!main.w) return;
    const areas = Object.fromEntries(
      (Object.keys(RATIOS) as RatioKey[]).map((k) => {
        const g = geometry(kind, main.w, main.h, bar, RATIOS[k]);
        return [k, [Math.round(g.pw), Math.round(g.ph)]];
      }),
    );
    const detail = { kind, window: `${innerWidth}×${innerHeight}`, areas, shape: ratioKey };
    mainRef.current?.setAttribute("data-areas", JSON.stringify(detail));
    window.dispatchEvent(new CustomEvent("doodle-areas", { detail }));
  }, [main.w, main.h, bar.w, bar.h, kind, ratioKey]);

  const setTool = (t: Tool) => {
    setToolState(t);
    if (t !== "select") setSel(null);
  };

  // --- History: your own actions only (drawing, a placed picture, moving or deleting a selection) ---
  const apply = (a: Action) => {
    if (a.t === "add") ops.current.push(a.op);
    else if (a.t === "del")
      ops.current = ops.current.filter((o) => !a.items.some((x) => x.op === o));
    else a.ops.forEach((o) => moveOp(o, a.dx, a.dy));
  };
  const unapply = (a: Action) => {
    if (a.t === "add") ops.current = ops.current.filter((o) => o !== a.op);
    else if (a.t === "del")
      for (const { op, i } of a.items) ops.current.splice(Math.min(i, ops.current.length), 0, op);
    else a.ops.forEach((o) => moveOp(o, -a.dx, -a.dy));
  };
  const act = (a: Action, applied = false) => {
    if (!applied) apply(a);
    done.current.push(a);
    undone.current = [];
    bump();
  };
  const undo = useCallback(() => {
    const a = done.current.pop();
    if (!a) return;
    unapply(a);
    undone.current.push(a);
    setSel(null);
    bump();
  }, []);
  const redo = useCallback(() => {
    const a = undone.current.pop();
    if (!a) return;
    apply(a);
    done.current.push(a);
    setSel(null);
    bump();
  }, []);

  // --- The pretend partner: draws its little show, wanders, keeps still (its pen dims), leaves, comes back ---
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
        p.mode = "draw";
        p.t = 0;
        p.n = 1;
        p.live = { ...s[p.i]!, pts: [] };
      }
    } else if (p.mode === "draw") {
      const full = s[p.i]!;
      p.n += dt * 0.14;
      const n = Math.min(full.pts.length, Math.ceil(p.n));
      p.live = { ...full, pts: full.pts.slice(0, n) };
      p.pos = full.pts[n - 1]!;
      if (n >= full.pts.length) {
        // (A copy, so moving it with a selection never changes the next show.)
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
      if (p.t > 2600) ((p.mode = "still"), (p.t = 0));
    } else if (p.mode === "still") {
      if (p.t > 4500) ((p.mode = "away"), (p.t = 0), (p.pos = [1.1, p.pos[1]]));
    } else if (p.t > 2800) {
      ops.current = ops.current.filter((o) => o.kind !== "stroke" || !o.scripted);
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
        const live = [pt.current.live, mine.current].filter(Boolean) as StrokeOp[];
        render(c, layer.current, ops.current, paper, live);
      }
      const el = cursor.current;
      if (el) {
        const p = pt.current;
        el.style.left = `${p.pos[0] * 100}%`;
        el.style.top = `${p.pos[1] * 100}%`;
        const s = p.live ?? script.current[p.i];
        el.style.setProperty("--pen", s?.colour ?? THEM.colour);
        const over = p.mode !== "away";
        const show = penLookRef.current === "over" ? over : !!p.live;
        el.dataset.state = !show ? "hidden" : p.mode === "still" && p.t > 3000 ? "dim" : "on";
        el.dataset.flip = p.pos[0] > 0.78 ? "yes" : "no";
      }
      id = requestAnimationFrame(frame);
    };
    id = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(id);
  }, [partnerOn, paper, frozen]);

  // --- Pictures: paste (Ctrl/Cmd+V), drop, or Add picture; move, resize and turn until you click away ---
  const placeImage = useCallback(
    (src: string, img: HTMLImageElement | HTMLCanvasElement, iw: number, ih: number) => {
      const ia = iw / ih;
      let w = 0.44;
      let h = (w * ratio) / ia;
      if (h > 0.66) {
        h = 0.66;
        w = (h * ia) / ratio;
      }
      setPlacing({ src, img, x: (1 - w) / 2, y: (1 - h) / 2, w, h, rot: 0 });
    },
    [ratio],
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
  const placingRef = useRef(placing);
  placingRef.current = placing;
  const commit = useCallback(() => {
    const p = placingRef.current;
    if (!p) return;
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
    setPlacing(null);
    act({ t: "add", op });
  }, []);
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
    setSel(null);
    pt.current = { ...pt.current, mode: "still", t: 3000, live: null, i: script.current.length };
    setClearAsk(NOBODY);
    say("Cleared for both of you");
    bump();
  };
  const snapshot = useCallback(() => {
    const c = document.createElement("canvas");
    c.width = BASE_W;
    c.height = H;
    render(c, document.createElement("canvas"), ops.current, paper);
    return c;
  }, [H, paper]);
  const save = useCallback(() => {
    snapshot().toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `magnolia-doodle-${new Date().toISOString().slice(0, 10)}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }, "image/png");
    say("Saved as a picture");
  }, [snapshot]);
  const pickPaper = (k: Paper) => {
    setPaper(k);
    setPop(null);
    say(`Switched to ${PAPERS[k].name} for both of you`);
  };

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
  // The start card: the pretend partner picks your paper a moment after you, and is Ready a moment after you.
  useEffect(() => {
    if (screen !== "start" || myPaper === theirPaper || frozen) return;
    const id = setTimeout(() => setTheirPaper(myPaper), 1400);
    return () => clearTimeout(id);
  }, [screen, myPaper, theirPaper]);
  useEffect(() => {
    if (screen !== "start" || !ready.host) return;
    if (ready.guest) {
      const id = setTimeout(() => {
        setPaper(myPaper);
        if (myPaper === "night") pickColour("#ffffff");
        ops.current = [];
        done.current = [];
        undone.current = [];
        pt.current = { ...pt.current, i: 0, t: 0, mode: "travel", live: null, from: [1.04, 0.4] };
        setScreen("draw");
      }, 500);
      return () => clearTimeout(id);
    }
    const id = setTimeout(() => setReady((r) => ({ ...r, guest: true })), 900);
    return () => clearTimeout(id);
  }, [screen, ready]);

  const pickColour = (hex: string) => {
    setColour(hex);
    setHsv(hexToHsv(hex));
    setTool("brush");
  };
  const pickHsv = (v: Hsv) => {
    setHsv(v);
    setColour(hsvToHex(v));
    setTool("brush");
  };

  // --- Zoom (an extra): your own view only; the page stays the same for your partner ---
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
    if (!el || !zoomOn) return;
    const onWheel = (e: WheelEvent) => {
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        zoomAt(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
      } else {
        e.preventDefault();
        setView((v) => clampView({ ...v, tx: v.tx - e.deltaX, ty: v.ty - e.deltaY }));
      }
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomOn, zoomAt, clampView, screen]);
  useEffect(() => {
    if (!zoomOn) setView({ s: 1, tx: 0, ty: 0 });
  }, [zoomOn]);

  // --- The page's pointer: draw, rub out, select and move, pinch or Space-drag to pan ---
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  type Gesture =
    | { kind: "pinch"; d0: number; m0: [number, number]; v0: View }
    | { kind: "pan"; x: number; y: number; v0: View }
    | { kind: "marquee"; box: Box }
    | { kind: "move"; last: Pt; dx: number; dy: number }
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
  const inside = (p: Pt, b: Box) => p[0] >= b.x0 && p[0] <= b.x1 && p[1] >= b.y0 && p[1] <= b.y1;
  const union = (list: Op[]): Box =>
    list
      .map((o) => opBox(o, ratio))
      .reduce((a, b) => ({
        x0: Math.min(a.x0, b.x0),
        y0: Math.min(a.y0, b.y0),
        x1: Math.max(a.x1, b.x1),
        y1: Math.max(a.y1, b.y1),
      }));
  const selectIn = (b: Box) => {
    const n: Box = {
      x0: Math.min(b.x0, b.x1),
      y0: Math.min(b.y0, b.y1),
      x1: Math.max(b.x0, b.x1),
      y1: Math.max(b.y0, b.y1),
    };
    const picked = ops.current.filter((o) => {
      const ob = opBox(o, ratio);
      return ob.x0 >= n.x0 && ob.y0 >= n.y0 && ob.x1 <= n.x1 && ob.y1 <= n.y1;
    });
    if (!picked.length) {
      setSel(null);
      say("Nothing fully inside the box");
    } else setSel({ ops: picked, box: union(picked) });
  };
  const deleteSel = () => {
    if (!sel) return;
    const items = sel.ops
      .map((op) => ({ op, i: ops.current.indexOf(op) }))
      .filter((x) => x.i >= 0)
      .sort((a, b) => a.i - b.i);
    setSel(null);
    act({ t: "del", items });
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    setPop(null);
    if (placing) return commit();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (zoomOn && pointers.current.size === 2) {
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
    if (zoomOn && (space.current || e.button === 1)) {
      gesture.current = { kind: "pan", x: e.clientX, y: e.clientY, v0: view };
      return;
    }
    const p = at(e);
    if (tool === "select") {
      if (sel && inside(p, sel.box)) gesture.current = { kind: "move", last: p, dx: 0, dy: 0 };
      else {
        setSel(null);
        const box = { x0: p[0], y0: p[1], x1: p[0], y1: p[1] };
        gesture.current = { kind: "marquee", box };
        setMarquee(box);
      }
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
    if (g?.kind === "move" && sel) {
      const dx = p[0] - g.last[0];
      const dy = p[1] - g.last[1];
      sel.ops.forEach((o) => moveOp(o, dx, dy));
      g.dx += dx;
      g.dy += dy;
      g.last = p;
      setSel({
        ...sel,
        box: { x0: sel.box.x0 + dx, y0: sel.box.y0 + dy, x1: sel.box.x1 + dx, y1: sel.box.y1 + dy },
      });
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
      if (Math.abs(g.box.x1 - g.box.x0) > 0.01) selectIn(g.box);
      return;
    }
    if (g?.kind === "move") {
      if (sel && (g.dx || g.dy)) act({ t: "move", ops: sel.ops, dx: g.dx, dy: g.dy }, true);
      return;
    }
    if (g) return;
    if (mine.current) act({ t: "add", op: mine.current });
    mine.current = null;
  };

  // --- The moments the panel jumps to ---
  const jumpTo = useCallback(
    (m: Moment) => {
      setPop(null);
      setPlacing(null);
      setDragOver(false);
      setClearAsk(NOBODY);
      setEndAsk(NOBODY);
      setToast(null);
      setSel(null);
      setView({ s: 1, tx: 0, ty: 0 });
      setScreen("draw");
      if (m === "start") {
        setReady({ host: false, guest: false });
        setMyPaper("white");
        setTheirPaper("white");
        setScreen("start");
      } else if (m === "pen-still") {
        pt.current = {
          ...pt.current,
          mode: "still",
          t: 3200,
          live: null,
          pos: [0.64, 0.3],
          i: script.current.length,
        };
      } else if (m === "wheel") {
        setPop("wheel");
        pickHsv({ h: 268, s: 0.62, v: 0.92 });
      } else if (m === "paper") setPop("paper");
      else if (m === "paper-partner") {
        setPaper("cream");
        say(`${PARTNER} switched to Cream`, true);
      } else if (m === "picture") {
        const c = samplePhoto();
        placeImage(c.toDataURL(), c, c.width, c.height);
        setPlacing((p) => (p ? { ...p, rot: -0.14 } : p));
      } else if (m === "drop") setDragOver(true);
      else if (m === "clear") setClearAsk({ me: true, partner: false });
      else if (m === "clear-partner") setClearAsk({ me: false, partner: true });
      else if (m === "finish") setEndAsk({ me: true, partner: false });
      else if (m === "finish-partner") setEndAsk({ me: false, partner: true });
      else if (m === "done") {
        setLastLook(snapshot().toDataURL());
        setScreen("done");
      } else if (m === "zoom") {
        setView({ s: 2, tx: -pw * 0.2, ty: -ph * 0.55 });
      } else if (m === "select") {
        setToolState("select");
        selectIn({ x0: 0.1, y0: 0.25, x1: 0.42, y1: 0.86 });
      } else if (m === "select-partner") {
        setToolState("select");
        pt.current = { ...pt.current, i: 0, t: 0, mode: "travel", live: null };
        ops.current = ops.current.filter((o) => o.kind !== "stroke" || !o.scripted);
        while (pt.current.i < 2) step(16);
        for (let k = 0; k < 900; k += 16) step(16);
        selectIn({ x0: 0.66, y0: 0.0, x1: 1, y1: 0.42 });
      }
    },
    [placeImage, snapshot, pw, ph],
  );
  const pwKnown = pw > 0;
  useEffect(() => {
    if (!pwKnown) return;
    if (!askedMoment()) jumpTo(startLook === "card" ? "start" : "draw");
    else jumpTo(firstMoment());
    const on = (e: Event) => jumpTo((e as CustomEvent<Moment>).detail);
    window.addEventListener(JUMP_EVENT, on);
    return () => window.removeEventListener(JUMP_EVENT, on);
  }, [pwKnown]);

  // --- Keys ---
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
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
      if (zoomOn && mod && (k === "=" || k === "+" || k === "-" || k === "0")) {
        e.preventDefault();
        if (k === "0") return fit();
        return zoomAt(k === "-" ? 0.8 : 1.25, pw / 2, ph / 2);
      }
      if (mod || e.altKey) return;
      if (e.key === " " && zoomOn) {
        space.current = true;
        e.preventDefault();
      } else if (k === "b") setTool("brush");
      else if (k === "e") setTool("eraser");
      else if (k === "s" && selectOn) setTool("select");
      else if (e.key === "Enter" && placing) commit();
      else if (e.key === "Escape") {
        setPlacing(null);
        setSel(null);
      } else if ((e.key === "Delete" || e.key === "Backspace") && sel) deleteSel();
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
  }, [undo, redo, commit, placing, size, sel, zoomOn, selectOn, pw, ph]);

  // --- What's on the page, above the drawing ---
  const notice = clearAsk.me ? (
    <Chip>
      Waiting for {PARTNER} to agree to clear the page
      <button type="button" className="text-ink-soft underline" onClick={() => setClearAsk(NOBODY)}>
        Cancel
      </button>
    </Chip>
  ) : clearAsk.partner ? (
    <Chip pal={THEM}>
      {PARTNER} wants to clear the page
      <button
        type="button"
        className={`${button.secondary} h-8 px-3 py-0`}
        onClick={() => setClearAsk(NOBODY)}
      >
        Keep it
      </button>
      <button
        type="button"
        className={`${button.secondary} h-8 px-3 py-0`}
        onClick={() => setClearAsk((a) => ({ ...a, me: true }))}
      >
        Clear
      </button>
    </Chip>
  ) : endAsk.me ? (
    <Chip>Waiting for {PARTNER} to finish too</Chip>
  ) : endAsk.partner ? (
    <Chip pal={THEM}>
      {PARTNER} has finished drawing
      <button
        type="button"
        className={`${button.secondary} h-8 px-3 py-0`}
        onClick={() => setEndAsk((a) => ({ ...a, me: true }))}
      >
        Finish
      </button>
    </Chip>
  ) : null;

  const d = Math.max(4, Math.min(140, (size * pw * view.s) / BASE_W));
  const ring = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(d) + 4}" height="${Math.ceil(d) + 4}"><circle cx="${(d + 4) / 2}" cy="${(d + 4) / 2}" r="${d / 2}" fill="${tool === "eraser" ? "none" : colour}" fill-opacity="0.35" stroke="#2a2340" stroke-width="1.5"/><circle cx="${(d + 4) / 2}" cy="${(d + 4) / 2}" r="${d / 2 + 1.2}" fill="none" stroke="#fff" stroke-width="1"/></svg>`,
  );
  const half = Math.round((d + 4) / 2);
  const pageCursor =
    tool === "select"
      ? "crosshair"
      : `url("data:image/svg+xml,${ring}") ${half} ${half}, crosshair`;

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
          height={H}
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
            onChange={setPlacing}
            rect={() => canvas.current!.getBoundingClientRect()}
          />
        )}
        {marquee && (
          <div
            className="pointer-events-none absolute border-2 border-dashed"
            style={{
              ...boxStyle(norm(marquee)),
              borderColor: ME.colour,
              background: "rgb(47 98 214 / 0.06)",
            }}
          />
        )}
        {sel && (
          <div className="pointer-events-none absolute" style={boxStyle(sel.box)}>
            <div
              className="absolute -inset-1.5 rounded-md border-2 border-dashed"
              style={{ borderColor: ME.colour }}
            />
          </div>
        )}
        {partnerOn && <PartnerPen el={cursor} />}
      </div>
      {sel && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-3 [&>*]:pointer-events-auto">
          <Chip>
            Drag the box to move it · only what was inside when you picked it moves
            <button
              type="button"
              aria-label="Delete what's selected"
              onClick={deleteSel}
              className={`${button.secondary} h-8 gap-1 px-3 py-0`}
            >
              <Trash2 aria-hidden className="size-4" /> Delete
            </button>
          </Chip>
        </div>
      )}
      {placing && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-3 [&>*]:pointer-events-auto">
          <Chip>
            Drag to move · corners to resize · <RotateCw aria-hidden className="size-3.5" /> to turn
            <button
              type="button"
              className={`${button.primary} h-8 px-3 py-0 text-sm`}
              onClick={commit}
            >
              Place it
            </button>
            <button
              type="button"
              aria-label="Take the picture away"
              onClick={() => setPlacing(null)}
              className="grid size-8 place-items-center rounded-full bg-secondary"
            >
              <X aria-hidden className="size-4" />
            </button>
          </Chip>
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
        <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center px-3 [&>*]:pointer-events-auto">
          {notice}
        </div>
      )}
      {toast && !sel && !placing && (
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
      above={tools !== "bottom"}
      width={kind === "stack" ? geo.col : undefined}
      barRef={barRef}
      hidden={!drawing}
      tool={tool}
      setTool={setTool}
      selectOn={selectOn}
      colour={colour}
      pickColour={pickColour}
      hsv={hsv}
      pickHsv={pickHsv}
      size={size}
      setSize={setSize}
      pop={pop}
      setPop={setPop}
      paper={paper}
      pickPaper={pickPaper}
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
      zoomOn={zoomOn}
      zoom={view.s}
      zoomBy={(f) => zoomAt(f, pw / 2, ph / 2)}
      fit={fit}
    />
  );
  const card =
    screen === "start" ? (
      <StartCard
        mine={myPaper}
        theirs={theirPaper}
        onPick={setMyPaper}
        ready={ready}
        onReady={(r) => setReady((x) => ({ ...x, host: r }))}
        me={ME}
        them={THEM}
        partner={PARTNER}
      />
    ) : screen === "done" ? (
      <LastLook
        src={lastLook}
        onSave={save}
        onKeep={() => setScreen("draw")}
        onLobby={() => {
          say("Back to the lobby (in the real one)");
          setScreen("draw");
        }}
      />
    ) : null;
  // Where the start card and the last look go: the space the toolbar and the page take while drawing.
  const stage = (w: number, h: number) => (
    <div className="grid shrink-0 place-items-center" style={{ width: w, height: h }}>
      {card}
    </div>
  );

  const you = <Tile who="You" pal={ME} w={geo.camW} h={geo.camH} small={geo.camW < 200} />;
  const them = <Tile who={PARTNER} pal={THEM} w={geo.camW} h={geo.camH} small={geo.camW < 200} />;
  let body;
  if (kind === "phone")
    body = (
      <>
        <div className="flex justify-center gap-3">
          {you}
          {them}
        </div>
        {barEl}
        {drawing ? (
          <div className="flex justify-center">{page}</div>
        ) : (
          stage(main.w, bar.h + 12 + ph)
        )}
      </>
    );
  else if (kind === "stack")
    body = (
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
  else
    body = (
      <>
        {you}
        {kind === "col" && barEl}
        <div className="flex shrink-0 flex-col items-center gap-4" style={{ width: geo.centre }}>
          {kind === "row" && tools !== "bottom" && barEl}
          {drawing ? page : stage(geo.centre, main.h)}
          {kind === "row" && tools === "bottom" && barEl}
        </div>
        {them}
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

const norm = (b: Box): Box => ({
  x0: Math.min(b.x0, b.x1),
  y0: Math.min(b.y0, b.y1),
  x1: Math.max(b.x0, b.x1),
  y1: Math.max(b.y0, b.y1),
});
const boxStyle = (b: Box): CSSProperties => ({
  left: `${b.x0 * 100}%`,
  top: `${b.y0 * 100}%`,
  width: `${(b.x1 - b.x0) * 100}%`,
  height: `${(b.y1 - b.y0) * 100}%`,
});

/** Your partner's pen: a dot in their brush's colour, ringed in their own colour, their name beside it. It shows
 * while their pointer is over the page (or only while drawing: the panel), dims after 3 s still, and stays the
 * same size when you zoom. */
function PartnerPen({ el }: { el: React.RefObject<HTMLDivElement | null> }) {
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
          {PARTNER}
        </span>
      </div>
    </div>
  );
}

/** A picture being placed: drag it to move, a corner to resize (round its middle, its shape kept), the round
 * handle to turn it (it clicks to square near 0°, 90°, 180° and 270°); click away or Place it. */
function Placed({
  p,
  onChange,
  rect,
}: {
  p: Placing;
  onChange: (p: Placing) => void;
  rect: () => DOMRect;
}) {
  const drag = useRef<{ kind: "move" | "size" | "turn"; x: number; y: number; p: Placing } | null>(
    null,
  );
  const start = (kind: "move" | "size" | "turn") => (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { kind, x: e.clientX, y: e.clientY, p };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const r = rect();
    const q = d.p;
    const cx = r.left + (q.x + q.w / 2) * r.width;
    const cy = r.top + (q.y + q.h / 2) * r.height;
    if (d.kind === "move")
      return onChange({
        ...q,
        x: q.x + (e.clientX - d.x) / r.width,
        y: q.y + (e.clientY - d.y) / r.height,
      });
    if (d.kind === "size") {
      const f =
        Math.hypot(e.clientX - cx, e.clientY - cy) / Math.max(1, Math.hypot(d.x - cx, d.y - cy));
      const w = Math.max(0.05, q.w * f);
      const h = (q.h * w) / q.w;
      return onChange({ ...q, w, h, x: q.x + q.w / 2 - w / 2, y: q.y + q.h / 2 - h / 2 });
    }
    let a = Math.atan2(e.clientY - cy, e.clientX - cx) + Math.PI / 2;
    const square = Math.round(a / (Math.PI / 2)) * (Math.PI / 2);
    if (Math.abs(a - square) < 0.07) a = square;
    onChange({ ...q, rot: a });
  };
  const end = () => (drag.current = null);
  const on = { onPointerMove: move, onPointerUp: end };
  const corner = (cls: string, cur: string) => (
    <span
      onPointerDown={start("size")}
      {...on}
      className={`absolute size-4 rounded-[5px] border-2 bg-white ${cls}`}
      style={{ borderColor: ME.colour, cursor: cur, transform: "scale(var(--inv))" }}
    />
  );
  return (
    <div
      className="absolute z-10 touch-none"
      style={{
        left: `${p.x * 100}%`,
        top: `${p.y * 100}%`,
        width: `${p.w * 100}%`,
        height: `${p.h * 100}%`,
        transform: `rotate(${p.rot}rad)`,
      }}
    >
      <img
        src={p.src}
        alt="The picture you're adding"
        draggable={false}
        onPointerDown={start("move")}
        {...on}
        className="size-full cursor-move select-none"
        style={{ outline: `2.5px solid ${ME.colour}` }}
      />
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
        aria-label="Turn the picture"
        onPointerDown={start("turn")}
        {...on}
        className="absolute -top-11 left-1/2 grid size-7 -translate-x-1/2 cursor-grab place-items-center rounded-full border-2 bg-white text-[#2a2340]"
        style={{ borderColor: ME.colour }}
      >
        <RotateCw aria-hidden className="size-4" />
      </span>
    </div>
  );
}
