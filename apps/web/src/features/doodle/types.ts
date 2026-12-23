import type { DoodleAction, Entry, HeavyAction, Paper, PixelBox, Pt, Role } from "@magnolia/shared";

/**
 * #80 part 1: what Doodle's three parts agree on (the engine draws, the sync keeps the two browsers together, the
 * screen shows and takes input). Each part is tested on its own against these.
 */

export type Ink = "brush" | "eraser";

/** Doodle's own direct connection (P11): no camera needed, only while you're both in Doodle. */
export type DoodleLinkStatus =
  /** Not both in Doodle yet (or alone): nothing connects. */
  | "idle"
  | "connecting"
  | "connected"
  /** It couldn't connect (a network that blocks direct connections; no relay yet): Try again. */
  | "failed"
  /** Someone new took your partner's seat: nothing is sent until Draw with them. */
  | "new-person";

/** A stroke being drawn right now (yours or your partner's), before it's finished: drawn on top of everything. */
export interface LiveStroke {
  /** The author's own id for it (the finished action keeps it). */
  id: number;
  by: Role;
  tool: Ink;
  colour: string;
  /** Page pixels (1–80). */
  size: number;
  /** Page units (0–1), already rounded to 1/32 page px (P3). */
  pts: Pt[];
  /**
   * #82: the selection it's clipped to. My partner's: only its box (a wand's: the box round its pixels), the live
   * message's `clip`. Mine: my whole clip, a wand's area bytes too, so my own screen draws it exactly (the engine reads
   * the area once and keeps it by the bytes' identity: the sync gives the same bytes for the whole stroke).
   */
  clip?: StrokeClip;
}

/**
 * #82 "Your selection": what a stroke is clipped to. A Select box (`box`, whole page px); or a magic-wand selection:
 * `box` is the box round its pixels and `area` its encoded area bytes (`encodeArea`, as a fill's), which go with the
 * stroke as its pixels.
 */
export type StrokeClip = { box: PixelBox; area?: undefined } | { box: PixelBox; area: Uint8Array };

/** Your partner's pointer over the page (P6), or null when it's not there. */
export interface PartnerPointer {
  /** Page units. */
  x: number;
  y: number;
  /** Their brush's colour (the dot). */
  colour: string;
  tool: Ink;
  /** When it last moved (ms, the page's clock): dimmed 3 s after. */
  movedAt: number;
}

/** Everything the screen needs to draw the page and its notes, from the sync. */
export interface DoodleView {
  page: number;
  paper: Paper;
  /**
   * The starting picture after a catch-up or a restored device copy (P10): a PNG of the drawing (transparent where
   * nothing is drawn), or null for a blank page. `baseKey` changes whenever it does.
   */
  base: Blob | null;
  baseKey: number;
  /** What's drawn on top of the base, in order: the numbered actions, then your own waiting ones (P7). */
  entries: readonly Entry[];
  /** Actions numbered at or below this can never change again: the engine may merge them into its base. */
  flattenUpTo: number;
  live: readonly LiveStroke[];
  pointer: PartnerPointer | null;
  status: DoodleLinkStatus;
  /** P12: your partner's browser sent too much; you've stopped listening to it on this connection. */
  cutOff: boolean;
  /** P10: 300 of your actions are waiting to be sent: the tools wait. */
  waitingFull: boolean;
  /** #82: 8 MiB of your pixels are waiting to be sent: the pixel tools and pictures wait. */
  pixelsFull: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

/** Whether a stroke started: "busy" (a wand clip over the heavy allowance), "full" (too much waiting). */
export type StrokeStart = "ok" | "busy" | "full";

/** The sync (slice c) as the screen (slice d) uses it. */
export interface DoodleSyncLike {
  getView(): DoodleView;
  subscribe(fn: () => void): () => void;
  /**
   * A new stroke (P6): it streams while you draw and becomes an action when you let go. #82: with `clip` (a
   * selection), it's drawn only inside it, on both screens. "ok": it started. A wand's clip is a pixel action, weighed
   * as it starts: "busy" (the heavy allowance: the toast) or "full" (8 MiB of your pixels waiting: the tools wait).
   * "full" too with 300 actions waiting, or a colour, size or clip your partner's browser wouldn't take. Not "ok": no
   * stroke started (`addPoint` and `endStroke` do nothing).
   */
  startStroke(tool: Ink, colour: string, size: number, at: Pt, clip?: StrokeClip): StrokeStart;
  addPoint(at: Pt): void;
  endStroke(): void;
  /** A stroke a second finger interrupted (a pinch): dropped on both screens. */
  dropStroke(): void;
  /** Your pointer over the page (page units), or null when it leaves. */
  pointer(at: Pt | null, colour: string, tool: Ink): void;
  /** Takes back your last action, on both screens: its id, or null (nothing to undo, or halfway through a line). */
  undo(): number | null;
  /** The id of the action Undo would take back now, or null (#82: the selection follows its own move's undo). */
  undoNext(): number | null;
  /**
   * Puts back what you last undid. #82: a pixel action's redo is checked as a new one: "busy" (the heavy allowance:
   * the toast) or "full" (8 MiB of your pixels or 300 actions waiting, or nothing to redo): nothing happens.
   */
  redo(): StrokeStart;
  /**
   * #82: a pixel action of yours (a fill, a cut, a picture, a move), its bytes worked out: "ok", "busy" (the heavy
   * allowance is used up: nothing happens, the toast "One moment, your last pictures are still on their way") or
   * "full" (8 MiB of your pixels or 300 actions are waiting: the tools wait).
   */
  pixels(a: HeavyAction): StrokeStart;
  /** #82: the engine couldn't draw a partner's pixels: counted toward the cut-off. */
  badPixels(): void;
  /** After "failed". */
  retry(): void;
  /** After "new-person": connect to whoever is in the seat now. */
  drawWithThem(): void;
  /**
   * For the catch-up and the device copy (P10): the engine makes the PNG; the sync asks for it through this, naming
   * the entries to draw on top of the base (only the numbered ones: never your waiting strokes). Wire it as
   * `sync.setPagePicture((entries) => engine.drawingPng(entries))`.
   */
  setPagePicture(make: (entries: readonly Entry[]) => Promise<Blob>): void;
  /**
   * The flattening handshake: the engine merged everything numbered up to `upTo` (at most the view's `flattenUpTo`)
   * into its base picture; from then on `entries` leaves those out. Call it after `engine.update(view)` merges.
   */
  flattened(upTo: number): void;
  destroy(): void;
}

/** The page engine (slice b) as the screen uses it. */
export interface PageEngineLike {
  /** Brings the page up to date with the view (its base, entries, flattening, live strokes, paper). */
  update(view: DoodleView): Promise<void>;
  /**
   * Draws the page (paper, drawing, live strokes) onto a canvas of any size (the shown one). With `hide` (#82 P18: a
   * lifted selection while you place it), that box or area is drawn empty, on your own screen only.
   */
  drawTo(target: HTMLCanvasElement, hide?: PixelSelection): void;
  /**
   * The drawing alone (no paper), 1600 × 1200, as a PNG: the catch-up and the device copy (P10). With `entries`: the
   * base picture (as of the latest view given to `update`, once it's loaded), what's been merged into it, then only
   * these entries on top (skipping any already merged), instead of the view's.
   */
  drawingPng(entries?: readonly Entry[]): Promise<Blob>;
  /** The page as you see it, paper included, 1600 × 1200, as a PNG: Save (P13). */
  savePng(): Promise<Blob>;
  /**
   * #82 P15, P17: the drawing as pixels for the bucket and the wand: 1600 × 1200 RGBA, not premultiplied, the
   * numbered entries and your waiting ones, no live strokes, no paper (one read of the drawing).
   */
  drawingPixels(): Uint8ClampedArray;
  /** #82 P16: the colour you see at a page pixel (whole page px), the paper and live strokes included: "#rrggbb". */
  seenColourAt(x: number, y: number): string;
  /**
   * #82 P18: the drawing's pixels in the box (an area: in its `areaBox`, transparent outside the area) as a PNG the
   * box's size: a move's picture, and what floats while you place it.
   */
  liftPng(sel: PixelSelection): Promise<Uint8Array>;
  /** #82: an action whose pixels don't read (an area, or a picture that won't open): painted as nothing, and this. */
  onBadPixels?: (() => void) | undefined;
}

/** #82 P18: what a selection takes: a box of whole page pixels, or a magic-wand area (1 = in it, one byte a pixel). */
export type PixelSelection = { box: PixelBox } | { mask: Uint8Array };

export type { DoodleAction };
