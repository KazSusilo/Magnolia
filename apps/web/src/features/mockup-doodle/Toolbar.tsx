"use client";
/* eslint-disable react-hooks/refs -- (a mockup: the toolbar hands its element back for measuring) */

// MOCKUP (exp/doodle-mockups), round 3: the controls under the stacked cameras ("stack") or in two rows on a phone.
// The most used are one tap away (brush, eraser, bucket, select, undo, redo, the colours); the rest are icons that
// open a small pop-over, like the colour wheel: brush size, paper, zoom (and, on a phone, a ⋯ with clear, add a
// picture and save). Pop-overs close on a click outside them (a click on the page keeps them open and draws) or Esc.
import {
  Brush,
  Download,
  Ellipsis,
  Eraser,
  ImagePlus,
  Maximize2,
  PaintBucket,
  Redo2,
  SquareDashed,
  StickyNote,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useState, type ReactNode, type Ref } from "react";
import { button, panel } from "@/components/ui/styles";
import {
  PATTERNS,
  PRESETS,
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
export type Popover = "wheel" | "size" | "paper" | "zoom" | "more" | null;

export interface ToolbarProps {
  kind: Kind;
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
  size: number;
  setSize: (n: number) => void;
  pop: Popover;
  setPop: (p: Popover) => void;
  paper: Paper;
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
  /** "Page 1600×1200, shown at 880×660 on this screen". */
  pageNote: string;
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
  const btn = phone ? "size-[34px]" : "size-10";
  const ico = phone ? "size-4" : "size-[18px]";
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
      aria-expanded={opts.pop ? p.pop === opts.pop : undefined}
      data-pop-toggle={opts.pop ?? undefined}
      title={opts.keys ? `${label} (${opts.keys})` : label}
      disabled={opts.disabled}
      onClick={onClick}
      className={`press grid ${btn} shrink-0 place-items-center rounded-full disabled:opacity-40 ${opts.on || (opts.pop && p.pop === opts.pop) ? "bg-foreground text-background" : "bg-secondary text-secondary-foreground"}`}
    >
      <Icon aria-hidden className={ico} />
    </button>
  );
  const toggle = (k: Exclude<Popover, null>) => () => p.setPop(p.pop === k ? null : k);

  const brush = icon("Brush", Brush, () => p.setTool("brush"), {
    on: p.tool === "brush",
    keys: "B",
  });
  const eraser = icon("Eraser", Eraser, () => p.setTool("eraser"), {
    on: p.tool === "eraser",
    keys: "E",
  });
  const bucket = icon("Paint bucket", PaintBucket, () => p.setTool("bucket"), {
    on: p.tool === "bucket",
    keys: "G",
  });
  const select = icon("Select", SquareDashed, () => p.setTool("select"), {
    on: p.tool === "select",
    keys: "S",
  });
  // The size icon shows the brush's size (and colour).
  const dot = p.tool === "eraser" ? "var(--muted-foreground)" : p.colour;
  const d = Math.round(4 + (16 * Math.sqrt(p.size)) / Math.sqrt(SIZE_MAX));
  const sizeBtn = (
    <button
      type="button"
      aria-label={`Brush size (${p.size})`}
      aria-expanded={p.pop === "size"}
      data-pop-toggle="size"
      title="Brush size ([ and ] step)"
      onClick={toggle("size")}
      className={`press grid ${btn} shrink-0 place-items-center rounded-full ${p.pop === "size" ? "bg-foreground" : "bg-secondary"}`}
    >
      <span
        className="rounded-full shadow-[0_0_0_1.5px_rgb(0_0_0/0.3)] ring-2 ring-white/80"
        style={{ width: d, height: d, background: dot }}
      />
    </button>
  );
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
  const more = icon("More", Ellipsis, toggle("more"), { pop: "more" });

  const custom = !PRESETS.some(([hex]) => hex === p.colour);
  const ring = "ring-[2.5px] ring-foreground ring-offset-2 ring-offset-card";
  const colours = (
    <div
      role="group"
      aria-label="Colours"
      className={
        phone
          ? "flex shrink-0 items-center gap-[3px]"
          : "grid grid-cols-9 items-center justify-items-center gap-[3px]"
      }
    >
      {PRESETS.map(([hex, name]) => (
        <button
          key={hex}
          type="button"
          aria-label={name}
          aria-pressed={p.colour === hex && p.tool !== "eraser"}
          title={name}
          onClick={() => p.pickColour(hex)}
          className={`${phone ? "size-[26px]" : "aspect-square w-full max-w-8"} shrink-0 rounded-[7px] shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.14)] transition-transform hover:scale-110 dark:shadow-[inset_0_0_0_1.5px_rgb(255_255_255/0.3)] ${p.colour === hex && p.tool !== "eraser" ? ring : ""}`}
          style={{ background: hex }}
        />
      ))}
      <button
        type="button"
        aria-label="More colours"
        aria-expanded={p.pop === "wheel"}
        data-pop-toggle="wheel"
        title="More colours"
        onClick={toggle("wheel")}
        className={`${phone ? "size-[26px]" : "aspect-square w-full max-w-8"} grid shrink-0 place-items-center rounded-[7px] transition-transform hover:scale-110 ${(custom && p.tool !== "eraser") || p.pop === "wheel" ? ring : ""}`}
        style={{ background: RAINBOW }}
      >
        {custom && (
          <span
            className="size-2.5 rounded-full ring-2 ring-white"
            style={{ background: p.colour }}
          />
        )}
      </button>
    </div>
  );
  const finish = (
    <button
      type="button"
      aria-pressed={p.finishPressed}
      onClick={p.onFinish}
      className={`${button.primary} ${phone ? "h-[34px] px-3 text-sm" : "h-10 flex-1 px-4 text-sm"} min-w-0 shrink-0 py-0`}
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
      {icon("Fit the page", Maximize2, p.fit, { disabled: p.zoom === 1, keys: "Ctrl+0" })}
    </div>
  );
  let content: ReactNode = null;
  if (p.pop === "wheel")
    content = (
      <div className="flex w-[15.5rem] flex-col items-center gap-3">
        <Wheel hsv={p.hsv} onChange={p.pickHsv} px={168} />
        <Brightness hsv={p.hsv} onChange={p.pickHsv} />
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
        {p.recent.length > 0 && (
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
        )}
      </div>
    );
  else if (p.pop === "size")
    content = (
      <div className="flex w-[15rem] flex-col gap-3">
        <p className="text-sm font-bold">Brush size</p>
        <div role="group" aria-label="Brush sizes" className="grid grid-cols-3 gap-1.5">
          {SIZES.map(([s, name], k) => (
            <button
              key={s}
              type="button"
              aria-pressed={p.size === s}
              title={`${name} (${s})`}
              onClick={() => p.setSize(s)}
              className={`press flex h-14 flex-col items-center justify-center gap-1 rounded-2xl text-xs font-bold ${p.size === s ? "bg-foreground text-background" : "bg-secondary"}`}
            >
              <span
                className="rounded-full shadow-[0_0_0_1.5px_rgb(0_0_0/0.3)] ring-2 ring-white/80"
                style={{ width: [6, 12, 22][k], height: [6, 12, 22][k], background: dot }}
              />
              {name}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2" title="Brush size">
          <span className="sr-only">Brush size</span>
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
        <p className="text-xs text-ink-soft">
          In the page&apos;s own pixels (1 to {SIZE_MAX} on a 1600 wide page)
        </p>
      </div>
    );
  else if (p.pop === "paper")
    content = (
      <div className="flex w-[15.5rem] flex-col gap-2.5">
        <p className="text-sm font-bold">Paper, for both of you</p>
        <PaperPicker paper={p.paper} onPick={p.pickPaper} />
        <p className="text-xs text-ink-soft">Switching keeps everything you&apos;ve drawn</p>
      </div>
    );
  else if (p.pop === "zoom")
    content = (
      <div className="flex flex-col gap-2">
        <p className="text-sm font-bold">Zoom, on your screen only</p>
        {zoomGroup}
        <p className="text-xs text-ink-soft">Ctrl+wheel or pinch · Space+drag to move</p>
        <p className="text-xs text-ink-soft tabular-nums">{p.pageNote}</p>
      </div>
    );
  else if (p.pop === "more")
    content = (
      <div className="flex flex-col gap-2.5">
        {zoomGroup}
        <p className="text-xs text-ink-soft tabular-nums">{p.pageNote}</p>
        <div className="grid grid-cols-3 gap-1.5 text-xs font-bold">
          {(
            [
              [clear, "Clear"],
              [picture, "Picture"],
              [saveBtn, "Save"],
            ] as const
          ).map(([b, name]) => (
            <span key={name} className="flex flex-col items-center gap-1">
              {b}
              {name}
            </span>
          ))}
        </div>
      </div>
    );
  const popAt = phone ? "top-full mt-2 left-1/2 -translate-x-1/2" : "left-full ml-4 bottom-0";
  const popover = content && (
    <div data-pop={p.pop} className={`absolute z-50 ${popAt}`}>
      <div className={`${panel} p-4`}>{content}</div>
    </div>
  );

  const shell = `${panel} relative rounded-[22px]`;
  const hide = p.hidden ? "invisible pointer-events-none absolute" : "";
  let body: ReactNode;
  if (phone)
    body = (
      <div className={`${shell} flex w-full flex-col gap-2 p-1.5`}>
        <div className="flex items-center justify-between">
          {brush}
          {eraser}
          {bucket}
          {select}
          {sizeBtn}
          {undo}
          {redo}
          {paperBtn}
          {more}
        </div>
        <div className="flex items-center justify-between gap-1 px-0.5">
          {colours}
          {finish}
        </div>
        {popover}
      </div>
    );
  else
    body = (
      <div className={`${shell} flex flex-col gap-2.5 p-2.5`} style={{ width: p.width }}>
        <div className="grid grid-cols-5 justify-items-center gap-1">
          {brush}
          {eraser}
          {bucket}
          {select}
          {sizeBtn}
        </div>
        {colours}
        <div className="grid grid-cols-5 justify-items-center gap-1">
          {undo}
          {redo}
          {paperBtn}
          {zoomBtn}
          {clear}
        </div>
        <div className="flex items-center gap-1.5">
          {picture}
          {saveBtn}
          {finish}
        </div>
        {popover}
      </div>
    );
  return (
    <div ref={p.barRef} className={`${hide} ${phone ? "w-full" : "w-max"} shrink-0`}>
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
