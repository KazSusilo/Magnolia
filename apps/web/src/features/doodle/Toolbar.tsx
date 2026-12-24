"use client";

// #80: carried over from the mockup's Toolbar.tsx (exp/doodle-mockups 38525f7), rounds 4 and 5: the controls under the stacked cameras ("stack") or on a phone. One tap
// for the tools (brush, eraser, select, bucket, colour picker, magic wand), undo and redo; the rest open small
// pop-overs. The colours sit inside the brush's pop-over (locked in round 5): the brush icon has a small badge in the
// colour, and tapping the brush again opens the colours and sizes. Rows: Brush, Eraser, Select, Undo, Redo / Bucket,
// Colour picker, Magic wand, Paper, Zoom / Clear, Add picture, Save, Finish (a phone: the same order in two rows).
// Pop-overs close on a click outside them (a click on the page keeps them open and draws) or Esc. After the owner tried
// part 1 (the mockup's 7a7ea94): Recent as 9 slots from the start, and the eraser's own size (tap it again for its
// sizes; a small badge shows it).
import {
  Brush,
  Download,
  Eraser,
  ImagePlus,
  Maximize2,
  PaintBucket,
  Pipette,
  Redo2,
  SquareDashed,
  StickyNote,
  Trash2,
  Undo2,
  WandSparkles,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useState, type ReactNode, type Ref } from "react";
import { button, panel } from "@/components/ui/styles";
import {
  BRUSH_PRESETS as PRESETS,
  BRUSH_SIZES as SIZES,
  PATTERNS,
  samePaper,
  SIZE_MAX,
  SIZE_MIN,
  TONES,
  type Paper,
  type Pattern,
  type Tone,
} from "@magnolia/shared";
import type { Kind } from "./geometry";
import { EraserBadge } from "./EraserBadge";
import { Brightness, Wheel, type Hsv } from "./parts";

export type { Kind };
export type Tool = "brush" | "eraser" | "bucket" | "picker" | "wand" | "select";
export type Popover = "brush" | "eraser" | "paper" | "zoom" | null;

/** The buttons a part can switch off (shown exactly as the mockup's, but disabled until their part). */
export type Unavailable =
  "select" | "bucket" | "picker" | "wand" | "paper" | "clear" | "picture" | "finish";
/** Part 1: the pixel tools and pictures are part 2's; Paper, Clear and Finish part 3's (they need the agree pop-up). */
export const PART1_OFF: readonly Unavailable[] = [
  "select",
  "bucket",
  "picker",
  "wand",
  "paper",
  "clear",
  "picture",
  "finish",
];
/** #82: part 2 switches on the pixel tools and pictures; Paper, Clear and Finish wait for part 3. */
export const PART2_OFF: readonly Unavailable[] = ["paper", "clear", "finish"];
/** #83: Clear and Paper are on (the requests over the channel); Finish is the room's (switched on with it). */
export const PART3_OFF: readonly Unavailable[] = ["finish"];
/** D11: the title of Clear and Paper while your partner isn't connected (they're disabled). */
export const NEED_PARTNER = "Your partner needs to be here";

export interface ToolbarProps {
  kind: Kind;
  /** A pressed Finish: stays yellow or turns lilac ("Not yet" either way). */
  notYet: "yellow" | "lilac";
  width?: number;
  barRef: Ref<HTMLDivElement>;
  hidden: boolean;
  tool: Tool;
  setTool: (t: Tool) => void;
  colour: string;
  pickColour: (hex: string) => void;
  hsv: Hsv;
  pickHsv: (v: Hsv) => void;
  /** P4: Recent's colours, newest first (shown in 9 slots from the start). */
  recent: string[];
  /** The size of whichever is picked (the brush's or the eraser's own, P5). */
  size: number;
  setSize: (n: number) => void;
  /** The eraser's own size (for its badge and label while another tool is picked). */
  eraserSize: number;
  /** The brush's own size (for its label while the eraser is picked). */
  brushSize: number;
  pop: Popover;
  setPop: (p: Popover) => void;
  paper: Paper;
  /** (What you've asked for, while your partner hasn't agreed yet.) */
  paperAsked: Paper | null;
  /** (Asks your partner: one request, colour and pattern together.) */
  pickPaper: (p: Paper) => void;
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
  onClear: () => void;
  clearPressed: boolean;
  onPicture: () => void;
  save: () => void;
  finishPressed: boolean;
  onFinish: () => void;
  zoom: number;
  zoomBy: (f: number) => void;
  fit: () => void;
  /** What's switched off in this part (shown, disabled). */
  unavailable?: readonly Unavailable[];
  /** #83 D11: your partner isn't connected: Clear, Paper and Finish (P21) are disabled, titled "Your partner needs to be here". */
  needPartner?: boolean;
}

/** P4: # and 6 hex digits (spaces round it ignored): the colour in lower case; anything else null (it changes
 * nothing). (The mockup also took RRGGBB and #RGB; the spec's P4 allows only #RRGGBB.) */
export function parseHex(text: string): string | null {
  const t = text.trim();
  return /^#[0-9a-f]{6}$/i.test(t) ? t.toLowerCase() : null;
}

/** P4: Recent's slots, one row as wide as the 9 boxes above. */
const RECENT_SLOTS = 9;

export function Toolbar({ barRef, ...p }: ToolbarProps) {
  const { kind } = p;
  const phone = kind === "phone";
  const btn = phone ? "size-8" : "size-10";
  const ico = phone ? "size-4" : "size-[18px]";
  const off = (u: Unavailable) => !!p.unavailable?.includes(u);
  const on = (k: Popover) => p.pop === k;
  const toggle = (k: Exclude<Popover, null>) => () => p.setPop(p.pop === k ? null : k);
  const icon = (
    label: string,
    Icon: typeof Brush,
    onClick: () => void,
    opts: { on?: boolean; disabled?: boolean; keys?: string; pop?: Popover; title?: string } = {},
  ) => (
    <button
      type="button"
      aria-label={label}
      aria-pressed={opts.pop ? undefined : opts.on || undefined}
      aria-expanded={opts.pop ? on(opts.pop) : undefined}
      data-pop-toggle={opts.pop ?? undefined}
      title={opts.title ?? (opts.keys ? `${label} (${opts.keys})` : label)}
      disabled={opts.disabled}
      onClick={onClick}
      className={`press relative grid ${btn} shrink-0 place-items-center rounded-full disabled:opacity-40 ${opts.on || (opts.pop && on(opts.pop)) ? "bg-foreground text-background" : "bg-secondary text-secondary-foreground"}`}
    >
      <Icon aria-hidden className={ico} />
    </button>
  );
  // A tool with a pop-over: the first tap picks it, the next opens its pop-over.
  const toolWithPop = (t: Tool, k: Exclude<Popover, null>) => () => {
    if (p.tool !== t) p.setTool(t);
    else toggle(k)();
  };

  const dot = p.tool === "eraser" ? "var(--muted-foreground)" : p.colour;
  // The brush: the icon in the middle, as the others; a small badge in the colour at its bottom right. The first tap
  // picks it, the next opens the colours and sizes.
  const brush = (
    <button
      type="button"
      aria-label={`Brush (${p.colour.toUpperCase()}, size ${p.brushSize})`}
      aria-pressed={p.tool === "brush"}
      aria-expanded={on("brush")}
      data-pop-toggle="brush"
      title="Brush (B): tap again for colours and sizes"
      onClick={toolWithPop("brush", "brush")}
      className={`press relative grid ${btn} shrink-0 place-items-center rounded-full ${p.tool === "brush" || on("brush") ? "bg-foreground text-background" : "bg-secondary text-secondary-foreground"}`}
    >
      <Brush aria-hidden className={ico} />
      <span
        aria-hidden
        data-brush-badge
        className={`absolute ${phone ? "-right-0.5 -bottom-0.5 size-3" : "-right-0.5 -bottom-0.5 size-3.5"} rounded-full shadow-[0_0_0_1.5px_rgb(0_0_0/0.25)] ring-2 ring-card`}
        style={{ background: p.colour }}
      />
    </button>
  );
  // The eraser: its own size. The first tap picks it, the next opens its sizes; a small badge shows how big it rubs
  // (no colour). (Its size shows on the badge whichever tool is picked: the brush's is on its own.)
  const eSize = p.tool === "eraser" ? p.size : p.eraserSize;
  const eraser = (
    <button
      type="button"
      aria-label={`Eraser (size ${eSize})`}
      aria-pressed={p.tool === "eraser"}
      aria-expanded={on("eraser")}
      data-pop-toggle="eraser"
      title="Eraser (E): tap again for its size"
      onClick={toolWithPop("eraser", "eraser")}
      className={`press relative grid ${btn} shrink-0 place-items-center rounded-full ${p.tool === "eraser" || on("eraser") ? "bg-foreground text-background" : "bg-secondary text-secondary-foreground"}`}
    >
      <Eraser aria-hidden className={ico} />
      <EraserBadge size={eSize} phone={phone} />
    </button>
  );
  const bucket = icon("Paint bucket", PaintBucket, () => p.setTool("bucket"), {
    on: p.tool === "bucket",
    keys: "G",
    disabled: off("bucket"),
  });
  const picker = icon("Colour picker", Pipette, () => p.setTool("picker"), {
    on: p.tool === "picker",
    keys: "I",
    disabled: off("picker"),
  });
  const wand = icon("Magic wand", WandSparkles, () => p.setTool("wand"), {
    on: p.tool === "wand",
    keys: "W",
    disabled: off("wand"),
  });
  const select = icon("Select", SquareDashed, () => p.setTool("select"), {
    on: p.tool === "select",
    keys: "S",
    disabled: off("select"),
  });
  const undo = icon("Undo", Undo2, p.undo, { disabled: !p.canUndo, keys: "Ctrl+Z" });
  const redo = icon("Redo", Redo2, p.redo, {
    disabled: !p.canRedo,
    keys: "Ctrl+Shift+Z or Ctrl+Y",
  });
  const paperBtn = icon("Paper", StickyNote, toggle("paper"), {
    pop: "paper",
    disabled: off("paper") || p.needPartner,
    ...(p.needPartner ? { title: NEED_PARTNER } : {}),
  });
  const zoomBtn = icon("Zoom", ZoomIn, toggle("zoom"), {
    pop: "zoom",
    on: p.zoom > 1,
    keys: "Ctrl+wheel or pinch",
  });
  const clear = icon("Clear the page", Trash2, p.onClear, {
    on: p.clearPressed,
    disabled: off("clear") || p.needPartner,
    ...(p.needPartner ? { title: NEED_PARTNER } : {}),
  });
  const picture = icon("Add picture", ImagePlus, p.onPicture, {
    keys: "or paste it, or drop it on the page",
    disabled: off("picture"),
  });
  const saveBtn = icon("Save as picture", Download, p.save);

  const custom = !PRESETS.some(([hex]) => hex === p.colour);
  const ring = "ring-[2.5px] ring-foreground ring-offset-2 ring-offset-card";
  const boxes = (
    <div
      role="group"
      aria-label="Colours"
      className="grid w-full grid-cols-9 items-center justify-items-center gap-[3px]"
    >
      {PRESETS.map(([hex, name]) => (
        <button
          key={hex}
          type="button"
          aria-label={name}
          aria-pressed={p.colour === hex && p.tool !== "eraser"}
          title={name}
          onClick={() => p.pickColour(hex)}
          className={`aspect-square w-full max-w-8 shrink-0 rounded-[7px] shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.14)] transition-transform hover:scale-110 dark:shadow-[inset_0_0_0_1.5px_rgb(255_255_255/0.3)] ${p.colour === hex && p.tool !== "eraser" ? ring : ""}`}
          style={{ background: hex }}
        />
      ))}
      <span
        aria-hidden
        data-rainbow
        title={custom ? p.colour : "Pick from the wheel below"}
        className={`grid aspect-square w-full max-w-8 place-items-center rounded-[7px] ${custom && p.tool !== "eraser" ? ring : ""}`}
        style={{ background: RAINBOW }}
      >
        {custom && (
          <span
            className="size-2.5 rounded-full ring-2 ring-white"
            style={{ background: p.colour }}
          />
        )}
      </span>
    </div>
  );
  const finish = (
    <button
      type="button"
      aria-pressed={p.finishPressed}
      // (Finish needs your partner too, P21; a pressed one can always be taken back.)
      disabled={off("finish") || (p.needPartner && !p.finishPressed)}
      {...(p.needPartner && !p.finishPressed ? { title: NEED_PARTNER } : {})}
      onClick={p.onFinish}
      className={`${p.finishPressed && p.notYet === "lilac" ? button.secondary : button.primary} ${phone ? "h-8" : "h-10"} min-w-0 flex-1 px-2 py-0 text-sm whitespace-nowrap`}
    >
      {p.finishPressed ? "Not yet" : "Finish"}
    </button>
  );

  // --- The pop-overs ---
  const zoomGroup = (
    <div className="flex items-center gap-1.5">
      {icon("Zoom out", ZoomOut, () => p.zoomBy(0.8), { disabled: p.zoom <= 1 })}
      <span className="w-12 text-center text-sm font-bold tabular-nums">
        {Math.round(p.zoom * 100)}%
      </span>
      {icon("Zoom in", ZoomIn, () => p.zoomBy(1.25), { disabled: p.zoom >= 4 })}
      <button
        type="button"
        onClick={p.fit}
        disabled={p.zoom === 1}
        title="Fit the page (Ctrl+0)"
        className={`${button.secondary} h-10 gap-1.5 px-3 py-0 text-sm disabled:opacity-40`}
      >
        <Maximize2 aria-hidden className="size-4" />
        Fit
      </button>
    </div>
  );
  const wheelBits = (px: number) => (
    <>
      <Wheel hsv={p.hsv} onChange={p.pickHsv} px={px} />
      <Brightness hsv={p.hsv} onChange={p.pickHsv} thin={px < 160} />
      <div className="flex w-full items-center gap-2">
        <span
          className="size-8 shrink-0 rounded-lg shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.14)]"
          style={{ background: p.colour }}
        />
        <HexField colour={p.colour} onPick={p.pickColour} />
        <button
          type="button"
          className={`${button.secondary} h-8 shrink-0 px-3 py-0`}
          onClick={() => p.setPop(null)}
        >
          Done
        </button>
      </div>
      <div className="flex w-full flex-col gap-1">
        <span className="text-xs font-bold text-ink-soft">Recent</span>
        <div
          role="group"
          aria-label="Recent colours"
          className="grid w-full grid-cols-9 items-center justify-items-center gap-[3px]"
        >
          {Array.from({ length: RECENT_SLOTS }, (_, i) => {
            const hex = p.recent[i];
            return hex ? (
              <button
                key={`${i}${hex}`}
                type="button"
                aria-label={`Recent colour ${hex}`}
                title={hex}
                onClick={() => p.pickColour(hex)}
                className={`aspect-square w-full max-w-8 shrink-0 rounded-[7px] shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.14)] transition-transform hover:scale-110 dark:shadow-[inset_0_0_0_1.5px_rgb(255_255_255/0.3)] ${p.colour === hex && p.tool !== "eraser" ? ring : ""}`}
                style={{ background: hex }}
              />
            ) : (
              <span
                key={i}
                aria-hidden
                data-recent-empty
                className="aspect-square w-full max-w-8 shrink-0 rounded-[7px] border-[1.5px] border-dashed border-foreground/25"
              />
            );
          })}
        </div>
      </div>
    </>
  );
  const toolName = p.tool === "eraser" ? "Eraser" : "Brush";
  const sizeBits = (
    <>
      <div
        role="group"
        aria-label={`${toolName} sizes`}
        className="grid w-full grid-cols-3 gap-1.5"
      >
        {SIZES.map(([s, name], k) => (
          <button
            key={s}
            type="button"
            aria-pressed={p.size === s}
            title={`${name} (${s})`}
            onClick={() => p.setSize(s)}
            className={`press flex h-12 flex-col items-center justify-center gap-1 rounded-2xl text-xs font-bold ${p.size === s ? "bg-foreground text-background" : "bg-secondary"}`}
          >
            <span
              className="rounded-full shadow-[0_0_0_1.5px_rgb(0_0_0/0.3)] ring-2 ring-white/80"
              style={{ width: [5, 10, 18][k], height: [5, 10, 18][k], background: dot }}
            />
            {name}
          </button>
        ))}
      </div>
      <label className="flex w-full items-center gap-2" title={`${toolName} size`}>
        <span className="sr-only">{toolName} size</span>
        <input
          type="range"
          min={SIZE_MIN}
          max={SIZE_MAX}
          value={p.size}
          onChange={(e) => p.setSize(Number(e.target.value))}
          className="doodle-size min-w-0 flex-1"
        />
        <span className="w-7 shrink-0 text-right text-sm font-bold tabular-nums">{p.size}</span>
      </label>
    </>
  );
  let content: ReactNode = null;
  if (p.pop === "brush")
    content = (
      <div className="flex w-[15.5rem] flex-col items-center gap-2.5">
        {boxes}
        {wheelBits(phone ? 120 : 140)}
        <span aria-hidden className="h-0.5 w-full rounded bg-border" />
        {sizeBits}
      </div>
    );
  else if (p.pop === "eraser")
    content = <div className="flex w-[15.5rem] flex-col items-center gap-2.5">{sizeBits}</div>;
  else if (p.pop === "paper")
    content = <PaperAsk paper={p.paper} asked={p.paperAsked} onAsk={p.pickPaper} />;
  else if (p.pop === "zoom") content = zoomGroup;
  const popAt = phone ? "top-full mt-2 left-1/2 -translate-x-1/2" : "left-full ml-4 bottom-0";
  const popover = content && (
    <div data-pop={p.pop} className={`absolute z-50 ${popAt}`}>
      <div className={`${panel} p-4`}>{content}</div>
    </div>
  );

  const shell = `${panel} relative rounded-[22px]`;
  const hide = p.hidden ? "invisible pointer-events-none absolute" : "";
  const grid5 = "grid grid-cols-5 justify-items-center gap-1";
  const body = phone ? (
    <div className={`${shell} flex w-full flex-col gap-1.5 p-1.5`}>
      <div data-testid="doodle-row" className="flex items-center justify-between">
        {brush}
        {eraser}
        {select}
        {undo}
        {redo}
        {bucket}
        {picker}
        {wand}
        {paperBtn}
        {zoomBtn}
      </div>
      <div data-testid="doodle-row" className="flex items-center gap-1.5">
        {clear}
        {picture}
        {saveBtn}
        {finish}
      </div>
      {popover}
    </div>
  ) : (
    <div className={`${shell} flex flex-col gap-2.5 p-2.5`} style={{ width: p.width }}>
      <div data-testid="doodle-row" className={grid5}>
        {brush}
        {eraser}
        {select}
        {undo}
        {redo}
      </div>
      <div data-testid="doodle-row" className={grid5}>
        {bucket}
        {picker}
        {wand}
        {paperBtn}
        {zoomBtn}
      </div>
      <div data-testid="doodle-row" className="flex items-center gap-1.5">
        {clear}
        {picture}
        {saveBtn}
        {finish}
      </div>
      {popover}
    </div>
  );
  return (
    <div
      ref={barRef}
      data-toolbar
      data-testid="doodle-toolbar"
      className={`${hide} ${phone ? "w-full" : "w-max"} shrink-0`}
    >
      {body}
    </div>
  );
}

/** The hex code: type or paste #RRGGBB (or RRGGBB, or #RGB); a good one is used straight away. */
function HexField({ colour, onPick }: { colour: string; onPick: (hex: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? colour.toUpperCase();
  const bad = draft !== null && parseHex(draft) === null;
  return (
    <label className="relative min-w-0 flex-1">
      <span className="sr-only">Hex code</span>
      <input
        value={text}
        spellCheck={false}
        maxLength={9}
        aria-invalid={bad || undefined}
        aria-describedby={bad ? "doodle-hex-bad" : undefined}
        onChange={(e) => {
          setDraft(e.target.value);
          const hex = parseHex(e.target.value);
          if (hex) onPick(hex);
        }}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        className={`h-8 w-full rounded-lg bg-secondary px-2 font-legible text-sm font-bold uppercase tabular-nums outline-none focus-visible:ring-2 ${bad ? "ring-2 ring-[rgb(229_72_77)]" : "focus-visible:ring-ring"}`}
      />
      {bad && (
        <span
          id="doodle-hex-bad"
          className="absolute top-full left-0 mt-0.5 text-[11px] font-bold whitespace-nowrap text-[rgb(209_52_56)]"
        >
          Use #RRGGBB
        </span>
      )}
    </label>
  );
}

/** The paper pop-over: pick the colour and the pattern, then one request for both (your partner agrees first). */
function PaperAsk({
  paper,
  asked,
  onAsk,
}: {
  paper: Paper;
  asked: Paper | null;
  onAsk: (p: Paper) => void;
}) {
  const [draft, setDraft] = useState<Paper>(asked ?? paper);
  // #83 P21: picking the paper you already have, while yours waits, takes your request back.
  const pick = (d: Paper) => {
    setDraft(d);
    if (asked && samePaper(d, paper)) onAsk(d);
  };
  const same = samePaper(draft, paper);
  const pending = asked && samePaper(draft, asked);
  return (
    <div className="flex w-[15.5rem] flex-col gap-2.5">
      <p className="text-sm font-bold">Paper</p>
      <PaperPicker paper={draft} onPick={pick} />
      <button
        type="button"
        disabled={same || !!pending}
        onClick={() => onAsk(draft)}
        className={`${button.primary} h-10 w-full py-0 text-sm disabled:opacity-40`}
      >
        {pending ? "Asked" : "Change the paper"}
      </button>
    </div>
  );
}

/** White or Night, then Blank, Grid or Lined. */
export function PaperPicker({
  paper,
  onPick,
  theirs,
  dots,
}: {
  paper: Paper;
  onPick: (p: Paper) => void;
  /** (The start card: your partner's pick, shown with their dot.) */
  theirs?: Paper;
  dots?: (mine: boolean, theirs: boolean) => ReactNode;
}) {
  const pill = (on: boolean) =>
    `press relative flex items-center gap-2 rounded-2xl px-2.5 py-2 text-sm font-bold ${on ? "bg-foreground text-background" : "bg-secondary"}`;
  return (
    <div className="flex flex-col gap-1.5">
      <div role="group" aria-label="Paper colour" className="grid grid-cols-2 gap-1.5">
        {(Object.keys(TONES) as Tone[]).map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={paper.tone === t}
            onClick={() => onPick({ ...paper, tone: t })}
            className={pill(paper.tone === t)}
          >
            <PaperSwatch paper={{ tone: t, pattern: "blank" }} />
            {TONES[t].name}
            {dots?.(paper.tone === t, theirs?.tone === t)}
          </button>
        ))}
      </div>
      <div role="group" aria-label="Paper pattern" className="grid grid-cols-3 gap-1.5">
        {(Object.keys(PATTERNS) as Pattern[]).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={paper.pattern === k}
            onClick={() => onPick({ ...paper, pattern: k })}
            className={`${pill(paper.pattern === k)} flex-col gap-1 px-1`}
          >
            <PaperSwatch paper={{ tone: paper.tone, pattern: k }} big />
            {PATTERNS[k]}
            {dots?.(paper.pattern === k, theirs?.pattern === k)}
          </button>
        ))}
      </div>
    </div>
  );
}

export const RAINBOW =
  "conic-gradient(hsl(0 90% 60%), hsl(60 90% 55%), hsl(120 70% 50%), hsl(180 80% 50%), hsl(240 80% 62%), hsl(300 80% 60%), hsl(360 90% 60%))";

export function PaperSwatch({ paper, big = false }: { paper: Paper; big?: boolean }) {
  const t = TONES[paper.tone];
  const step = big ? 6 : 5;
  const lines =
    paper.pattern === "grid"
      ? `linear-gradient(${t.line} 1px, transparent 1px) 0 0 / ${step}px ${step}px, linear-gradient(90deg, ${t.line} 1px, transparent 1px) 0 0 / ${step}px ${step}px, `
      : paper.pattern === "lined"
        ? `linear-gradient(90deg, transparent 4px, ${t.margin} 4px, ${t.margin} 5px, transparent 5px), linear-gradient(${t.line} 1px, transparent 1px) 0 3px / 100% ${step}px, `
        : "";
  return (
    <span
      className={`${big ? "h-6 w-8" : "size-5"} shrink-0 rounded-md shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.16)] dark:shadow-[inset_0_0_0_1.5px_rgb(255_255_255/0.3)]`}
      style={{ background: `${lines}${t.colour}` }}
    />
  );
}
