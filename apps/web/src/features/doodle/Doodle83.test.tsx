import { COLOURS, contrast, WHITE_PAPER, type Paper } from "@magnolia/shared";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Doodle, type DoodleProps } from "./Doodle";
import type { DoodleSyncLike, DoodleView, PageEngineLike } from "./types";

/**
 * #83 P21–P23 on Doodle's screen (docs/specs/80-doodle.md P21–P23, the mockup's `waiting` and `asked`): yours "Waiting
 * for your partner to agree to {what}" with Cancel; theirs two lines, "Your partner wants to {what}" then Not now and
 * Agree, Agree on the right, tinted in their colour (AA in every room colour, light and dark); the toasts; Clear and
 * Paper disabled while your partner isn't here; the paper's draft and "Asked"; the ink flip; a clear drops what you
 * were placing. Driven by a pretend sync. (Tests written before the code.)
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
const NIGHT_GRID: Paper = { tone: "night", pattern: "grid" };
const NONE = {
  clear: { mine: false, theirs: false },
  paper: { mine: null, theirs: null },
  ready: true,
};
const withReq = (
  r: Partial<{
    clear: { mine: boolean; theirs: boolean };
    paper: { mine: Paper | null; theirs: Paper | null };
    ready: boolean;
  }>,
) => ({ requests: { ...NONE, ...r } }) as Partial<DoodleView>;
const lines = () => screen.queryAllByRole("status").map((s) => s.textContent);

describe("#83 P21: your own request (the mockup's `waiting`)", () => {
  it("P21: Waiting for your partner to agree to clear the page, and Cancel", () => {
    const { sync } = setup(withReq({ clear: { mine: true, theirs: false } }));
    const chip = screen
      .getByText(/Waiting for your partner to agree to clear the page/)
      .closest("[role=status]")!;
    expect(chip).not.toHaveAttribute("data-ask");
    fireEvent.click(within(chip as HTMLElement).getByRole("button", { name: "Cancel" }));
    expect(sync.cancel).toHaveBeenCalledWith("clear");
  });

  it("P21: the paper's words, all six; with a name, the name", () => {
    const papers: Array<[Paper, string]> = [
      [{ tone: "white", pattern: "blank" }, "White"],
      [{ tone: "white", pattern: "grid" }, "White, grid"],
      [{ tone: "white", pattern: "lined" }, "White, lined"],
      [{ tone: "night", pattern: "blank" }, "Night"],
      [{ tone: "night", pattern: "grid" }, "Night, grid"],
      [{ tone: "night", pattern: "lined" }, "Night, lined"],
    ];
    const { set, unmount } = setup(withReq({ paper: { mine: papers[0]![0], theirs: null } }));
    for (const [paper, name] of papers) {
      set(withReq({ paper: { mine: paper, theirs: null } }));
      expect(lines()).toContain(
        `Waiting for your partner to agree to change the paper to ${name}Cancel`,
      );
    }
    unmount();
    setup(withReq({ paper: { mine: NIGHT_GRID, theirs: null } }), { partnerName: "Sam" });
    expect(lines()).toContain("Waiting for Sam to agree to change the paper to Night, gridCancel");
  });
});

describe("#83 P21: your partner's request (the mockup's `asked`)", () => {
  it("P21: two lines, the words then Not now and Agree, Agree on the right; each answers", () => {
    const { sync } = setup(withReq({ clear: { mine: false, theirs: true } }));
    const chip = document.querySelector("[data-ask]") as HTMLElement;
    expect(chip.children[0]!.textContent).toBe("Your partner wants to clear the page");
    const buttons = within(chip)
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(buttons).toEqual(["Not now", "Agree"]);
    fireEvent.click(within(chip).getByRole("button", { name: "Agree" }));
    expect(sync.agree).toHaveBeenCalledWith("clear");
    fireEvent.click(within(chip).getByRole("button", { name: "Not now" }));
    expect(sync.notNow).toHaveBeenCalledWith("clear");
  });

  it("P21: with their name: Sam wants to change the paper to Night, grid", () => {
    const { sync } = setup(withReq({ paper: { mine: null, theirs: NIGHT_GRID } }), {
      partnerName: "Sam",
    });
    expect(screen.getByText("Sam wants to change the paper to Night, grid")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Agree" }));
    expect(sync.agree).toHaveBeenCalledWith("paper");
  });

  it("P21: tinted in the asker's room colour: the card mixed 18 % with it, ringed 2 px in it, the page's text colour", () => {
    setup(withReq({ clear: { mine: false, theirs: true } }));
    const chip = document.querySelector("[data-ask]") as HTMLElement;
    expect(chip.style.background).toBe(`color-mix(in srgb, ${THEIRS.colour} 18%, var(--card))`);
    expect(chip.style.boxShadow).toContain(`0 0 0 2px ${THEIRS.colour}`);
    expect(chip.style.color).toBe("var(--foreground)");
  });

  it("P21: Clear and Paper both waiting: both lines (Clear's first, as the mockup)", () => {
    setup(
      withReq({ clear: { mine: true, theirs: false }, paper: { mine: null, theirs: NIGHT_GRID } }),
    );
    const ls = lines();
    const c = ls.findIndex((l) =>
      l?.startsWith("Waiting for your partner to agree to clear the page"),
    );
    const p = ls.findIndex((l) =>
      l?.startsWith("Your partner wants to change the paper to Night, grid"),
    );
    expect(c).toBeGreaterThanOrEqual(0);
    expect(p).toBeGreaterThan(c);
  });
});

/** srgb color-mix(colour p%, card) as the browser mixes it. */
function mix(hex: string, card: string, p: number) {
  const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  const out = [1, 3, 5].map((i) => Math.round(ch(hex, i) * p + ch(card, i) * (1 - p)));
  return `#${out.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

describe("#83 P21: the request's contrast, every room colour, light and dark (the table in 80-doodle.md)", () => {
  // The theme's card and text colours (globals.css), light and dark.
  const THEME = {
    light: { card: "#ffffff", fg: "#2a2340" },
    dark: { card: "#231e3a", fg: "#f4f1ff" },
  };
  const TABLE: Record<string, [number, number]> = {
    Blue: [11.55, 12.22],
    Pink: [12.1, 11.31],
    Red: [11.7, 11.76],
    Green: [12.11, 11.37],
    Violet: [12.65, 10.48],
    "Baby Blue": [13.28, 9.72],
    Lime: [13.77, 9.35],
    Orange: [12.38, 11.0],
  };
  for (const c of COLOURS)
    it(`AA: ${c.name}, light and dark (the mockup's measurements)`, () => {
      const [light, dark] = TABLE[c.name]!;
      const l = contrast(THEME.light.fg, mix(c.colour, THEME.light.card, 0.18));
      const d = contrast(THEME.dark.fg, mix(c.colour, THEME.dark.card, 0.18));
      expect(l).toBeGreaterThanOrEqual(4.5);
      expect(d).toBeGreaterThanOrEqual(4.5);
      expect(l).toBeCloseTo(light, 1);
      expect(d).toBeCloseTo(dark, 1);
    });

  it("the theme's colours are the ones measured (globals.css)", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const css = readFileSync(resolve(process.cwd(), "src/app/globals.css"), "utf8");
    expect(css).toMatch(/--foreground: #2a2340;/);
    expect(css).toMatch(/--card: #ffffff;/);
    expect(css).toMatch(/--foreground: #f4f1ff;/);
    expect(css).toMatch(/--card: #231e3a;/);
  });
});

describe("#83 P21, D11: Clear and Paper", () => {
  it("D11: disabled while your partner isn't here, titled Your partner needs to be here", () => {
    const { set } = setup(withReq({ ready: false }));
    for (const name of ["Paper", "Clear the page"]) {
      const b = screen.getByRole("button", { name });
      expect(b).toBeDisabled();
      expect(b).toHaveAttribute("title", "Your partner needs to be here");
    }
    set(withReq({ ready: true }));
    for (const name of ["Paper", "Clear the page"]) {
      expect(screen.getByRole("button", { name })).toBeEnabled();
      expect(screen.getByRole("button", { name })).toHaveAttribute("title", name);
    }
  });

  it("P21: Clear asks; pressed while yours waits, it takes it back (it shows pressed)", () => {
    const { sync, set } = setup();
    const clear = () => screen.getByRole("button", { name: "Clear the page" });
    fireEvent.click(clear());
    expect(sync.request).toHaveBeenCalledWith({ k: "clear" });
    set(withReq({ clear: { mine: true, theirs: false } }));
    expect(clear()).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(clear());
    expect(sync.cancel).toHaveBeenCalledWith("clear");
  });

  it("P23: the pop-over picks a draft; Change the paper asks and closes it; it reads Asked while yours waits", () => {
    const { sync, set } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Paper" }));
    fireEvent.click(screen.getByRole("button", { name: "Night" }));
    fireEvent.click(screen.getByRole("button", { name: "Grid" }));
    expect(sync.request).not.toHaveBeenCalled(); // (a draft until you ask)
    fireEvent.click(screen.getByRole("button", { name: "Change the paper" }));
    expect(sync.request).toHaveBeenCalledWith({ k: "paper", paper: NIGHT_GRID });
    expect(document.querySelector("[data-pop=paper]")).toBeNull();
    set(withReq({ paper: { mine: NIGHT_GRID, theirs: null } }));
    fireEvent.click(screen.getByRole("button", { name: "Paper" }));
    expect(screen.getByRole("button", { name: "Asked" })).toBeDisabled();
  });

  it("P12: asked within a second of your last ask (busy): the pop-over stays open with your pick, to ask again (review L3)", () => {
    const { sync } = setup();
    sync.request.mockReturnValueOnce("busy" as never);
    fireEvent.click(screen.getByRole("button", { name: "Paper" }));
    fireEvent.click(screen.getByRole("button", { name: "Night" }));
    fireEvent.click(screen.getByRole("button", { name: "Grid" }));
    fireEvent.click(screen.getByRole("button", { name: "Change the paper" }));
    expect(document.querySelector("[data-pop=paper]")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Change the paper" }));
    expect(sync.request).toHaveBeenLastCalledWith({ k: "paper", paper: NIGHT_GRID });
    expect(document.querySelector("[data-pop=paper]")).toBeNull();
  });

  it("P21: picking the paper you already have, while yours waits, takes it back", () => {
    const { sync } = setup(withReq({ paper: { mine: NIGHT_GRID, theirs: null } }));
    fireEvent.click(screen.getByRole("button", { name: "Paper" }));
    fireEvent.click(screen.getByRole("button", { name: "White" }));
    fireEvent.click(screen.getByRole("button", { name: "Blank" }));
    expect(sync.request).toHaveBeenLastCalledWith({ k: "paper", paper: WHITE_PAPER });
  });
});

describe("#83 P22, P23: agreed", () => {
  it("P22: Cleared for both of you", () => {
    const { set } = setup();
    set({ agreed: { n: 1, k: "clear" } });
    expect(screen.getByText("Cleared for both of you")).toBeInTheDocument();
  });

  it("P23: Changed the paper to Night, grid for both of you", () => {
    const { set } = setup();
    set({ agreed: { n: 1, k: "paper", paper: NIGHT_GRID }, paper: NIGHT_GRID });
    expect(
      screen.getByText("Changed the paper to Night, grid for both of you"),
    ).toBeInTheDocument();
  });

  it("no toast for one agreed before this screen opened", () => {
    const { set } = setup({ agreed: { n: 3, k: "clear" } });
    expect(screen.queryByText("Cleared for both of you")).toBeNull();
    // Nor when anything else on the page changes after.
    set({ canUndo: true });
    expect(screen.queryByText("Cleared for both of you")).toBeNull();
    // The next one is news.
    set({ agreed: { n: 4, k: "clear" } });
    expect(screen.getByText("Cleared for both of you")).toBeInTheDocument();
  });

  it("P23: Ink flips to White on Night, and White back to Ink on White; another colour stays", () => {
    const { set } = setup();
    fireEvent.click(brushButton()); // (picked already: opens its colours)
    fireEvent.click(screen.getByRole("button", { name: "Ink" }));
    expect(brushButton()).toHaveAccessibleName(/^Brush \(#2A2340/);
    set({ agreed: { n: 1, k: "paper", paper: NIGHT_GRID }, paper: NIGHT_GRID });
    expect(brushButton()).toHaveAccessibleName(/^Brush \(#FFFFFF/);
    set({ agreed: { n: 2, k: "paper", paper: WHITE_PAPER }, paper: WHITE_PAPER });
    expect(brushButton()).toHaveAccessibleName(/^Brush \(#2A2340/);
    fireEvent.click(screen.getByRole("button", { name: "Red" }));
    set({ agreed: { n: 3, k: "paper", paper: NIGHT_GRID }, paper: NIGHT_GRID });
    expect(brushButton()).toHaveAccessibleName(/^Brush \(#EF4444/);
  });

  it("P22: what you were placing (a selection) is dropped when the clear is agreed; nothing is sent", () => {
    const { set, sync, canvas } = setup();
    key("s");
    fireEvent.pointerDown(canvas, at(0.1, 0.1));
    fireEvent.pointerMove(canvas, at(0.5, 0.5));
    fireEvent.pointerUp(canvas, at(0.5, 0.5));
    expect(document.querySelector("[data-placed]")).not.toBeNull();
    set({ agreed: { n: 1, k: "clear" } });
    expect(document.querySelector("[data-placed]")).toBeNull();
    expect(sync.pixels).not.toHaveBeenCalled();
  });
});
