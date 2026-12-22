"use client";
/* eslint-disable react-hooks/refs -- (a mockup: the toolbar hands its element back for measuring) */

// MOCKUP (exp/doodle-mockups), round 4: the controls under the stacked cameras ("stack") or on a phone. One tap for
// the tools (brush, eraser, bucket, colour picker, magic wand, select), undo and redo; the rest open small pop-overs.
// The colours either sit inside the brush's pop-over (the brush icon shows the colour and size; one row fewer) or on
// the toolbar as 9 boxes (the panel switches). Tapping the brush, bucket or wand again opens its pop-over.
// Pop-overs close on a click outside them (a click on the page keeps them open and draws) or Esc.
import {
  Brush,
  ChevronDown,
  Download,
  Ellipsis,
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
  SIZE_MAX,
  SIZES,
  TOLERANCE,
  TONES,
  type Hsv,
  type Paper,
  type Pattern,
  type Tone,
  type Tool,
} from "./paint";
import { Brightness, Wheel } from "./parts";

export type Kind = "stack" | "phone";
export type Popover = "brush" | "wheel" | "size" | "paper" | "zoom" | "more" | "tol" | null;

export interface ToolbarProps {
  kind: Kind;
  /** Where the colours are: inside the brush's pop-over, or 9 boxes on the toolbar. */
  colourSpot: "brush" | "bar";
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
  size: number;
  setSize: (n: number) => void;
  tolerance: number;
  setTolerance: (n: number) => void;
  pop: Popover;
  setPop: (p: Popover) => void;
  paper: Paper;
  /** (Picking a paper proposes it: your partner has to agree.) */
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
  const inBrush = p.colourSpot === "brush";
  const oneRow = phone && inBrush;
  const btn = oneRow ? "size-8" : phone ? "size-[34px]" : "size-10";
  const ico = phone ? "size-4" : "size-[18px]";
  const on = (k: Popover) => p.pop === k;
  const toggle = (k: Exclude<Popover, null>) => () => p.setPop(p.pop === k ? null : k);
  const icon = (
    label: string,
    Icon: typeof Brush,
    onClick: () => void,
    opts: { on?: boolean; disabled?: boolean; keys?: string; pop?: Popover; more?: boolean } = {},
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
      {opts.more && opts.on && (
        <ChevronDown aria-hidden className="absolute right-0.5 bottom-0.5 size-2.5 opacity-70" />
      )}
    </button>
  );
  // A tool with a pop-over: the first tap picks it, the next opens its pop-over.
  const toolWithPop = (t: Tool, k: Exclude<Popover, null>) => () => {
    if (p.tool !== t) p.setTool(t);
    else toggle(k)();
  };

  const dot = p.tool === "eraser" ? "var(--muted-foreground)" : p.colour;
  const d = Math.round(4 + (12 * Math.sqrt(p.size)) / Math.sqrt(SIZE_MAX));
  // The brush: in "brush" mode it shows the colour and the size, and opens the colours and sizes.
  const brush = inBrush ? (
    <button
      type="button"
      aria-label={`Brush (${p.colour.toUpperCase()}, size ${p.size})`}
      aria-pressed={p.tool === "brush"}
      aria-expanded={on("brush")}
      data-pop-toggle="brush"
      title="Brush (B): tap again for colours and sizes"
      onClick={toolWithPop("brush", "brush")}
      className={`press relative grid ${btn} shrink-0 place-items-center rounded-full ${p.tool === "brush" || on("brush") ? "bg-foreground text-background" : "bg-secondary text-secondary-foreground"}`}
    >
      <Brush aria-hidden className={`${ico} -translate-x-1 -translate-y-1`} />
      <span
        aria-hidden
        className="absolute right-1 bottom-1 rounded-full shadow-[0_0_0_1.5px_rgb(0_0_0/0.3)] ring-2 ring-white/90"
        style={{ width: d, height: d, background: p.colour }}
      />
    </button>
  ) : (
    icon("Brush", Brush, () => p.setTool("brush"), { on: p.tool === "brush", keys: "B" })
  );
  const eraser = icon("Eraser", Eraser, () => p.setTool("eraser"), {
    on: p.tool === "eraser",
    keys: "E",
  });
  const bucket = icon("Paint bucket", PaintBucket, toolWithPop("bucket", "tol"), {
    on: p.tool === "bucket",
    keys: "G, tap again for tolerance",
    more: true,
  });
  const picker = icon("Colour picker", Pipette, () => p.setTool("picker"), {
    on: p.tool === "picker",
    keys: "I",
  });
  const wand = icon("Magic wand", WandSparkles, toolWithPop("wand", "tol"), {
    on: p.tool === "wand",
    keys: "W, tap again for tolerance",
    more: true,
  });
  const select = icon("Select", SquareDashed, () => p.setTool("select"), {
    on: p.tool === "select",
    keys: "S",
  });
  const sizeBtn = (
    <button
      type="button"
      aria-label={`Brush size (${p.size})`}
      aria-expanded={on("size")}
      data-pop-toggle="size"
      title="Brush size ([ and ] step)"
      onClick={toggle("size")}
      className={`press grid ${btn} shrink-0 place-items-center rounded-full ${on("size") ? "bg-foreground" : "bg-secondary"}`}
    >
      <span
        className="rounded-full shadow-[0_0_0_1.5px_rgb(0_0_0/0.3)] ring-2 ring-white/80"
        style={{ width: d + 4, height: d + 4, background: dot }}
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
  const boxes = (where: "bar" | "pop") => (
    <div
      role="group"
      aria-label="Colours"
      className={
        where === "bar" && phone
          ? "flex shrink-0 items-center gap-[3px]"
          : "grid w-full grid-cols-9 items-center justify-items-center gap-[3px]"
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
          className={`${where === "bar" && phone ? "size-[26px]" : "aspect-square w-full max-w-8"} shrink-0 rounded-[7px] shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.14)] transition-transform hover:scale-110 dark:shadow-[inset_0_0_0_1.5px_rgb(255_255_255/0.3)] ${p.colour === hex && p.tool !== "eraser" ? ring : ""}`}
          style={{ background: hex }}
        />
      ))}
      {where === "bar" ? (
        <button
          type="button"
          aria-label="More colours"
          aria-expanded={on("wheel")}
          data-pop-toggle="wheel"
          title="More colours"
          onClick={toggle("wheel")}
          className={`${phone ? "size-[26px]" : "aspect-square w-full max-w-8"} grid shrink-0 place-items-center rounded-[7px] transition-transform hover:scale-110 ${(custom && p.tool !== "eraser") || on("wheel") ? ring : ""}`}
          style={{ background: RAINBOW }}
        >
          {custom && (
            <span
              className="size-2.5 rounded-full ring-2 ring-white"
              style={{ background: p.colour }}
            />
          )}
        </button>
      ) : (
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
      )}
    </div>
  );
  const finish = (
    <button
      type="button"
      aria-pressed={p.finishPressed}
      onClick={p.onFinish}
      className={`${p.finishPressed && p.notYet === "lilac" ? button.secondary : button.primary} ${oneRow ? "h-8 px-2.5 text-sm" : phone ? "h-[34px] px-3 text-sm" : "h-10 flex-1 px-2 text-sm"} min-w-0 shrink-0 py-0 whitespace-nowrap`}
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
        {phone ? (
          <button
            type="button"
            aria-label="Pick a colour from the page"
            title="Pick a colour from the page"
            onClick={() => {
              p.setTool("picker");
              p.setPop(null);
            }}
            className={`press grid size-8 shrink-0 place-items-center rounded-full ${p.tool === "picker" ? "bg-foreground text-background" : "bg-secondary"}`}
          >
            <Pipette aria-hidden className="size-4" />
          </button>
        ) : (
          <button
            type="button"
            className={`${button.secondary} h-8 shrink-0 px-3 py-0`}
            onClick={() => p.setPop(null)}
          >
            Done
          </button>
        )}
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
    </>
  );
  const sizeBits = (
    <>
      <div role="group" aria-label="Brush sizes" className="grid w-full grid-cols-3 gap-1.5">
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
      <label className="flex w-full items-center gap-2" title="Brush size">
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
    </>
  );
  let content: ReactNode = null;
  if (p.pop === "brush")
    content = (
      <div className="flex w-[15.5rem] flex-col items-center gap-2.5">
        {boxes("pop")}
        {wheelBits(phone ? 120 : 140)}
        <span aria-hidden className="h-0.5 w-full rounded bg-border" />
        {sizeBits}
      </div>
    );
  else if (p.pop === "wheel")
    content = <div className="flex w-[15.5rem] flex-col items-center gap-3">{wheelBits(168)}</div>;
  else if (p.pop === "size")
    content = (
      <div className="flex w-[15rem] flex-col gap-3">
        <p className="text-sm font-bold">Brush size</p>
        {sizeBits}
        <p className="text-xs text-ink-soft">
          In the page&apos;s own pixels (1 to {SIZE_MAX} on a 1600 wide page)
        </p>
      </div>
    );
  else if (p.pop === "tol")
    content = (
      <div className="flex w-[15rem] flex-col gap-2">
        <p className="text-sm font-bold">
          {p.tool === "wand" ? "Magic wand" : "Paint bucket"}: how alike
        </p>
        <label className="flex items-center gap-2">
          <span className="sr-only">Tolerance</span>
          <span className="text-xs font-bold text-ink-soft">Exact</span>
          <input
            type="range"
            min={0}
            max={200}
            value={p.tolerance}
            onChange={(e) => p.setTolerance(Number(e.target.value))}
            className="doodle-size min-w-0 flex-1"
            aria-label="Tolerance"
          />
          <span className="text-xs font-bold text-ink-soft">Loose</span>
        </label>
        <p className="text-xs text-ink-soft">
          {p.tolerance === TOLERANCE ? "Usual" : p.tolerance}: the bucket and the wand share it
          {p.tolerance !== TOLERANCE && (
            <>
              {" · "}
              <button type="button" className="underline" onClick={() => p.setTolerance(TOLERANCE)}>
                Usual
              </button>
            </>
          )}
        </p>
      </div>
    );
  else if (p.pop === "paper")
    content = (
      <div className="flex w-[15.5rem] flex-col gap-2.5">
        <p className="text-sm font-bold">Paper</p>
        <PaperPicker paper={p.paper} onPick={p.pickPaper} />
        <p className="text-xs text-ink-soft">
          Your partner agrees first · switching keeps everything you&apos;ve drawn
        </p>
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
        <div className="grid grid-cols-4 gap-1.5 text-xs font-bold">
          {(
            [
              [paperBtn, "Paper"],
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
  let body: ReactNode;
  if (phone && inBrush)
    body = (
      <div className={`${shell} flex w-full items-center justify-between p-1.5`}>
        {brush}
        {eraser}
        {bucket}
        {wand}
        {select}
        {undo}
        {redo}
        {more}
        {finish}
        {popover}
      </div>
    );
  else if (phone)
    body = (
      <div className={`${shell} flex w-full flex-col gap-2 p-1.5`}>
        <div className="flex items-center justify-between">
          {brush}
          {eraser}
          {bucket}
          {wand}
          {select}
          {sizeBtn}
          {undo}
          {redo}
          {more}
        </div>
        <div className="flex items-center justify-between gap-1 px-0.5">
          {boxes("bar")}
          {finish}
        </div>
        {popover}
      </div>
    );
  else if (inBrush)
    body = (
      <div className={`${shell} flex flex-col gap-2.5 p-2.5`} style={{ width: p.width }}>
        <div className={grid5}>
          {brush}
          {eraser}
          {bucket}
          {picker}
          {wand}
        </div>
        <div className={grid5}>
          {select}
          {undo}
          {redo}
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
  else
    body = (
      <div className={`${shell} flex flex-col gap-2.5 p-2.5`} style={{ width: p.width }}>
        <div className={grid5}>
          {brush}
          {eraser}
          {bucket}
          {picker}
          {wand}
        </div>
        <div className={grid5}>
          {select}
          {sizeBtn}
          {undo}
          {redo}
          {paperBtn}
        </div>
        {boxes("bar")}
        <div className="flex items-center gap-1.5">
          {zoomBtn}
          {clear}
          {picture}
          {saveBtn}
        </div>
        <div className="flex">{finish}</div>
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
