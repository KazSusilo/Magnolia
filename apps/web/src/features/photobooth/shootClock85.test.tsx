import { canSwap, DEFAULT_BOOTH, type BoothState } from "@magnolia/shared";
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

  it("from its very first frame, the countdown is on the room's clock (10, never the real clock's 22)", () => {
    const origin = T0 - 4_000;
    followClock({ speed: FAST, origin }, true);
    const startedAt = origin + (T0 - origin) * FAST;
    const frames: Array<number | null> = [];
    renderHook(() => {
      const s = useShoot({
        code: "ABCDEF",
        booth: running(startedAt),
        you: "host",
        clockOffset: 0,
        canTake: true,
        deps,
      });
      frames.push(s.secondsLeft);
      return s;
    });
    expect(frames[0]).toBe(10);
    expect(frames.every((f) => f === 10)).toBe(true);
  });

  it("the run's last tick wakes in real time: a 1-photo run (10 s of game time) is over on this screen 2.75 s (real) in", async () => {
    followClock({ speed: FAST, origin: T0 }, true);
    const one = running(T0);
    const { result } = shootAt({
      ...one,
      shoot: { ...one.shoot, run: { startedAt: T0, count: 1, sides: [] } },
    });
    await act(async () => {});
    await later(2_740); // 10.96 s of game time: the photo not yet 1 s old
    expect(result.current.shown.shoot.run).not.toBeNull();
    await later(30); // 2.77 s real: 11.08 s of game time
    expect(result.current.shown.shoot.run).toBeNull();
    expect(result.current.shown.shoot.photos).toEqual(["host"]);
  });

  it("'Taken' stays up for 1.5 s of real time, as at real speed (it's only for the eye)", async () => {
    followClock({ speed: FAST, origin: T0 }, true);
    const { result } = shootAt(running(T0));
    await act(async () => {});
    await later(2_510); // the 10 s photo
    expect(result.current.justTaken).toBe(true);
    await later(1_250); // 1.26 s (real) after it: 5 s of game time
    expect(result.current.justTaken).toBe(true);
    await later(500); // 1.76 s after it
    expect(result.current.justTaken).toBe(false);
  });

  it("Swap sides' lock on this screen is game time, with the room's clock ahead: locked 0.8 s of game time before a photo, open 2 s before", async () => {
    // (This browser's clock 3 s behind the room's: the offset is added before the game clock's speed.)
    const offset = 3_000;
    followClock({ speed: FAST, origin: T0 }, true);
    const startedAt = T0 + offset * FAST; // (the room's game time now)
    const { result } = renderHook(() =>
      useShoot({
        code: "ABCDEF",
        booth: running(startedAt),
        you: "host",
        clockOffset: offset,
        canTake: true,
        deps,
      }),
    );
    await act(async () => {});
    await later(2_000); // 8 s of game time: 2 s to the photo
    expect(canSwap(result.current.shown, result.current.now)).toBe(true);
    await later(300); // 9.2 s of game time
    expect(canSwap(result.current.shown, result.current.now)).toBe(false);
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
