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
import { BRUSH_PRESETS, BRUSH_SIZES, DOODLE_H, DOODLE_W, INK, type Pt } from "@magnolia/shared";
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
import { geometry, type Kind } from "./geometry";
import { Pen } from "./Pen";
import { e2eSignals } from "./e2e";
import { Chip, hexToHsv, hsvToHex, type Hsv } from "./parts";
import { PART1_OFF, Toolbar, type Popover, type Tool } from "./Toolbar";
import type { DoodleSyncLike, DoodleView, Ink, PageEngineLike } from "./types";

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

type View = { s: number; tx: number; ty: number };
type Gesture =
  | { kind: "pinch"; d0: number; m0: [number, number]; v0: View }
  | { kind: "pan"; x: number; y: number; v0: View }
  | null;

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
}: DoodleProps) {
  const ME = colours.mine;
  const THEM = colours.theirs;
  /** "Partner" on a tag, or their name. */
  const tag = partnerName || "Partner";
  const desktop = useMedia("(min-width: 1024px)");
  const kind: Kind = desktop ? "stack" : "phone";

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
  const [toast, setToast] = useState<string | null>(null);
  const [view, setView] = useState<View>({ s: 1, tx: 0, ty: 0 });

  const canvas = useRef<HTMLCanvasElement>(null);
  const pageBox = useRef<HTMLDivElement>(null);
  const [mainRef, main] = useSize<HTMLDivElement>();
  const [barRef, bar] = useSize<HTMLDivElement>();
  const geo = geometry(kind, main.w, main.h, bar);
  const { pw, ph } = geo;
  const ready = main.w > 0;

  // --- The page: the sync's view, drawn by the engine (one update at a time; the latest wins) ---
  const paintRef = useRef<() => void>(() => {});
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
          if (canvas.current) engine.drawTo(canvas.current);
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
  }, [sync, engine]);
  // (The canvas comes once the room's area is measured: drawn then.)
  useEffect(() => {
    if (ready) paintRef.current();
  }, [ready]);

  const remember = (hex: string) => {
    if (!isPreset(hex)) setRecent((r) => [hex, ...r.filter((x) => x !== hex)].slice(0, RECENT));
  };
  const setTool = useCallback(
    (t: Tool) => {
      setToolState(t);
      // (A size pop-over belongs to its tool: switching closes it.)
      if (t !== tool) setPop((k) => (k === "brush" || k === "eraser" ? null : k));
    },
    [tool],
  );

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
  const save = useCallback(() => {
    void engine.savePng().then((blob) => {
      saveFileInBrowser(blob, `magnolia-doodle-${today()}.png`);
      say(`Saved as a picture (${DOODLE_W}×${DOODLE_H})`);
    });
  }, [engine, say]);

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

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = at(e);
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
    // (Part 2's tools draw nothing yet; P10: with 300 of yours waiting, the tools wait.)
    if (tool !== "brush" && tool !== "eraser") return;
    if (sv.waitingFull) return;
    stroke.current = { tool, colour, last: p };
    sync.startStroke(tool, colour, size, p);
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
        if (canRedo) sync.redo();
        return;
      }
      if (mod && k === "z") {
        e.preventDefault();
        if (canUndo) sync.undo();
        return;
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
      // (G, S, I and W pick part 2's tools, switched off in part 1.)
      else if (e.key === "[" || e.key === "]") {
        const i = BRUSH_SIZES.findIndex(([s]) => s >= size);
        const next =
          BRUSH_SIZES[
            Math.max(
              0,
              Math.min(BRUSH_SIZES.length - 1, (i < 0 ? 2 : i) + (e.key === "]" ? 1 : -1)),
            )
          ]!;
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
  }, [sync, canUndo, canRedo, size, setSize, setTool, pop, pw, ph, zoomAt]);

  // --- What's on the page, above the drawing: the lines the mockup never needed (D11) ---
  const small = `${button.primary} h-8 px-3 py-0 text-sm`;
  const notices = [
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
    sv.waitingFull ? <Chip key="waiting">Waiting for your partner to come back</Chip> : null,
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
  const half = Math.round((d + 4) / 2);
  const pageCursor = `url("data:image/svg+xml,${ring}") ${half} ${half}, crosshair`;

  const page = (
    <div
      ref={pageBox}
      data-page-box
      className="relative shrink-0 overflow-hidden rounded-[18px] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]"
      style={{ width: pw, height: ph }}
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
        <Pen pointer={sv.pointer} name={tag} ring={THEM.colour} ink={THEM.ink} now={now} />
      </div>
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
      {notice && (
        <div
          data-chip
          className="pointer-events-none absolute inset-x-0 top-3 flex justify-center px-3 [&_button]:pointer-events-auto"
        >
          {notice}
        </div>
      )}
      {toast && (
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
      hidden={false}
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
      pickPaper={() => {}}
      paperAsked={null}
      canUndo={sv.canUndo}
      canRedo={sv.canRedo}
      undo={() => sync.undo()}
      redo={() => sync.redo()}
      onClear={() => {}}
      clearPressed={false}
      onPicture={() => {}}
      save={save}
      finishPressed={false}
      onFinish={() => {}}
      zoom={view.s}
      zoomBy={(f) => zoomAt(f, pw / 2, ph / 2)}
      fit={fit}
      unavailable={PART1_OFF}
    />
  );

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
        <div data-testid="doodle-toolbar-box">{barEl}</div>
        <div className="flex justify-center">{page}</div>
      </>
    ) : (
      <>
        <div className="flex shrink-0 flex-col items-center gap-4" style={{ width: geo.col }}>
          {camera("you")}
          {camera("partner")}
          <div data-testid="doodle-toolbar-box">{barEl}</div>
        </div>
        <div className="flex min-w-0 flex-1 items-start justify-center">{page}</div>
      </>
    );

  return (
    <>
      <h1 ref={headingRef} tabIndex={-1} className="sr-only">
        Doodle
      </h1>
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
