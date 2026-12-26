import { DEFAULT_BOOTH, type BoothState } from "@magnolia/shared";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { followClock } from "@/features/rooms/gameClock";
import { CountdownOverlay, useShoot, type ShootDeps } from "./ShootStep";

/**
 * #85 P16: the shoot on the room's game clock, on this screen (tests written from docs/specs/85-two-speed-ci.md
 * before the code). In a fast test room (4×) a photo 10 s of game time after the run started is taken 2.5 s of
 * real time after it; the countdown counts game seconds, its timers wake in real time, the draining bar lasts the
 * real time, and a tab that slept is allowed the same real second as before. At real speed nothing changes.
 */
const FAST = 4;
const T0 = 1_000_000;
let captures: number[];

beforeEach(() => {
  captures = [];
  vi.useFakeTimers({ now: T0 });
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  cleanup();
  followClock(null, true); // (real speed again for the next test)
  vi.useRealTimers();
});

const deps: ShootDeps = {
  // (Each photo captures your half and your partner's preview: one entry per photo, when your half is taken.)
  capture: async (_aspect, who) => {
    if (who === "you") captures.push(Date.now());
    return new Blob(["x"], { type: "image/jpeg" });
  },
  toUrl: () => "blob:x",
  revoke: () => {},
  decode: async () => ({ width: 960, height: 1080 }),
  store: {
    load: async () => [],
    save: async () => {},
    remove: async () => {},
    clear: async () => {},
  },
};

/** A run of 6 photos, a photo every 10 s (game time), that started at `startedAt` (room's game time). */
const running = (startedAt: number): BoothState => ({
  ...DEFAULT_BOOTH,
  step: "shoot",
  shoot: {
    ...DEFAULT_BOOTH.shoot,
    timer: 10,
    oneByOne: false,
    screen: "shooting",
    run: { startedAt, count: 6, sides: [] },
  },
});

const later = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

function shootAt(booth: BoothState) {
  return renderHook(() =>
    useShoot({ code: "ABCDEF", booth, you: "host", clockOffset: 0, canTake: true, deps }),
  );
}

describe("#85 P16: the shoot follows the room's game clock", () => {
  it("positive: in a fast room the first photo is taken 2.5 s (real) in, not before; its countdown counts game seconds", async () => {
    // The room was made at T0 - 4 s; the run starts now, at the room's game time for now.
    const origin = T0 - 4_000;
    followClock({ speed: FAST, origin }, true);
    const startedAt = origin + (T0 - origin) * FAST;
    const { result } = shootAt(running(startedAt));
    await act(async () => {});
    expect(result.current.secondsLeft).toBe(10);
    await later(1_800); // 7.2 s of game time
    expect(result.current.secondsLeft).toBe(3);
    expect(captures).toEqual([]);
    await later(650); // 2.45 s real: 9.8 s of game time
    expect(captures).toEqual([]);
    await later(70); // 2.52 s real: past 10 s of game time, taken within 20 ms
    expect(captures).toHaveLength(1);
    expect(captures[0]! - T0).toBeLessThanOrEqual(2_520);
    expect(captures[0]! - T0).toBeGreaterThanOrEqual(2_500);
  });

  it("negative (unchanged at real speed): the first photo is 10 s (real) in", async () => {
    const { result } = shootAt(running(T0));
    await act(async () => {});
    await later(2_600);
    expect(captures).toEqual([]);
    expect(result.current.secondsLeft).toBe(8);
    await later(7_420);
    expect(captures).toHaveLength(1);
    expect(captures[0]! - T0).toBeGreaterThanOrEqual(10_000);
  });

  it("boundary: a tab that slept 0.8 s (real) past a fast photo still takes it (the same real second as before); 1.2 s doesn't", async () => {
    const origin = T0;
    followClock({ speed: FAST, origin }, true);
    // A sleeping tab: its timers stall, so its next tick (a quarter second away: a game second at 4×) comes late.
    // (Jumping the system clock moves the pending timer with it, so the jump is to a quarter second before.)
    const tickLate = async (lateMs: number) => {
      vi.setSystemTime(T0 + 2_500 + lateMs - 250);
      await later(250);
    };
    const kept = shootAt(running(T0));
    await act(async () => {});
    await tickLate(800); // slept through the 10 s photo by 0.8 s real (3.2 s of game time)
    expect(captures).toEqual([T0 + 3_300]);
    kept.unmount();

    captures = [];
    vi.setSystemTime(T0);
    shootAt(running(T0));
    await act(async () => {});
    await tickLate(1_200); // 1.2 s real late: not taken late
    expect(captures).toEqual([]);
  });

  it("the room's stop keeping a photo this tab slept through: taken 0.8 s (real) late, not 1.2 s (#34 P6 on game time)", async () => {
    followClock({ speed: FAST, origin: T0 }, true);
    const stopped: BoothState = {
      ...running(T0),
      shoot: {
        ...running(T0).shoot,
        run: null,
        photos: ["host"],
        stopped: { by: "guest", reason: "stop" },
      },
    };
    for (const [lateMs, taken] of [
      [800, 1],
      [1_200, 0],
    ] as const) {
      captures = [];
      vi.setSystemTime(T0);
      const view = renderHook(
        ({ booth }) =>
          useShoot({ code: "ABCDEF", booth, you: "host", clockOffset: 0, canTake: true, deps }),
        { initialProps: { booth: running(T0) } },
      );
      await act(async () => {});
      vi.setSystemTime(T0 + 2_500 + lateMs); // (asleep: no tick since the start)
      view.rerender({ booth: stopped });
      await act(async () => {});
      expect(captures).toHaveLength(taken);
      view.unmount();
    }
  });

  it("the draining bar lasts the real time: a 10 s countdown of game time is a 2.5 s sweep at 4×", () => {
    followClock({ speed: FAST, origin: T0 }, true);
    render(
      <CountdownOverlay
        secondsLeft={10}
        msLeft={10_000}
        totalMs={10_000}
        photoAt={1}
        flash={null}
      />,
    );
    const bar = screen.getByTestId("countdown-bar").firstElementChild as HTMLElement;
    expect(bar.style.animationDuration).toBe("2500ms");
    expect(bar.style.animationDelay).toBe("0ms");
  });

  it("…and at real speed, the sweep is the countdown itself", () => {
    render(
      <CountdownOverlay secondsLeft={7} msLeft={7_000} totalMs={10_000} photoAt={1} flash={null} />,
    );
    const bar = screen.getByTestId("countdown-bar").firstElementChild as HTMLElement;
    expect(bar.style.animationDuration).toBe("10000ms");
    expect(bar.style.animationDelay).toBe("-3000ms");
  });
});
