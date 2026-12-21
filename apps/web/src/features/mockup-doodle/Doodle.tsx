"use client";
/* eslint-disable react-hooks/refs, react-hooks/immutability, react-hooks/set-state-in-effect, react-hooks/exhaustive-deps, @next/next/no-img-element -- (a mockup: the panel's jumps set state directly, and the drawing lives in refs) */

// MOCKUP (exp/doodle-mockups), round 1: Doodle as you'd have it in a room: the glass bar, the cameras, one shared page
// in a fixed shape (letterboxed in whatever space is left), the toolbar, and a pretend partner ("Partner": the real
// one shows their name) whose pen moves and draws live. Nothing here touches the camera, the microphone or sound.
import {
  Brush,
  Download,
  Eraser,
  ImagePlus,
  LogOut,
  Mic,
  Moon,
  Trash2,
  Undo2,
  Video,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { COLOURS } from "@magnolia/shared";
import { Dialog } from "@/components/ui/Dialog";
import { button, panel } from "@/components/ui/styles";
import { ReadyBox } from "@/features/photobooth/LayoutStep";
import { RoomChip } from "@/features/rooms/RoomChip";
import { ThemeToggle } from "@/features/theme/theme";
import { firstMoment, JUMP_EVENT, useOption, type Moment } from "./options";
import {
  BASE_W,
  hexToHsv,
  hsvToHex,
  PAPERS,
  partnerScript,
  PRESETS,
  render,
  samplePhoto,
  seed,
  SIZES,
  type Hsv,
  type Op,
  type Paper,
  type Pt,
  type StrokeOp,
  type Tool,
} from "./paint";

const PARTNER = "Partner";
const ME = COLOURS.find((c) => c.id === "blue")!;
const THEM = COLOURS.find((c) => c.id === "pink")!;
type Pal = { colour: string; ink: string; tint: string };

type Placing = { src: string; img: CanvasImageSource; x: number; y: number; w: number; h: number };
type Both = { me: boolean; partner: boolean };
const NOBODY: Both = { me: false, partner: false };
type Screen = "start" | "draw" | "done";
type Orient = "row" | "col" | "phone";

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

function useBox<T extends HTMLElement>(): [React.RefObject<T | null>, { w: number; h: number }] {
  const ref = useRef<T>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) =>
      setBox({ w: e!.contentRect.width, h: e!.contentRect.height }),
    );
    ro.observe(el);
    return () => ro.disconnect();
  });
  return [ref, box];
}

const params = () =>
  typeof location === "undefined" ? new URLSearchParams() : new URLSearchParams(location.search);

export function DoodleMockup() {
  const aspect = useOption("aspect");
  // (A new page shape starts the pretend drawing again, at that shape.)
  return <DoodleRoom key={aspect} ratio={aspect === "16:9" ? 16 / 9 : 4 / 3} />;
}

function DoodleRoom({ ratio }: { ratio: number }) {
  const cams = useOption("cams");
  const tools = useOption("tools");
  const sizeLook = useOption("size");
  const wheelLook = useOption("wheel");
  const clearLook = useOption("clear");
  const endLook = useOption("end");
  const startLook = useOption("start");
  const desktop = useMedia("(min-width: 1024px)");

  const [screen, setScreen] = useState<Screen>("draw");
  const [tool, setTool] = useState<Tool>("brush");
  const [colour, setColour] = useState<string>("#2f62d6");
  const [hsv, setHsv] = useState<Hsv>(hexToHsv("#2f62d6"));
  const [size, setSize] = useState(14);
  const [paper, setPaper] = useState<Paper>("white");
  const [wheelOpen, setWheelOpen] = useState(false);
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearAsk, setClearAsk] = useState<Both>(NOBODY);
  const [endAsk, setEndAsk] = useState<Both>(NOBODY);
  const [toast, setToast] = useState<string | null>(null);
  const [, setVersion] = useState(0);
  const bump = () => setVersion((v) => v + 1);
  // The start card's picks (the paper) and Ready.
  const [myPaper, setMyPaper] = useState<Paper>("white");
  const [theirPaper, setTheirPaper] = useState<Paper>("white");
  const [ready, setReady] = useState({ host: false, guest: false });
  const [lastLook, setLastLook] = useState<string | null>(null);

  const frozen = params().get("freeze") === "1";
  const ops = useRef<Op[]>(seed(ratio));
  const script = useRef<StrokeOp[]>(partnerScript(ratio));
  const mine = useRef<StrokeOp | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLCanvasElement | null>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const H = Math.round(BASE_W / ratio);

  // --- The pretend partner: moves to where a stroke starts, draws it, and so on; rests, then starts again ---
  const pt = useRef({
    i: 0,
    n: 0,
    mode: "travel" as "travel" | "draw" | "rest",
    t: 0,
    from: [0.6, 0.5] as Pt,
    pos: [0.6, 0.5] as Pt,
    live: null as StrokeOp | null,
  });
  const step = useCallback((dt: number) => {
    const p = pt.current;
    const s = script.current;
    p.t += dt;
    if (p.mode === "travel") {
      const to = s[p.i]!.pts[0]!;
      const k = Math.min(1, p.t / 420);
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
        ops.current.push(full);
        p.live = null;
        p.i++;
        p.t = 0;
        p.from = p.pos;
        p.mode = p.i >= s.length ? "rest" : "travel";
      }
    } else if (p.t > 5000) {
      // (The show starts again: their live strokes go, the rest stays.)
      ops.current = ops.current.filter((o) => o.kind !== "stroke" || !o.scripted);
      p.i = 0;
      p.t = 0;
      p.mode = "travel";
    }
  }, []);
  const partnerOn = screen === "draw";

  // The drawing loop: every frame, the partner's next bit, then the page.
  useEffect(() => {
    if (!layer.current) layer.current = document.createElement("canvas");
    // ?t=… plays the partner's show that far on first (for screenshots); ?freeze=1 then stops it there.
    const ahead = Number(params().get("t") ?? 0);
    for (let k = 0; k < ahead; k += 16) step(16);
    let last = performance.now();
    let id = 0;
    const frame = (now: number) => {
      const dt = Math.min(64, now - last);
      last = now;
      if (partnerOn && !frozen) step(dt);
      const c = canvas.current;
      if (c) {
        const live = [pt.current.live, mine.current].filter(Boolean) as StrokeOp[];
        render(c, layer.current!, ops.current, PAPERS[paper].colour, live);
      }
      const el = cursor.current;
      if (el) {
        const [x, y] = pt.current.pos;
        el.style.left = `${x * 100}%`;
        el.style.top = `${y * 100}%`;
        const s = pt.current.live ?? script.current[pt.current.i];
        el.dataset.drawing = pt.current.live ? "yes" : "no";
        el.style.setProperty("--pen", s?.colour ?? THEM.colour);
        el.dataset.flip = x > 0.78 ? "yes" : "no";
      }
      id = requestAnimationFrame(frame);
    };
    id = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(id);
  }, [partnerOn, paper, frozen]);

  // --- Pictures: paste (Ctrl/Cmd+V), drop, or Add picture; it lands in the middle with handles until you click away ---
  const placeImage = useCallback(
    (src: string, img: HTMLImageElement | HTMLCanvasElement, iw: number, ih: number) => {
      const ia = iw / ih;
      let w = 0.46;
      let h = (w * ratio) / ia;
      if (h > 0.7) {
        h = 0.7;
        w = (h * ia) / ratio;
      }
      setPlacing({ src, img, x: (1 - w) / 2, y: (1 - h) / 2, w, h });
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
  const commit = useCallback(() => {
    setPlacing((p) => {
      if (p)
        ops.current.push({ kind: "pic", who: "me", img: p.img, x: p.x, y: p.y, w: p.w, h: p.h });
      return null;
    });
    bump();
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

  // --- Undo (your own strokes and pictures only), clear, save ---
  const undo = useCallback(() => {
    for (let k = ops.current.length - 1; k >= 0; k--)
      if (ops.current[k]!.who === "me") {
        ops.current.splice(k, 1);
        break;
      }
    bump();
  }, []);
  const canUndo = ops.current.some((o) => o.who === "me");
  const clearAll = useCallback(() => {
    ops.current = [];
    pt.current = { ...pt.current, i: 0, t: 0, mode: "rest", live: null };
    pt.current.t = 2500;
    setClearAsk(NOBODY);
    setConfirmClear(false);
    say("Cleared for both of you");
    bump();
  }, []);
  const snapshot = useCallback(() => {
    const c = document.createElement("canvas");
    c.width = BASE_W;
    c.height = H;
    render(c, document.createElement("canvas"), ops.current, PAPERS[paper].colour);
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
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = (text: string) => {
    setToast(text);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  };

  const onClear = () => {
    if (clearLook === "confirm") return setConfirmClear(true);
    setClearAsk((a) => ({ ...a, me: !a.me }));
  };
  // Both agree: the pretend partner agrees a moment after you ask.
  useEffect(() => {
    if (clearAsk.me && clearAsk.partner) return clearAll();
    if (!clearAsk.me || frozen) return;
    const id = setTimeout(() => setClearAsk((a) => ({ ...a, partner: true })), 2600);
    return () => clearTimeout(id);
  }, [clearAsk]);
  // Lobby / Finish: the pretend partner waits (so you see the waiting); if they asked first, yours finishes it.
  useEffect(() => {
    if (!(endAsk.me && endAsk.partner)) return;
    if (endLook === "finish") {
      setLastLook(snapshot().toDataURL());
      setScreen("done");
    } else say("Back to the lobby (in the real one)");
    setEndAsk(NOBODY);
  }, [endAsk]);

  // The start card: the pretend partner picks your paper a moment after you, and is Ready a moment after you.
  useEffect(() => {
    if (screen !== "start" || myPaper === theirPaper) return;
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
        pt.current = { ...pt.current, i: 0, t: 0, mode: "travel", live: null };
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

  // --- The moments the panel jumps to ---
  const apply = useCallback(
    (m: Moment) => {
      setWheelOpen(false);
      setPlacing(null);
      setDragOver(false);
      setConfirmClear(false);
      setClearAsk(NOBODY);
      setEndAsk(NOBODY);
      setToast(null);
      setScreen("draw");
      if (m === "wheel") {
        setWheelOpen(true);
        pickHsv({ h: 268, s: 0.62, v: 0.92 });
      } else if (m === "picture") {
        const c = samplePhoto();
        placeImage(c.toDataURL(), c, c.width, c.height);
      } else if (m === "drop") setDragOver(true);
      else if (m === "clear") {
        if (clearLook === "confirm") setConfirmClear(true);
        else setClearAsk({ me: true, partner: false });
      } else if (m === "clear-partner") setClearAsk({ me: false, partner: true });
      else if (m === "lobby") setEndAsk({ me: true, partner: false });
      else if (m === "lobby-partner") setEndAsk({ me: false, partner: true });
      else if (m === "start") {
        setReady({ host: false, guest: false });
        setMyPaper("white");
        setTheirPaper("white");
        setScreen("start");
      } else if (m === "done") {
        setLastLook(snapshot().toDataURL());
        setScreen("done");
      }
    },
    [clearLook, placeImage, snapshot],
  );
  useEffect(() => {
    const m = firstMoment();
    // (Straight in or the start card, as the panel says, unless a moment was asked for.)
    if (!params().get("at") && startLook === "card") apply("start");
    else apply(m);
    const on = (e: Event) => apply((e as CustomEvent<Moment>).detail);
    window.addEventListener(JUMP_EVENT, on);
    return () => window.removeEventListener(JUMP_EVENT, on);
  }, [apply]);

  // --- Keys: B brush, E eraser, Ctrl/Cmd+Z undo, [ and ] the size, Enter places a picture, Esc takes it away ---
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, select, textarea")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        return undo();
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "b") setTool("brush");
      else if (e.key === "e") setTool("eraser");
      else if (e.key === "Enter" && placing) commit();
      else if (e.key === "Escape" && placing) setPlacing(null);
      else if (e.key === "[" || e.key === "]") {
        const k = SIZES.findIndex(([s]) => s >= size);
        const next = SIZES[Math.max(0, Math.min(2, (k < 0 ? 2 : k) + (e.key === "]" ? 1 : -1)))]!;
        setSize(next[0]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, commit, placing, size]);

  const toolbarProps: ToolbarProps = {
    tool,
    setTool,
    colour,
    pickColour,
    hsv,
    pickHsv,
    size,
    setSize,
    sizeLook,
    wheelLook,
    wheelOpen,
    setWheelOpen,
    canUndo,
    undo,
    onClear,
    clearPressed: clearAsk.me,
    onPicture: () => fileInput.current?.click(),
    save,
    endLook,
    endPressed: endAsk.me,
    onEnd: () => setEndAsk((a) => ({ ...a, me: !a.me })),
    opens: tools === "bottom" ? "up" : tools === "left" && desktop ? "right" : "down",
  };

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
    <Chip>
      {endLook === "finish"
        ? `Waiting for ${PARTNER} to finish too`
        : `Waiting for ${PARTNER} to go back to the lobby`}
    </Chip>
  ) : endAsk.partner ? (
    <Chip pal={THEM}>
      {endLook === "finish"
        ? `${PARTNER} has finished drawing`
        : `${PARTNER} wants to go back to the lobby`}
      <button
        type="button"
        className={`${button.secondary} h-8 px-3 py-0`}
        onClick={() => setEndAsk((a) => ({ ...a, me: true }))}
      >
        {endLook === "finish" ? "Finish" : "Lobby"}
      </button>
    </Chip>
  ) : null;

  const page = (
    <Page
      ratio={ratio}
      fitWidth={!desktop && cams !== "corners"}
      canvas={canvas}
      cursor={cursor}
      H={H}
      tool={tool}
      colour={colour}
      size={size}
      mine={mine}
      ops={ops}
      placing={placing}
      setPlacing={setPlacing}
      commit={commit}
      dragOver={dragOver}
      setDragOver={setDragOver}
      onDropFile={placeFile}
      closeWheel={() => setWheelOpen(false)}
      onStroke={bump}
      partnerOn={partnerOn}
      notice={notice}
      toast={toast}
      corners={
        cams === "corners" ? (
          <>
            <div className="absolute top-2.5 left-2.5 w-[17%] max-w-36">
              <Tile who="You" pal={ME} small />
            </div>
            <div className="absolute top-2.5 right-2.5 w-[17%] max-w-36">
              <Tile who={PARTNER} pal={THEM} small />
            </div>
          </>
        ) : null
      }
    />
  );
  const middle =
    screen === "start" ? (
      <StartCard
        mine={myPaper}
        theirs={theirPaper}
        onPick={setMyPaper}
        ready={ready}
        onReady={(r) => setReady((x) => ({ ...x, host: r }))}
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
    ) : (
      page
    );
  const orient: Orient = !desktop ? "phone" : tools === "left" ? "col" : "row";
  const bar = screen === "draw" ? <Toolbar {...toolbarProps} orient={orient} /> : null;
  const toolsFirst = tools === "top" || (tools === "left" && desktop);
  const centre = (
    <div
      className={`flex min-w-0 gap-3 self-stretch ${!desktop && cams !== "corners" && screen === "draw" ? "flex-none" : "min-h-0 flex-1"} ${orient === "col" ? "flex-row" : "flex-col"}`}
    >
      {toolsFirst && bar}
      {middle}
      {!toolsFirst && bar}
    </div>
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
      {desktop ? (
        cams === "side" ? (
          <main className="mt-6 flex min-h-0 flex-1 items-start gap-6">
            <Tile who="You" pal={ME} className="w-[12.5rem] shrink-0" />
            {centre}
            <Tile who={PARTNER} pal={THEM} className="w-[12.5rem] shrink-0" />
          </main>
        ) : cams === "above" ? (
          <main className="mt-6 flex min-h-0 flex-1 flex-col gap-4">
            <div className="flex justify-center gap-5">
              <Tile who="You" pal={ME} className="h-36" wide />
              <Tile who={PARTNER} pal={THEM} className="h-36" wide />
            </div>
            {centre}
          </main>
        ) : (
          <main className="mt-6 flex min-h-0 flex-1">{centre}</main>
        )
      ) : (
        <main className="mt-4 flex min-h-0 flex-1 flex-col gap-3">
          {cams !== "corners" && (
            <div className="flex min-h-24 flex-1 items-center justify-center gap-3">
              <Tile who="You" pal={ME} className="h-full max-h-[calc((100vw-44px)*2/3)]" small />
              <Tile
                who={PARTNER}
                pal={THEM}
                className="h-full max-h-[calc((100vw-44px)*2/3)]"
                small
              />
            </div>
          )}
          {centre}
        </main>
      )}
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
      <Dialog open={confirmClear} onClose={() => setConfirmClear(false)} title="Clear the page?">
        <p className="text-sm text-ink-soft">
          This clears it for both of you, and it can&apos;t be undone. Save it first if you&apos;d
          like to keep it.
        </p>
        <div className="mt-5 flex flex-wrap justify-end gap-3">
          <button type="button" className={button.ghost} onClick={save}>
            <Download aria-hidden className="size-4" /> Save first
          </button>
          <button
            type="button"
            data-autofocus=""
            className={button.secondary}
            onClick={() => setConfirmClear(false)}
          >
            Keep it
          </button>
          <button type="button" className={button.primary} onClick={clearAll}>
            Clear
          </button>
        </div>
      </Dialog>
    </div>
  );
}

// --- The page: the canvas, your strokes, the partner's pen, a picture being placed ---

function Page({
  ratio,
  canvas,
  cursor,
  H,
  tool,
  colour,
  size,
  mine,
  ops,
  placing,
  setPlacing,
  commit,
  dragOver,
  setDragOver,
  onDropFile,
  closeWheel,
  onStroke,
  partnerOn,
  notice,
  toast,
  corners,
  fitWidth,
}: {
  ratio: number;
  canvas: React.RefObject<HTMLCanvasElement | null>;
  cursor: React.RefObject<HTMLDivElement | null>;
  H: number;
  tool: Tool;
  colour: string;
  size: number;
  mine: React.RefObject<StrokeOp | null>;
  ops: React.RefObject<Op[]>;
  placing: Placing | null;
  setPlacing: (p: Placing | null) => void;
  commit: () => void;
  dragOver: boolean;
  setDragOver: (on: boolean) => void;
  onDropFile: (f: File | undefined) => void;
  closeWheel: () => void;
  onStroke: () => void;
  partnerOn: boolean;
  notice: ReactNode;
  toast: string | null;
  corners: ReactNode;
  /** (Phones: the page as wide as the screen, no letterbox; the cameras take what's left.) */
  fitWidth: boolean;
}) {
  const [area, box] = useBox<HTMLDivElement>();
  // Letterboxed: the biggest page of this shape that fits the space left.
  const w = fitWidth ? box.w : Math.max(0, Math.min(box.w, box.h * ratio));
  const h = w / ratio;
  const at = (e: React.PointerEvent): Pt => {
    const r = canvas.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  // Your cursor: a ring the size of your brush.
  const d = Math.max(6, Math.min(120, (size * w) / BASE_W));
  const ring = encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(d) + 4}" height="${Math.ceil(d) + 4}"><circle cx="${(d + 4) / 2}" cy="${(d + 4) / 2}" r="${d / 2}" fill="${tool === "eraser" ? "none" : colour}" fill-opacity="0.35" stroke="#2a2340" stroke-width="1.5"/><circle cx="${(d + 4) / 2}" cy="${(d + 4) / 2}" r="${d / 2 + 1.2}" fill="none" stroke="#fff" stroke-width="1"/></svg>`,
  );
  const half = Math.round((d + 4) / 2);

  return (
    <div
      ref={area}
      className={`relative grid min-w-0 place-items-center rounded-[22px] ${fitWidth ? "flex-none" : "min-h-0 flex-1 bg-secondary/60"}`}
      style={fitWidth ? { height: box.w / ratio } : undefined}
    >
      <div
        className="relative overflow-hidden rounded-[18px] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]"
        style={{ width: w, height: h }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          onDropFile(e.dataTransfer.files[0]);
        }}
      >
        <canvas
          ref={canvas}
          width={BASE_W}
          height={H}
          aria-label="The page you both draw on"
          className="absolute inset-0 size-full touch-none"
          style={{ cursor: `url("data:image/svg+xml,${ring}") ${half} ${half}, crosshair` }}
          onPointerDown={(e) => {
            closeWheel();
            if (placing) return commit();
            e.currentTarget.setPointerCapture(e.pointerId);
            mine.current = {
              kind: "stroke",
              who: "me",
              tool,
              colour,
              size,
              pts: [at(e)],
            };
          }}
          onPointerMove={(e) => {
            const s = mine.current;
            if (!s) return;
            const p = at(e);
            const q = s.pts[s.pts.length - 1]!;
            if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.0012) s.pts.push(p);
          }}
          onPointerUp={() => {
            if (mine.current) ops.current.push(mine.current);
            mine.current = null;
            onStroke();
          }}
          onPointerCancel={() => {
            mine.current = null;
          }}
        />
        {corners && <div className="pointer-events-none absolute inset-0 z-[5]">{corners}</div>}
        {placing && (
          <Placed
            p={placing}
            ratio={ratio}
            onChange={setPlacing}
            onRemove={() => setPlacing(null)}
          />
        )}
        {partnerOn && <PartnerPen el={cursor} />}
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
        {toast && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
            <Chip>{toast}</Chip>
          </div>
        )}
      </div>
    </div>
  );
}

function Chip({ children, pal }: { children: ReactNode; pal?: Pal }) {
  return (
    <span
      role="status"
      className="dd-pop inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-[18px] bg-card px-3.5 py-1.5 text-xs font-bold sm:text-sm shadow-[0_0_0_2px_var(--border),0_3px_0_var(--edge)]"
      style={pal ? { background: pal.tint, color: pal.ink } : undefined}
    >
      {children}
    </span>
  );
}

/** Your partner's pen: a dot in their brush's colour, ringed in their own colour, with their name beside it. */
function PartnerPen({ el }: { el: React.RefObject<HTMLDivElement | null> }) {
  return (
    <div
      ref={el}
      aria-hidden
      className="doodle-pen pointer-events-none absolute z-20"
      style={{ left: "60%", top: "50%" }}
    >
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
  );
}

/** A picture being placed: drag it to move it, a corner to resize it (its shape kept), click away to place it. */
function Placed({
  p,
  ratio,
  onChange,
  onRemove,
}: {
  p: Placing;
  ratio: number;
  onChange: (p: Placing) => void;
  onRemove: () => void;
}) {
  const drag = useRef<{
    kind: "move" | "nw" | "ne" | "sw" | "se";
    x: number;
    y: number;
    p: Placing;
  } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const start = (kind: "move" | "nw" | "ne" | "sw" | "se") => (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { kind, x: e.clientX, y: e.clientY, p };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    const pageEl = box.current?.parentElement;
    if (!d || !pageEl) return;
    const r = pageEl.getBoundingClientRect();
    const dx = (e.clientX - d.x) / r.width;
    const dy = (e.clientY - d.y) / r.height;
    const q = d.p;
    if (d.kind === "move") return onChange({ ...q, x: q.x + dx, y: q.y + dy });
    // Resize from a corner, the opposite one staying put, the picture's shape kept.
    const sx = d.kind.includes("e") ? 1 : -1;
    const w = Math.max(0.06, q.w + sx * dx);
    const h = (w / q.w) * q.h;
    onChange({
      ...q,
      w,
      h,
      x: sx > 0 ? q.x : q.x + q.w - w,
      y: d.kind.includes("s") ? q.y : q.y + q.h - h,
    });
  };
  const end = () => (drag.current = null);
  const handle = (k: "nw" | "ne" | "sw" | "se", cls: string) => (
    <span
      onPointerDown={start(k)}
      onPointerMove={move}
      onPointerUp={end}
      className={`absolute size-4 rounded-[5px] border-2 bg-white ${cls}`}
      style={{
        borderColor: ME.colour,
        cursor: k === "nw" || k === "se" ? "nwse-resize" : "nesw-resize",
      }}
    />
  );
  void ratio;
  return (
    <div
      ref={box}
      className="absolute z-10 touch-none"
      style={{
        left: `${p.x * 100}%`,
        top: `${p.y * 100}%`,
        width: `${p.w * 100}%`,
        height: `${p.h * 100}%`,
      }}
    >
      <img
        src={p.src}
        alt="The picture you're adding"
        draggable={false}
        onPointerDown={start("move")}
        onPointerMove={move}
        onPointerUp={end}
        className="size-full cursor-move select-none"
        style={{ outline: `2.5px solid ${ME.colour}`, outlineOffset: 0 }}
      />
      {handle("nw", "-top-2 -left-2")}
      {handle("ne", "-top-2 -right-2")}
      {handle("sw", "-bottom-2 -left-2")}
      {handle("se", "-right-2 -bottom-2")}
      <div
        className={`absolute left-1/2 flex -translate-x-1/2 items-center gap-1.5 ${p.y > 0.14 ? "-top-12" : "-bottom-12"}`}
      >
        <span className="inline-flex h-9 items-center rounded-full bg-card px-3 text-xs font-bold whitespace-nowrap shadow-[0_0_0_2px_var(--border),0_3px_0_var(--edge)]">
          Drag to move · corners to resize · click away to place it
        </span>
        <button
          type="button"
          aria-label="Take the picture away"
          onClick={onRemove}
          className="grid size-9 place-items-center rounded-full bg-card shadow-[0_0_0_2px_var(--border),0_3px_0_var(--edge)]"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>
    </div>
  );
}

// --- The toolbar ---

interface ToolbarProps {
  tool: Tool;
  setTool: (t: Tool) => void;
  colour: string;
  pickColour: (hex: string) => void;
  hsv: Hsv;
  pickHsv: (v: Hsv) => void;
  size: number;
  setSize: (n: number) => void;
  sizeLook: "three" | "slider";
  wheelLook: "popup" | "inline";
  wheelOpen: boolean;
  setWheelOpen: (on: boolean) => void;
  canUndo: boolean;
  undo: () => void;
  onClear: () => void;
  clearPressed: boolean;
  onPicture: () => void;
  save: () => void;
  endLook: "lobby" | "finish";
  endPressed: boolean;
  onEnd: () => void;
  opens: "up" | "down" | "right";
}

function Toolbar(p: ToolbarProps & { orient: Orient }) {
  const { orient } = p;
  const col = orient === "col";
  const phone = orient === "phone";
  const btn = phone ? "size-[34px]" : "size-10";
  const icon = (
    label: string,
    Icon: typeof Brush,
    onClick: () => void,
    on = false,
    disabled = false,
    keyHint?: string,
  ) => (
    <button
      type="button"
      aria-label={label}
      aria-pressed={on || undefined}
      title={keyHint ? `${label} (${keyHint})` : label}
      disabled={disabled}
      onClick={onClick}
      className={`press grid ${btn} shrink-0 place-items-center rounded-full disabled:opacity-40 ${on ? "bg-foreground text-background" : "bg-secondary text-secondary-foreground"}`}
    >
      <Icon aria-hidden className={phone ? "size-4" : "size-[18px]"} />
    </button>
  );
  const sep = (
    <span
      aria-hidden
      className={
        col
          ? "my-0.5 h-0.5 w-full rounded bg-border"
          : "mx-0.5 w-0.5 self-stretch rounded bg-border"
      }
    />
  );
  const tools = (
    <>
      {icon("Brush", Brush, () => p.setTool("brush"), p.tool === "brush", false, "B")}
      {icon("Eraser", Eraser, () => p.setTool("eraser"), p.tool === "eraser", false, "E")}
    </>
  );
  const dotColour = p.tool === "eraser" ? "var(--muted-foreground)" : p.colour;
  const sizes =
    p.sizeLook === "three" ? (
      <div
        role="group"
        aria-label="Brush size"
        className={`flex items-center ${phone ? "gap-1" : "gap-1"}`}
      >
        {SIZES.map(([s, name], k) => (
          <button
            key={s}
            type="button"
            aria-label={name}
            aria-pressed={p.size === s}
            title={`${name} ( [ and ] )`}
            onClick={() => p.setSize(s)}
            className={`press grid ${phone ? "size-[34px]" : col ? "size-8" : "size-9"} place-items-center rounded-full ${p.size === s ? "bg-foreground" : "bg-secondary"}`}
          >
            <span
              className="rounded-full ring-2 ring-white/80"
              style={{ width: [5, 9, 15][k], height: [5, 9, 15][k], background: dotColour }}
            />
          </button>
        ))}
      </div>
    ) : (
      <label
        className={`flex items-center gap-2 ${col ? "w-full flex-col" : ""}`}
        title="Brush size"
      >
        <span className="sr-only">Brush size</span>
        <span className="grid size-8 shrink-0 place-items-center">
          <span
            className="rounded-full"
            style={{
              width: Math.max(3, size2px(p.size)),
              height: Math.max(3, size2px(p.size)),
              background: dotColour,
            }}
          />
        </span>
        <input
          type="range"
          min={2}
          max={60}
          value={p.size}
          onChange={(e) => p.setSize(Number(e.target.value))}
          className={`doodle-size ${col ? "w-full" : phone ? "w-16" : "w-20"}`}
        />
      </label>
    );
  const custom = !PRESETS.some(([hex]) => hex === p.colour);
  const sw = phone ? "size-[26px]" : col ? "size-[26px]" : "size-6";
  const swatches = (
    <div
      className={`relative ${col ? "grid grid-cols-3 gap-1.5" : phone ? "flex items-center gap-[3px]" : "flex items-center gap-1"}`}
      role="group"
      aria-label="Colours"
    >
      {PRESETS.map(([hex, name]) => (
        <button
          key={hex}
          type="button"
          aria-label={name}
          aria-pressed={p.colour === hex && p.tool === "brush"}
          title={name}
          onClick={() => p.pickColour(hex)}
          className={`${sw} shrink-0 rounded-[7px] shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.14)] dark:shadow-[inset_0_0_0_1.5px_rgb(255_255_255/0.3)] transition-transform hover:scale-110 ${p.colour === hex && p.tool === "brush" ? "ring-[2.5px] ring-foreground ring-offset-2 ring-offset-card" : ""}`}
          style={{ background: hex }}
        />
      ))}
      {!(p.wheelLook === "inline" && col) && (
        <button
          type="button"
          aria-label="More colours"
          aria-expanded={p.wheelOpen}
          title="More colours"
          onClick={() => p.setWheelOpen(!p.wheelOpen)}
          className={`${sw} grid shrink-0 place-items-center rounded-[7px] transition-transform hover:scale-110 ${(custom && p.tool === "brush") || p.wheelOpen ? "ring-[2.5px] ring-foreground ring-offset-2 ring-offset-card" : ""}`}
          style={{ background: RAINBOW }}
        >
          {custom && (
            <span
              className="size-2.5 rounded-full ring-2 ring-white"
              style={{ background: p.colour }}
            />
          )}
        </button>
      )}
      {p.wheelOpen && !(p.wheelLook === "inline" && col) && (
        <div
          className={`absolute z-50 ${p.opens === "up" ? "bottom-full mb-3" : p.opens === "right" ? "top-0 left-full ml-4" : "top-full mt-3"} ${phone ? "-left-1" : p.opens === "right" ? "" : "right-0"}`}
        >
          <div className={`${panel} flex w-[15.5rem] flex-col items-center gap-3 p-4`}>
            <Wheel hsv={p.hsv} onChange={p.pickHsv} px={176} />
            <Brightness hsv={p.hsv} onChange={p.pickHsv} />
            <div className="flex w-full items-center gap-2 text-sm font-bold">
              <span
                className="size-7 rounded-lg shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.14)]"
                style={{ background: p.colour }}
              />
              <span className="font-legible text-ink-soft uppercase">{p.colour}</span>
              <button
                type="button"
                className={`${button.secondary} ml-auto h-8 px-3 py-0`}
                onClick={() => p.setWheelOpen(false)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
  const actions = (
    <>
      {icon("Undo", Undo2, p.undo, false, !p.canUndo, "Ctrl+Z")}
      {icon("Clear the page", Trash2, p.onClear, p.clearPressed)}
      {icon("Add picture", ImagePlus, p.onPicture, false, false, "or paste, or drop it on")}
      {icon("Save as picture", Download, p.save)}
    </>
  );
  const end = (
    <button
      type="button"
      aria-pressed={p.endPressed}
      onClick={p.onEnd}
      className={`${button.secondary} ${phone ? "h-8 px-3 py-0" : "h-10 px-4 py-0"} ${col ? "w-full" : ""} shrink-0`}
    >
      {p.endPressed ? "Not yet" : p.endLook === "finish" ? "Finish" : "Lobby"}
    </button>
  );
  const shell = `${panel} rounded-[22px]`;

  if (phone)
    return (
      <div className={`${shell} flex flex-col gap-2 p-1.5`}>
        <div className="flex items-center justify-between gap-1">
          <div className="flex gap-1">{tools}</div>
          {sizes}
          <div className="flex gap-1">{actions}</div>
        </div>
        <div className="flex items-center justify-between gap-1 px-0.5">
          {swatches}
          {end}
        </div>
      </div>
    );
  if (col)
    return (
      <div
        className={`${shell} flex w-[6.75rem] shrink-0 flex-col items-center gap-2.5 self-start p-2.5`}
      >
        <div className="flex gap-1.5">{tools}</div>
        {sizes}
        {sep}
        {swatches}
        {p.wheelLook === "inline" && (
          <div className="flex w-full flex-col items-center gap-2">
            <Wheel hsv={p.hsv} onChange={p.pickHsv} px={84} />
            <Brightness hsv={p.hsv} onChange={p.pickHsv} thin />
          </div>
        )}
        {sep}
        <div className="grid grid-cols-2 gap-1.5">{actions}</div>
        {sep}
        {end}
      </div>
    );
  return (
    <div className={`${shell} flex items-center justify-between gap-2 px-2.5 py-2`}>
      <div className="flex items-center gap-2">
        <div className="flex gap-1">{tools}</div>
        {sep}
        {sizes}
        {sep}
        {swatches}
      </div>
      <div className="flex items-center gap-2">
        <div className="flex gap-1">{actions}</div>
        {sep}
        {end}
      </div>
    </div>
  );
}

const size2px = (s: number) => Math.round(3 + (s / 60) * 22);
const RAINBOW =
  "conic-gradient(hsl(0 90% 60%), hsl(60 90% 55%), hsl(120 70% 50%), hsl(180 80% 50%), hsl(240 80% 62%), hsl(300 80% 60%), hsl(360 90% 60%))";

/** The colour wheel: round for the colour, out from the middle for how strong. */
function Wheel({ hsv, onChange, px }: { hsv: Hsv; onChange: (v: Hsv) => void; px: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const pick = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    const h = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
    const s = Math.min(1, Math.hypot(dx, dy) / (r.width / 2));
    onChange({ h, s, v: hsv.v < 0.2 ? 1 : hsv.v });
  };
  const a = (hsv.h * Math.PI) / 180;
  return (
    <div
      ref={ref}
      role="slider"
      aria-label="Colour wheel"
      aria-valuenow={Math.round(hsv.h)}
      tabIndex={0}
      className="relative shrink-0 cursor-crosshair touch-none rounded-full shadow-[0_0_0_2px_var(--border)]"
      style={{
        width: px,
        height: px,
        background: `radial-gradient(closest-side, #fff, rgb(255 255 255 / 0)), conic-gradient(${Array.from({ length: 13 }, (_, k) => `hsl(${k * 30} 100% 50%)`).join(",")})`,
      }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        pick(e);
      }}
      onPointerMove={(e) => e.buttons && pick(e)}
    >
      <span className="absolute inset-0 rounded-full bg-black" style={{ opacity: 1 - hsv.v }} />
      <span
        className="absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-[0_0_0_1px_rgb(0_0_0/0.25),0_1px_4px_rgb(0_0_0/0.35)]"
        style={{
          left: `${50 + 50 * hsv.s * Math.sin(a)}%`,
          top: `${50 - 50 * hsv.s * Math.cos(a)}%`,
          background: hsvToHex(hsv),
        }}
      />
    </div>
  );
}

function Brightness({
  hsv,
  onChange,
  thin = false,
}: {
  hsv: Hsv;
  onChange: (v: Hsv) => void;
  thin?: boolean;
}) {
  return (
    <input
      type="range"
      min={0}
      max={100}
      value={Math.round(hsv.v * 100)}
      aria-label="Brightness"
      onChange={(e) => onChange({ ...hsv, v: Number(e.target.value) / 100 })}
      className={`colour-bar w-full cursor-pointer appearance-none rounded-full ${thin ? "doodle-thin h-5" : "h-7"}`}
      style={{
        background: `linear-gradient(to right, #000, ${hsvToHex({ ...hsv, v: 1 })})`,
        ["--here" as string]: hsvToHex(hsv),
      }}
    />
  );
}

// --- The cameras (placeholders with the real tiles' corners: the time, the name tag and its bars, the buttons) ---

function Tile({
  who,
  pal,
  className = "",
  small = false,
  wide = false,
}: {
  who: string;
  pal: Pal;
  className?: string;
  small?: boolean;
  wide?: boolean;
}) {
  return (
    <figure
      className={`halo relative rounded-[22px] bg-card ${wide ? "aspect-[4/3]" : "aspect-[3/4]"} ${small ? "rounded-[16px]" : ""} ${className}`}
      style={{ "--person-color": pal.colour } as CSSProperties}
    >
      <div
        className={`absolute inset-0 grid place-items-center overflow-hidden ${small ? "rounded-[14px]" : "rounded-[20px]"}`}
        style={{
          background: `linear-gradient(160deg, color-mix(in oklch, ${pal.colour} 30%, var(--muted)), var(--muted))`,
        }}
      >
        <span className={`${small ? "text-xl" : "text-4xl"} font-black text-foreground/25`}>
          {who}
        </span>
      </div>
      {!small && (
        <>
          <span className="absolute top-2.5 right-2.5 inline-flex h-8 items-center gap-1.5 rounded-full bg-black/60 px-2.5 text-xs font-bold text-white tabular-nums">
            <Moon aria-hidden className="size-3.5 opacity-80" />
            {who === "You" ? "21:41" : "14:41"}
          </span>
          <span className="absolute right-2.5 bottom-2.5 flex gap-1.5">
            {[Mic, Video].map((Icon, k) => (
              <span
                key={k}
                className="grid size-8 place-items-center rounded-full bg-black/60 text-white"
              >
                <Icon aria-hidden className="size-4" />
              </span>
            ))}
          </span>
        </>
      )}
      <figcaption
        className={`absolute inline-flex items-center gap-1.5 rounded-full bg-[var(--on-video)] font-bold text-[var(--on-video-foreground)] ${small ? "bottom-1.5 left-1.5 h-6 px-2 text-[11px]" : "bottom-2.5 left-2.5 h-8 px-3 text-sm"}`}
      >
        <span className="size-2.5 rounded-full" style={{ background: pal.colour }} />
        {who}
      </figcaption>
    </figure>
  );
}

// --- The start card (an option): the paper, both agree, Ready ---

function StartCard({
  mine,
  theirs,
  onPick,
  ready,
  onReady,
}: {
  mine: Paper;
  theirs: Paper;
  onPick: (p: Paper) => void;
  ready: { host: boolean; guest: boolean };
  onReady: (r: boolean) => void;
}) {
  const agree = mine === theirs;
  return (
    <div className="grid min-h-0 flex-1 place-items-center">
      <section className={`${panel} flex w-full max-w-md flex-col items-center gap-4 p-6`}>
        <h2 className="text-2xl font-extrabold">Doodle</h2>
        <p className="max-w-sm text-center text-sm text-ink-soft">
          Draw on the same page at the same time, as long as you like
        </p>
        <div role="group" aria-label="Paper" className="flex flex-col items-center gap-2">
          <p className="text-sm font-bold text-ink-soft">Paper</p>
          <div className="flex gap-1.5">
            {(Object.keys(PAPERS) as Paper[]).map((k) => {
              const m = k === mine;
              const t = k === theirs;
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={m}
                  data-mine={m || undefined}
                  data-theirs={t || undefined}
                  onClick={() => onPick(k)}
                  className={`press pick-pill relative flex items-center gap-2 rounded-2xl bg-card px-3 py-2.5 text-sm font-bold ${m ? "text-foreground" : "text-ink-soft hover:bg-secondary"}`}
                >
                  <span
                    className="size-5 rounded-md shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.16)] dark:shadow-[inset_0_0_0_1.5px_rgb(255_255_255/0.3)]"
                    style={{ background: PAPERS[k].colour }}
                  />
                  {PAPERS[k].name}
                  {(m || t) && (
                    <span aria-hidden className="absolute top-0 right-0 flex -space-x-1">
                      {m && <Dot c={ME.colour} />}
                      {t && <Dot c={THEM.colour} />}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="h-6" />
        </div>
        <ReadyBox
          you="host"
          ready={ready}
          partnerName={PARTNER}
          onReady={onReady}
          disabled={!agree}
          note={!agree ? "Pick the same paper to start" : undefined}
        />
      </section>
    </div>
  );
}

const Dot = ({ c }: { c: string }) => (
  <span className="size-3 shrink-0 rounded-full ring-2 ring-card" style={{ background: c }} />
);

// --- The last look (an option): after both press Finish ---

function LastLook({
  src,
  onSave,
  onKeep,
  onLobby,
}: {
  src: string | null;
  onSave: () => void;
  onKeep: () => void;
  onLobby: () => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center gap-4">
      <h2 className="text-2xl font-extrabold">Your doodle</h2>
      <div className="relative min-h-0 w-full flex-1">
        {src && (
          <img
            src={src}
            alt="What you drew together"
            className="absolute inset-0 m-auto max-h-full max-w-full rounded-[18px] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]"
          />
        )}
      </div>
      <button type="button" className={`${button.secondary} h-10`} onClick={onSave}>
        <Download aria-hidden className="size-4" /> Save as picture
      </button>
      {/* The owner's pattern: Lobby lilac; the wanted one (Keep drawing, as Again) yellow. */}
      <div className="grid w-80 grid-cols-2 gap-2">
        <button type="button" className={`${button.secondary} h-11 w-full`} onClick={onLobby}>
          Lobby
        </button>
        <button type="button" className={`${button.primary} h-11 w-full`} onClick={onKeep}>
          Keep drawing
        </button>
      </div>
    </div>
  );
}
