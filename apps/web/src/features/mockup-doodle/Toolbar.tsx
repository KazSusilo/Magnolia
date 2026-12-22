"use client";
/* eslint-disable react-hooks/refs -- (a mockup: the toolbar hands its element back for measuring) */

// MOCKUP (exp/doodle-mockups), round 2: the controls, in four arrangements: two rows above or under the page
// ("row"), a column down its left ("col"), under the stacked cameras ("stack"), and a phone's three rows ("phone").
import {
  Brush,
  Download,
  Eraser,
  ImagePlus,
  Maximize2,
  Redo2,
  SquareDashed,
  StickyNote,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { ReactNode, Ref } from "react";
import { button, panel } from "@/components/ui/styles";
import { PAPERS, PRESETS, SIZES, type Hsv, type Paper, type Tool } from "./paint";
import { Brightness, Wheel } from "./parts";

export type Kind = "row" | "col" | "stack" | "phone";
export type Popover = "wheel" | "paper" | null;

export interface ToolbarProps {
  kind: Kind;
  /** (Row: is it above the page, so its pop-ups open downwards?) */
  above: boolean;
  width?: number;
  barRef: Ref<HTMLDivElement>;
  hidden: boolean;
  tool: Tool;
  setTool: (t: Tool) => void;
  selectOn: boolean;
  colour: string;
  pickColour: (hex: string) => void;
  hsv: Hsv;
  pickHsv: (v: Hsv) => void;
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
  zoomOn: boolean;
  zoom: number;
  zoomBy: (f: number) => void;
  fit: () => void;
}

export function Toolbar(p: ToolbarProps) {
  const { kind } = p;
  const phone = kind === "phone";
  const col = kind === "col";
  const btn = phone ? "size-[34px]" : "size-10";
  const icon = (
    label: string,
    Icon: typeof Brush,
    onClick: () => void,
    opts: { on?: boolean; disabled?: boolean; keys?: string } = {},
  ) => (
    <button
      type="button"
      aria-label={label}
      aria-pressed={opts.on || undefined}
      title={opts.keys ? `${label} (${opts.keys})` : label}
      disabled={opts.disabled}
      onClick={onClick}
      className={`press grid ${btn} shrink-0 place-items-center rounded-full disabled:opacity-40 ${opts.on ? "bg-foreground text-background" : "bg-secondary text-secondary-foreground"}`}
    >
      <Icon aria-hidden className={phone ? "size-4" : "size-[18px]"} />
    </button>
  );
  const sep = (
    <span
      aria-hidden
      className={
        col ? "my-0.5 h-0.5 w-full rounded bg-border" : "mx-0.5 h-7 w-0.5 rounded bg-border"
      }
    />
  );
  const tools = (
    <div className="flex shrink-0 gap-1">
      {icon("Brush", Brush, () => p.setTool("brush"), { on: p.tool === "brush", keys: "B" })}
      {icon("Eraser", Eraser, () => p.setTool("eraser"), { on: p.tool === "eraser", keys: "E" })}
      {p.selectOn &&
        icon("Select", SquareDashed, () => p.setTool("select"), {
          on: p.tool === "select",
          keys: "S",
        })}
    </div>
  );

  // The three sizes and the slider together: a size sets the slider; the slider goes 1 to 60.
  const dot = p.tool === "eraser" ? "var(--muted-foreground)" : p.colour;
  const presets = (
    <div role="group" aria-label="Brush sizes" className="flex shrink-0 items-center gap-1">
      {SIZES.map(([s, name], k) => (
        <button
          key={s}
          type="button"
          aria-label={name}
          aria-pressed={p.size === s}
          title={`${name} (${s}, [ and ] step)`}
          onClick={() => p.setSize(s)}
          className={`press grid ${phone ? "size-[30px]" : "size-8"} place-items-center rounded-full ${p.size === s ? "bg-foreground" : "bg-secondary"}`}
        >
          <span
            className="rounded-full ring-2 ring-white/80"
            style={{ width: [5, 9, 15][k], height: [5, 9, 15][k], background: dot }}
          />
        </button>
      ))}
    </div>
  );
  const slider = (
    <label
      className={`flex min-w-0 items-center gap-1.5 ${kind === "row" ? "w-32" : "w-full flex-1"}`}
      title="Brush size"
    >
      <span className="sr-only">Brush size</span>
      <input
        type="range"
        min={1}
        max={60}
        value={p.size}
        onChange={(e) => p.setSize(Number(e.target.value))}
        className="doodle-size min-w-0 flex-1"
      />
      <span className="w-6 shrink-0 text-right text-xs font-bold text-ink-soft tabular-nums">
        {p.size}
      </span>
    </label>
  );

  const custom = !PRESETS.some(([hex]) => hex === p.colour);
  const sw = phone
    ? "size-[26px]"
    : kind === "row"
      ? "size-6"
      : kind === "stack"
        ? "size-[22px]"
        : "size-[26px]";
  const ring = "ring-[2.5px] ring-foreground ring-offset-2 ring-offset-card";
  const colours = (
    <div
      role="group"
      aria-label="Colours"
      className={
        col
          ? "grid grid-cols-3 gap-1.5"
          : kind === "stack"
            ? "flex flex-wrap items-center justify-center gap-[2px]"
            : "flex shrink-0 flex-wrap items-center gap-[3px] sm:gap-1"
      }
    >
      {PRESETS.map(([hex, name]) => (
        <button
          key={hex}
          type="button"
          aria-label={name}
          aria-pressed={p.colour === hex && p.tool === "brush"}
          title={name}
          onClick={() => p.pickColour(hex)}
          className={`${sw} shrink-0 rounded-[7px] shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.14)] transition-transform hover:scale-110 dark:shadow-[inset_0_0_0_1.5px_rgb(255_255_255/0.3)] ${p.colour === hex && p.tool === "brush" ? ring : ""}`}
          style={{ background: hex }}
        />
      ))}
      <button
        type="button"
        aria-label="More colours"
        aria-expanded={p.pop === "wheel"}
        title="More colours"
        onClick={() => p.setPop(p.pop === "wheel" ? null : "wheel")}
        className={`${sw} grid shrink-0 place-items-center rounded-[7px] transition-transform hover:scale-110 ${(custom && p.tool === "brush") || p.pop === "wheel" ? ring : ""}`}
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
  const history = (
    <div className="flex shrink-0 gap-1">
      {icon("Undo", Undo2, p.undo, { disabled: !p.canUndo, keys: "Ctrl+Z" })}
      {icon("Redo", Redo2, p.redo, { disabled: !p.canRedo, keys: "Ctrl+Shift+Z or Ctrl+Y" })}
    </div>
  );
  const actions = (
    <div className={col ? "grid grid-cols-2 gap-1.5" : "flex shrink-0 gap-1"}>
      {icon("Clear the page", Trash2, p.onClear, { on: p.clearPressed })}
      {icon("Add picture", ImagePlus, p.onPicture, { keys: "or paste it, or drop it on the page" })}
      <button
        type="button"
        aria-label="Paper"
        aria-expanded={p.pop === "paper"}
        title="Paper"
        onClick={() => p.setPop(p.pop === "paper" ? null : "paper")}
        className={`press grid ${btn} shrink-0 place-items-center rounded-full ${p.pop === "paper" ? "bg-foreground text-background" : "bg-secondary text-secondary-foreground"}`}
      >
        <StickyNote aria-hidden className={phone ? "size-4" : "size-[18px]"} />
      </button>
      {icon("Save as picture", Download, p.save)}
    </div>
  );
  const zoom = p.zoomOn ? (
    <div className={col ? "grid grid-cols-2 gap-1.5" : "flex shrink-0 items-center gap-1"}>
      {icon("Zoom out", ZoomOut, () => p.zoomBy(0.8), {
        disabled: p.zoom <= 1,
        keys: "Ctrl+wheel or pinch",
      })}
      {icon("Zoom in", ZoomIn, () => p.zoomBy(1.25), { disabled: p.zoom >= 4 })}
      {!col && !phone && (
        <span className="w-11 text-center text-xs font-bold text-ink-soft tabular-nums">
          {Math.round(p.zoom * 100)}%
        </span>
      )}
      {icon("Fit the page", Maximize2, p.fit, { disabled: p.zoom === 1, keys: "Ctrl+0" })}
    </div>
  ) : null;
  const finish = (
    <button
      type="button"
      aria-pressed={p.finishPressed}
      onClick={p.onFinish}
      className={`${button.secondary} ${phone ? "h-8 px-3 py-0" : "h-10 px-4 py-0"} ${col || kind === "stack" ? "w-full" : ""} shrink-0`}
    >
      {p.finishPressed ? "Not yet" : "Finish"}
    </button>
  );

  const popAt =
    kind === "row"
      ? p.above
        ? "top-full mt-3 left-1/2 -translate-x-1/2"
        : "bottom-full mb-3 left-1/2 -translate-x-1/2"
      : kind === "phone"
        ? "top-full mt-2 left-1/2 -translate-x-1/2"
        : "left-full ml-4 top-0";
  const popover =
    p.pop === "wheel" ? (
      <div className={`absolute z-50 ${popAt}`}>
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
              onClick={() => p.setPop(null)}
            >
              Done
            </button>
          </div>
        </div>
      </div>
    ) : p.pop === "paper" ? (
      <div className={`absolute z-50 ${popAt}`}>
        <div className={`${panel} flex w-[16rem] flex-col gap-2 p-3`}>
          <p className="px-1 text-sm font-bold">Paper, for both of you</p>
          <div className="grid grid-cols-2 gap-1.5">
            {(Object.keys(PAPERS) as Paper[]).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={p.paper === k}
                onClick={() => p.pickPaper(k)}
                className={`press flex items-center gap-2 rounded-2xl px-2.5 py-2 text-sm font-bold ${p.paper === k ? "bg-foreground text-background" : "bg-secondary"}`}
              >
                <PaperSwatch paper={k} />
                {PAPERS[k].name}
              </button>
            ))}
          </div>
          <p className="px-1 text-xs text-ink-soft">Switching keeps everything you&apos;ve drawn</p>
        </div>
      </div>
    ) : null;

  const shell = `${panel} relative rounded-[22px]`;
  const hide = p.hidden ? "invisible pointer-events-none absolute" : "";
  let body: ReactNode;
  if (kind === "phone")
    body = (
      <div className={`${shell} flex w-full flex-col gap-2 p-1.5`}>
        <div className="flex items-center gap-1.5">
          {tools}
          {presets}
          {slider}
        </div>
        <div className="flex items-center justify-between gap-1 px-0.5">
          {colours}
          {finish}
        </div>
        <div className="flex items-center justify-between gap-1">
          {history}
          {actions}
          {zoom}
        </div>
        {popover}
      </div>
    );
  else if (kind === "col")
    body = (
      <div className={`${shell} flex w-[7rem] flex-col items-center gap-2.5 p-2.5`}>
        {tools}
        {presets}
        {slider}
        {sep}
        {colours}
        {sep}
        {history}
        {actions}
        {zoom && sep}
        {zoom}
        {sep}
        {finish}
        {popover}
      </div>
    );
  else if (kind === "stack")
    body = (
      <div className={`${shell} flex flex-col gap-2.5 p-2.5`} style={{ width: p.width }}>
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {tools}
          {presets}
        </div>
        <div className="flex px-1">{slider}</div>
        <div className="flex justify-center">{colours}</div>
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          {history}
          {actions}
        </div>
        {zoom && <div className="flex justify-center">{zoom}</div>}
        {finish}
        {popover}
      </div>
    );
  else
    body = (
      <div className={`${shell} flex w-max flex-col gap-2 px-2.5 py-2`}>
        <div className="flex items-center justify-center gap-2">
          {tools}
          {sep}
          {presets}
          {slider}
          {sep}
          {colours}
        </div>
        <div className="flex items-center justify-center gap-2">
          {history}
          {sep}
          {actions}
          {zoom && sep}
          {zoom}
          {sep}
          {finish}
        </div>
        {popover}
      </div>
    );
  return (
    <div ref={p.barRef} className={`${hide} ${kind === "phone" ? "w-full" : "w-max"} shrink-0`}>
      {body}
    </div>
  );
}

export const RAINBOW =
  "conic-gradient(hsl(0 90% 60%), hsl(60 90% 55%), hsl(120 70% 50%), hsl(180 80% 50%), hsl(240 80% 62%), hsl(300 80% 60%), hsl(360 90% 60%))";

export function PaperSwatch({ paper }: { paper: Paper }) {
  const p = PAPERS[paper];
  const lines =
    paper === "grid"
      ? `linear-gradient(${p.line} 1px, transparent 1px) 0 0 / 5px 5px, linear-gradient(90deg, ${p.line} 1px, transparent 1px) 0 0 / 5px 5px, `
      : paper === "lined"
        ? `linear-gradient(${p.line} 1px, transparent 1px) 0 2px / 100% 5px, `
        : "";
  return (
    <span
      className="size-5 shrink-0 rounded-md shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.16)] dark:shadow-[inset_0_0_0_1.5px_rgb(255_255_255/0.3)]"
      style={{ background: `${lines}${p.colour}` }}
    />
  );
}
