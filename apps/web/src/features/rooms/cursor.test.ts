import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CursorReceiver, CursorSender, ownCursor, toShare } from "./cursor";

/** #20 P18–P20: the cursors (tests written from docs/specs/20-lobby.md before the code). The clock is faked. */
beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

const mouse = (x: number, y: number) => ({ x, y, pointerType: "mouse" });

describe("#20 P18: your own cursor, in your colour", () => {
  it("an arrow in your colour (a picture of it, with the usual cursor as the fallback)", () => {
    const arrow = ownCursor("#14b8a6", "arrow");
    expect(arrow).toMatch(/^url\("data:image\/svg\+xml,/);
    expect(decodeURIComponent(arrow)).toContain("#14b8a6");
    expect(arrow).toMatch(/, auto$/);
  });

  it("a hand in your colour over buttons (falling back to the usual hand)", () => {
    const hand = ownCursor("#a78bfa", "hand");
    expect(decodeURIComponent(hand)).toContain("#a78bfa");
    expect(hand).toMatch(/, pointer$/);
    expect(hand).not.toBe(ownCursor("#a78bfa", "arrow"));
  });
});

describe("#20 P19: positions are shares of the page (0 to 1)", () => {
  it("the page's top left is 0,0 and its bottom right 1,1, whatever its size", () => {
    const rect = { left: 100, top: 50, width: 800, height: 400 };
    expect(toShare(100, 50, rect)).toEqual({ x: 0, y: 0 });
    expect(toShare(900, 450, rect)).toEqual({ x: 1, y: 1 });
    expect(toShare(500, 150, rect)).toEqual({ x: 0.5, y: 0.25 });
  });

  it("boundary: just outside the page is kept inside (0 to 1)", () => {
    const rect = { left: 0, top: 0, width: 100, height: 100 };
    expect(toShare(-5, 120, rect)).toEqual({ x: 0, y: 1 });
  });
});

describe("#20 P19, P20: sending your pointer", () => {
  it("a move is sent as two numbers", () => {
    const sent: string[] = [];
    const s = new CursorSender((t) => sent.push(t));
    s.move(mouse(0.5, 0.25));
    expect(sent.map((t) => JSON.parse(t))).toEqual([{ t: "move", x: 0.5, y: 0.25 }]);
  });

  it("P20: at most 30 positions a second, however fast you move (and smoothly: close to 30)", () => {
    const sent: Array<{ at: number }> = [];
    const s = new CursorSender(() => sent.push({ at: Date.now() }));
    for (let i = 0; i < 400; i++) {
      s.move(mouse((i % 100) / 100, 0.5));
      vi.advanceTimersByTime(5); // 200 moves a second, for 2 s
    }
    vi.advanceTimersByTime(1_000);
    // In every 1-second window: at most 30.
    for (const first of sent) {
      expect(
        sent.filter((m) => m.at >= first.at && m.at < first.at + 1000).length,
      ).toBeLessThanOrEqual(30);
    }
    expect(sent.length).toBeGreaterThanOrEqual(50); // ~30 a second over 2 s
  });

  it("your last position always arrives (when you stop, the arrow is where you stopped)", () => {
    const sent: string[] = [];
    const s = new CursorSender((t) => sent.push(t));
    s.move(mouse(0.1, 0.1));
    s.move(mouse(0.2, 0.2));
    s.move(mouse(0.3, 0.3)); // all within a few ms
    vi.advanceTimersByTime(100);
    expect(JSON.parse(sent.at(-1)!)).toEqual({ t: "move", x: 0.3, y: 0.3 });
  });

  it("only while you move: nothing is sent while the pointer is still", () => {
    const sent: string[] = [];
    const s = new CursorSender((t) => sent.push(t));
    s.move(mouse(0.4, 0.4));
    vi.advanceTimersByTime(100);
    const n = sent.length;
    vi.advanceTimersByTime(10_000);
    expect(sent.length).toBe(n);
  });

  it("only a mouse or trackpad: touch and pens send nothing", () => {
    const sent: string[] = [];
    const s = new CursorSender((t) => sent.push(t));
    s.move({ x: 0.5, y: 0.5, pointerType: "touch" });
    s.move({ x: 0.5, y: 0.5, pointerType: "pen" });
    vi.advanceTimersByTime(100);
    expect(sent).toEqual([]);
  });

  it("your pointer leaving the page says so (so the arrow fades at once)", () => {
    const sent: string[] = [];
    const s = new CursorSender((t) => sent.push(t));
    s.move(mouse(0.5, 0.5));
    vi.advanceTimersByTime(100);
    s.out();
    expect(JSON.parse(sent.at(-1)!)).toEqual({ t: "out" });
  });

  it("a position still waiting when you leave the page isn't sent after it", () => {
    const sent: string[] = [];
    const s = new CursorSender((t) => sent.push(t));
    s.move(mouse(0.1, 0.1));
    s.move(mouse(0.9, 0.9)); // waits for its turn
    s.out();
    vi.advanceTimersByTime(1_000);
    expect(JSON.parse(sent.at(-1)!)).toEqual({ t: "out" });
  });

  it("a closed channel doesn't break anything (sending fails quietly)", () => {
    const s = new CursorSender(() => {
      throw new Error("InvalidStateError");
    });
    expect(() => s.move(mouse(0.5, 0.5))).not.toThrow();
    expect(() => vi.advanceTimersByTime(100)).not.toThrow();
  });
});

describe("#20 P19, P20: your partner's cursor", () => {
  const move = (x: unknown, y: unknown) => JSON.stringify({ t: "move", x, y });

  function receiver() {
    const shown: Array<{ x: number; y: number } | null> = [];
    const r = new CursorReceiver((p) => shown.push(p));
    return { r, shown };
  }

  it("a position is shown", () => {
    const { r, shown } = receiver();
    r.receive(move(0.25, 0.75));
    expect(shown).toEqual([{ x: 0.25, y: 0.75 }]);
  });

  it("boundary: exactly 0 and exactly 1 are shown", () => {
    const { r, shown } = receiver();
    r.receive(move(0, 1));
    r.receive(move(1, 0));
    expect(shown).toEqual([
      { x: 0, y: 1 },
      { x: 1, y: 0 },
    ]);
  });

  it("attack: anything but two numbers from 0 to 1 is dropped (not shown, no error)", () => {
    const { r, shown } = receiver();
    const bad: unknown[] = [
      move(1.0001, 0.5),
      move(-0.0001, 0.5),
      move("0.5", 0.5),
      move(0.5, null),
      move(1e308 * 10, 0.5),
      JSON.stringify({ t: "move", x: 0.5 }),
      JSON.stringify({ t: "move", x: 0.5, y: 0.5, colour: "#ff0000" }),
      JSON.stringify({ t: "move", x: 0.5, y: 0.5, name: "<img src=x onerror=1>" }),
      JSON.stringify({ t: "teleport", x: 0.5, y: 0.5 }),
      "not json",
      `{"t":"move","x":0.5,"y":0.5${" ".repeat(500)}}`,
      new ArrayBuffer(8),
      42,
      null,
    ];
    for (const b of bad) expect(() => r.receive(b)).not.toThrow();
    expect(shown).toEqual([]);
  });

  it("P20: more than 60 a second are dropped; the next second they show again", () => {
    const { r, shown } = receiver();
    for (let i = 0; i < 100; i++) r.receive(move(i / 100, 0.5));
    expect(shown).toHaveLength(60);
    vi.advanceTimersByTime(1_000);
    r.receive(move(0.5, 0.5));
    expect(shown).toHaveLength(61);
  });

  it("it fades out 3 s after they stop moving (still there at 2.9 s), and comes back when they move", () => {
    const { r, shown } = receiver();
    r.receive(move(0.5, 0.5));
    vi.advanceTimersByTime(2_900);
    expect(shown.at(-1)).toEqual({ x: 0.5, y: 0.5 });
    vi.advanceTimersByTime(100);
    expect(shown.at(-1)).toBeNull();
    r.receive(move(0.6, 0.6));
    expect(shown.at(-1)).toEqual({ x: 0.6, y: 0.6 });
  });

  it("each move restarts the 3 s", () => {
    const { r, shown } = receiver();
    r.receive(move(0.5, 0.5));
    vi.advanceTimersByTime(2_000);
    r.receive(move(0.6, 0.6));
    vi.advanceTimersByTime(2_000);
    expect(shown.at(-1)).toEqual({ x: 0.6, y: 0.6 });
  });

  it("their pointer leaving the page hides it at once", () => {
    const { r, shown } = receiver();
    r.receive(move(0.5, 0.5));
    r.receive(JSON.stringify({ t: "out" }));
    expect(shown.at(-1)).toBeNull();
  });

  it("stopped (the channel closed, you left): no more fading timers fire", () => {
    const { r, shown } = receiver();
    r.receive(move(0.5, 0.5));
    r.destroy();
    vi.advanceTimersByTime(10_000);
    expect(shown).toEqual([{ x: 0.5, y: 0.5 }]);
  });
});
