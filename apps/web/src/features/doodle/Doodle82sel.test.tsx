import { decodeArea, WHITE_PAPER, type DoodleAction, type HeavyAction } from "@magnolia/shared";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Doodle, placedFootprint } from "./Doodle";
import type { DoodleSyncLike, DoodleView, PageEngineLike, StrokeStart } from "./types";

/**
 * (The harness is Doodle82.test.tsx's.) #82, the screen's part 2 (docs/specs/82-doodle-pixels.md "The tools (as the mockup)", #80 P15–P19 and "Matching
 * the mockup"): the paint bucket (G), the colour picker (I), the magic wand (W), select (S) with its handles, and
 * pictures in by Add picture, paste and drop. Driven by a pretend sync and engine; the pixel maths are the real ones.
 * The page on screen is 800 × 600 at the top left (client px ÷ 800 = page units).
 */

const preparePicture = vi.fn();
vi.mock("./picture", () => ({
  CANT_ADD: "That picture can't be added",
  preparePicture: (...a: unknown[]) => preparePicture(...a),
}));

const MINE = { colour: "#7c5cff", ink: "#4a2fd0", tint: "#ece7ff" };
const THEIRS = { colour: "#e8579c", ink: "#a3245f", tint: "#fde7f1" };
const W = 1600;
const H = 1200;

/** The drawing: an Ink square outline from (400, 300) to (800, 600), 6 px thick (no soft edge). */
function drawing(): Uint8ClampedArray {
  const d = new Uint8ClampedArray(W * H * 4);
  const ink = [0x2a, 0x23, 0x40, 255];
  for (let y = 300; y < 600; y++)
    for (let x = 400; x < 800; x++) {
      const edge = x < 406 || x >= 794 || y < 306 || y >= 594;
      if (edge) d.set(ink, (y * W + x) * 4);
    }
  return d;
}
const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 1, 144, 0, 0,
  1, 44,
]);

function setup(over: Partial<DoodleView> = {}) {
  let view: DoodleView = {
    page: 7,
    paper: WHITE_PAPER,
    base: null,
    baseKey: 0,
    entries: [],
    flattenUpTo: 0,
    live: [],
    pointer: null,
    status: "connected",
    cutOff: false,
    waitingFull: false,
    pixelsFull: false,
    canUndo: false,
    canRedo: false,
    requests: {
      clear: { mine: false, theirs: false },
      paper: { mine: null, theirs: null },
      ready: true,
    },
    agreed: null,
    ...over,
  };
  const listeners = new Set<() => void>();
  const result = { value: "ok" as "ok" | "busy" | "full" };
  // (My actions' ids, newest last, as Undo would take them back: a dropped stroke is gone again.)
  const mineIds: number[] = [];
  let nextId = 1;
  const sync = {
    getView: () => view,
    subscribe: (f: () => void) => (listeners.add(f), () => void listeners.delete(f)),
    startStroke: vi.fn((...a: unknown[]): StrokeStart => (void a, mineIds.push(nextId++), "ok")),
    addPoint: vi.fn(),
    endStroke: vi.fn(),
    dropStroke: vi.fn(() => void mineIds.pop()),
    pointer: vi.fn(),
    undo: vi.fn((): number | null => mineIds.pop() ?? null),
    undoNext: vi.fn((): number | null => mineIds.at(-1) ?? null),
    redo: vi.fn(),
    pixels: vi.fn((a: HeavyAction) => {
      if (result.value === "ok") mineIds.push(nextId++);
      return (void a, result.value);
    }),
    badPixels: vi.fn(),
    retry: vi.fn(),
    drawWithThem: vi.fn(),
    setPagePicture: vi.fn(),
    flattened: vi.fn(),
    request: vi.fn(() => "ok" as const),
    agree: vi.fn(),
    notNow: vi.fn(),
    cancel: vi.fn(),
    stats: vi.fn(() => ({
      actions: { host: 0, guest: 0 },
      pictures: { host: 0, guest: 0 },
      clears: 0,
      paper: WHITE_PAPER,
    })),
    destroy: vi.fn(),
  } satisfies DoodleSyncLike;
  const pixels = drawing();
  const engine = {
    update: vi.fn(async () => {}),
    drawTo: vi.fn(),
    drawingPng: vi.fn(async () => new Blob(["png"])),
    savePng: vi.fn(async () => new Blob(["png"])),
    drawingPixels: vi.fn(() => pixels),
    seenColourAt: vi.fn((x: number, y: number) => (void [x, y], "#0f766e")),
    liftPng: vi.fn(async () => PNG),
  } satisfies PageEngineLike;
  render(
    <Doodle
      sync={sync}
      engine={engine}
      partnerName=""
      colours={{ mine: MINE, theirs: THEIRS }}
      cameras={{ you: <div>You</div>, partner: <div>Partner</div> }}
    />,
  );
  const canvas = screen.getByLabelText("The page you both draw on");
  const set = (p: Partial<DoodleView>) => {
    view = { ...view, ...p };
    act(() => listeners.forEach((f) => f()));
  };
  /** What was sent, in order. */
  const sent = () => sync.pixels.mock.calls.map((c) => c[0] as DoodleAction);
  return { sync, engine, canvas, set, sent, result };
}

const AREA = { w: 1216, h: 674 };
const BAR = { w: 300, h: 150 };
const PAGE = { left: 0, top: 0, width: 800, height: 600 };
let touch = false;
const realRect = Element.prototype.getBoundingClientRect;
const realMatch = window.matchMedia;
beforeEach(() => {
  touch = false;
  // (jsdom's object URLs can't read a jsdom Blob: a stand-in.)
  vi.spyOn(URL, "createObjectURL").mockImplementation(() => "blob:doodle-test");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  preparePicture.mockReset();
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const r = (x: number, y: number, w: number, h: number) =>
      ({ left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, x, y }) as DOMRect;
    if (this.matches("[data-testid='doodle']")) return r(0, 0, AREA.w, AREA.h);
    if (this.matches("[data-toolbar]")) return r(0, 0, BAR.w, BAR.h);
    if (this.matches("canvas, [data-page-box]"))
      return r(PAGE.left, PAGE.top, PAGE.width, PAGE.height);
    return r(0, 0, 0, 0);
  };
  window.matchMedia = ((q: string) => ({
    matches: q === "(min-width: 1024px)" ? true : q === "(any-pointer: coarse)" ? touch : false,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  Element.prototype.getBoundingClientRect = realRect;
  window.matchMedia = realMatch;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A pointer at page px (x, y) on the 800 × 600 page (page px ÷ 2). */
const px = (x: number, y: number, more: Record<string, unknown> = {}) => ({
  clientX: x / 2,
  clientY: y / 2,
  pointerId: 1,
  button: 0,
  ...more,
});
const key = (k: string, more: Record<string, unknown> = {}) =>
  fireEvent.keyDown(window, { key: k, ...more });
const click = (canvas: HTMLElement, x: number, y: number) => {
  fireEvent.pointerDown(canvas, px(x, y));
  fireEvent.pointerUp(canvas, px(x, y));
};
const toast = (text: string) => screen.findByText(text);
const placed = () => document.querySelector("[data-placed]") as HTMLElement | null;
/** Drags a selection's box on the page from page px a to b. */
function marquee(canvas: HTMLElement, a: [number, number], b: [number, number]) {
  fireEvent.pointerDown(canvas, px(...a));
  fireEvent.pointerMove(canvas, px(...b));
  fireEvent.pointerUp(canvas, px(...b));
}
const pixelsOf = (a: DoodleAction) => {
  const bin = "bin" in a ? a.bin : undefined;
  const area = "area" in a ? a.area : undefined;
  return bin && area ? decodeArea(bin.subarray(0, area)) : null;
};

/**
 * #82, the owner after trying part 2 (docs/specs/82-doodle-pixels.md "Your selection"): a selection stays until a click
 * outside it with Select, a new one, Esc or Ctrl/Cmd+D; while it's there your tools work only inside it; Select's drag
 * inside moves it and outside makes a new one; placed, it stays round the placed pixels; Undo changes it only when it
 * undoes what made it. (Tests written before the code.)
 */
const BOX = { x: 300, y: 200, w: 200, h: 200 };
const boxed = (canvas: HTMLElement) => {
  key("s");
  marquee(canvas, [300, 200], [500, 400]);
  expect(placed()).not.toBeNull();
};
/** Where the selection shows, in page px (rounded). */
const shown = () => {
  const p = placed()!;
  const n = (v: string, of: number) => Math.round((parseFloat(v) / 100) * of);
  return {
    x: n(p.style.left, W),
    y: n(p.style.top, H),
    w: n(p.style.width, W),
    h: n(p.style.height, H),
  };
};
const AT_BOX = BOX;
const lastClip = (sync: { startStroke: { mock: { calls: unknown[][] } } }) =>
  sync.startStroke.mock.calls.at(-1)?.[4];
/** A wand selection's area is worked out in a moment: a stroke there starts once it's ready (tried until it does). */
async function strokeWhenReady(
  canvas: HTMLElement,
  sync: { startStroke: { mock: { calls: unknown[][] } } },
  x: number,
  y: number,
) {
  await waitFor(() => {
    fireEvent.pointerDown(canvas, px(x, y));
    fireEvent.pointerUp(canvas, px(x, y));
    expect(lastClip(sync)).toHaveProperty("area");
  });
}
/** Drags the selection's body from page px a to b. */
function dragBody(a: [number, number], b: [number, number]) {
  const body = placed()!.firstElementChild as HTMLElement;
  fireEvent.pointerDown(body, px(...a));
  fireEvent.pointerMove(body, px(...b));
  fireEvent.pointerUp(body, px(...b));
}

describe("#82 the owner: a selection stays until you clear it", () => {
  it("picking any other tool (by key or button), a colour, a size, a pop-over or zooming never clears it", async () => {
    const { canvas } = setup();
    boxed(canvas);
    for (const k of ["b", "e", "g", "w", "i", "s"]) {
      key(k);
      expect(placed()).not.toBeNull();
    }
    for (const name of [
      /^Brush/,
      /^Eraser/,
      "Paint bucket",
      "Magic wand",
      "Colour picker",
      "Select",
    ]) {
      fireEvent.click(screen.getAllByRole("button", { name })[0]!);
      expect(placed()).not.toBeNull();
    }
    // (The brush again opens its pop-over: a colour from it.)
    fireEvent.click(screen.getByRole("button", { name: /^Brush/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Brush/ }));
    fireEvent.click(screen.getByRole("button", { name: "Red" }));
    expect(placed()).not.toBeNull();
    key("]");
    key("=", { ctrlKey: true });
    key("0", { ctrlKey: true });
    expect(placed()).not.toBeNull();
    expect(shown()).toEqual(AT_BOX);
  });

  it("Esc clears it; Ctrl+D and Cmd+D clear it too (the browser's own Ctrl+D is stopped)", () => {
    const { canvas } = setup();
    boxed(canvas);
    key("Escape");
    expect(placed()).toBeNull();
    boxed(canvas);
    const e = new KeyboardEvent("keydown", { key: "d", ctrlKey: true, cancelable: true });
    act(() => void window.dispatchEvent(e));
    expect(e.defaultPrevented).toBe(true);
    expect(placed()).toBeNull();
    boxed(canvas);
    key("d", { metaKey: true });
    expect(placed()).toBeNull();
  });

  it("with Select, a click outside it clears it; Enter and Delete don't", async () => {
    const { canvas, sent } = setup();
    boxed(canvas);
    key("Enter");
    expect(placed()).not.toBeNull();
    key("Delete");
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toEqual({ k: "cut", box: BOX });
    expect(placed()).not.toBeNull();
    expect(shown()).toEqual(AT_BOX);
    click(canvas, 1500, 1100);
    expect(placed()).toBeNull();
  });

  it("with Select, a drag that starts outside makes a new one there", () => {
    const { canvas } = setup();
    boxed(canvas);
    marquee(canvas, [700, 500], [900, 700]);
    expect(placed()).not.toBeNull();
    expect(shown()).toEqual({ x: 700, y: 500, w: 200, h: 200 });
  });

  it("with Select, a drag that starts inside moves it; with another tool its handles go and clicks go through", async () => {
    const { canvas, engine, sync } = setup();
    boxed(canvas);
    expect(placed()!.querySelector("[data-corner]")).not.toBeNull();
    key("b");
    expect(placed()!.querySelector("[data-corner]")).toBeNull();
    expect(placed()!.className).toContain("pointer-events-none");
    fireEvent.pointerDown(canvas, px(400, 300));
    expect(sync.startStroke).toHaveBeenCalled();
    expect(engine.liftPng).not.toHaveBeenCalled();
    fireEvent.pointerUp(canvas, px(400, 300));
    key("s");
    dragBody([400, 300], [600, 500]);
    await waitFor(() => expect(engine.liftPng).toHaveBeenCalledWith({ box: BOX }));
  });

  it("on a touch screen: 'Leave it where it was' clears it, and so does 'Place it' on one that hasn't moved", () => {
    touch = true;
    const { canvas } = setup();
    boxed(canvas);
    fireEvent.click(screen.getByRole("button", { name: "Leave it where it was" }));
    expect(placed()).toBeNull();
    boxed(canvas);
    fireEvent.click(screen.getByRole("button", { name: "Place it" }));
    expect(placed()).toBeNull();
  });

  it("a picture added replaces the selection (it's placed in its place)", async () => {
    preparePicture.mockResolvedValue({ bytes: PNG, type: "image/png", w: 400, h: 300 });
    const { canvas } = setup();
    boxed(canvas);
    fireEvent.change(document.querySelector("input[type=file]")!, {
      target: { files: [new File([new Uint8Array(10)], "a.png", { type: "image/png" })] },
    });
    await waitFor(() => expect(placed()!.querySelector("img")).not.toBeNull());
    expect(placed()!.style.width).toBe("44%");
  });
});

describe("#82 the owner: while there's a selection, your tools work only inside it", () => {
  it("the brush and the eraser: each stroke goes with the box as its clip", () => {
    const { canvas, sync } = setup();
    boxed(canvas);
    key("b");
    fireEvent.pointerDown(canvas, px(100, 100));
    fireEvent.pointerUp(canvas, px(100, 100));
    expect(lastClip(sync)).toEqual({ box: BOX });
    key("e");
    fireEvent.pointerDown(canvas, px(400, 300));
    fireEvent.pointerUp(canvas, px(400, 300));
    expect(sync.startStroke.mock.calls.at(-1)![0]).toBe("eraser");
    expect(lastClip(sync)).toEqual({ box: BOX });
  });

  it("no selection: strokes have no clip", () => {
    const { canvas, sync } = setup();
    fireEvent.pointerDown(canvas, px(100, 100));
    fireEvent.pointerUp(canvas, px(100, 100));
    expect(lastClip(sync)).toBeUndefined();
  });

  it("a wand selection: each stroke goes with its box and its area's bytes", async () => {
    const { canvas, sync } = setup();
    key("w");
    click(canvas, 402, 450);
    await waitFor(() => expect(placed()).not.toBeNull());
    key("b");
    await strokeWhenReady(canvas, sync, 402, 450);
    const clip = lastClip(sync) as { box: unknown; area: Uint8Array };
    expect(clip.box).toEqual({ x: 400, y: 300, w: 400, h: 300 });
    const m = decodeArea(clip.area)!;
    expect(m[450 * W + 402]).toBe(1);
    expect(m[450 * W + 600]).toBe(0);
  });

  it("a stroke over the heavy allowance (a wand clip) doesn't start: D11's toast", async () => {
    const { canvas, sync } = setup();
    sync.startStroke.mockReturnValue("busy");
    boxed(canvas);
    key("b");
    fireEvent.pointerDown(canvas, px(400, 300));
    fireEvent.pointerMove(canvas, px(450, 350));
    fireEvent.pointerUp(canvas, px(450, 350));
    await toast("One moment, your last pictures are still on their way");
    expect(sync.addPoint).not.toHaveBeenCalled();
    expect(sync.endStroke).not.toHaveBeenCalled();
  });

  it("the bucket: inside fills only inside, and the selection stays; outside: 'Nothing to fill there'", async () => {
    const { canvas, sent } = setup();
    key("s");
    marquee(canvas, [390, 400], [700, 500]); // (over the square's left side)
    key("g");
    click(canvas, 600, 450);
    await waitFor(() => expect(sent()).toHaveLength(1));
    const m = pixelsOf(sent()[0]!)!;
    expect(m[450 * W + 600]).toBe(1);
    expect(m[350 * W + 600]).toBe(0);
    expect(placed()).not.toBeNull();
    click(canvas, 1200, 1000);
    await toast("Nothing to fill there");
    expect(sent()).toHaveLength(1);
    expect(placed()).not.toBeNull();
  });

  it("the wand: only the pixels inside it, and that becomes the selection; outside: 'Nothing to select there', it stays", async () => {
    const { canvas, sent } = setup();
    key("s");
    // (The square's left side, rows 350 to 450 only.)
    marquee(canvas, [380, 350], [420, 450]);
    key("w");
    click(canvas, 402, 400);
    await waitFor(() => expect(shown()).toEqual({ x: 400, y: 350, w: 6, h: 100 }));
    key("Delete");
    await waitFor(() => expect(sent()).toHaveLength(1));
    const m = pixelsOf(sent()[0]!)!;
    expect(m[400 * W + 402]).toBe(1);
    expect(m[320 * W + 402]).toBe(0);
    expect(m[500 * W + 402]).toBe(0);
    click(canvas, 402, 550);
    await toast("Nothing to select there");
    expect(placed()).not.toBeNull();
  });

  it("the colour picker works anywhere, and the selection stays", async () => {
    const { canvas, engine } = setup();
    boxed(canvas);
    key("i");
    click(canvas, 1500, 1100);
    expect(engine.seenColourAt).toHaveBeenCalledWith(1500, 1100);
    await toast("Picked #0F766E");
    expect(placed()).not.toBeNull();
  });
});

describe("#82 the owner: moved, and placed, it stays round the placed pixels", () => {
  it("placed (Enter), the selection is the box where it went, and strokes are clipped there", async () => {
    const { canvas, sent, sync } = setup();
    boxed(canvas);
    dragBody([400, 300], [600, 500]);
    await waitFor(() => expect(placed()!.querySelector("img")).not.toBeNull());
    key("Enter");
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]!.k).toBe("move");
    await waitFor(() => expect(placed()!.querySelector("img")).toBeNull());
    expect(shown()).toEqual({ x: 500, y: 400, w: 200, h: 200 });
    key("b");
    fireEvent.pointerDown(canvas, px(600, 500));
    fireEvent.pointerUp(canvas, px(600, 500));
    expect(lastClip(sync)).toEqual({ box: { x: 500, y: 400, w: 200, h: 200 } });
  });

  it("picking another tool places it, and it stays", async () => {
    const { canvas, sent } = setup();
    boxed(canvas);
    dragBody([400, 300], [600, 500]);
    await waitFor(() => expect(placed()!.querySelector("img")).not.toBeNull());
    key("b");
    await waitFor(() => expect(sent()).toHaveLength(1));
    await waitFor(() => expect(placed()!.querySelector("img")).toBeNull());
    expect(placed()).not.toBeNull();
  });

  it("turned a quarter, the selection is the pixels it now covers (a mask), its box round them", async () => {
    const { canvas, sent, sync } = setup();
    key("s");
    marquee(canvas, [300, 200], [700, 400]); // 400 × 200
    const turn = screen.getByRole("button", { name: "Turn the selection" });
    // (The middle is (500, 300) page px = (250, 150) on screen; straight right of it is a quarter turn. Turning lifts it.)
    fireEvent.pointerDown(turn, px(500, 100));
    fireEvent.pointerMove(turn, px(900, 300));
    fireEvent.pointerUp(turn, px(900, 300));
    await waitFor(() => expect(placed()!.querySelector("img")).not.toBeNull());
    key("Enter");
    await waitFor(() => expect(sent()).toHaveLength(1));
    await waitFor(() => expect(placed()!.querySelector("img")).toBeNull());
    key("b");
    await strokeWhenReady(canvas, sync, 500, 300);
    const clip = lastClip(sync) as {
      box: { x: number; y: number; w: number; h: number };
      area: Uint8Array;
    };
    expect(clip.box).toEqual({ x: 400, y: 100, w: 200, h: 400 });
    const m = decodeArea(clip.area)!;
    expect(m[300 * W + 500]).toBe(1);
    expect(m[150 * W + 450]).toBe(1);
    expect(m[300 * W + 350]).toBe(0);
  });

  it("Ctrl+D with something lifted places it, then clears it", async () => {
    const { canvas, sent } = setup();
    boxed(canvas);
    dragBody([400, 300], [600, 500]);
    await waitFor(() => expect(placed()!.querySelector("img")).not.toBeNull());
    key("d", { ctrlKey: true });
    await waitFor(() => expect(sent()).toHaveLength(1));
    await waitFor(() => expect(placed()).toBeNull());
  });

  it("Esc with something lifted: back where it was, nothing sent, cleared", async () => {
    const { canvas, sent } = setup();
    boxed(canvas);
    dragBody([400, 300], [600, 500]);
    await waitFor(() => expect(placed()!.querySelector("img")).not.toBeNull());
    key("Escape");
    expect(placed()).toBeNull();
    expect(sent()).toHaveLength(0);
  });

  it("lifted, a click with the bucket on the page only places it (the owner kept it), and it stays round the placed pixels", async () => {
    const { canvas, sent } = setup();
    boxed(canvas);
    dragBody([400, 300], [600, 500]);
    await waitFor(() => expect(placed()!.querySelector("img")).not.toBeNull());
    // (G while lifted places it too: the click after it on the page is then a fill inside the placed box.)
    fireEvent.pointerDown(canvas, px(1500, 1100));
    fireEvent.pointerUp(canvas, px(1500, 1100));
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]!.k).toBe("move");
    await waitFor(() => expect(placed()!.querySelector("img")).toBeNull());
    expect(shown()).toEqual({ x: 500, y: 400, w: 200, h: 200 });
  });
});

describe("#82 the owner: Undo changes the selection only when it undoes what made it", () => {
  it("lifted and not placed: Undo puts it back where it was and the selection stays there; nothing undone", async () => {
    const { canvas, sync, set, sent } = setup();
    set({ canUndo: true });
    boxed(canvas);
    dragBody([400, 300], [600, 500]);
    await waitFor(() => expect(placed()!.querySelector("img")).not.toBeNull());
    key("z", { ctrlKey: true });
    expect(sync.undo).not.toHaveBeenCalled();
    expect(sent()).toHaveLength(0);
    expect(placed()).not.toBeNull();
    expect(placed()!.querySelector("img")).toBeNull();
    expect(shown()).toEqual(AT_BOX);
  });

  it("just placed: Undo takes the move back and the selection goes back where it was", async () => {
    const { canvas, sync, set, sent } = setup();
    set({ canUndo: true });
    boxed(canvas);
    dragBody([400, 300], [600, 500]);
    await waitFor(() => expect(placed()!.querySelector("img")).not.toBeNull());
    key("Enter");
    await waitFor(() => expect(sent()).toHaveLength(1));
    await waitFor(() => expect(shown()).toEqual({ x: 500, y: 400, w: 200, h: 200 }));
    fireEvent.click(screen.getByRole("button", { name: /^Undo/ }));
    expect(sync.undo).toHaveBeenCalledTimes(1);
    expect(shown()).toEqual(AT_BOX);
  });

  it("placed, then a stroke inside: Undo takes the stroke back and the selection stays where it went", async () => {
    const { canvas, sync, set, sent } = setup();
    set({ canUndo: true });
    boxed(canvas);
    dragBody([400, 300], [600, 500]);
    await waitFor(() => expect(placed()!.querySelector("img")).not.toBeNull());
    key("Enter");
    await waitFor(() => expect(sent()).toHaveLength(1));
    await waitFor(() => expect(shown()).toEqual({ x: 500, y: 400, w: 200, h: 200 }));
    key("b");
    fireEvent.pointerDown(canvas, px(600, 500));
    fireEvent.pointerUp(canvas, px(600, 500));
    key("z", { ctrlKey: true });
    expect(sync.undo).toHaveBeenCalledTimes(1);
    expect(shown()).toEqual({ x: 500, y: 400, w: 200, h: 200 });
  });

  it("a fill inside, then Undo: the fill goes, the selection stays; Redo never changes it", async () => {
    const { canvas, sync, set, sent } = setup();
    set({ canUndo: true, canRedo: true });
    key("s");
    marquee(canvas, [390, 400], [700, 500]); // (over the square's left side)
    key("g");
    click(canvas, 600, 450);
    await waitFor(() => expect(sent()).toHaveLength(1));
    const before = shown();
    key("z", { ctrlKey: true });
    expect(sync.undo).toHaveBeenCalledTimes(1);
    expect(shown()).toEqual(before);
    key("z", { ctrlKey: true, shiftKey: true });
    expect(sync.redo).toHaveBeenCalledTimes(1);
    expect(shown()).toEqual(before);
  });
});

describe("#82 the owner: where a placed selection's pixels went", () => {
  it("a box turned 30° covers the turned rectangle (not its mirror image)", () => {
    // 400 × 200 round (500, 300) page px, turned 30° clockwise on screen.
    const g = { x: 300 / W, y: 200 / H, w: 400 / W, h: 200 / H, rot: Math.PI / 6 };
    const f = placedFootprint(g, BOX)!;
    const at = (x: number, y: number) => f.mask![y * W + x];
    expect(at(630, 375)).toBe(1);
    expect(at(630, 225)).toBe(0);
    // (Just past its far end along the turned side, 210 px from the middle: outside.)
    expect(at(682, 405)).toBe(0);
    expect(at(664, 395)).toBe(1);
    expect(at(500, 300)).toBe(1);
  });

  it("a wand's pixels moved go with it; a box not turned is just its box", () => {
    const mask = new Uint8Array(W * H);
    for (let y = 200; y < 300; y++) mask.fill(1, y * W + 300, y * W + 350); // its left quarter only
    const from = { x: 300, y: 200, w: 200, h: 100 };
    const g = { x: 700 / W, y: 600 / H, w: 200 / W, h: 100 / H, rot: 0 };
    const f = placedFootprint(g, from, mask)!;
    expect(f.box).toEqual({ x: 700, y: 600, w: 50, h: 100 });
    expect(placedFootprint(g, from)).toEqual({ box: { x: 700, y: 600, w: 200, h: 100 } });
  });
});

describe("#82 the independent review: Undo follows the action that made the selection, whatever came between", () => {
  it("two moves, two Undos: the selection goes back after each, to where it first was", async () => {
    const { canvas, set, sent } = setup();
    set({ canUndo: true });
    boxed(canvas);
    dragBody([400, 300], [600, 500]);
    await waitFor(() => expect(placed()!.querySelector("img")).not.toBeNull());
    key("Enter");
    await waitFor(() => expect(sent()).toHaveLength(1));
    await waitFor(() => expect(shown()).toEqual({ x: 500, y: 400, w: 200, h: 200 }));
    dragBody([600, 500], [800, 500]);
    await waitFor(() => expect(placed()!.querySelector("img")).not.toBeNull());
    key("Enter");
    await waitFor(() => expect(sent()).toHaveLength(2));
    await waitFor(() => expect(shown()).toEqual({ x: 700, y: 400, w: 200, h: 200 }));
    key("z", { ctrlKey: true });
    expect(shown()).toEqual({ x: 500, y: 400, w: 200, h: 200 });
    key("z", { ctrlKey: true });
    expect(shown()).toEqual(AT_BOX);
  });

  it("a pinch after a move (a stroke started and dropped): Undo still takes the move back, and the selection", async () => {
    const { canvas, sync, set, sent } = setup();
    set({ canUndo: true });
    boxed(canvas);
    dragBody([400, 300], [600, 500]);
    await waitFor(() => expect(placed()!.querySelector("img")).not.toBeNull());
    key("Enter");
    await waitFor(() => expect(sent()).toHaveLength(1));
    await waitFor(() => expect(shown()).toEqual({ x: 500, y: 400, w: 200, h: 200 }));
    key("b");
    fireEvent.pointerDown(canvas, px(600, 500, { pointerId: 1 }));
    fireEvent.pointerDown(canvas, px(650, 550, { pointerId: 2 }));
    fireEvent.pointerUp(canvas, px(650, 550, { pointerId: 2 }));
    fireEvent.pointerUp(canvas, px(600, 500, { pointerId: 1 }));
    expect(sync.dropStroke).toHaveBeenCalled();
    key("z", { ctrlKey: true });
    expect(shown()).toEqual(AT_BOX);
  });

  it("a click inside with Select, no drag: nothing lifts, so nothing is sent and Undo isn't spent", async () => {
    const { canvas, engine, sync, set, sent } = setup();
    set({ canUndo: true });
    boxed(canvas);
    const body = placed()!.firstElementChild as HTMLElement;
    fireEvent.pointerDown(body, px(500, 400));
    fireEvent.pointerMove(body, px(501, 401));
    fireEvent.pointerUp(body, px(501, 401));
    expect(engine.liftPng).not.toHaveBeenCalled();
    key("Enter");
    key("b");
    await new Promise((r) => setTimeout(r, 20));
    expect(sent()).toHaveLength(0);
    expect(shown()).toEqual(AT_BOX);
    key("z", { ctrlKey: true });
    expect(sync.undo).toHaveBeenCalledTimes(1);
  });
});

describe("#82 the owner, 2026-12-23: an empty box is a selection you can paint inside", () => {
  const EMPTY = { x: 1000, y: 800, w: 400, h: 300 };
  const emptyBox = (canvas: HTMLElement) => {
    key("s");
    marquee(canvas, [1000, 800], [1400, 1100]);
    expect(placed()).not.toBeNull();
  };

  it("it stays, where it was drawn, with no 'Nothing to select there'", async () => {
    const { canvas } = setup();
    emptyBox(canvas);
    expect(shown()).toEqual(EMPTY);
    key("b");
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Nothing to select there")).toBeNull();
    expect(placed()).not.toBeNull();
  });

  it("the brush and the eraser are clipped to it", () => {
    const { canvas, sync } = setup();
    emptyBox(canvas);
    for (const k of ["b", "e"]) {
      key(k);
      click(canvas, 1200, 900);
      expect(lastClip(sync)).toEqual({ box: EMPTY });
    }
  });

  it("the bucket fills inside it (only inside), and it stays", async () => {
    const { canvas, sent } = setup();
    emptyBox(canvas);
    key("g");
    click(canvas, 1200, 900);
    await waitFor(() => expect(sent()).toHaveLength(1));
    const m = pixelsOf(sent()[0]!)!;
    expect(m[900 * W + 1200]).toBe(1);
    expect(m[700 * W + 1200]).toBe(0);
    expect(placed()).not.toBeNull();
  });

  it("a drag inside moves the empty box: nothing lifted, nothing sent, and the tools follow it", async () => {
    const { canvas, engine, sync, sent } = setup();
    emptyBox(canvas);
    dragBody([1200, 900], [1000, 700]);
    expect(engine.liftPng).not.toHaveBeenCalled();
    expect(shown()).toEqual({ x: 800, y: 600, w: 400, h: 300 });
    key("Enter");
    key("b");
    await new Promise((r) => setTimeout(r, 20));
    expect(sent()).toHaveLength(0);
    click(canvas, 900, 700);
    expect(lastClip(sync)).toEqual({ box: { x: 800, y: 600, w: 400, h: 300 } });
  });

  it("boundary: dragged past the page's edge, it stays whole on the page (a clip must be inside it)", () => {
    const { canvas, sync } = setup();
    emptyBox(canvas);
    dragBody([1200, 900], [1590, 1190]);
    expect(shown()).toEqual({ x: 1200, y: 900, w: 400, h: 300 });
    key("b");
    click(canvas, 1300, 1000);
    expect(lastClip(sync)).toEqual({ box: { x: 1200, y: 900, w: 400, h: 300 } });
  });

  it("boundary: dragged past the top left, it stays whole on the page too", () => {
    const { canvas } = setup();
    emptyBox(canvas);
    dragBody([1200, 900], [100, 50]);
    expect(shown()).toEqual({ x: 0, y: 0, w: 400, h: 300 });
  });

  it("a corner resizes the empty box (round its middle, its shape kept), and the tools follow it", () => {
    const { canvas, engine, sync } = setup();
    emptyBox(canvas);
    const br = placed()!.querySelector('[data-corner="br"]') as HTMLElement;
    fireEvent.pointerDown(br, px(1400, 1100));
    fireEvent.pointerMove(br, px(1500, 1175));
    fireEvent.pointerUp(br, px(1500, 1175));
    expect(engine.liftPng).not.toHaveBeenCalled();
    expect(shown()).toEqual({ x: 900, y: 725, w: 600, h: 450 });
    key("b");
    click(canvas, 1000, 800);
    expect(lastClip(sync)).toEqual({ box: { x: 900, y: 725, w: 600, h: 450 } });
  });

  it("the turn does nothing to an empty box (it stays upright); nothing lifts", () => {
    const { canvas, engine } = setup();
    emptyBox(canvas);
    const turn = screen.getByRole("button", { name: "Turn the selection" });
    fireEvent.pointerDown(turn, px(1200, 700));
    fireEvent.pointerMove(turn, px(1600, 950));
    fireEvent.pointerUp(turn, px(1600, 950));
    expect(engine.liftPng).not.toHaveBeenCalled();
    expect(placed()!.style.transform).toBe("rotate(0rad)");
    expect(shown()).toEqual(EMPTY);
  });

  it("a box with something in it still lifts as before (only an empty one moves without lifting)", async () => {
    const { canvas, engine } = setup();
    boxed(canvas); // (over the square's corner)
    dragBody([400, 300], [600, 500]);
    expect(engine.liftPng).toHaveBeenCalledTimes(1);
  });
});

describe("#82 the owner, 2026-12-23, after trying part 2: a click off the page with Select or the wand clears it", () => {
  /** Off the page: the grey round the page (inside its frame, not the page itself), or anywhere else that isn't the bar. */
  const grey = () => document.querySelector("[data-page-box]") as HTMLElement;
  const offPage = (where: HTMLElement, more: Record<string, unknown> = {}) =>
    fireEvent.pointerDown(where, px(10, 10, more));

  it("with Select: a click on the grey round the page clears it, and nothing is sent", async () => {
    const { canvas, sent } = setup();
    boxed(canvas);
    offPage(grey());
    expect(placed()).toBeNull();
    await new Promise((r) => setTimeout(r, 20));
    expect(sent()).toHaveLength(0);
  });

  it("with Select: anywhere else off the page too (a camera); but not the tool bar", () => {
    const { canvas } = setup();
    boxed(canvas);
    fireEvent.pointerDown(
      screen.getByRole("button", { name: /^Brush/ }).closest("[data-toolbar]")!,
    );
    expect(placed()).not.toBeNull();
    offPage(screen.getByText("You"));
    expect(placed()).toBeNull();
  });

  it("with the wand: a wand selection is cleared by a click off the page", async () => {
    const { canvas } = setup();
    key("w");
    click(canvas, 402, 450);
    await waitFor(() => expect(placed()).not.toBeNull());
    offPage(grey());
    expect(placed()).toBeNull();
  });

  it("a touch screen: a tap off the page with Select clears it too", () => {
    const { canvas } = setup();
    boxed(canvas);
    offPage(grey(), { pointerType: "touch" });
    expect(placed()).toBeNull();
  });

  it("lifted: it's placed first (one move, the one Undo step), then cleared", async () => {
    const { canvas, sync, set, sent } = setup();
    set({ canUndo: true });
    boxed(canvas);
    dragBody([400, 300], [600, 500]);
    await waitFor(() => expect(placed()!.querySelector("img")).not.toBeNull());
    offPage(grey());
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]!.k).toBe("move");
    await waitFor(() => expect(placed()).toBeNull());
    key("z", { ctrlKey: true });
    expect(sync.undo).toHaveBeenCalledTimes(1);
    expect(sent()).toHaveLength(1);
  });

  it("lifted but over the heavy allowance: nothing is lost (it stays lifted, D11's toast)", async () => {
    const { canvas, sent, result } = setup();
    boxed(canvas);
    dragBody([400, 300], [600, 500]);
    await waitFor(() => expect(placed()!.querySelector("img")).not.toBeNull());
    result.value = "busy";
    offPage(grey());
    await toast("One moment, your last pictures are still on their way");
    expect(sent()).toHaveLength(1);
    expect(placed()!.querySelector("img")).not.toBeNull();
  });

  it("with another tool, a click off the page still places what's lifted (a picture), as before", async () => {
    preparePicture.mockResolvedValue({ bytes: PNG, type: "image/png", w: 400, h: 300 });
    const { sent } = setup();
    key("b");
    const file = new File([new Uint8Array(10)], "a.png", { type: "image/png" });
    fireEvent.change(document.querySelector("input[type=file]")!, { target: { files: [file] } });
    await waitFor(() => expect(placed()!.querySelector("img")).not.toBeNull());
    offPage(grey());
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]!.k).toBe("pic");
    await waitFor(() => expect(placed()).toBeNull());
  });

  it("with the brush, eraser, bucket or picker: a click off the page keeps the selection (as before)", () => {
    const { canvas } = setup();
    boxed(canvas);
    for (const k of ["b", "e", "g", "i"]) {
      key(k);
      offPage(grey());
      expect(placed()).not.toBeNull();
    }
  });

  it("Enter still places and keeps it; Esc and Ctrl/Cmd+D still clear it", async () => {
    const { canvas, sent } = setup();
    boxed(canvas);
    dragBody([400, 300], [600, 500]);
    await waitFor(() => expect(placed()!.querySelector("img")).not.toBeNull());
    key("Enter");
    await waitFor(() => expect(sent()).toHaveLength(1));
    await waitFor(() => expect(placed()!.querySelector("img")).toBeNull());
    expect(placed()).not.toBeNull();
    key("Escape");
    expect(placed()).toBeNull();
  });
});

describe("#82 the owner: Undo after a fill inside a placed selection", () => {
  it("placed, then a fill inside: Undo takes the fill back and the selection stays where it went", async () => {
    const { canvas, sync, set, sent } = setup();
    set({ canUndo: true });
    key("s");
    marquee(canvas, [390, 400], [700, 500]);
    dragBody([500, 450], [500, 650]);
    await waitFor(() => expect(placed()!.querySelector("img")).not.toBeNull());
    key("Enter");
    await waitFor(() => expect(sent()).toHaveLength(1));
    await waitFor(() => expect(placed()!.querySelector("img")).toBeNull());
    const at = shown();
    expect(at.y).toBe(600);
    key("g");
    click(canvas, 600, 650);
    await waitFor(() => expect(sent()).toHaveLength(2));
    key("z", { ctrlKey: true });
    expect(sync.undo).toHaveBeenCalledTimes(1);
    expect(shown()).toEqual(at);
  });
});
