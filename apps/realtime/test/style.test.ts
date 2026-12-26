import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bothPickFrame,
  bothPickLayout,
  mockTurnstile,
  roomWithHost,
  type PairRoom,
} from "./helpers";

/**
 * #19: Style and Done, with the room as the referee (tests written from docs/specs/19-style.md before the code).
 * The clock is faked, and starts at a fixed time far from midnight UTC (#83: it used to start from the real time, so a
 * run near midnight UTC crossed into the next day during a test's pretend shoot and the expected dates moved; main's
 * CI after #82). The tests that need midnight move the clock there themselves.
 */
/**
 * Noon UTC on a fixed day a year ahead: the pretend shoots (about 45 s) never reach midnight, and the runtime's own
 * alarms never fire (#84: it was noon on 2026-12-24, which became the past at noon that day; the runtime then ran the
 * room's alarms by itself and CI's coverage run failed 2 tests that evening).
 */
const START = Date.UTC(2031, 5, 10, 12, 0, 0);
let now = 0;
beforeEach(() => {
  mockTurnstile(true);
  now = START;
  vi.spyOn(Date, "now").mockImplementation(() => now);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const roomStub = (code: string) => env.ROOMS.get(env.ROOMS.idFromName(code));
const settle = () => new Promise((r) => setTimeout(r, 50));
const later = (ms: number) => {
  now += ms;
};
type Socket = PairRoom["host"];
type Booth =
  Awaited<ReturnType<Socket["next"]>> extends infer M
    ? M extends { type: "booth"; booth: infer B }
      ? B
      : never
    : never;
type Layout = "4-cut" | "2-cut" | "polaroid";

async function untilBoth(room: PairRoom, ok: (b: Booth) => boolean): Promise<Booth> {
  let found: Booth | null = null;
  for (const who of [room.host, room.guest]) {
    for (;;) {
      const msg = await who.next("booth");
      if (ok(msg.booth)) {
        if (who === room.host) found = msg.booth;
        break;
      }
    }
  }
  return found!;
}

async function roomBooth(code: string): Promise<Booth> {
  return runInDurableObject(roomStub(code), async (_i, state) => {
    let best: { v: number; b: Booth } | null = null;
    for (const ws of state.getWebSockets()) {
      const a = ws.deserializeAttachment() as { booth?: Booth; boothVersion?: number };
      if (a.booth && (!best || (a.boothVersion ?? 0) > best.v))
        best = { v: a.boothVersion ?? 0, b: a.booth };
    }
    return best!.b;
  });
}

/** A whole shoot, automatic 10 s, for `layout` (2-cut: 4 photos; 4-cut: 6; Polaroid: 3). Ends 1 s after the last. */
/** (`layoutDate`: the host's date, sent with its Ready on Layout.) */
async function shot(layout: Layout = "2-cut", layoutDate?: string) {
  const room = await roomWithHost({ guest: true });
  // (changed by #30 P33: each of you picks the layout; the card's changes once you both picked it)
  if (layout !== "4-cut") await bothPickLayout(room, layout);
  room.host.send({
    type: "set-ready",
    ready: true,
    layout,
    ...(layoutDate ? { date: layoutDate } : {}),
  } as never);
  room.guest.send({ type: "set-ready", ready: true, layout });
  await untilBoth(room, (b) => b.step === "shoot");
  const settings = { timer: 10, oneByOne: false } as const;
  room.host.send({ type: "set-shoot", ...settings });
  await untilBoth(room, (b) => !b.shoot.oneByOne);
  later(600);
  for (const who of [room.host, room.guest]) {
    who.send({ type: "set-ready", ready: true, layout, shoot: settings });
  }
  const started = await untilBoth(room, (b) => b.shoot.run !== null);
  later(started.shoot.run!.count * 10_000 + 1_000);
  return { ...room, layout };
}

/** Next on Pick, naming the card you saw (and, from the host, a date). */
const next = (layout: Layout, pick: Array<number | null>, extra: { date?: string } = {}) =>
  ({ type: "set-ready", ready: true, layout, pick, ...extra }) as never;

/** Done on Style, naming the frame you saw. */
const done = (layout: Layout, frame: string, ready = true) =>
  ({ type: "set-ready", ready, layout, frame }) as never;

const frame = (f: string) => ({ type: "set-frame", frame: f }) as never;

/**
 * The UTC date (YYYY-MM-DD) of the day the tests start on, or `days` either side: fixed, so an expected date never
 * depends on how far the faked clock has moved by the time it's read.
 */
const utcDay = (days = 0) => new Date(START + days * 86_400_000).toISOString().slice(0, 10);

/** Through the shoot and Pick (2 cut: photos 3 and 0) to Style. The host's Next carries `hostDate`. */
async function styling(hostDate?: string, layoutDate?: string) {
  const room = await shot("2-cut", layoutDate);
  room.host.send({ type: "set-pick", slot: 0, photo: 3, was: null });
  room.host.send({ type: "set-pick", slot: 1, photo: 0, was: null });
  await untilBoth(room, (b) => b.pick[1] === 0);
  room.host.send(next("2-cut", [3, 0], hostDate ? { date: hostDate } : {}));
  await untilBoth(room, (b) => b.ready.host);
  room.guest.send(next("2-cut", [3, 0]));
  await untilBoth(room, (b) => b.step === "style");
  return room;
}

describe("#19 P3: one shared frame", () => {
  it("Style starts on White; the guest chooses Black: both see it (changed by #30 P38)", async () => {
    const room = await styling();
    expect((await roomBooth(room.code)).frame).toBe("white");
    room.guest.send(frame("black"));
    // (#30 P38: the guest's pick, seen by both; the card's frame once the host picks it too.)
    expect(await untilBoth(room, (b) => b.frames.guest === "black")).toMatchObject({
      frame: "white",
    });
    room.host.send(frame("black"));
    const b = await untilBoth(room, (b) => b.frame === "black");
    expect(b.step).toBe("style");
  });

  it("the half-second gap, as on Layout: a second change within 0.5 s doesn't count, after it does (changed by #30 P38)", async () => {
    // (#30 P38: each of you has your own gap, 250 ms, as for your activity pick.)
    const room = await styling();
    await bothPickFrame(room, "black");
    later(100); // within your own gap of your last change
    room.guest.send(frame("gradient"));
    room.host.send(frame("gradient"));
    await settle();
    expect(await roomBooth(room.code)).toMatchObject({
      frame: "black",
      frames: { host: "black", guest: "black" },
    });
    later(200); // past it
    room.guest.send(frame("gradient"));
    room.host.send(frame("gradient"));
    expect((await untilBoth(room, (b) => b.frame === "gradient")).frame).toBe("gradient");
  });

  it("changing the frame clears your own Select only (changed by #30 P38, then by #32 P29)", async () => {
    // (#32 P29: each Select is for its own pick; changing yours clears yours, your partner's stays.)
    const room = await styling();
    room.host.send(done("2-cut", "white"));
    await untilBoth(room, (b) => b.ready.host);
    room.guest.send(frame("gradient"));
    const b = await untilBoth(room, (b) => b.frames.guest === "gradient");
    expect(b.frame).toBe("white");
    expect(b.ready).toEqual({ host: true, guest: false });
  });

  it("attack: a frame before Style (on Pick) or after it (on Done) changes nothing (changed by #30 P38)", async () => {
    // (#30 P38: both of you send it, so a frame let through would change the card's; nor do your picks change.)
    const room = await shot("2-cut");
    room.host.send(frame("black"));
    room.guest.send(frame("black"));
    await settle();
    expect(await roomBooth(room.code)).toMatchObject({
      frame: "white",
      frames: { host: "white", guest: "white" },
    });

    const finished = await styling();
    finished.host.send(done("2-cut", "white"));
    finished.guest.send(done("2-cut", "white"));
    await untilBoth(finished, (b) => b.step === "done");
    later(600);
    finished.host.send(frame("gradient"));
    finished.guest.send(frame("gradient"));
    await settle();
    expect(await roomBooth(finished.code)).toMatchObject({
      frame: "white",
      frames: { host: "white", guest: "white" },
    });
  });

  it("attack: a style that isn't one of the 8 is rejected as a bad message", async () => {
    const room = await styling();
    room.host.send(frame("gold"));
    expect((await room.host.next("error")).code).toBe("bad-message");
    expect((await roomBooth(room.code)).frame).toBe("white");
  });
});

describe("#19 P4: Done, together", () => {
  it("both press Done for the frame you saw: on to the Done screen, Readys cleared, frame and card kept (changed by #30 P38)", async () => {
    const room = await styling();
    await bothPickFrame(room, "gradient"); // (#30 P38: both pick it)
    room.host.send(done("2-cut", "gradient"));
    await untilBoth(room, (b) => b.ready.host);
    room.guest.send(done("2-cut", "gradient"));
    const b = await untilBoth(room, (b) => b.step === "done");
    expect(b.ready).toEqual({ host: false, guest: false });
    expect(b.frame).toBe("gradient");
    expect(b.pick).toEqual([3, 0]);
  });

  it("you can take Done back", async () => {
    const room = await styling();
    room.host.send(done("2-cut", "white"));
    await untilBoth(room, (b) => b.ready.host);
    room.host.send(done("2-cut", "white", false));
    expect((await untilBoth(room, (b) => !b.ready.host)).step).toBe("style");
  });

  it("a Select for a frame your partner just switched away from: it's yours and counts, but nobody moves on (changed by #30 P38, then by #32 P29)", async () => {
    // (#32 P29: you can Select while you differ; you only move on once you both selected the same one.)
    const room = await styling();
    room.host.send(done("2-cut", "white"));
    await untilBoth(room, (b) => b.ready.host);
    room.host.send(frame("black")); // (just before the guest's Done for White)
    room.guest.send(done("2-cut", "white"));
    await untilBoth(room, (b) => b.frames.host === "black");
    await settle();
    const b = await roomBooth(room.code);
    expect(b.step).toBe("style");
    expect(b.ready).toEqual({ host: false, guest: true });
  });

  it("a Done that doesn't name a frame doesn't count", async () => {
    const room = await styling();
    for (const who of [room.host, room.guest]) {
      who.send({ type: "set-ready", ready: true, layout: "2-cut" });
    }
    await settle();
    const b = await roomBooth(room.code);
    expect(b.step).toBe("style");
    expect(b.ready).toEqual({ host: false, guest: false });
  });

  it("no Back from Style or Done", async () => {
    const room = await styling();
    later(600);
    room.host.send({ type: "step-back" });
    await settle();
    expect((await roomBooth(room.code)).step).toBe("style");
    room.host.send(done("2-cut", "white"));
    room.guest.send(done("2-cut", "white"));
    await untilBoth(room, (b) => b.step === "done");
    later(600);
    room.guest.send({ type: "step-back" });
    await settle();
    expect((await roomBooth(room.code)).step).toBe("done");
  });

  it("both press Done at the same instant: both count (no gap)", async () => {
    const room = await styling();
    room.host.send(done("2-cut", "white"));
    room.guest.send(done("2-cut", "white"));
    expect((await untilBoth(room, (b) => b.step === "done")).step).toBe("done");
  });

  it("boundary: a Done from a partner whose connection has gone silent (90 s) doesn't count", async () => {
    const room = await styling();
    room.guest.send(done("2-cut", "white"));
    await untilBoth(room, (b) => b.ready.guest);
    later(120_000); // (the guest says nothing more)
    room.host.send(done("2-cut", "white"));
    await room.host.next("booth");
    await settle();
    expect((await roomBooth(room.code)).step).toBe("style");
  });

  it("frames and Dones write nothing to storage and set no alarms", async () => {
    const room = await styling();
    const writes: string[] = [];
    await runInDurableObject(roomStub(room.code), async (_instance, state) => {
      const storage = state.storage as unknown as Record<string, (...a: unknown[]) => unknown>;
      for (const name of ["put", "delete", "deleteAll", "setAlarm"]) {
        const original = storage[name]!.bind(state.storage);
        vi.spyOn(storage, name as never).mockImplementation(((...args: unknown[]) => {
          writes.push(name);
          return original(...args);
        }) as never);
      }
    });
    await bothPickFrame(room, "gradient"); // (changed by #30 P38: both pick it)
    room.host.send(done("2-cut", "gradient"));
    room.guest.send(done("2-cut", "gradient"));
    await untilBoth(room, (b) => b.step === "done");
    expect(writes).toEqual([]);
  });
});

describe("#19 P10: Go again, together", () => {
  /** Through Style (in Gradient) to the Done screen. */
  async function finished() {
    const room = await styling(utcDay());
    await bothPickFrame(room, "gradient"); // (changed by #30 P38: both pick it)
    room.host.send(done("2-cut", "gradient"));
    room.guest.send(done("2-cut", "gradient"));
    await untilBoth(room, (b) => b.step === "done");
    return room;
  }
  const goAgain = (ready = true) =>
    ({ type: "set-ready", ready, layout: "2-cut", again: true }) as never;

  it("(review) a late Done from Style (a double click) on the Done screen doesn't count as Go again", async () => {
    const room = await finished();
    room.host.send(done("2-cut", "gradient")); // (the second click of a double click, arriving late)
    room.guest.send(goAgain());
    await untilBoth(room, (b) => b.ready.guest);
    await settle();
    const b = await roomBooth(room.code);
    expect(b.step).toBe("done");
    expect(b.ready.host).toBe(false);
  });

  it("(review) Go again without saying so (a plain Ready) doesn't count either", async () => {
    const room = await finished();
    for (const who of [room.host, room.guest]) {
      who.send({ type: "set-ready", ready: true, layout: "2-cut" });
    }
    await settle();
    expect((await roomBooth(room.code)).step).toBe("done");
  });

  it("(review) Go again isn't Done: on Style it doesn't count", async () => {
    const room = await styling();
    for (const who of [room.host, room.guest]) {
      who.send({ type: "set-ready", ready: true, layout: "2-cut", frame: "white", again: true });
    }
    await settle();
    expect((await roomBooth(room.code)).step).toBe("style");
  });

  it("both press Go again: back on Layout, the same layout and sides, everything else new", async () => {
    const room = await finished();
    room.host.send(goAgain());
    await untilBoth(room, (b) => b.ready.host);
    room.guest.send(goAgain());
    const b = await untilBoth(room, (b) => b.step === "layout");
    expect(b).toMatchObject({
      layout: "2-cut",
      layouts: { host: "2-cut", guest: "2-cut" }, // (#30 P33: both picks on the layout you had)
      left: "host",
      step: "layout",
      ready: { host: false, guest: false },
      pick: [],
      frame: "white",
      date: null,
    });
    expect(b.shoot.photos).toEqual([]);
    expect(b.shoot.run).toBeNull();
  });

  it("#20 P22: Go again stays in the photobooth (Layout, not the lobby), keeping your colours and names", async () => {
    const room = await finished();
    const before = await roomBooth(room.code);
    room.host.send(goAgain());
    room.guest.send(goAgain());
    const b = await untilBoth(room, (b) => b.step !== "done");
    expect(b.step).toBe("layout");
    expect(b.activity).toBe("photobooth");
    expect(b.colours).toEqual(before.colours);
    expect(b.names).toEqual(before.names);
  });

  it("one press waits for the other, and can be taken back", async () => {
    const room = await finished();
    room.guest.send(goAgain());
    await untilBoth(room, (b) => b.ready.guest);
    room.guest.send(goAgain(false));
    const b = await untilBoth(room, (b) => !b.ready.guest);
    expect(b.step).toBe("done");
  });

  it("boundary: a partner who has gone silent (90 s) can't be waited on", async () => {
    const room = await finished();
    room.guest.send(goAgain());
    await untilBoth(room, (b) => b.ready.guest);
    later(120_000);
    room.host.send(goAgain());
    await room.host.next("booth");
    await settle();
    expect((await roomBooth(room.code)).step).toBe("done");
  });

  it("a new round's sides are the ones you had (Swap sides on the Done screen counts)", async () => {
    const room = await finished();
    later(600);
    room.host.send({ type: "swap-sides" });
    await untilBoth(room, (b) => b.left === "guest");
    room.host.send(goAgain());
    room.guest.send(goAgain());
    expect((await untilBoth(room, (b) => b.step === "layout")).left).toBe("guest");
  });
});

describe("#19 P9: the card's date is the host's", () => {
  it("the host's Next on Pick carries its date: the room keeps it", async () => {
    const room = await styling(utcDay(1)); // (the host is ahead of UTC)
    expect((await roomBooth(room.code)).date).toBe(utcDay(1));
  });

  it("the host's Ready earlier (on Layout) carries it too; both see it", async () => {
    const room = await roomWithHost({ guest: true });
    room.host.send({ type: "set-ready", ready: true, layout: "4-cut", date: utcDay(-1) } as never);
    expect((await untilBoth(room, (b) => b.ready.host)).date).toBe(utcDay(-1));
  });

  it("attack: a date from the guest is ignored", async () => {
    const room = await shot("2-cut");
    room.host.send({ type: "set-pick", slot: 0, photo: 3, was: null });
    room.host.send({ type: "set-pick", slot: 1, photo: 0, was: null });
    await untilBoth(room, (b) => b.pick[1] === 0);
    room.guest.send(next("2-cut", [3, 0], { date: utcDay() }));
    await untilBoth(room, (b) => b.ready.guest);
    expect((await roomBooth(room.code)).date).toBeNull();
  });

  it("attack: a date two days from the room's UTC date, or not a real date, is ignored", async () => {
    for (const bad of [utcDay(2), utcDay(-2), "2026-02-30"]) {
      const room = await styling(bad);
      expect((await roomBooth(room.code)).date).toBeNull();
    }
  });

  it("it's the day of the shoot: once the shoot has started, a new date (Pick's Next after midnight) doesn't count", async () => {
    const room = await shot("2-cut", utcDay());
    // The shoot's over; then it's past midnight UTC, and the host's Next carries the new day.
    now = START + 12 * 3_600_000 + 30_000; // (00:00:30 the next day)
    room.host.send({ type: "set-pick", slot: 0, photo: 3, was: null });
    room.host.send({ type: "set-pick", slot: 1, photo: 0, was: null });
    await untilBoth(room, (b) => b.pick[1] === 0);
    room.host.send(next("2-cut", [3, 0], { date: utcDay(1) }));
    await untilBoth(room, (b) => b.ready.host);
    room.guest.send(next("2-cut", [3, 0]));
    await untilBoth(room, (b) => b.step === "style");
    expect((await roomBooth(room.code)).date).toBe(utcDay());
  });

  it("…but before the shoot, the host's latest date counts, past midnight too", async () => {
    const room = await roomWithHost({ guest: true });
    room.host.send({ type: "set-ready", ready: false, layout: "4-cut", date: utcDay() } as never);
    expect((await untilBoth(room, (b) => b.date === utcDay())).date).toBe(utcDay());
    now = START + 12 * 3_600_000 + 30_000; // (00:00:30 the next day)
    room.host.send({ type: "set-ready", ready: true, layout: "4-cut", date: utcDay(1) } as never);
    expect((await untilBoth(room, (b) => b.ready.host)).date).toBe(utcDay(1));
  });

  it("from Style on it never changes (a later date from the host doesn't count)", async () => {
    const room = await styling(utcDay());
    room.host.send({
      type: "set-ready",
      ready: true,
      layout: "2-cut",
      frame: "white",
      date: utcDay(1),
    } as never);
    await untilBoth(room, (b) => b.ready.host);
    expect((await roomBooth(room.code)).date).toBe(utcDay());
  });

  it("…not even on a booth that reached Style with no date (it stays each screen's own)", async () => {
    const room = await styling();
    room.host.send({
      type: "set-ready",
      ready: true,
      layout: "2-cut",
      frame: "white",
      date: utcDay(),
    } as never);
    await untilBoth(room, (b) => b.ready.host);
    expect((await roomBooth(room.code)).date).toBeNull();
  });
});

describe("#19 (older booths): a booth saved before Style existed", () => {
  it("on Style with no frame or date: it gets White, and Done works", async () => {
    const room = await styling();
    await runInDurableObject(roomStub(room.code), async (_i, state) => {
      for (const ws of state.getWebSockets()) {
        const a = ws.deserializeAttachment() as { booth?: Record<string, unknown> };
        if (a.booth) {
          const old = { ...a.booth };
          delete old.frame;
          delete old.date;
          ws.serializeAttachment({ ...a, booth: old });
        }
      }
    });
    room.host.send(done("2-cut", "white"));
    room.guest.send(done("2-cut", "white"));
    const b = await untilBoth(room, (b) => b.step === "done");
    expect(b.frame).toBe("white");
    expect(b.date).toBeNull();
  });
});

describe("#84 P2: a layout or style inside the room's 250 ms is refused out loud (so the website sends it again)", () => {
  const refusal = async (who: Socket, about: string) => {
    for (;;) {
      const m = await who.next("error");
      if ((m as { about?: string }).about === about) return m;
    }
  };

  it("Layout: a second pick 100 ms after the first is refused as too quick, about the layout; 250 ms after is fine", async () => {
    const room = await roomWithHost({ guest: true });
    room.host.send({ type: "set-layout", layout: "2-cut" } as never);
    await untilBoth(room, (b) => b.layouts.host === "2-cut");
    later(100);
    room.host.send({ type: "set-layout", layout: "polaroid" } as never);
    expect(await refusal(room.host, "layout")).toMatchObject({ code: "rate-limited" });
    expect((await roomBooth(room.code)).layouts.host).toBe("2-cut");
    later(250);
    room.host.send({ type: "set-layout", layout: "polaroid" } as never);
    await untilBoth(room, (b) => b.layouts.host === "polaroid");
  });

  it("Style: the same for a frame", async () => {
    const room = await styling();
    room.guest.send(frame("black"));
    await untilBoth(room, (b) => b.frames.guest === "black");
    later(100);
    room.guest.send(frame("white"));
    expect(await refusal(room.guest, "frame")).toMatchObject({ code: "rate-limited" });
    expect((await roomBooth(room.code)).frames.guest).toBe("black");
  });

  it("your local time: a change 100 ms after the last is refused as too quick, about the time (it was dropped silently)", async () => {
    const room = await roomWithHost({ guest: true });
    room.host.send({ type: "set-time", offset: 60 } as never);
    await untilBoth(room, (b) => b.times.host === 60);
    later(100);
    room.host.send({ type: "set-time", offset: 120 } as never);
    expect(await refusal(room.host, "time")).toMatchObject({ code: "rate-limited" });
    expect((await roomBooth(room.code)).times.host).toBe(60);
  });

  it("negative: a pick that changes nothing (the one you have) isn't refused, even inside the gap", async () => {
    const room = await roomWithHost({ guest: true });
    room.host.send({ type: "set-layout", layout: "2-cut" } as never);
    await untilBoth(room, (b) => b.layouts.host === "2-cut");
    later(100);
    room.host.send({ type: "set-layout", layout: "2-cut" } as never);
    await settle();
    expect(room.host.messages.some((m) => m.type === "error")).toBe(false);
  });
});
