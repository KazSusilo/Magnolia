import { WHITE_PAPER } from "@magnolia/shared";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Doodle } from "./Doodle";
import { stepSize } from "./stepSize";
import type { DoodleSyncLike, DoodleView, PageEngineLike } from "./types";

/**
 * #80 P14 (after the review of the late changes): [ and ] step through the three sizes, Thin 6, Medium 18 and Thick
 * 48, from wherever the slider left the size: ] to the next one up, [ to the next one down. They never go the wrong
 * way: past the last one (below 6, above 48) that key leaves the size as it is. (Before: from 10, ] skipped Medium;
 * from 60, ] went down to 48.)
 */

/** [size the slider left, what [ gives, what ] gives] */
const CASES = [
  [1, 1, 6],
  [6, 6, 18],
  [10, 6, 18],
  [18, 6, 48],
  [30, 18, 48],
  [48, 18, 48],
  [60, 48, 60],
  [80, 48, 80],
] as const;

describe("P14: stepSize, the three sizes from any size", () => {
  it.each(CASES)("from %i: [ gives %i, ] gives %i", (size, down, up) => {
    expect(stepSize(size, -1)).toBe(down);
    expect(stepSize(size, 1)).toBe(up);
  });
});

// --- The screen, with a pretend sync and page engine (as in Doodle80.test.tsx) ---
function fakeSync(): DoodleSyncLike {
  const view: DoodleView = {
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
  };
  return {
    getView: () => view,
    subscribe: () => () => {},
    startStroke: vi.fn(),
    addPoint: vi.fn(),
    endStroke: vi.fn(),
    dropStroke: vi.fn(),
    pointer: vi.fn(),
    undo: vi.fn((): number | null => null),
    undoNext: vi.fn((): number | null => null),
    redo: vi.fn(),
    retry: vi.fn(),
    pixels: vi.fn(() => "ok" as const),
    badPixels: vi.fn(),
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
  };
}
const engine: PageEngineLike = {
  update: vi.fn(async () => {}),
  drawTo: vi.fn(),
  drawingPng: vi.fn(async () => new Blob()),
  savePng: vi.fn(async () => new Blob()),
  drawingPixels: vi.fn(() => new Uint8ClampedArray(1600 * 1200 * 4)),
  seenColourAt: vi.fn(() => "#ffffff"),
  liftPng: vi.fn(async () => new Uint8Array(0)),
};

const realRect = Element.prototype.getBoundingClientRect;
const realMatch = window.matchMedia;
beforeEach(() => {
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const r = (w: number, h: number) =>
      ({ left: 0, top: 0, width: w, height: h, right: w, bottom: h, x: 0, y: 0 }) as DOMRect;
    if (this.matches("[data-testid='doodle']")) return r(1216, 674);
    if (this.matches("[data-toolbar]")) return r(300, 150);
    if (this.matches("canvas, [data-page-box]")) return r(800, 600);
    return r(0, 0);
  };
  window.matchMedia = ((q: string) => ({
    matches: q === "(min-width: 1024px)",
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  Element.prototype.getBoundingClientRect = realRect;
  window.matchMedia = realMatch;
});

const TOOLS = [
  ["Brush", /^Brush \(/],
  ["Eraser", /^Eraser/],
] as const;

describe("P14: [ and ] after the slider, the brush and the eraser each on its own size", () => {
  for (const [tool, name] of TOOLS) {
    it.each(CASES)(`${tool} at %i: [ gives %i, ] gives %i`, (size, down, up) => {
      for (const [k, want] of [
        ["[", down],
        ["]", up],
      ] as const) {
        const { unmount } = render(
          <Doodle
            sync={fakeSync()}
            engine={engine}
            partnerName=""
            colours={{
              mine: { colour: "#7c5cff", ink: "#4a2fd0", tint: "#ece7ff" },
              theirs: { colour: "#e8579c", ink: "#a3245f", tint: "#fde7f1" },
            }}
            cameras={{ you: <div />, partner: <div /> }}
          />,
        );
        const button = () => screen.getByRole("button", { name });
        // The first tap picks it (the brush starts picked), the next opens its sizes.
        if (button().getAttribute("aria-pressed") !== "true") fireEvent.click(button());
        fireEvent.click(button());
        fireEvent.change(screen.getByRole("slider", { name: new RegExp(`^${tool} size`) }), {
          target: { value: String(size) },
        });
        fireEvent.keyDown(document.body, { key: k });
        expect(button()).toHaveAccessibleName(new RegExp(`size ${want}\\)$`));
        unmount();
      }
    });
  }
});
