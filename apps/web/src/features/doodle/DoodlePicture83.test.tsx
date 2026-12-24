import { COLOURS } from "@magnolia/shared";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DoodlePicture } from "./DoodlePicture";
import { draw, mj, move, pause, person, pointerAt } from "./loop";

/**
 * #83 P27: Doodle's page picture, on a loop (tests written from docs/specs/80-doodle.md P27 before the code; the
 * numbers are the spec's, never the code's constants). Its clock is counted in ticks on a fake clock, never wall-clock.
 */
const BLUE = COLOURS.find((c) => c.id === "blue")!;
const PINK = COLOURS.find((c) => c.id === "pink")!;

function motion(on: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (q: string) => ({
      matches: q.includes("reduce") ? !on : false,
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    }),
  });
}
let watchers: Array<(on: boolean) => void> = [];
function watchScreen(onScreen: boolean) {
  watchers = [];
  class Watch {
    constructor(private cb: (e: Array<{ isIntersecting: boolean }>) => void) {
      watchers.push((on) => cb([{ isIntersecting: on }]));
    }
    observe() {
      this.cb([{ isIntersecting: onScreen }]);
    }
    disconnect() {}
    unobserve() {}
  }
  vi.stubGlobal("IntersectionObserver", Watch);
}

beforeEach(() => {
  motion(true);
  watchScreen(true);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const pic = () => screen.getByTestId("doodle-picture");
const tick = () => Number(pic().getAttribute("data-tick"));
const svg = () => pic().querySelector("svg")!;
/** The pointers shown (each person's dot and tag), with where they are on the page, in % of its width and height. */
const pointers = () =>
  [...pic().querySelectorAll<HTMLElement>("[data-pointer]")].map((p) => ({
    who: p.getAttribute("data-pointer"),
    tag: p.textContent,
    left: parseFloat(p.style.left),
    top: parseFloat(p.style.top),
    el: p,
  }));
const onPage = (p: { left: number; top: number }) =>
  p.left >= 0 && p.left <= 100 && p.top >= 0 && p.top <= 100;
/** The lines drawn (stroked paths) on the page. */
const lines = () => [...svg().querySelectorAll("path[stroke]")];
const rings = () => [...svg().querySelectorAll("circle[stroke-opacity]")];
/** What the page shows: everything drawn, without the definitions (masks, clips) and empty groups that draw nothing. */
const shown = () => {
  const copy = svg().cloneNode(true) as SVGSVGElement;
  copy.querySelectorAll("defs").forEach((d) => d.remove());
  copy.querySelectorAll("g").forEach((g) => {
    if (!g.innerHTML.trim()) g.remove();
  });
  return copy.innerHTML;
};

/** Moves the fake clock on `ms`, one 40 ms tick at a time, so the page keeps up as it would. */
let clock = 0;
async function to(ms: number) {
  while (clock < ms) {
    const step = Math.min(40, ms - clock);
    clock += step;
    await act(async () => vi.advanceTimersByTime(step));
  }
}
beforeEach(() => {
  clock = 0;
});

describe("#83 P27: the clock", { timeout: 60_000 }, () => {
  it("an SVG of a 400 × 300 page, hidden from screen readers, in one fixed-size box (28 rem)", () => {
    render(<DoodlePicture />);
    expect(pic().getAttribute("aria-hidden")).toBe("true");
    expect(pic().className).toContain("h-[28rem]");
    expect(svg().getAttribute("viewBox")).toBe("0 0 400 300");
  });

  it("a 40 ms tick: nothing moves for 39 ms, then one tick; 25 ticks a second", async () => {
    render(<DoodlePicture />);
    expect(tick()).toBe(0);
    await act(async () => vi.advanceTimersByTime(39));
    expect(tick()).toBe(0);
    await act(async () => vi.advanceTimersByTime(1));
    expect(tick()).toBe(40);
    clock = 40;
    await to(1040);
    expect(tick()).toBe(1040);
  });

  it("20,960 ms a loop: 524 ticks, then back to the start", async () => {
    render(<DoodlePicture />);
    await to(20_920);
    expect(tick()).toBe(20_920);
    await to(20_960);
    expect(tick()).toBe(0);
    await to(20_960 + 400);
    expect(tick()).toBe(400);
  });

  it("the last frame equals the first: the same page, and no pointer on it", async () => {
    render(<DoodlePicture />);
    const first = shown();
    expect(pointers().filter(onPage)).toEqual([]);
    await to(20_920);
    expect(shown()).toBe(first);
    // (Just the white page.)
    expect(first).toBe('<rect width="400" height="300" fill="#ffffff"></rect>');
    expect(pointers().filter(onPage)).toEqual([]);
    // (A blank page: nothing drawn yet, nothing left.)
    expect(lines()).toHaveLength(0);
  });

  it("silent: it never makes a sound", async () => {
    const made = vi.fn();
    vi.stubGlobal("AudioContext", made);
    vi.stubGlobal("webkitAudioContext", made);
    const play = vi.spyOn(HTMLMediaElement.prototype, "play");
    render(<DoodlePicture />);
    await to(21_000);
    expect(made).not.toHaveBeenCalled();
    expect(play).not.toHaveBeenCalled();
    expect(pic().querySelector("audio, video")).toBeNull();
  });

  it("no CSS transition anywhere in it (it moves only on its own clock)", async () => {
    render(<DoodlePicture />);
    await to(14_000);
    for (const el of [pic(), ...pic().querySelectorAll<HTMLElement>("*")]) {
      expect(String(el.getAttribute("class") ?? "")).not.toMatch(/transition|animate-|duration-/);
      expect(el.style?.transition ?? "").toBe("");
    }
  });
});

describe("#83 P27: the loop's moments", { timeout: 60_000 }, () => {
  it("the drawing's done at 16,287 ms (the last pointer leaves), then 2.5 s on the finished piece, untouched", async () => {
    render(<DoodlePicture />);
    await to(16_280);
    expect(pointers().length).toBeGreaterThan(0);
    await to(16_320);
    expect(pointers()).toEqual([]);
    const finished = svg().innerHTML;
    // (The house's 4 lines and the hills: yours; the sun, its spiral, 8 rays, the frame, 2 flowers of 5: your partner's.)
    expect(lines()).toHaveLength(5 + 1 + 1 + 8 + 1 + 10);
    // 16,287 + 2,500 = 18,787: still the same finished piece, nobody on it, at the last tick before.
    await to(18_760);
    expect(svg().innerHTML).toBe(finished);
    expect(pointers()).toEqual([]);
    // …then your eraser comes for Clear.
    await to(18_800);
    expect(pointers()).toHaveLength(1);
    expect(pointers()[0]!.el.querySelector("svg.lucide-eraser")).toBeTruthy();
  });

  it("Clear: the ripple from the middle, its edge and two fainter rings, 900 ms; then a blank page, the pointer leaves, a short blank", async () => {
    render(<DoodlePicture />);
    await to(18_800);
    // (The eraser moves to the middle of the page first.)
    let start = -1;
    while (clock < 20_960 && start < 0) {
      await to(clock + 40);
      if (rings().length > 0) start = clock;
    }
    expect(start).toBeGreaterThan(18_800);
    const eraser = pointers()[0]!;
    expect(eraser.left).toBeCloseTo(50, 0);
    expect(eraser.top).toBeCloseTo(50, 0);
    const [edge, ring1, ring2] = rings();
    expect(rings()).toHaveLength(3);
    for (const r of rings()) {
      expect(r.getAttribute("cx")).toBe("200");
      expect(r.getAttribute("cy")).toBe("150");
      // (In your colour: your eraser cleared it.)
      expect(r.parentElement!.getAttribute("stroke")).toBe(BLUE.colour);
    }
    const op = (r: Element) => Number(r.getAttribute("stroke-opacity"));
    expect(op(edge!)).toBeGreaterThan(op(ring1!));
    expect(op(ring1!)).toBeGreaterThan(op(ring2!));
    let end = -1;
    while (clock < 20_960 && end < 0) {
      await to(clock + 40);
      if (rings().length === 0) end = clock;
    }
    // (900 ms, to the nearest tick.)
    expect(end - start).toBeGreaterThanOrEqual(900);
    expect(end - start).toBeLessThanOrEqual(940);
    expect(lines()).toHaveLength(0);
    // The pointer leaves, then a short blank with nobody on the page before it starts again.
    await to(20_920);
    expect(pointers()).toEqual([]);
  });

  it("the people's colours: you blue, your partner pink; your partner's tag says “Partner”", async () => {
    render(<DoodlePicture />);
    await to(4_000);
    const tags = pointers().map((p) => p.tag);
    expect(tags).toContain("Partner");
    const partner = pointers().find((p) => p.tag === "Partner")!;
    expect(partner.el.querySelector<HTMLElement>("span")!.style.background).toBe(
      hexToRgb(PINK.colour),
    );
    const you = pointers().find((p) => p.tag !== "Partner")!;
    expect(you.el.querySelector<HTMLElement>("span")!.style.background).toBe(hexToRgb(BLUE.colour));
  });
});

describe("#83 P27: the script", { timeout: 60_000 }, () => {
  it("you: the house (blue) then the bucket fills it yellow, not its door or window (cut out of the fill)", async () => {
    render(<DoodlePicture />);
    await to(16_320);
    const fill = svg().querySelector("circle[fill='#ffe08a']")!;
    expect(fill).toBeTruthy();
    const clip = svg().querySelector(
      `${cssId(fill.parentElement!.getAttribute("clip-path")!)} path`,
    )!;
    expect(clip.getAttribute("clip-rule")).toBe("evenodd");
    // (Three shapes: the house, minus the door and the window.)
    expect(clip.getAttribute("d")!.match(/M/g)).toHaveLength(3);
    expect(lines().filter((l) => l.getAttribute("stroke") === BLUE.colour)).toHaveLength(2);
    // The hills: one wide green wave.
    expect(lines().filter((l) => l.getAttribute("stroke-width") === "6")).toHaveLength(1);
  });

  it("your partner: the sun (a circle, a quick spiral in, 8 rays), the frame, two flowers", async () => {
    render(<DoodlePicture />);
    await to(16_320);
    const orange = lines().filter((l) => l.getAttribute("stroke") === "#f97316");
    // (The sun's ring and 8 rays, and your door and window.)
    expect(orange).toHaveLength(1 + 8 + 2);
    expect(lines().filter((l) => l.getAttribute("stroke") === "#8b5a2b")).toHaveLength(1);
    expect(lines().filter((l) => l.getAttribute("stroke") === PINK.colour)).toHaveLength(1);
    expect(lines().filter((l) => l.getAttribute("stroke") === "#a78bfa")).toHaveLength(1);
  });

  it("then you paste a landscape, drag it onto the frame, turn it to 9° (the chip shows), fit it to 68 × 48, place it", async () => {
    render(<DoodlePicture />);
    const photo = () => svg().querySelector<SVGSVGElement>("svg svg");
    const angles: number[] = [];
    let handlesSeen = false;
    while (clock < 16_320) {
      await to(clock + 40);
      const chip = pic().querySelector("[data-angle]");
      if (chip) angles.push(Number(chip.textContent!.replace("°", "")));
      if (photo() && photo()!.parentElement!.querySelector("[stroke-dasharray]"))
        handlesSeen = true;
    }
    expect(handlesSeen).toBe(true);
    expect(angles[0]).toBe(0);
    expect(Math.max(...angles)).toBe(9);
    expect(angles.at(-1)).toBe(9);
    // Placed: 68 × 48, turned 9°, no handles, no chip.
    expect(photo()!.getAttribute("width")).toBe("68");
    expect(photo()!.getAttribute("height")).toBe("48");
    expect(photo()!.parentElement!.getAttribute("transform")).toMatch(/rotate\(9\)$/);
    expect(photo()!.parentElement!.querySelector("[stroke-dasharray]")).toBeNull();
    expect(pic().querySelector("[data-angle]")).toBeNull();
  });

  it("the frame: 78 × 58, tilted 9°", async () => {
    render(<DoodlePicture />);
    await to(16_320);
    const frame = lines().find((l) => l.getAttribute("stroke") === "#8b5a2b")!;
    const pts = [...frame.getAttribute("d")!.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [
      Number(m[1]),
      Number(m[2]),
    ]);
    // Undo the 9° turn about the frame's middle: what's left is a 78 × 58 box (give or take the hand's wobble).
    const cx = pts.reduce((s, p) => s + p[0]!, 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p[1]!, 0) / pts.length;
    const r = (-9 * Math.PI) / 180;
    const flat = pts.map(([x, y]) => [
      (x! - cx) * Math.cos(r) - (y! - cy) * Math.sin(r),
      (x! - cx) * Math.sin(r) + (y! - cy) * Math.cos(r),
    ]);
    const w = Math.max(...flat.map((p) => p[0]!)) - Math.min(...flat.map((p) => p[0]!));
    const h = Math.max(...flat.map((p) => p[1]!)) - Math.min(...flat.map((p) => p[1]!));
    expect(Math.abs(w - 78)).toBeLessThan(2.5);
    expect(Math.abs(h - 58)).toBeLessThan(2.5);
  });
});

describe("#83 P27: the hands", () => {
  it("lines follow a minimum-jerk curve (slow, quickest in the middle, slow), not a steady speed", () => {
    expect(mj(0)).toBe(0);
    expect(mj(1)).toBe(1);
    expect(mj(0.5)).toBeCloseTo(0.5, 10);
    // 10k³ − 15k⁴ + 6k⁵ at a quarter: about a tenth of the way.
    expect(mj(0.25)).toBeCloseTo(0.103515625, 9);
    expect(mj(-1)).toBe(0);
    expect(mj(2)).toBe(1);
  });

  it("a pointer move takes min(620, 170 + 1.5 × distance) ms × 1.05", () => {
    const p = person([0, 0]);
    move(p, [100, 0]);
    expect(p.clock).toBeCloseTo((170 + 150) * 1.05, 6);
    const q = person([0, 0]);
    move(q, [1000, 0]);
    expect(q.clock).toBeCloseTo(620 * 1.05, 6);
    // (The boundary: 300 units is exactly 620.)
    const b = person([0, 0]);
    move(b, [300, 0]);
    expect(b.clock).toBeCloseTo(620 * 1.05, 6);
  });

  it("a move eases, overshoots (the mockup's 4 % bump near the end, on top of the hand's curve) and settles, on a slight curve", () => {
    const p = person([0, 0]);
    move(p, [200, 0]);
    const ms = p.clock;
    const xs: number[] = [];
    const ys: number[] = [];
    for (let t = 0; t < ms; t += 1) {
      const at = pointerAt(p, t)!.at;
      xs.push(at[0]);
      ys.push(at[1]);
    }
    // (The 4 % bump peaks where the hand has almost arrived, so it shows as about 1.7 % past the spot: see Changes.)
    const over = (Math.max(...xs) - 200) / 200;
    expect(over).toBeGreaterThan(0.015);
    expect(over).toBeLessThan(0.04);
    // …and the bump itself is 4 % of the way, at the move's 77.5 % (its middle, between 55 % and the end).
    const k = 0.775;
    const mjAt = k ** 3 * (10 - 15 * k + 6 * k * k);
    expect(pointerAt(p, k * ms)!.at[0] / 200 - mjAt).toBeCloseTo(0.04, 6);
    // (A slight curve: off the straight line in the middle, by at most 14 units.)
    const side = Math.max(...ys.map(Math.abs));
    expect(side).toBeGreaterThan(1);
    expect(side).toBeLessThanOrEqual(14);
    // Eased: the first tenth of the time covers far less than a tenth of the way.
    expect(xs[Math.round(ms / 10)]!).toBeLessThan(20);
    // Settled at the end (the next segment, none here: it's off the page).
    expect(pointerAt(p, ms)).toBeNull();
  });

  it("a line: to its start, then along it (its time × 1.05), with a small wobble, then the hand lifts (a pause)", () => {
    const p = person([0, 0]);
    const raw: Array<[number, number]> = Array.from({ length: 26 }, (_, i) => [i * 4, 50]);
    draw(p, raw, "#000", 4, 0.2, 1, 110);
    const line = p.lines[0]!;
    // Its length (about 100 units, with the wobble) at 0.2 a ms, × 1.05.
    const length = line.pts
      .slice(1)
      .reduce((s, pt, i) => s + Math.hypot(pt[0] - line.pts[i]![0], pt[1] - line.pts[i]![1]), 0);
    expect(Math.abs(length - 100)).toBeLessThan(6);
    expect(line.t1 - line.t0).toBeCloseTo((length / 0.2) * 1.05, 6);
    const wob = line.pts.map((pt, i) => Math.hypot(pt[0] - raw[i]![0], pt[1] - raw[i]![1]));
    expect(Math.max(...wob)).toBeGreaterThan(0);
    expect(Math.max(...wob)).toBeLessThanOrEqual(0.9 * Math.SQRT2 + 1e-9);
    // The lift: still for 110 ms after the line, before anything else.
    expect(p.clock - line.t1).toBeCloseTo(110, 6);
    const end = pointerAt(p, line.t1 + 50)!.at;
    expect(end).toEqual(pointerAt(p, line.t1 + 100)!.at);
  });

  it("a short line still takes at least 140 ms × 1.05; pauses are not slowed", () => {
    const p = person([0, 0]);
    draw(
      p,
      [
        [0, 0],
        [1, 0],
      ],
      "#000",
      4,
      0.2,
      1,
      0,
    );
    expect(p.lines[0]!.t1 - p.lines[0]!.t0).toBeCloseTo(140 * 1.05, 6);
    const q = person([0, 0]);
    pause(q, 300);
    expect(q.clock).toBe(300);
  });
});

describe("#83 P27: off screen, hidden, still", { timeout: 60_000 }, () => {
  it("off screen it stops; back on screen it carries on where it was", async () => {
    render(<DoodlePicture />);
    await to(1_000);
    act(() => watchers.forEach((w) => w(false)));
    const before = pic().innerHTML;
    await to(6_000);
    expect(pic().innerHTML).toBe(before);
    expect(tick()).toBe(1_000);
    act(() => watchers.forEach((w) => w(true)));
    await to(6_400);
    expect(tick()).toBe(1_400);
  });

  it("a hidden tab stops it too; shown again it carries on", async () => {
    render(<DoodlePicture />);
    await to(1_000);
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await to(6_000);
    expect(tick()).toBe(1_000);
    hidden.mockReturnValue("visible");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await to(6_400);
    expect(tick()).toBe(1_400);
  });

  it("with less motion: one still frame of the finished drawing, no pointers, never changing", async () => {
    motion(false);
    render(<DoodlePicture />);
    await to(40);
    expect(pointers()).toEqual([]);
    expect(lines()).toHaveLength(26);
    expect(svg().querySelector("svg svg")!.getAttribute("width")).toBe("68");
    expect(rings()).toHaveLength(0);
    const still = pic().innerHTML;
    await to(25_000);
    expect(pic().innerHTML).toBe(still);
  });
});

function hexToRgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
}
/** `url(#id)` to a selector for it. */
function cssId(url: string) {
  return `#${CSS.escape(url.replace(/^url\(#/, "").replace(/\)$/, ""))}`;
}
