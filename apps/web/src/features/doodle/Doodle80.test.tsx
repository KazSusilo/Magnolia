import { WHITE_PAPER } from "@magnolia/shared";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Doodle, type DoodleProps } from "./Doodle";
import type { DoodleSyncLike, DoodleView, PageEngineLike } from "./types";

/**
 * #80 part 1, the screen (slice d): driven by a pretend sync and page engine (the real ones are slices b and c).
 * Window: 1280 × 800 on a computer unless a test says otherwise.
 */

const MINE = { colour: "#7c5cff", ink: "#4a2fd0", tint: "#ece7ff" };
const THEIRS = { colour: "#e8579c", ink: "#a3245f", tint: "#fde7f1" };

function fakeSync(over: Partial<DoodleView> = {}) {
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
  const sync = {
    getView: () => view,
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    startStroke: vi.fn(),
    addPoint: vi.fn(),
    endStroke: vi.fn(),
    dropStroke: vi.fn(),
    pointer: vi.fn(),
    undo: vi.fn((): number | null => null),
    undoNext: vi.fn((): number | null => null),
    redo: vi.fn(),
    pixels: vi.fn(() => "ok" as const),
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
  const set = (p: Partial<DoodleView>) => {
    view = { ...view, ...p };
    act(() => listeners.forEach((f) => f()));
  };
  return { sync, set };
}

function fakeEngine() {
  const png = new Blob(["png"], { type: "image/png" });
  return {
    update: vi.fn(async () => {}),
    drawTo: vi.fn(),
    drawingPng: vi.fn(async () => png),
    savePng: vi.fn(async () => png),
    drawingPixels: vi.fn(() => new Uint8ClampedArray(1600 * 1200 * 4)),
    seenColourAt: vi.fn(() => "#ffffff"),
    liftPng: vi.fn(async () => new Uint8Array(0)),
  } satisfies PageEngineLike;
}

// --- The layout's sizes (jsdom has none): the room's main area, the toolbar, and the page on screen ---
const AREA = { w: 1216, h: 674 };
const BAR = { w: 300, h: 150 };
/** Where the page is on the screen (its canvas): 800 × 600 at the top left, so client px ÷ 800 is page units. */
const PAGE = { left: 0, top: 0, width: 800, height: 600 };
let desktop = true;
const realRect = Element.prototype.getBoundingClientRect;
const realMatch = window.matchMedia;
beforeEach(() => {
  desktop = true;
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
    matches: q === "(min-width: 1024px)" ? desktop : false,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  Element.prototype.getBoundingClientRect = realRect;
  window.matchMedia = realMatch;
  vi.useRealTimers();
});

function setup(view: Partial<DoodleView> = {}, props: Partial<DoodleProps> = {}) {
  const { sync, set } = fakeSync(view);
  const engine = fakeEngine();
  const utils = render(
    <Doodle
      sync={sync}
      engine={engine}
      partnerName=""
      colours={{ mine: MINE, theirs: THEIRS }}
      cameras={{
        you: <div data-testid="tile-you">You</div>,
        partner: <div data-testid="tile-partner">Partner</div>,
      }}
      {...props}
    />,
  );
  const canvas = screen.getByLabelText("The page you both draw on");
  return { sync, set, engine, canvas, ...utils };
}

/** A pointer on the page at page units (x, y). */
const at = (x: number, y: number, more: Record<string, unknown> = {}) => ({
  clientX: x * PAGE.width,
  clientY: y * PAGE.height,
  pointerId: 1,
  button: 0,
  ...more,
});
const key = (k: string, more: Record<string, unknown> = {}, target: Element | Window = window) =>
  fireEvent.keyDown(target, { key: k, ...more });
const brushButton = () => screen.getByRole("button", { name: /^Brush \(/ });
const eraserButton = () => screen.getByRole("button", { name: /^Eraser/ });

describe("P2, P14: the room", () => {
  it("the page is labelled The page you both draw on, 1600 × 1200 of its own pixels; a heading Doodle", () => {
    const { canvas } = setup();
    expect(canvas.tagName).toBe("CANVAS");
    expect(canvas).toHaveAttribute("width", "1600");
    expect(canvas).toHaveAttribute("height", "1200");
    expect(screen.getByRole("heading", { level: 1, name: "Doodle" })).toBeInTheDocument();
  });

  it("on a computer: the two real camera tiles stacked (you on top) at the geometry's size, the toolbar under them, the page on the right", () => {
    setup();
    const you = screen.getByTestId("doodle-camera-you");
    const partner = screen.getByTestId("doodle-camera-partner");
    expect(within(you).getByTestId("tile-you")).toBeInTheDocument();
    expect(within(partner).getByTestId("tile-partner")).toBeInTheDocument();
    // 1216 × 674, the toolbar 150 tall: the column 301.33, the cameras min(401.8, 246) = 246 tall.
    expect(parseFloat(you.style.height)).toBeCloseTo(246, 1);
    expect(parseFloat(you.style.width)).toBeCloseTo(301.33, 1);
    const column = you.parentElement!;
    expect([...column.children].map((c) => c.getAttribute("data-testid") ?? c.tagName)).toEqual([
      "doodle-camera-you",
      "doodle-camera-partner",
      "doodle-toolbar-box",
    ]);
    const box = document.querySelector("[data-page-box]") as HTMLElement;
    expect(parseFloat(box.style.width)).toBeCloseTo(898.67, 1);
    expect(parseFloat(box.style.height)).toBeCloseTo(674, 1);
  });

  it("on a phone: the cameras side by side, then the toolbar, then the page", () => {
    desktop = false;
    setup();
    const you = screen.getByTestId("doodle-camera-you");
    expect(you.parentElement).toBe(screen.getByTestId("doodle-camera-partner").parentElement);
    expect(within(screen.getByTestId("doodle-toolbar")).getAllByTestId("doodle-row")).toHaveLength(
      2,
    );
  });

  it("the page is drawn by the engine from the sync's view, and drawn again when the view changes", async () => {
    const { engine, set, canvas, sync } = setup();
    await act(async () => {});
    expect(engine.update).toHaveBeenCalledWith(sync.getView());
    expect(engine.drawTo).toHaveBeenLastCalledWith(canvas);
    const n = engine.drawTo.mock.calls.length;
    set({ canUndo: true });
    await act(async () => {});
    expect(engine.update).toHaveBeenLastCalledWith(expect.objectContaining({ canUndo: true }));
    expect(engine.drawTo.mock.calls.length).toBeGreaterThan(n);
  });

  it("P10: the screen never replaces the sync's page picture (made where both are made, from the numbered entries only)", () => {
    const { sync } = setup();
    expect(sync.setPagePicture).not.toHaveBeenCalled();
  });
});

describe("P4, P6: drawing", () => {
  it("the brush starts in your room colour, Medium (18)", () => {
    setup();
    expect(brushButton()).toHaveAccessibleName("Brush (#7C5CFF, size 18)");
  });

  it("one finger draws: the stroke starts, streams its points and ends when you lift it", () => {
    const { sync, canvas } = setup();
    fireEvent.pointerDown(canvas, at(0.5, 0.5));
    expect(sync.startStroke).toHaveBeenCalledWith("brush", "#7c5cff", 18, [0.5, 0.5]);
    fireEvent.pointerMove(canvas, at(0.6, 0.55));
    expect(sync.addPoint).toHaveBeenLastCalledWith([0.6, 0.55]);
    fireEvent.pointerUp(canvas, at(0.6, 0.55));
    expect(sync.endStroke).toHaveBeenCalledTimes(1);
    expect(sync.dropStroke).not.toHaveBeenCalled();
  });

  it("a new point only once it has moved 0.0012 of the page (÷ the zoom)", () => {
    const { sync, canvas } = setup();
    fireEvent.pointerDown(canvas, at(0.5, 0.5));
    fireEvent.pointerMove(canvas, at(0.5011, 0.5));
    expect(sync.addPoint).not.toHaveBeenCalled();
    fireEvent.pointerMove(canvas, at(0.5013, 0.5));
    expect(sync.addPoint).toHaveBeenCalledTimes(1);
  });

  it("a second finger cancels the stroke into a pinch: dropped, never finished", () => {
    const { sync, canvas } = setup();
    fireEvent.pointerDown(canvas, at(0.2, 0.2));
    fireEvent.pointerDown(canvas, at(0.6, 0.6, { pointerId: 2 }));
    expect(sync.dropStroke).toHaveBeenCalledTimes(1);
    fireEvent.pointerMove(canvas, at(0.7, 0.7, { pointerId: 2 }));
    fireEvent.pointerUp(canvas, at(0.7, 0.7, { pointerId: 2 }));
    fireEvent.pointerUp(canvas, at(0.2, 0.2));
    expect(sync.endStroke).not.toHaveBeenCalled();
    expect(sync.addPoint).not.toHaveBeenCalled();
  });

  it("a cancelled pointer drops the stroke", () => {
    const { sync, canvas } = setup();
    fireEvent.pointerDown(canvas, at(0.2, 0.2));
    fireEvent.pointerCancel(canvas, at(0.2, 0.2));
    expect(sync.dropStroke).toHaveBeenCalledTimes(1);
  });

  it("P9: Space-drag and the middle button pan; they never draw", () => {
    const { sync, canvas } = setup();
    key(" ");
    fireEvent.pointerDown(canvas, at(0.5, 0.5));
    fireEvent.pointerMove(canvas, at(0.6, 0.6));
    fireEvent.pointerUp(canvas, at(0.6, 0.6));
    fireEvent.keyUp(window, { key: " " });
    fireEvent.pointerDown(canvas, at(0.5, 0.5, { button: 1 }));
    fireEvent.pointerUp(canvas, at(0.5, 0.5, { button: 1 }));
    expect(sync.startStroke).not.toHaveBeenCalled();
    expect(sync.endStroke).not.toHaveBeenCalled();
    // After Space is let go, one finger draws again.
    fireEvent.pointerDown(canvas, at(0.5, 0.5));
    expect(sync.startStroke).toHaveBeenCalledTimes(1);
  });

  it("P5: the eraser (E) rubs out, starting on Medium 18", () => {
    const { sync, canvas } = setup();
    key("e");
    fireEvent.pointerDown(canvas, at(0.25, 0.75));
    expect(sync.startStroke).toHaveBeenCalledWith("eraser", "#7c5cff", 18, [0.25, 0.75]);
  });

  it("P6: your pointer over the page goes to the sync (page units, your colour and tool); leaving, null", () => {
    const { sync, canvas } = setup();
    fireEvent.pointerMove(canvas, at(0.3, 0.4));
    expect(sync.pointer).toHaveBeenLastCalledWith([0.3, 0.4], "#7c5cff", "brush");
    fireEvent.pointerLeave(canvas, at(0.3, 0.4));
    expect(sync.pointer).toHaveBeenLastCalledWith(null, "#7c5cff", "brush");
  });

  it("the brush's cursor is a ring the brush's size on screen", () => {
    const { canvas } = setup();
    // 18 page px at 898.67 px across 1600: about 10 px; the ring's svg is 4 px bigger, its hot spot the middle.
    expect(canvas.style.cursor).toMatch(/^url\("data:image\/svg\+xml,.*"\) 7 7, crosshair$/);
    expect(decodeURIComponent(canvas.style.cursor)).toContain('fill="#7c5cff"');
  });
});

describe("P4: Recent (9 slots from the start, the colours that aren't presets, newest first, no repeats)", () => {
  /** Picks a colour in the hex field, then draws a line with it. */
  function drawWith(canvas: HTMLElement, hex: string) {
    if (!screen.queryByRole("textbox", { name: "Hex code" })) fireEvent.click(brushButton());
    fireEvent.change(screen.getByRole("textbox", { name: "Hex code" }), {
      target: { value: hex },
    });
    fireEvent.pointerDown(canvas, at(0.1, 0.1));
    fireEvent.pointerUp(canvas, at(0.1, 0.1));
  }
  const recent = () =>
    screen
      .queryAllByRole("button", { name: /^Recent colour / })
      .map((b) => b.getAttribute("aria-label")!.replace("Recent colour ", ""));
  /** How many of the 9 slots are still empty. */
  const empty = () =>
    screen.getByRole("group", { name: "Recent colours" }).querySelectorAll("[data-recent-empty]")
      .length;

  it("9 empty slots before your first line", () => {
    setup();
    fireEvent.click(brushButton());
    expect(recent()).toEqual([]);
    expect(empty()).toBe(9);
  });

  it("your room colour goes in after your first line", () => {
    const { canvas } = setup();
    fireEvent.pointerDown(canvas, at(0.1, 0.1));
    fireEvent.pointerUp(canvas, at(0.1, 0.1));
    // (The brush is picked already: a tap opens its pop-over.)
    fireEvent.click(brushButton());
    expect(recent()).toEqual(["#7c5cff"]);
    expect(empty()).toBe(8);
  });

  it("the 9th fills the last slot; a 10th pushes out the oldest; a repeat moves to the front; a preset never goes in", () => {
    const { canvas } = setup();
    for (const hex of [
      "#000001",
      "#000002",
      "#000003",
      "#000004",
      "#000005",
      "#000006",
      "#000007",
      "#000008",
    ])
      drawWith(canvas, hex);
    expect(empty()).toBe(1);
    drawWith(canvas, "#000009");
    expect(recent()).toEqual([
      "#000009",
      "#000008",
      "#000007",
      "#000006",
      "#000005",
      "#000004",
      "#000003",
      "#000002",
      "#000001",
    ]);
    expect(empty()).toBe(0);
    drawWith(canvas, "#00000a");
    expect(recent()).toEqual([
      "#00000a",
      "#000009",
      "#000008",
      "#000007",
      "#000006",
      "#000005",
      "#000004",
      "#000003",
      "#000002",
    ]);
    drawWith(canvas, "#000004");
    expect(recent()).toEqual([
      "#000004",
      "#00000a",
      "#000009",
      "#000008",
      "#000007",
      "#000006",
      "#000005",
      "#000003",
      "#000002",
    ]);
    drawWith(canvas, "#EF4444");
    expect(recent()).toEqual([
      "#000004",
      "#00000a",
      "#000009",
      "#000008",
      "#000007",
      "#000006",
      "#000005",
      "#000003",
      "#000002",
    ]);
    expect(empty()).toBe(0);
  });

  it("only what you draw goes in (picking a colour isn't enough), and the eraser's lines don't", () => {
    const { canvas } = setup();
    fireEvent.click(brushButton());
    fireEvent.change(screen.getByRole("textbox", { name: "Hex code" }), {
      target: { value: "#123456" },
    });
    expect(recent()).toEqual([]);
    key("e", {}, document.body);
    fireEvent.pointerDown(canvas, at(0.1, 0.1));
    fireEvent.pointerUp(canvas, at(0.1, 0.1));
    expect(recent()).toEqual([]);
  });
});

describe("P4: the wheel and the brightness bar", () => {
  it("the brightness bar at 0 makes the brush black; the wheel picks a hue at full brightness", () => {
    setup();
    fireEvent.click(brushButton());
    fireEvent.change(screen.getByRole("slider", { name: "Brightness" }), {
      target: { value: "0" },
    });
    expect(brushButton()).toHaveAccessibleName("Brush (#000000, size 18)");
    // (jsdom: the wheel has no size, so any point is its rim: full colour.) Straight up from the middle is red.
    fireEvent.pointerDown(screen.getByRole("slider", { name: "Colour wheel" }), {
      clientX: 0,
      clientY: -10,
      pointerId: 1,
    });
    expect(brushButton()).toHaveAccessibleName("Brush (#FF0000, size 18)");
  });
});

describe("P14: pop-overs close on a click outside or Esc, not on the page", () => {
  it("a click on the page keeps the brush's pop-over open and draws", () => {
    const { sync, canvas } = setup();
    fireEvent.click(brushButton());
    expect(screen.getByRole("group", { name: "Colours" })).toBeInTheDocument();
    fireEvent.pointerDown(canvas, at(0.5, 0.5));
    expect(screen.getByRole("group", { name: "Colours" })).toBeInTheDocument();
    expect(sync.startStroke).toHaveBeenCalledTimes(1);
  });

  it("a click outside closes it", () => {
    setup();
    fireEvent.click(brushButton());
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("group", { name: "Colours" })).toBeNull();
  });

  it("a click inside it doesn't", () => {
    setup();
    fireEvent.click(brushButton());
    fireEvent.pointerDown(screen.getByRole("button", { name: "Green" }));
    expect(screen.getByRole("group", { name: "Colours" })).toBeInTheDocument();
  });

  it("Esc closes it (even from the hex field)", () => {
    setup();
    fireEvent.click(brushButton());
    key("Escape", {}, screen.getByRole("textbox", { name: "Hex code" }));
    expect(screen.queryByRole("group", { name: "Colours" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Zoom" }));
    key("Escape");
    expect(screen.queryByRole("button", { name: "Zoom in" })).toBeNull();
  });
});

describe("P14: the keys", () => {
  it("B and E pick the brush and the eraser", () => {
    setup();
    key("e");
    expect(eraserButton()).toHaveAttribute("aria-pressed", "true");
    key("B");
    expect(brushButton()).toHaveAttribute("aria-pressed", "true");
  });

  it("[ and ] step through Thin 6, Medium 18 and Thick 48 (and stop at the ends)", () => {
    setup();
    key("]");
    expect(brushButton()).toHaveAccessibleName(/size 48\)$/);
    key("]");
    expect(brushButton()).toHaveAccessibleName(/size 48\)$/);
    key("[");
    expect(brushButton()).toHaveAccessibleName(/size 18\)$/);
    key("[");
    expect(brushButton()).toHaveAccessibleName(/size 6\)$/);
    key("[");
    expect(brushButton()).toHaveAccessibleName(/size 6\)$/);
  });

  it("a slider size between the presets: [ goes to the one below, ] to the one above (the mockup's)", () => {
    setup();
    fireEvent.click(brushButton());
    fireEvent.change(screen.getByRole("slider", { name: /^Brush size/ }), {
      target: { value: "30" },
    });
    key("[", {}, document.body);
    expect(brushButton()).toHaveAccessibleName(/size 18\)$/);
  });

  it("P8: Ctrl/Cmd+Z undoes; Ctrl/Cmd+Shift+Z and Ctrl/Cmd+Y redo", () => {
    const { sync } = setup({ canUndo: true, canRedo: true });
    key("z", { ctrlKey: true });
    key("z", { metaKey: true });
    expect(sync.undo).toHaveBeenCalledTimes(2);
    key("Z", { ctrlKey: true, shiftKey: true });
    key("z", { metaKey: true, shiftKey: true });
    key("y", { ctrlKey: true });
    key("y", { metaKey: true });
    expect(sync.redo).toHaveBeenCalledTimes(4);
    expect(sync.undo).toHaveBeenCalledTimes(2);
  });

  it("P9: Ctrl/Cmd + = / + zoom in ×1.25, − out ×0.8, 0 fits; the chip {N}%, on your screen only", () => {
    setup();
    key("=", { ctrlKey: true });
    expect(screen.getByText("125%, on your screen only")).toBeInTheDocument();
    key("+", { metaKey: true });
    expect(screen.getByText("156%, on your screen only")).toBeInTheDocument();
    key("-", { ctrlKey: true });
    expect(screen.getByText("125%, on your screen only")).toBeInTheDocument();
    key("0", { ctrlKey: true });
    expect(screen.queryByText(/on your screen only/)).toBeNull();
  });

  it("P9: never past 400 % or under 100 %", () => {
    setup();
    for (let i = 0; i < 12; i++) key("=", { ctrlKey: true });
    expect(screen.getByText("400%, on your screen only")).toBeInTheDocument();
    for (let i = 0; i < 12; i++) key("-", { ctrlKey: true });
    expect(screen.queryByText(/on your screen only/)).toBeNull();
  });

  it("P9: the chip's Fit goes back to the whole page", () => {
    setup();
    key("=", { ctrlKey: true });
    fireEvent.click(screen.getByRole("button", { name: "Fit" }));
    expect(screen.queryByText(/on your screen only/)).toBeNull();
  });

  it("P9: Ctrl/Cmd+wheel zooms the page; a plain wheel doesn't", () => {
    setup();
    const box = document.querySelector("[data-page-box]")!;
    fireEvent.wheel(box, { deltaY: 10, clientX: 400, clientY: 300 });
    expect(screen.queryByText(/on your screen only/)).toBeNull();
    fireEvent.wheel(box, { deltaY: -50, ctrlKey: true, clientX: 400, clientY: 300 });
    // e^(50 × 0.01) = 1.65
    expect(screen.getByText("165%, on your screen only")).toBeInTheDocument();
  });

  it("P6: your partner's pointer stays the same size at any zoom (scaled by 1 ÷ the zoom)", () => {
    setup({ pointer: { x: 0.5, y: 0.5, colour: "#16a34a", tool: "brush", movedAt: Date.now() } });
    const area = document.querySelector("[data-page-area]") as HTMLElement;
    expect(area.style.getPropertyValue("--inv")).toBe("1");
    key("=", { ctrlKey: true });
    expect(area.style.getPropertyValue("--inv")).toBe("0.8");
    expect(area.style.transform).toContain("scale(1.25)");
    const pen = screen.getByTestId("doodle-pen");
    expect((pen.firstElementChild as HTMLElement).style.transform).toBe("scale(var(--inv))");
  });

  it("every key is ignored while typing in the hex field", () => {
    const { sync } = setup({ canUndo: true, canRedo: true });
    fireEvent.click(brushButton());
    const hex = screen.getByRole("textbox", { name: "Hex code" });
    for (const k of ["e", "[", "]"]) key(k, {}, hex);
    key("z", { ctrlKey: true }, hex);
    key("y", { ctrlKey: true }, hex);
    key("=", { ctrlKey: true }, hex);
    expect(brushButton()).toHaveAccessibleName("Brush (#7C5CFF, size 18)");
    expect(eraserButton()).toHaveAttribute("aria-pressed", "false");
    expect(sync.undo).not.toHaveBeenCalled();
    expect(sync.redo).not.toHaveBeenCalled();
    expect(screen.queryByText(/on your screen only/)).toBeNull();
  });

  it("every key is ignored with Alt", () => {
    const { sync } = setup({ canUndo: true, canRedo: true });
    key("e", { altKey: true });
    key("]", { altKey: true });
    key("z", { altKey: true, ctrlKey: true });
    key("y", { altKey: true, metaKey: true });
    key("=", { altKey: true, ctrlKey: true });
    expect(eraserButton()).toHaveAttribute("aria-pressed", "false");
    expect(brushButton()).toHaveAccessibleName(/size 18\)$/);
    expect(sync.undo).not.toHaveBeenCalled();
    expect(sync.redo).not.toHaveBeenCalled();
    expect(screen.queryByText(/on your screen only/)).toBeNull();
  });

  // (Part 1's "G, S, I and W do nothing" went with #82: they pick their tools, Doodle82.test.tsx.)
});

describe("P8: Undo and Redo, from the view", () => {
  it("disabled with nothing to undo or redo; enabled when the view says so; the buttons call the sync", () => {
    const { set, sync } = setup();
    const undo = screen.getByRole("button", { name: "Undo" });
    const redo = screen.getByRole("button", { name: "Redo" });
    expect(undo).toBeDisabled();
    expect(redo).toBeDisabled();
    set({ canUndo: true });
    expect(undo).toBeEnabled();
    expect(redo).toBeDisabled();
    fireEvent.click(undo);
    expect(sync.undo).toHaveBeenCalledTimes(1);
    set({ canRedo: true, canUndo: false });
    expect(undo).toBeDisabled();
    fireEvent.click(redo);
    expect(sync.redo).toHaveBeenCalledTimes(1);
  });

  it("the keys do nothing when the view says there's nothing to undo or redo", () => {
    const { sync } = setup();
    key("z", { ctrlKey: true });
    key("y", { ctrlKey: true });
    expect(sync.undo).not.toHaveBeenCalled();
    expect(sync.redo).not.toHaveBeenCalled();
  });
});

describe("P6: your partner's pointer", () => {
  it("over the page: a dot in their brush's colour ringed in their room colour, the tag Partner in their colour's ink", () => {
    setup({ pointer: { x: 0.25, y: 0.5, colour: "#16a34a", tool: "brush", movedAt: Date.now() } });
    const pen = screen.getByTestId("doodle-pen");
    expect(pen).toHaveAttribute("data-state", "on");
    expect(pen.style.left).toBe("25%");
    expect(pen.style.top).toBe("50%");
    expect(pen.style.getPropertyValue("--pen")).toBe("#16a34a");
    expect(pen.querySelector("[data-pen-dot]")!.getAttribute("style")).toContain(
      "rgb(232, 87, 156) 0px 0px 0px 2px",
    );
    const tag = pen.querySelector(".doodle-tag") as HTMLElement;
    expect(tag).toHaveTextContent("Partner");
    expect(tag).toHaveStyle({ background: THEIRS.ink });
    expect(tag.querySelector("svg")).not.toBeNull();
  });

  it("P6: on the sync's clock (Date.now): a pointer that moved 3.5 s ago is dim, one that just moved is on", () => {
    setup({
      pointer: { x: 0.5, y: 0.5, colour: "#16a34a", tool: "brush", movedAt: Date.now() - 3500 },
    });
    expect(screen.getByTestId("doodle-pen")).toHaveAttribute("data-state", "dim");
  });

  it("their name from the room when they've given one; the tag flips left near the right edge", () => {
    setup(
      { pointer: { x: 0.9, y: 0.5, colour: "#16a34a", tool: "brush", movedAt: Date.now() } },
      { partnerName: "Sam" },
    );
    const pen = screen.getByTestId("doodle-pen");
    expect(pen.querySelector(".doodle-tag")).toHaveTextContent("Sam");
    expect(pen).toHaveAttribute("data-flip", "yes");
  });

  it("dimmed 3 s after it last moved; on again when it moves; hidden when it leaves", () => {
    vi.useFakeTimers();
    let clock = 10_000;
    const { set } = setup(
      { pointer: { x: 0.5, y: 0.5, colour: "#16a34a", tool: "brush", movedAt: 10_000 } },
      { now: () => clock },
    );
    const pen = screen.getByTestId("doodle-pen");
    clock += 2999;
    act(() => void vi.advanceTimersByTime(2999));
    expect(pen).toHaveAttribute("data-state", "on");
    clock += 1;
    act(() => void vi.advanceTimersByTime(1));
    expect(pen).toHaveAttribute("data-state", "dim");
    set({ pointer: { x: 0.6, y: 0.5, colour: "#16a34a", tool: "brush", movedAt: clock } });
    expect(pen).toHaveAttribute("data-state", "on");
    set({ pointer: null });
    expect(pen).toHaveAttribute("data-state", "hidden");
  });

  it("hidden before it has ever been over the page", () => {
    setup();
    expect(screen.getByTestId("doodle-pen")).toHaveAttribute("data-state", "hidden");
  });
});

describe("P11, P10, P12: the lines on the page", () => {
  it("someone new took your partner's seat: the line and Draw with them", () => {
    const { sync } = setup({ status: "new-person" });
    expect(screen.getByText("Someone new took your partner's seat")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Draw with them" }));
    expect(sync.drawWithThem).toHaveBeenCalledTimes(1);
    expect(sync.retry).not.toHaveBeenCalled();
  });

  it("it couldn't connect: the line and Try again", () => {
    const { sync } = setup({ status: "failed" });
    expect(
      screen.getByText("Couldn't connect to your partner to draw together"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(sync.retry).toHaveBeenCalledTimes(1);
    expect(sync.drawWithThem).not.toHaveBeenCalled();
  });

  it("connecting, connected or idle: no line", () => {
    const { set } = setup({ status: "connecting" });
    for (const status of ["connecting", "connected", "idle"] as const) {
      set({ status });
      expect(screen.queryByText(/your partner/i)).toBeNull();
      expect(screen.queryByRole("button", { name: /Try again|Draw with them/ })).toBeNull();
    }
  });

  it("300 waiting: Waiting for your partner to come back, and the tools wait (nothing starts)", () => {
    const { sync, set, canvas } = setup({ waitingFull: true });
    expect(screen.getByText("Waiting for your partner to come back")).toBeInTheDocument();
    fireEvent.pointerDown(canvas, at(0.5, 0.5));
    fireEvent.pointerUp(canvas, at(0.5, 0.5));
    expect(sync.startStroke).not.toHaveBeenCalled();
    expect(sync.endStroke).not.toHaveBeenCalled();
    set({ waitingFull: false });
    expect(screen.queryByText("Waiting for your partner to come back")).toBeNull();
    fireEvent.pointerDown(canvas, at(0.5, 0.5));
    expect(sync.startStroke).toHaveBeenCalledTimes(1);
  });

  it("cut off: Drawing paused: too much came from your partner's browser", () => {
    const { set } = setup();
    expect(screen.queryByText(/Drawing paused/)).toBeNull();
    set({ cutOff: true });
    expect(
      screen.getByText("Drawing paused: too much came from your partner's browser"),
    ).toBeInTheDocument();
  });

  it("the lines are read out (a status)", () => {
    setup({ status: "failed" });
    expect(
      screen
        .getByText("Couldn't connect to your partner to draw together")
        .closest("[role=status]"),
    ).not.toBeNull();
  });
});

describe("P13: Save as picture", () => {
  it("downloads the engine's 1600 × 1200 PNG as magnolia-doodle-YYYY-MM-DD.png; the toast for 3 s", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    vi.setSystemTime(new Date("2026-12-22T15:00:00Z"));
    const clicks: HTMLAnchorElement[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicks.push(this);
    });
    const url = vi.fn(() => "blob:doodle");
    Object.assign(URL, { createObjectURL: url, revokeObjectURL: vi.fn() });
    const { engine } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Save as picture" }));
    await act(async () => {});
    expect(engine.savePng).toHaveBeenCalledTimes(1);
    expect(url).toHaveBeenCalledWith(await engine.savePng.mock.results[0]!.value);
    expect(clicks).toHaveLength(1);
    expect(clicks[0]!.download).toBe("magnolia-doodle-2026-12-22.png");
    expect(screen.getByText("Saved as a picture (1600×1200)")).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(2999));
    expect(screen.getByText("Saved as a picture (1600×1200)")).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(1));
    expect(screen.queryByText("Saved as a picture (1600×1200)")).toBeNull();
    click.mockRestore();
  });
});

describe("part 3's tools (#83: Paper and Clear came on with the requests; Finish with the room's)", () => {
  it("Paper and Clear are on with your partner here; Finish waits for the room's part", () => {
    setup();
    for (const name of ["Paper", "Clear the page"])
      expect(screen.getByRole("button", { name })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Finish" })).toBeDisabled();
  });
});

describe("P5: the eraser's own size", () => {
  const draw = (canvas: HTMLElement) => {
    fireEvent.pointerDown(canvas, at(0.4, 0.4));
    fireEvent.pointerUp(canvas, at(0.4, 0.4));
  };
  /** The last line's tool and size. */
  const lastSize = (sync: ReturnType<typeof setup>["sync"]) => {
    const [ink, , size] = sync.startStroke.mock.calls.at(-1)!;
    return [ink, size];
  };

  it("starts on Medium 18 even after the brush's size changed; each keeps its own when you switch back", () => {
    const { sync, canvas } = setup();
    key("]"); // the brush: Thick 48
    key("e");
    expect(eraserButton()).toHaveAccessibleName("Eraser (size 18)");
    draw(canvas);
    expect(lastSize(sync)).toEqual(["eraser", 18]);
    key("["); // the eraser: Thin 6
    expect(eraserButton()).toHaveAccessibleName("Eraser (size 6)");
    expect(brushButton()).toHaveAccessibleName(/size 48\)$/);
    draw(canvas);
    expect(lastSize(sync)).toEqual(["eraser", 6]);
    key("b");
    expect(brushButton()).toHaveAccessibleName(/size 48\)$/);
    draw(canvas);
    expect(lastSize(sync)).toEqual(["brush", 48]);
    key("e");
    draw(canvas);
    expect(lastSize(sync)).toEqual(["eraser", 6]);
  });

  it("[ and ] with the eraser picked change only the eraser's size", () => {
    setup();
    key("e");
    key("]");
    expect(eraserButton()).toHaveAccessibleName("Eraser (size 48)");
    key("]");
    expect(eraserButton()).toHaveAccessibleName("Eraser (size 48)");
    expect(brushButton()).toHaveAccessibleName(/size 18\)$/);
    key("[");
    key("[");
    key("[");
    expect(eraserButton()).toHaveAccessibleName("Eraser (size 6)");
    expect(brushButton()).toHaveAccessibleName(/size 18\)$/);
  });

  it("the first tap picks it, the next opens its sizes (Medium pressed); a size there is the eraser's", () => {
    const { sync, canvas } = setup();
    fireEvent.click(eraserButton());
    expect(screen.queryByRole("group", { name: "Eraser sizes" })).toBeNull();
    fireEvent.click(eraserButton());
    const sizes = screen.getByRole("group", { name: "Eraser sizes" });
    expect(within(sizes).getByRole("button", { name: /Medium/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(within(sizes).getByRole("button", { name: /Thick/ }));
    // Each tool's label shows its own size, never the other's.
    expect(eraserButton()).toHaveAccessibleName("Eraser (size 48)");
    expect(brushButton()).toHaveAccessibleName("Brush (#7C5CFF, size 18)");
    draw(canvas);
    expect(lastSize(sync)).toEqual(["eraser", 48]);
  });

  it("the cursor is a ring the eraser's own size", () => {
    const { canvas } = setup();
    key("]"); // the brush: 48, about 27 px on screen
    key("e"); // the eraser: 18, about 10 px
    expect(canvas.style.cursor).toMatch(/\) 7 7, crosshair$/);
    expect(decodeURIComponent(canvas.style.cursor)).toContain('fill="none"');
  });

  it("picking the other tool closes this one's pop-over, both ways (the keys and the buttons)", () => {
    setup();
    fireEvent.click(eraserButton());
    fireEvent.click(eraserButton());
    expect(screen.getByRole("group", { name: "Eraser sizes" })).toBeInTheDocument();
    key("b");
    expect(screen.queryByRole("group", { name: "Eraser sizes" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Colours" })).toBeNull();
    fireEvent.click(brushButton());
    expect(screen.getByRole("group", { name: "Colours" })).toBeInTheDocument();
    fireEvent.click(eraserButton());
    expect(screen.queryByRole("group", { name: "Colours" })).toBeNull();
    expect(screen.queryByRole("group", { name: "Eraser sizes" })).toBeNull();
    fireEvent.click(eraserButton());
    expect(screen.getByRole("group", { name: "Eraser sizes" })).toBeInTheDocument();
    fireEvent.click(brushButton());
    expect(screen.queryByRole("group", { name: "Eraser sizes" })).toBeNull();
    key("e");
    fireEvent.click(brushButton());
    fireEvent.click(brushButton());
    expect(screen.getByRole("group", { name: "Colours" })).toBeInTheDocument();
    key("e");
    expect(screen.queryByRole("group", { name: "Colours" })).toBeNull();
  });

  it("a click outside or Esc closes it; a click on the page keeps it open", () => {
    const { canvas } = setup();
    fireEvent.click(eraserButton());
    fireEvent.click(eraserButton());
    fireEvent.pointerDown(canvas, at(0.5, 0.5));
    expect(screen.getByRole("group", { name: "Eraser sizes" })).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("group", { name: "Eraser sizes" })).toBeNull();
    fireEvent.click(eraserButton());
    expect(screen.getByRole("group", { name: "Eraser sizes" })).toBeInTheDocument();
    key("Escape");
    expect(screen.queryByRole("group", { name: "Eraser sizes" })).toBeNull();
  });
});

describe("#80: the connection's test-only signal (the browser tests' build only)", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("absent in a real build: nothing on the page says how the connection is", () => {
    setup({ status: "connected" });
    expect(screen.getByTestId("doodle")).not.toHaveAttribute("data-e2e-link");
    expect(document.querySelector("[data-e2e-link]")).toBeNull();
  });

  it("with the tests' signal on: the connection's state, kept up to date", () => {
    vi.stubEnv("NEXT_PUBLIC_E2E_SIGNALS", "1");
    const { set } = setup({ status: "connecting" });
    expect(screen.getByTestId("doodle")).toHaveAttribute("data-e2e-link", "connecting");
    set({ status: "connected" });
    expect(screen.getByTestId("doodle")).toHaveAttribute("data-e2e-link", "connected");
    set({ status: "failed" });
    expect(screen.getByTestId("doodle")).toHaveAttribute("data-e2e-link", "failed");
  });
});
