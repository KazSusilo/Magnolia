import { COLOURS, contrast, WHITE_PAPER, type Paper } from "@magnolia/shared";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { track } from "@/lib/analytics";

vi.mock("@/lib/analytics", async (real) => ({
  ...(await real<typeof import("@/lib/analytics")>()),
  track: vi.fn(),
}));
import { Doodle, type DoodleProps, type DoodleRoom } from "./Doodle";
import type { DoodleSyncLike, DoodleView, PageEngineLike } from "./types";

/**
 * #83 Finish and the last look on Doodle's screen (P21, P24; tests written before the code): Finish asks through the
 * room (a pressed Finish lilac "Not yet", "Waiting for your partner to agree to finish" with Cancel; your partner's
 * "Your partner wants to finish" with Not now and Agree); both finished: the last look in the page's place, the
 * cameras kept, the toolbar hidden, nothing drawable; Keep drawing and Lobby through the room. (The harness is
 * Doodle83.test.tsx's.)
 *
 * (Was: #83 P21–P23 on Doodle's screen (docs/specs/80-doodle.md P21–P23, the mockup's `waiting` and `asked`): yours "Waiting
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
  return { sync, set, engine, ...utils };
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

// (jsdom has no picture addresses: a stand-in, as Doodle80's Save test.)
let urls = 0;
beforeEach(() => {
  urls = 0;
  Object.assign(URL, {
    createObjectURL: vi.fn(() => `blob:look-${++urls}`),
    revokeObjectURL: vi.fn(),
  });
});

function room(over: Partial<DoodleRoom> = {}): DoodleRoom {
  return {
    screen: "draw",
    finish: { me: false, partner: false },
    end: { me: null, partner: null },
    clash: false,
    onFinish: vi.fn(),
    onEnd: vi.fn(),
    ...over,
  };
}
const finishBtn = () => screen.getByRole("button", { name: /^(Finish|Not yet)$/ });

describe("#80 P21, P24: Finish (through the room)", () => {
  it("Finish is on (yellow) and asks: onFinish(true)", () => {
    const r = room();
    setup({}, { room: r });
    const b = finishBtn();
    expect(b).toBeEnabled();
    expect(b.textContent).toBe("Finish");
    expect(b.className).toContain("bg-primary");
    fireEvent.click(b);
    expect(r.onFinish).toHaveBeenCalledWith(true);
  });

  it('pressed: lilac "Not yet", "Waiting for your partner to agree to finish" and Cancel; pressing again or Cancel takes it back', () => {
    const r = room({ finish: { me: true, partner: false } });
    setup({}, { room: r });
    const b = finishBtn();
    expect(b.textContent).toBe("Not yet");
    expect(b.getAttribute("aria-pressed")).toBe("true");
    expect(b.className).toContain("bg-secondary");
    expect(lines()).toContain("Waiting for your partner to agree to finishCancel");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(b);
    expect(r.onFinish).toHaveBeenNthCalledWith(1, false);
    expect(r.onFinish).toHaveBeenNthCalledWith(2, false);
  });

  it('with a name: "Waiting for Sam to agree to finish"', () => {
    setup({}, { room: room({ finish: { me: true, partner: false } }), partnerName: "Sam" });
    expect(lines()).toContain("Waiting for Sam to agree to finishCancel");
  });

  it('your partner\'s: "Your partner wants to finish", Not now then Agree, tinted in their colour; Agree finishes, Not now drops it', () => {
    const r = room({ finish: { me: false, partner: true } });
    setup({}, { room: r });
    const ask = screen.getByText("Your partner wants to finish");
    const chip = ask.closest<HTMLElement>("[data-ask]")!;
    expect(chip.style.boxShadow).toContain(THEIRS.colour);
    const [notNow, agree] = within(chip).getAllByRole("button");
    expect(notNow!.textContent).toBe("Not now");
    expect(agree!.textContent).toBe("Agree");
    fireEvent.click(agree!);
    expect(r.onFinish).toHaveBeenLastCalledWith(true);
    fireEvent.click(notNow!);
    expect(r.onFinish).toHaveBeenLastCalledWith(false);
  });

  it("the requests' order: Clear, Paper, then Finish (the mockup's)", () => {
    setup(
      withReq({ clear: { mine: false, theirs: true }, paper: { mine: NIGHT_GRID, theirs: null } }),
      { room: room({ finish: { me: false, partner: true } }) },
    );
    const texts = screen.getAllByText(/wants to|Waiting for/).map((e) => e.textContent);
    expect(texts[0]).toMatch(/clear the page/);
    expect(texts[1]).toMatch(/change the paper/);
    expect(texts[2]).toMatch(/finish/);
  });

  it("without the room (a test or a lost connection): Finish stays off", () => {
    setup({});
    expect(finishBtn()).toBeDisabled();
  });
});

describe("#80 P24: the last look", () => {
  it("both finished: the last look in the page's place, the cameras kept, the toolbar hidden, the page gone", async () => {
    setup({}, { room: room({ screen: "done" }) });
    expect(await screen.findByRole("heading", { name: "Your Doodle" })).toBeTruthy();
    expect(screen.queryByLabelText("The page you both draw on")).toBeNull();
    expect(screen.getByTestId("tile-you")).toBeTruthy();
    expect(screen.getByTestId("tile-partner")).toBeTruthy();
    // (The toolbar is hidden as the mockup's: invisible and out of the way, nothing on it can be pressed.)
    expect(screen.getByTestId("doodle-toolbar-box").firstElementChild!.className).toContain(
      "invisible",
    );
    expect(await screen.findByRole("img", { name: "What you drew together" })).toBeTruthy();
  });

  it("the picture is the page as it is, drawn again when what's on it changes", async () => {
    const { engine, set } = setup({}, { room: room({ screen: "done" }) });
    await screen.findByRole("img", { name: "What you drew together" });
    const before = engine.savePng.mock.calls.length;
    set({ entries: [{ seq: 1, id: 5, by: "guest", a: { k: "clear" } } as never] });
    await vi.waitFor(() => expect(engine.savePng.mock.calls.length).toBeGreaterThan(before));
  });

  it("cost: only the newest picture is kept (the one before is let go); leaving lets go of the last", async () => {
    const { set, unmount } = setup({}, { room: room({ screen: "done" }) });
    const img = await screen.findByRole("img", { name: "What you drew together" });
    const first = img.getAttribute("src")!;
    set({ entries: [{ seq: 1, id: 5, by: "guest", a: { k: "clear" } } as never] });
    await vi.waitFor(() => expect(img.getAttribute("src")).not.toBe(first));
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(first);
    const second = img.getAttribute("src")!;
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(second);
  });

  it("cost and attack: a flood of changes on the last look makes one picture at a time, and one more after (never a pile)", async () => {
    const { engine, set } = setup({}, { room: room({ screen: "done" }) });
    await screen.findByRole("img", { name: "What you drew together" });
    // The next picture is slow (a 1600 × 1200 PNG takes a moment on a phone) while 50 changes arrive.
    let finish: (b: Blob) => void = () => {};
    engine.savePng.mockImplementation(() => new Promise<Blob>((r) => (finish = r)));
    const before = engine.savePng.mock.calls.length;
    for (let i = 1; i <= 50; i++)
      set({ entries: [{ seq: i, id: i, by: "guest", a: { k: "clear" } } as never] });
    await act(async () => new Promise((r) => setTimeout(r, 30)));
    expect(engine.update.mock.calls.length).toBeGreaterThan(1);
    // Budget: one in progress; the rest wait as a single "once more".
    expect(engine.savePng.mock.calls.length - before).toBe(1);
    engine.savePng.mockImplementation(async () => new Blob(["png"], { type: "image/png" }));
    await act(async () => finish(new Blob(["png"], { type: "image/png" })));
    await vi.waitFor(() => expect(engine.savePng.mock.calls.length - before).toBe(2));
    await new Promise((r) => setTimeout(r, 50));
    expect(engine.savePng.mock.calls.length - before).toBe(2);
  });

  it("Save saves the picture (the page's own 1600 × 1200 PNG); no toast on the last look (the mockup's toasts sit on the page)", async () => {
    const { engine } = setup({}, { room: room({ screen: "done" }) });
    await screen.findByRole("heading", { name: "Your Doodle" });
    const calls = engine.savePng.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(engine.savePng.mock.calls.length).toBe(calls + 1));
    expect(screen.queryByText("Saved as a picture (1600×1200)")).toBeNull();
  });

  it("P21: Finish needs your partner (as Clear and Paper): off while the drawing isn't connected; yours can still be taken back (review L4)", () => {
    const off = {
      requests: {
        clear: { mine: false, theirs: false },
        paper: { mine: null, theirs: null },
        ready: false,
      },
    } as Partial<DoodleView>;
    const { rerender, sync, engine } = setup(off, { room: room() });
    expect(finishBtn()).toBeDisabled();
    expect(finishBtn()).toHaveAttribute("title", "Your partner needs to be here");
    const again = (r: DoodleRoom) =>
      rerender(
        <Doodle
          sync={sync}
          engine={engine}
          partnerName=""
          colours={{ mine: MINE, theirs: THEIRS }}
          cameras={{ you: <div />, partner: <div /> }}
          room={r}
        />,
      );
    const pressed = room({ finish: { me: true, partner: false } });
    again(pressed);
    expect(finishBtn()).toBeEnabled();
    fireEvent.click(finishBtn());
    expect(pressed.onFinish).toHaveBeenCalledWith(false);
    // Your partner's Finish: Agree waits for the drawing too (both last looks the same); Not now doesn't.
    const theirs = room({ finish: { me: false, partner: true } });
    again(theirs);
    const ask = document.querySelector("[data-ask]") as HTMLElement;
    expect(within(ask).getByRole("button", { name: "Agree" })).toBeDisabled();
    fireEvent.click(within(ask).getByRole("button", { name: "Not now" }));
    expect(theirs.onFinish).toHaveBeenCalledWith(false);
  });

  it("P24 on a phone: the hidden toolbar takes no room, so the last look sits right under the cameras (fidelity review)", async () => {
    desktop = false;
    setup({}, { room: room({ screen: "done" }) });
    await screen.findByRole("img", { name: "What you drew together" });
    expect(screen.getByTestId("doodle-toolbar-box").className).toContain("hidden");
  });

  it("P24 on a phone: on the page, the toolbar is there", () => {
    desktop = false;
    setup({}, { room: room() });
    expect(screen.getByTestId("doodle-toolbar-box").className).not.toContain("hidden");
  });

  it("P28: Save on the last look is a keepsake, a picture (Doodle's)", async () => {
    setup({}, { room: room({ screen: "done" }) });
    await screen.findByRole("heading", { name: "Your Doodle" });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await vi.waitFor(() =>
      expect(track).toHaveBeenCalledWith("keepsake_saved", { activity: "draw", format: "picture" }),
    );
  });

  it("the last look never shows Finish's lines (a Ready there is Keep drawing's or Lobby's)", async () => {
    setup({}, { room: room({ screen: "done", finish: { me: true, partner: true } }) });
    await screen.findByRole("heading", { name: "Your Doodle" });
    expect(screen.queryByText(/to agree to finish/)).toBeNull();
    expect(screen.queryByText(/wants to finish/)).toBeNull();
  });

  it("Keep drawing and Lobby go to the room; pressed again takes it back", async () => {
    const r = room({ screen: "done" });
    const { rerender } = setup({}, { room: r });
    fireEvent.click(await screen.findByRole("button", { name: "Keep drawing" }));
    expect(r.onEnd).toHaveBeenLastCalledWith("keep", true);
    fireEvent.click(screen.getByRole("button", { name: "Lobby" }));
    expect(r.onEnd).toHaveBeenLastCalledWith("lobby", true);
    void rerender;
  });

  it("your partner's pick: Agree is pressing it; Not now turns it down (ready false for their pick)", async () => {
    const r = room({ screen: "done", end: { me: null, partner: "lobby" } });
    setup({}, { room: r });
    expect(await screen.findByText("Your partner wants to go back to the lobby")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Agree" }));
    expect(r.onEnd).toHaveBeenLastCalledWith("lobby", true);
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(r.onEnd).toHaveBeenLastCalledWith("lobby", false);
  });

  it("the clash line from the room", async () => {
    setup({}, { room: room({ screen: "done", clash: true }) });
    expect(await screen.findByText("You both need to pick the same one")).toBeTruthy();
  });

  it("a stroke you were drawing is finished as the last look opens", () => {
    const { sync, rerender } = setup({}, { room: room() });
    const canvas = screen.getByLabelText("The page you both draw on");
    sync.startStroke.mockReturnValue("ok" as never);
    fireEvent.pointerDown(canvas, at(0.2, 0.2));
    fireEvent.pointerMove(canvas, at(0.4, 0.4));
    expect(sync.startStroke).toHaveBeenCalled();
    rerender(
      <Doodle
        sync={sync}
        engine={fakeEngine()}
        partnerName=""
        colours={{ mine: MINE, theirs: THEIRS }}
        cameras={{ you: <div />, partner: <div /> }}
        room={room({ screen: "done" })}
      />,
    );
    expect(sync.endStroke).toHaveBeenCalled();
  });

  it("Keep drawing agreed: back to the page, the same sync (nothing new made)", async () => {
    const { sync, rerender, engine } = setup({}, { room: room({ screen: "done" }) });
    await screen.findByRole("heading", { name: "Your Doodle" });
    rerender(
      <Doodle
        sync={sync}
        engine={engine}
        partnerName=""
        colours={{ mine: MINE, theirs: THEIRS }}
        cameras={{ you: <div />, partner: <div /> }}
        room={room({ screen: "draw" })}
      />,
    );
    expect(screen.getByLabelText("The page you both draw on")).toBeTruthy();
    expect(sync.destroy).not.toHaveBeenCalled();
    // The page's canvas is a new one: it's drawn straight away, not left blank until the next change (found in e2e).
    const fresh = document.querySelector("canvas[data-page]");
    await vi.waitFor(() =>
      expect(engine.drawTo.mock.calls.some(([c]: unknown[]) => c === fresh)).toBe(true),
    );
  });
});
