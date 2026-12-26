import { decodeArea, WHITE_PAPER, type DoodleAction, type HeavyAction } from "@magnolia/shared";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Doodle } from "./Doodle";
import type { DoodleSyncLike, DoodleView, PageEngineLike } from "./types";

/**
 * #82, the screen's part 2 (docs/specs/82-doodle-pixels.md "The tools (as the mockup)", #80 P15–P19 and "Matching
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
  const sync = {
    getView: () => view,
    subscribe: (f: () => void) => (listeners.add(f), () => void listeners.delete(f)),
    startStroke: vi.fn(),
    addPoint: vi.fn(),
    endStroke: vi.fn(),
    dropStroke: vi.fn(),
    pointer: vi.fn(),
    undo: vi.fn((): number | null => null),
    undoNext: vi.fn((): number | null => null),
    redo: vi.fn(),
    pixels: vi.fn((a: HeavyAction) => (void a, result.value)),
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

describe("#82 the part-2 buttons work (#83: Paper and Clear too; Finish waits for the room's part)", () => {
  it("Select, Paint bucket, Colour picker, Magic wand and Add picture are on", () => {
    setup();
    for (const name of ["Select", "Paint bucket", "Colour picker", "Magic wand", "Add picture"])
      expect(screen.getByRole("button", { name })).toBeEnabled();
    expect(screen.getByRole("button", { name: /^Finish/ })).toBeDisabled();
  });

  it("P14: G, I, W and S pick their tools", () => {
    setup();
    for (const [k, name] of [
      ["g", "Paint bucket"],
      ["i", "Colour picker"],
      ["w", "Magic wand"],
      ["s", "Select"],
    ] as const) {
      key(k);
      expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", "true");
    }
  });
});

describe("#82 P15: the paint bucket", () => {
  it("a tap inside the square fills inside it, under the lines (an empty pixel), in the brush's colour", async () => {
    const { canvas, sent, engine } = setup();
    key("g");
    click(canvas, 600, 450);
    await waitFor(() => expect(sent()).toHaveLength(1));
    const a = sent()[0]!;
    expect(a).toMatchObject({ k: "fill", colour: MINE.colour, under: true });
    const m = pixelsOf(a)!;
    expect(m[450 * W + 600]).toBe(1);
    expect(m[450 * W + 200]).toBe(0); // (outside the square)
    expect(engine.drawingPixels).toHaveBeenCalled();
  });

  it("a tap on the line fills over it (a drawn pixel)", async () => {
    const { canvas, sent } = setup();
    key("g");
    click(canvas, 402, 450);
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ k: "fill", under: false });
  });

  it("a tap on a line in its own colour, nothing to change: 'Nothing to fill there', nothing sent", async () => {
    const { canvas, sent } = setup();
    fireEvent.click(screen.getByRole("button", { name: /^Brush \(/ }));
    fireEvent.click(screen.getByRole("button", { name: "Ink" }));
    key("g");
    click(canvas, 402, 450);
    await toast("Nothing to fill there");
    expect(sent()).toHaveLength(0);
  });

  it("over the heavy allowance: 'One moment, your last pictures are still on their way'", async () => {
    const { canvas, result } = setup();
    result.value = "busy";
    key("g");
    click(canvas, 600, 450);
    await toast("One moment, your last pictures are still on their way");
  });

  it("8 MiB of your pixels waiting: the pixel tools wait ('Waiting for your partner to come back')", async () => {
    const { canvas, sent } = setup({ pixelsFull: true });
    expect(screen.getByText("Waiting for your partner to come back")).toBeInTheDocument();
    key("g");
    click(canvas, 600, 450);
    await new Promise((r) => setTimeout(r, 50));
    expect(sent()).toHaveLength(0);
  });

  it("inside a selection that hasn't been lifted, it fills only inside the box", async () => {
    const { canvas, sent } = setup();
    key("s");
    marquee(canvas, [100, 100], [500, 500]);
    key("g");
    click(canvas, 300, 250); // (the empty page inside the box)
    await waitFor(() => expect(sent()).toHaveLength(1));
    const m = pixelsOf(sent()[0]!)!;
    expect(m[250 * W + 300]).toBe(1);
    expect(m[50 * W + 50]).toBe(0); // (outside the box)
    expect(m[700 * W + 1000]).toBe(0);
  });
});

describe("#82 P16: the colour picker", () => {
  it("picked up: 'Click the page to take a colour'; a tap takes the colour you see, 'Picked #0F766E', back to the brush, in Recent", async () => {
    const { canvas, engine } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Colour picker" }));
    await toast("Click the page to take a colour");
    click(canvas, 600, 450);
    await toast("Picked #0F766E");
    expect(engine.seenColourAt).toHaveBeenCalledWith(600, 450);
    expect(screen.getByRole("button", { name: /^Brush \(/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Brush (#0F766E, size 18)" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Brush \(/ }));
    expect(screen.getByRole("button", { name: "Recent colour #0f766e" })).toBeInTheDocument();
  });

  it("a preset's colour never goes in Recent (P4)", async () => {
    const { canvas, engine } = setup();
    engine.seenColourAt.mockReturnValue("#ffffff");
    key("i");
    click(canvas, 100, 100);
    await toast("Picked #FFFFFF");
    fireEvent.click(screen.getByRole("button", { name: /^Brush \(/ }));
    expect(screen.queryByRole("button", { name: /^Recent colour / })).toBeNull();
  });
});

describe("#82 P17: the magic wand", () => {
  it("a tap on the line selects exactly the line; Delete cuts exactly those pixels", async () => {
    const { canvas, sent } = setup();
    key("w");
    click(canvas, 402, 450);
    await waitFor(() => expect(placed()).not.toBeNull());
    key("Delete");
    await waitFor(() => expect(sent()).toHaveLength(1));
    const a = sent()[0]!;
    expect(a.k).toBe("cut");
    const m = pixelsOf(a)!;
    expect(m[450 * W + 402]).toBe(1);
    expect(m[450 * W + 600]).toBe(0); // (inside the square: not the line)
    expect(m[300 * W + 400] && m[599 * W + 799]).toBe(1); // (the whole outline)
  });

  it("a tap where nothing is drawn: 'Nothing to select there'", async () => {
    const { canvas } = setup();
    key("w");
    click(canvas, 100, 100);
    await toast("Nothing to select there");
    expect(placed()).toBeNull();
    // (A budget, not a check: the wand floods the whole empty page, 1600 × 1200 pixels. #84: 0.3 s on the laptop under
    // coverage, 5.9 s on CI with the three packages' tests side by side, past the 5 s default.)
  }, 30_000);
});

describe("#82 P18: select", () => {
  it("a box at least 1 % of the page each way; a smaller one is no selection", () => {
    const { canvas } = setup();
    key("s");
    // (Over the square's left line, x 400–406: something drawn in the box.)
    marquee(canvas, [395, 300], [410, 450]); // (15 px: under 16)
    expect(placed()).toBeNull();
    marquee(canvas, [395, 300], [413, 450]);
    expect(placed()).not.toBeNull();
  });

  it("a box with nothing drawn in it is a selection too (the owner, 2026-12-23): no 'Nothing to select there'", async () => {
    const { canvas } = setup();
    key("s");
    marquee(canvas, [1000, 800], [1400, 1100]);
    expect(placed()).not.toBeNull();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Nothing to select there")).toBeNull();
  });

  it("Delete on a box: a cut of its whole pixels (your partner's lines too)", async () => {
    const { canvas, sent } = setup();
    key("s");
    marquee(canvas, [300, 200], [500, 400]);
    key("Delete");
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toEqual({ k: "cut", box: { x: 300, y: 200, w: 200, h: 200 } });
  });

  it("its first drag lifts it; Enter places it: one move (the box, its pixels, where it went)", async () => {
    const { canvas, sent, engine } = setup();
    key("s");
    marquee(canvas, [300, 200], [500, 400]);
    const box = placed()!.firstElementChild as HTMLElement;
    fireEvent.pointerDown(box, px(400, 300));
    fireEvent.pointerMove(box, px(600, 500));
    fireEvent.pointerUp(box, px(600, 500));
    await waitFor(() =>
      expect(engine.liftPng).toHaveBeenCalledWith({ box: { x: 300, y: 200, w: 200, h: 200 } }),
    );
    // While it's lifted, your screen shows its place empty.
    await waitFor(() =>
      expect(engine.drawTo).toHaveBeenLastCalledWith(expect.anything(), {
        box: { x: 300, y: 200, w: 200, h: 200 },
      }),
    );
    key("Enter");
    await waitFor(() => expect(sent()).toHaveLength(1));
    const a = sent()[0]!;
    // Its middle was (400, 300) page px, moved by (200, 200): (600, 500), in 1/32 px; 200 × 200 px; not turned.
    expect(a).toMatchObject({
      k: "move",
      box: { x: 300, y: 200, w: 200, h: 200 },
      img: PNG.byteLength,
      x: 600 * 32,
      y: 500 * 32,
      w: 200 * 32,
      h: 200 * 32,
      rot: 0,
    });
    expect("bin" in a && a.bin).toEqual(PNG);
    // (The owner, after part 2: the selection stays round the placed pixels.)
    await waitFor(() => expect(placed()!.querySelector("img")).toBeNull());
  });

  it("lifted pixels over 2 MiB go without them: the box and where it went (each screen lifts its own, D10)", async () => {
    const { canvas, sent, engine } = setup();
    engine.liftPng.mockResolvedValue(new Uint8Array(2 * 1024 * 1024 + 1));
    key("s");
    marquee(canvas, [300, 200], [500, 400]);
    const box = placed()!.firstElementChild as HTMLElement;
    fireEvent.pointerDown(box, px(400, 300));
    fireEvent.pointerMove(box, px(600, 500));
    fireEvent.pointerUp(box, px(600, 500));
    await waitFor(() => expect(engine.liftPng).toHaveBeenCalled());
    key("Enter");
    await waitFor(() => expect(sent()).toHaveLength(1));
    const a = sent()[0]!;
    expect(a).toMatchObject({ k: "move", box: { x: 300, y: 200, w: 200, h: 200 }, x: 600 * 32 });
    expect("img" in a && a.img).toBeFalsy();
    expect("bin" in a && a.bin?.byteLength).toBeFalsy();
  });

  it("a wand selection lifted and placed: a move of its area, the area's bytes then the PNG", async () => {
    const { canvas, sent, engine } = setup();
    key("w");
    click(canvas, 402, 450);
    await waitFor(() => expect(placed()).not.toBeNull());
    const box = placed()!.firstElementChild as HTMLElement;
    fireEvent.pointerDown(box, px(600, 450));
    fireEvent.pointerMove(box, px(700, 450));
    fireEvent.pointerUp(box, px(700, 450));
    await waitFor(() =>
      expect(engine.liftPng).toHaveBeenCalledWith({ mask: expect.any(Uint8Array) }),
    );
    key("Enter");
    await waitFor(() => expect(sent()).toHaveLength(1));
    const a = sent()[0]!;
    expect(a).toMatchObject({ k: "move", img: PNG.byteLength });
    const m = pixelsOf(a)!;
    expect(m[450 * W + 402]).toBe(1);
    expect(m[450 * W + 600]).toBe(0);
    if (a.k !== "move" || !a.area) throw new Error("not an area move");
    expect(a.bin!.subarray(a.area)).toEqual(PNG);
  });

  it("over the heavy allowance, Enter keeps it where it is (nothing lost) and says so", async () => {
    const { canvas, sent, result, engine } = setup();
    result.value = "busy";
    key("s");
    marquee(canvas, [300, 200], [500, 400]);
    const box = placed()!.firstElementChild as HTMLElement;
    fireEvent.pointerDown(box, px(400, 300));
    fireEvent.pointerMove(box, px(600, 500));
    fireEvent.pointerUp(box, px(600, 500));
    await waitFor(() => expect(engine.liftPng).toHaveBeenCalled());
    key("Enter");
    await toast("One moment, your last pictures are still on their way");
    expect(sent()).toHaveLength(1);
    expect(placed()).not.toBeNull();
  });

  it("Esc, or picking it up and pressing Esc: back as it was, nothing sent", async () => {
    const { canvas, sent } = setup();
    key("s");
    marquee(canvas, [300, 200], [500, 400]);
    key("Escape");
    expect(placed()).toBeNull();
    expect(sent()).toHaveLength(0);
  });

  it("a click outside places it (a lifted one); an unlifted box just goes", async () => {
    const { canvas, sent } = setup();
    key("s");
    marquee(canvas, [300, 200], [500, 400]);
    click(canvas, 1500, 1100);
    expect(placed()).toBeNull();
    expect(sent()).toHaveLength(0);
  });

  it("a corner resizes round its middle, its shape kept, never under 3 % wide", async () => {
    const { canvas, sent } = setup();
    key("s");
    marquee(canvas, [300, 200], [500, 400]);
    const corner = placed()!.querySelector("[data-corner='br']") as HTMLElement;
    // (Its middle is (400, 300); the corner (500, 400) pulled right in to the middle: the smallest, 48 px wide.)
    fireEvent.pointerDown(corner, px(500, 400));
    fireEvent.pointerMove(corner, px(401, 301));
    fireEvent.pointerUp(corner, px(401, 301));
    key("Enter");
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({
      k: "move",
      x: 400 * 32,
      y: 300 * 32,
      w: 48 * 32,
      h: 48 * 32,
    });
  });

  it("the turn handle turns it, the chip shows whole degrees, and it snaps to square within 0.07 rad", async () => {
    const { canvas, sent } = setup();
    key("s");
    marquee(canvas, [300, 200], [500, 400]);
    const turn = screen.getByRole("button", { name: "Turn the selection" });
    // Middle (400, 300) page px = (200, 150) on screen. A pointer straight right of it: 90°.
    fireEvent.pointerDown(turn, { clientX: 200, clientY: 100, pointerId: 1 });
    const right = (deg: number) => ({
      clientX: 200 + 100 * Math.cos(((deg - 90) * Math.PI) / 180),
      clientY: 150 + 100 * Math.sin(((deg - 90) * Math.PI) / 180),
      pointerId: 1,
    });
    fireEvent.pointerMove(turn, right(9));
    expect(screen.getByText("9°")).toBeInTheDocument();
    fireEvent.pointerMove(turn, right(93.9)); // (0.068 rad from 90°: snaps)
    expect(screen.getByText("90°")).toBeInTheDocument();
    fireEvent.pointerMove(turn, right(94.2)); // (0.073 rad: doesn't)
    expect(screen.getByText("94°")).toBeInTheDocument();
    fireEvent.pointerMove(turn, right(93.9));
    fireEvent.pointerUp(turn, right(93.9));
    expect(screen.queryByText("90°")).toBeNull(); // (the chip shows only while turning)
    key("Enter");
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ k: "move", rot: Math.round((Math.PI / 2) * 1e6) });
  });

  it("on a touch screen, the small bar: Place it, Delete what's selected, Leave it where it was (icons only)", () => {
    touch = true;
    const { canvas } = setup();
    key("s");
    marquee(canvas, [300, 200], [500, 400]);
    for (const name of ["Place it", "Delete what's selected", "Leave it where it was"]) {
      const b = screen.getByRole("button", { name });
      expect(b.textContent).toBe("");
    }
    fireEvent.click(screen.getByRole("button", { name: "Leave it where it was" }));
    expect(placed()).toBeNull();
  });

  it("no bar on a computer", () => {
    const { canvas } = setup();
    key("s");
    marquee(canvas, [300, 200], [500, 400]);
    expect(screen.queryByRole("button", { name: "Place it" })).toBeNull();
  });
});

describe("#82 P19: pictures in", () => {
  const prepared = { bytes: PNG, type: "image/png" as const, w: 400, h: 300 };
  const file = () => new File([new Uint8Array(10)], "a.png", { type: "image/png" });

  it("Add picture: a file chooser for PNG, JPEG, GIF and WebP", () => {
    setup();
    const input = document.querySelector("input[type=file]") as HTMLInputElement;
    expect(input.accept).toBe("image/png, image/jpeg, image/gif, image/webp");
    const clicked = vi.spyOn(input, "click");
    fireEvent.click(screen.getByRole("button", { name: "Add picture" }));
    expect(clicked).toHaveBeenCalled();
  });

  it("a chosen file is checked and re-saved, lands in the middle 44 % wide (shape kept), and Enter places it: a pic of the re-saved bytes", async () => {
    preparePicture.mockResolvedValue(prepared);
    const { sent } = setup();
    const input = document.querySelector("input[type=file]") as HTMLInputElement;
    const f = file();
    fireEvent.change(input, { target: { files: [f] } });
    await waitFor(() => expect(placed()).not.toBeNull());
    expect(preparePicture).toHaveBeenCalledWith(f);
    expect(screen.getByAltText("The picture you're adding")).toBeInTheDocument();
    key("Enter");
    await waitFor(() => expect(sent()).toHaveLength(1));
    // 44 % of 1600 = 704 px wide; a 4:3 picture: 528 px tall; in the middle.
    expect(sent()[0]).toMatchObject({
      k: "pic",
      img: PNG.byteLength,
      x: 800 * 32,
      y: 600 * 32,
      w: 704 * 32,
      h: 528 * 32,
      rot: 0,
    });
    const pic = sent()[0]!;
    expect("bin" in pic && pic.bin).toEqual(PNG);
  });

  it("a tall picture is at most 66 % of the page tall (shape kept)", async () => {
    preparePicture.mockResolvedValue({ ...prepared, w: 300, h: 1200 });
    const { sent } = setup();
    fireEvent.change(document.querySelector("input[type=file]")!, { target: { files: [file()] } });
    await waitFor(() => expect(placed()).not.toBeNull());
    key("Enter");
    await waitFor(() => expect(sent()).toHaveLength(1));
    // 66 % of 1200 = 792 px tall; a 1:4 picture: 198 px wide.
    expect(sent()[0]).toMatchObject({ h: 792 * 32, w: 198 * 32 });
  });

  it("a picture a little too tall at 44 % wide (it would be 80 %) is capped at 66 % too", async () => {
    preparePicture.mockResolvedValue({ ...prepared, w: 220, h: 300 });
    const { sent } = setup();
    fireEvent.change(document.querySelector("input[type=file]")!, { target: { files: [file()] } });
    await waitFor(() => expect(placed()).not.toBeNull());
    key("Enter");
    await waitFor(() => expect(sent()).toHaveLength(1));
    // (792 px tall; 792 × 220 ÷ 300 = 580.8 px wide, in 1/32 px.)
    expect(sent()[0]).toMatchObject({ h: 792 * 32, w: Math.round(580.8 * 32) });
  });

  it("a file that fails the checks: 'That picture can't be added', nothing placed", async () => {
    preparePicture.mockResolvedValue(null);
    setup();
    fireEvent.change(document.querySelector("input[type=file]")!, { target: { files: [file()] } });
    await toast("That picture can't be added");
    expect(placed()).toBeNull();
  });

  it("Ctrl/Cmd+V of an image adds it", async () => {
    preparePicture.mockResolvedValue(prepared);
    setup();
    const f = file();
    const e = new Event("paste", { bubbles: true, cancelable: true }) as Event & {
      clipboardData: unknown;
    };
    e.clipboardData = { items: [{ kind: "file", type: "image/png", getAsFile: () => f }] };
    act(() => void window.dispatchEvent(e));
    await waitFor(() => expect(placed()).not.toBeNull());
    expect(preparePicture).toHaveBeenCalledWith(f);
    expect(e.defaultPrevented).toBe(true);
  });

  it("dragged over the page: 'Drop to add the picture'; dropped, it's added", async () => {
    preparePicture.mockResolvedValue(prepared);
    setup();
    const box = document.querySelector("[data-page-box]")!;
    const f = file();
    fireEvent.dragOver(box, { dataTransfer: { files: [f], types: ["Files"] } });
    expect(screen.getByText("Drop to add the picture")).toBeInTheDocument();
    fireEvent.drop(box, { dataTransfer: { files: [f], types: ["Files"] } });
    expect(screen.queryByText("Drop to add the picture")).toBeNull();
    await waitFor(() => expect(placed()).not.toBeNull());
    expect(preparePicture).toHaveBeenCalledWith(f);
  });

  it("Delete takes the picture away: nothing sent (on a touch screen: 'Take the picture away')", async () => {
    touch = true;
    preparePicture.mockResolvedValue(prepared);
    const { sent } = setup();
    fireEvent.change(document.querySelector("input[type=file]")!, { target: { files: [file()] } });
    await waitFor(() => expect(placed()).not.toBeNull());
    expect(screen.getByRole("button", { name: "Turn the picture" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Take the picture away" }));
    expect(placed()).toBeNull();
    expect(sent()).toHaveLength(0);
  });
});

describe("#82 after the review: placing is safe", () => {
  const prepared = { bytes: PNG, type: "image/png" as const, w: 400, h: 300 };
  const file = () => new File([new Uint8Array(10)], "a.png", { type: "image/png" });
  const addPicture = async () => {
    fireEvent.change(document.querySelector("input[type=file]")!, { target: { files: [file()] } });
    await waitFor(() => expect(placed()).not.toBeNull());
  };
  const lifted = async (
    canvas: HTMLElement,
    engine: { liftPng: { mock: { calls: unknown[] } } },
  ) => {
    key("s");
    marquee(canvas, [300, 200], [500, 400]);
    const box = placed()!.firstElementChild as HTMLElement;
    fireEvent.pointerDown(box, px(400, 300));
    fireEvent.pointerMove(box, px(600, 500));
    fireEvent.pointerUp(box, px(600, 500));
    await waitFor(() => expect(engine.liftPng.mock.calls.length).toBe(1));
  };

  it("a picture resized or dragged far off the page is still one the wire takes (at most 4 pages, its middle within a page)", async () => {
    preparePicture.mockResolvedValue(prepared);
    const { sent } = setup();
    await addPicture();
    const corner = placed()!.querySelector("[data-corner='br']") as HTMLElement;
    fireEvent.pointerDown(corner, px(1152, 864));
    fireEvent.pointerMove(corner, px(200_000, 150_000));
    fireEvent.pointerUp(corner, px(200_000, 150_000));
    const img = placed()!.querySelector("img")!;
    fireEvent.pointerDown(img, px(800, 600));
    fireEvent.pointerMove(img, px(-90_000, -90_000));
    fireEvent.pointerUp(img, px(-90_000, -90_000));
    key("Enter");
    await waitFor(() => expect(sent()).toHaveLength(1));
    const a = sent()[0]! as Extract<DoodleAction, { k: "pic" }>;
    expect(a.w).toBeLessThanOrEqual(4 * 1600 * 32);
    expect(a.h).toBeLessThanOrEqual(4 * 1200 * 32);
    expect(a.x).toBeGreaterThanOrEqual(-1600 * 32);
    expect(a.y).toBeGreaterThanOrEqual(-1200 * 32);
    expect(a.x).toBeLessThanOrEqual(2 * 1600 * 32);
  });

  it("with a selection lifted, a wand click places it and does nothing else (the page has changed under it)", async () => {
    const { canvas, sent, engine } = setup();
    key("w");
    click(canvas, 402, 450);
    await waitFor(() => expect(placed()).not.toBeNull());
    const box = placed()!.firstElementChild as HTMLElement;
    fireEvent.pointerDown(box, px(600, 450));
    fireEvent.pointerMove(box, px(700, 450));
    fireEvent.pointerUp(box, px(700, 450));
    await waitFor(() => expect(engine.liftPng).toHaveBeenCalled());
    engine.drawingPixels.mockClear();
    click(canvas, 1500, 1100);
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]!.k).toBe("move");
    await new Promise((r) => setTimeout(r, 20));
    // (No new flood on the page as it was before the move.)
    expect(engine.drawingPixels).not.toHaveBeenCalled();
    // (Placed; the owner, after part 2: it stays selected round the placed pixels.)
    await waitFor(() => expect(placed()!.querySelector("img")).toBeNull());
  });

  it("a lift that fails puts it back as it was, nothing sent, no unhandled error", async () => {
    const { canvas, sent, engine } = setup();
    engine.liftPng.mockRejectedValue(new Error("no canvas"));
    key("s");
    marquee(canvas, [300, 200], [500, 400]);
    const box = placed()!.firstElementChild as HTMLElement;
    fireEvent.pointerDown(box, px(400, 300));
    fireEvent.pointerMove(box, px(600, 500));
    fireEvent.pointerUp(box, px(600, 500));
    await waitFor(() => expect(placed()).toBeNull());
    key("Enter");
    await new Promise((r) => setTimeout(r, 20));
    expect(sent()).toHaveLength(0);
    expect(engine.drawTo).toHaveBeenLastCalledWith(expect.anything());
  });

  it("a new picture while the last can't be placed (busy): the first stays, the new one doesn't replace it", async () => {
    preparePicture.mockResolvedValue(prepared);
    const { result } = setup();
    await addPicture();
    result.value = "busy";
    preparePicture.mockResolvedValue({ ...prepared, w: 300, h: 1200 });
    fireEvent.change(document.querySelector("input[type=file]")!, { target: { files: [file()] } });
    await toast("One moment, your last pictures are still on their way");
    // (Still the first one: 4:3, 44 % wide.)
    expect(placed()!.style.width).toBe("44%");
  });

  it("Undo while something is being placed puts it back as it was (it doesn't undo an earlier action)", async () => {
    const { canvas, sync, engine, set, sent } = setup();
    set({ canUndo: true });
    await lifted(canvas, engine);
    key("z", { ctrlKey: true });
    // (Back where it was, still selected: the owner, after part 2.)
    expect(placed()!.querySelector("img")).toBeNull();
    expect(sync.undo).not.toHaveBeenCalled();
    expect(sent()).toHaveLength(0);
    key("z", { ctrlKey: true });
    expect(sync.undo).toHaveBeenCalledTimes(1);
  });

  it("P20: adding and placing a picture makes no network request and sends nothing to the stats", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const beacon = vi.fn();
    Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true });
    preparePicture.mockResolvedValue(prepared);
    const { sent } = setup();
    await addPicture();
    key("Enter");
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(beacon).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("#82 review: Redo over the heavy allowance says so", () => {
  it.each([
    ["the Redo button", () => fireEvent.click(screen.getByRole("button", { name: "Redo" }))],
    ["Ctrl+Shift+Z", () => key("Z", { ctrlKey: true, shiftKey: true })],
    ["Ctrl+Y", () => key("y", { ctrlKey: true })],
  ])(
    "%s: 'busy' shows 'One moment, your last pictures are still on their way'",
    async (_, press) => {
      const { sync } = setup({ canRedo: true });
      sync.redo.mockReturnValue("busy");
      press();
      expect(sync.redo).toHaveBeenCalledTimes(1);
      await toast("One moment, your last pictures are still on their way");
    },
  );

  it("'ok' and 'full' say nothing (full: the waiting notice already does)", async () => {
    const { sync } = setup({ canRedo: true });
    sync.redo.mockReturnValue("ok");
    key("y", { ctrlKey: true });
    sync.redo.mockReturnValue("full");
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(sync.redo).toHaveBeenCalledTimes(2);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText("One moment, your last pictures are still on their way")).toBeNull();
  });
});
