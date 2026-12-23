"use client";
/* eslint-disable react-hooks/refs -- (a mockup: the toolbar hands its element back for measuring) */

// MOCKUP (exp/doodle-mockups), rounds 4 and 5: the controls under the stacked cameras ("stack") or on a phone. One tap
// for the tools (brush, eraser, select, bucket, colour picker, magic wand), undo and redo; the rest open small
// pop-overs. The colours sit inside the brush's pop-over (locked in round 5): the brush icon has a small badge in the
// colour, and tapping the brush again opens the colours and sizes. Rows: Brush, Eraser, Select, Undo, Redo / Bucket,
// Colour picker, Magic wand, Paper, Zoom / Clear, Add picture, Save, Finish (a phone: the same order in two rows).
// Pop-overs close on a click outside them (a click on the page keeps them open and draws) or Esc.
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
  PATTERNS,
  PRESETS,
  samePaper,
  SIZE_MAX,
  SIZES,
  TONES,
  type Hsv,
  type Paper,
  type Pattern,
  type Tone,
  type Tool,
} from "./paint";
import { Brightness, Wheel } from "./parts";

export type Kind = "stack" | "phone";
export type Popover = "brush" | "eraser" | "paper" | "zoom" | null;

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
  recent: string[];
  /** (After round 8: 0, today's row, hidden until used; or 9 slots shown from the start, the presets' width.) */
  recentSlots: number;
  /** The size of whichever is picked (the brush's or the eraser's own). */
  size: number;
  setSize: (n: number) => void;
  /** The eraser's own size (for its badge while another tool is picked). */
  eraserSize: number;
  /** (Round 9b: how its badge shows the size.) */
  eraserBadge: "steps" | "number" | "scale";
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
}

/** #RRGGBB (or RRGGBB, or #RGB), spaces ignored: the colour in lower case, or null. */
export function parseHex(text: string): string | null {
  const t = text.trim().replace(/^#/, "");
  if (/^[0-9a-f]{6}$/i.test(t)) return `#${t.toLowerCase()}`;
  if (/^[0-9a-f]{3}$/i.test(t)) return `#${[...t.toLowerCase()].map((c) => c + c).join("")}`;
  return null;
}

export function Toolbar(p: ToolbarProps) {
  const { kind } = p;
  const phone = kind === "phone";
  const btn = phone ? "size-8" : "size-10";
  const ico = phone ? "size-4" : "size-[18px]";
  const on = (k: Popover) => p.pop === k;
  const toggle = (k: Exclude<Popover, null>) => () => p.setPop(p.pop === k ? null : k);
  const icon = (
    label: string,
    Icon: typeof Brush,
    onClick: () => void,
    opts: { on?: boolean; disabled?: boolean; keys?: string; pop?: Popover } = {},
  ) => (
    <button
      type="button"
      aria-label={label}
      aria-pressed={opts.pop ? undefined : opts.on || undefined}
      aria-expanded={opts.pop ? on(opts.pop) : undefined}
      data-pop-toggle={opts.pop ?? undefined}
      title={opts.keys ? `${label} (${opts.keys})` : label}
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
  // The eraser (after round 8): its own size. The first tap picks it, the next opens its sizes; a small badge shows
  // how big it rubs (no colour). (Its size shows on the badge whichever tool is picked: the brush's is on its own.)
  const eSize = p.tool === "eraser" ? p.size : p.eraserSize;
  // Round 9b: the badge, colourless, at the brush badge's place and with its edge (the two read as a pair). Three
  // looks to pick from: a dot in 3 clear steps (slider values go to the nearest), the size as a number, or a ring
  // that grows from a size you can see.
  const step = eSize <= 10 ? 0 : eSize <= 30 ? 1 : 2;
  const badgeEdge = "shadow-[0_0_0_1.5px_rgb(0_0_0/0.25)] ring-2 ring-card";
  const badgeBox = phone ? "size-3" : "size-3.5";
  const eraserBadge =
    p.eraserBadge === "number" ? (
      <span
        aria-hidden
        data-eraser-badge="number"
        className={`absolute -right-1.5 -bottom-1 grid ${phone ? "h-3.5 min-w-3.5 text-[8px]" : "h-4 min-w-4 text-[9px]"} place-items-center rounded-full bg-card px-[3px] leading-none font-extrabold text-foreground tabular-nums ${badgeEdge}`}
      >
        {eSize}
      </span>
    ) : p.eraserBadge === "scale" ? (
      <span
        aria-hidden
        data-eraser-badge="scale"
        className={`absolute rounded-full border-[2.5px] border-foreground/75 bg-card ${badgeEdge}`}
        style={(() => {
          // (From 9 px, so even the smallest is plain to see, to 17 px; centred on the brush badge's middle.)
          const d = Math.round((phone ? 8 : 9) + (eSize / SIZE_MAX) * (phone ? 6 : 8));
          const c = phone ? 4 : 5;
          return { width: d, height: d, right: c - d / 2 - 2, bottom: c - d / 2 - 2 };
        })()}
      />
    ) : (
      <span
        aria-hidden
        data-eraser-badge="steps"
        className={`absolute -right-0.5 -bottom-0.5 grid ${badgeBox} place-items-center rounded-full bg-card ${badgeEdge}`}
      >
        <span
          className="rounded-full bg-foreground/75"
          style={{ width: (phone ? [5, 7, 9] : [6, 8.5, 11])[step], height: (phone ? [5, 7, 9] : [6, 8.5, 11])[step] }}
        />
      </span>
    );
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
      {eraserBadge}
    </button>
  );
  const bucket = icon("Paint bucket", PaintBucket, () => p.setTool("bucket"), {
    on: p.tool === "bucket",
    keys: "G",
  });
  const picker = icon("Colour picker", Pipette, () => p.setTool("picker"), {
    on: p.tool === "picker",
    keys: "I",
  });
  const wand = icon("Magic wand", WandSparkles, () => p.setTool("wand"), {
    on: p.tool === "wand",
    keys: "W",
  });
  const select = icon("Select", SquareDashed, () => p.setTool("select"), {
    on: p.tool === "select",
    keys: "S",
  });
  const undo = icon("Undo", Undo2, p.undo, { disabled: !p.canUndo, keys: "Ctrl+Z" });
  const redo = icon("Redo", Redo2, p.redo, {
    disabled: !p.canRedo,
    keys: "Ctrl+Shift+Z or Ctrl+Y",
  });
  const paperBtn = icon("Paper", StickyNote, toggle("paper"), { pop: "paper" });
  const zoomBtn = icon("Zoom", ZoomIn, toggle("zoom"), {
    pop: "zoom",
    on: p.zoom > 1,
    keys: "Ctrl+wheel or pinch",
  });
  const clear = icon("Clear the page", Trash2, p.onClear, { on: p.clearPressed });
  const picture = icon("Add picture", ImagePlus, p.onPicture, {
    keys: "or paste it, or drop it on the page",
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
      {p.recentSlots > 0 ? (
        <div className="flex w-full flex-col gap-1">
          <span className="text-xs font-bold text-ink-soft">Recent</span>
          <div
            role="group"
            aria-label="Recent colours"
            className="grid w-full grid-cols-9 items-center justify-items-center gap-[3px]"
          >
            {Array.from({ length: p.recentSlots }, (_, i) => {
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
      ) : (
        p.recent.length > 0 && (
          <div className="flex w-full items-center gap-1.5">
            <span className="text-xs font-bold text-ink-soft">Recent</span>
            {p.recent.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`Recent colour ${hex}`}
                title={hex}
                onClick={() => p.pickColour(hex)}
                className={`size-6 rounded-md shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.14)] ${p.colour === hex ? ring : ""}`}
                style={{ background: hex }}
              />
            ))}
          </div>
        )
      )}
    </>
  );
  const toolName = p.tool === "eraser" ? "Eraser" : "Brush";
  const sizeBits = (
    <>
      <div role="group" aria-label={`${toolName} sizes`} className="grid w-full grid-cols-3 gap-1.5">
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
          min={1}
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
  // (On a phone, the paper pop-over opens from More.)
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
      <div className="flex items-center justify-between">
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
      <div className="flex items-center gap-1.5">
        {clear}
        {picture}
        {saveBtn}
        {finish}
      </div>
      {popover}
    </div>
  ) : (
    <div className={`${shell} flex flex-col gap-2.5 p-2.5`} style={{ width: p.width }}>
      <div className={grid5}>
        {brush}
        {eraser}
        {select}
        {undo}
        {redo}
      </div>
      <div className={grid5}>
        {bucket}
        {picker}
        {wand}
        {paperBtn}
        {zoomBtn}
      </div>
      <div className="flex items-center gap-1.5">
        {clear}
        {picture}
        {saveBtn}
        {finish}
      </div>
      {popover}
    </div>
  );
  return (
    <div ref={p.barRef} data-toolbar className={`${hide} ${phone ? "w-full" : "w-max"} shrink-0`}>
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
        className={`h-8 w-full rounded-lg bg-secondary px-2 font-legible text-sm font-bold uppercase tabular-nums outline-none focus-visible:ring-2 ${bad ? "ring-2 ring-[#e5484d]" : "focus-visible:ring-ring"}`}
      />
      {bad && (
        <span
          id="doodle-hex-bad"
          className="absolute top-full left-0 mt-0.5 text-[11px] font-bold whitespace-nowrap text-[#d13438]"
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
  const same = samePaper(draft, paper);
  const pending = asked && samePaper(draft, asked);
  return (
    <div className="flex w-[15.5rem] flex-col gap-2.5">
      <p className="text-sm font-bold">Paper</p>
      <PaperPicker paper={draft} onPick={setDraft} />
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
