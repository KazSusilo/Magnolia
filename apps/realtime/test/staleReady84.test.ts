import { env, runInDurableObject } from "cloudflare:test";
import { LIMITS } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joined, mockTurnstile, person, roomWithHost, type PairRoom } from "./helpers";

/**
 * #84 P1 (M2): a stale seat at the second Ready. If your partner's connection has gone quiet (nothing heard for 90 s,
 * not closed) when the second Ready arrives, both Readys are kept but nothing starts. When the quiet seat is heard
 * from again (any message, or sitting back down), the room checks both-Ready again and moves on, exactly as if the
 * second Ready had just arrived, in every both-Ready step. Tests written from docs/specs/84-no-flakes-faster-ci.md
 * before the fix. The clock is faked, from a fixed time a year ahead (no alarm goes off by itself).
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
type Socket = PairRoom["host"];
type Booth = Extract<Socket["messages"][number], { type: "booth" }>["booth"];
type Loose = Record<string, unknown> & {
  step: string;
  ready: { host: boolean; guest: boolean };
};
const loose = (b: Booth) => b as unknown as Loose;

async function until(who: Socket, ok: (b: Booth) => boolean): Promise<Booth> {
  for (;;) {
    const msg = await who.next("booth");
    if (ok(msg.booth)) return msg.booth;
  }
}
async function untilBoth(room: Pick<PairRoom, "host" | "guest">, ok: (b: Booth) => boolean) {
  return { host: await until(room.host, ok), guest: await until(room.guest, ok) };
}

/** The room's own booth: the newest copy any connection holds. */
async function roomBooth(code: string): Promise<Loose> {
  return runInDurableObject(roomStub(code), async (_i, state) => {
    let best: { v: number; b: Loose } | null = null;
    for (const ws of state.getWebSockets()) {
      const a = ws.deserializeAttachment() as { booth?: Loose; boothVersion?: number };
      if (a.booth && (!best || (a.boothVersion ?? 0) > best.v))
        best = { v: a.boothVersion ?? 0, b: a.booth };
    }
    return best!.b;
  });
}

/**
 * The guest's connection goes quiet: 90 s and more pass on the room's clock with nothing heard from it (it isn't
 * closed). The host is heard from (its next message is sent after this), so only the guest is stale.
 */
const guestGoesQuiet = () => {
  now += LIMITS.staleSeatMs + 5_000;
};

/** Everything both screens were told from now on (so a step can be checked to have happened once). */
function record(room: Pick<PairRoom, "host" | "guest">) {
  const seen = { host: [] as Loose[], guest: [] as Loose[] };
  const start = { host: room.host.messages.length, guest: room.guest.messages.length };
  return () => {
    for (const who of ["host", "guest"] as const) {
      seen[who] = room[who].messages
        .slice(start[who])
        .filter((m) => m.type === "booth")
        .map((m) => loose((m as { booth: Booth }).booth));
    }
    return seen;
  };
}

async function pickBoth(room: PairRoom, activity: string) {
  for (const who of [room.host, room.guest]) who.send({ type: "set-activity", activity } as never);
  // (Polled from the room: picking what's already picked changes nothing, so nobody is told.)
  const want = JSON.stringify({ host: activity, guest: activity });
  for (let i = 0; i < 100; i++) {
    if (JSON.stringify((await roomBooth(room.code)).picks) === want) return;
    await settle();
  }
  throw new Error(`never both picked ${activity}`);
}
const readyFor = (activity: string) =>
  ({ type: "set-ready", ready: true, layout: "4-cut", activity }) as never;

async function intoGame(activity: string): Promise<PairRoom> {
  const room = await roomWithHost({ guest: true, lobby: true });
  await pickBoth(room, activity);
  for (const who of [room.host, room.guest]) who.send(readyFor(activity));
  await untilBoth(room, (b) => b.step === (activity as never));
  return room;
}
const game = (b: Loose, key: string) => b[key] as { picks: { host: unknown }; screen: string };

/** One both-Ready step: how to get there, the Ready to press, and how to tell it moved on. */
interface Step {
  name: string;
  setup: () => Promise<PairRoom>;
  ready: (room: PairRoom) => Promise<object>;
  moved: (b: Loose) => boolean;
}

const STEPS: Step[] = [
  {
    name: "the lobby (the Photobooth)",
    setup: async () => {
      const room = await roomWithHost({ guest: true, lobby: true });
      await pickBoth(room, "photobooth");
      return room;
    },
    ready: async () => readyFor("photobooth"),
    moved: (b) => b.step === "layout",
  },
  {
    name: "Layout",
    setup: () => roomWithHost({ guest: true }),
    ready: async () => ({ type: "set-ready", ready: true, layout: "4-cut" }),
    moved: (b) => b.step === "shoot",
  },
  {
    name: "Colour Match's settings",
    setup: () => intoGame("colour-match"),
    ready: async (room) => ({
      type: "set-ready",
      ready: true,
      layout: "4-cut",
      colourMatch: game(await roomBooth(room.code), "colourMatch").picks.host,
    }),
    moved: (b) => game(b, "colourMatch").screen === "round",
  },
  {
    name: "Dialed In's settings",
    setup: () => intoGame("dialed-in"),
    ready: async (room) => ({
      type: "set-ready",
      ready: true,
      layout: "4-cut",
      dialedIn: game(await roomBooth(room.code), "dialedIn").picks.host,
    }),
    moved: (b) => game(b, "dialedIn").screen === "round",
  },
  {
    name: "Stacked's settings",
    setup: () => intoGame("stacked"),
    ready: async (room) => ({
      type: "set-ready",
      ready: true,
      layout: "4-cut",
      stacked: game(await roomBooth(room.code), "stacked").picks.host,
    }),
    moved: (b) => game(b, "stacked").screen === "round",
  },
  {
    name: "Doodle's Finish",
    setup: () => intoGame("draw"),
    ready: async () => ({ type: "set-ready", ready: true, layout: "4-cut", doodle: "finish" }),
    moved: (b) => game(b, "doodle").screen === "done",
  },
  {
    name: "Doodle's last look, Lobby (the Done screens' choice)",
    setup: async () => {
      const room = await intoGame("draw");
      for (const who of [room.host, room.guest])
        who.send({ type: "set-ready", ready: true, layout: "4-cut", doodle: "finish" } as never);
      await untilBoth(room, (b) => game(loose(b), "doodle").screen === "done");
      return room;
    },
    ready: async () => ({ type: "set-ready", ready: true, layout: "4-cut", doodle: "lobby" }),
    moved: (b) => b.step === "lobby",
  },
];

/** Whether the room moved on within about 2 s (polled, so a failure says so instead of timing out). */
async function movedSoon(code: string, step: Step): Promise<boolean> {
  for (let i = 0; i < 40; i++) {
    if (step.moved(await roomBooth(code))) return true;
    await settle();
  }
  return false;
}

/** Guest Ready, then quiet; the host's Ready (the second) arrives while the guest is stale. */
async function secondReadyWhileQuiet(room: PairRoom, step: Step) {
  const msg = await step.ready(room);
  room.guest.send(msg as never);
  await untilBoth(room, (b) => loose(b).ready.guest);
  guestGoesQuiet();
  room.host.send(msg as never);
  await untilBoth(room, (b) => loose(b).ready.host && loose(b).ready.guest);
  await settle();
  // (Today's behaviour, kept: a quiet partner doesn't count, so nothing starts yet.)
  expect(step.moved(await roomBooth(room.code))).toBe(false);
  return msg;
}

describe("#84 P1 (M2): a quiet seat coming back starts what both agreed to", () => {
  for (const step of STEPS) {
    it(`${step.name}: the quiet one's next message starts it, once, on both screens`, async () => {
      const room = await step.setup();
      await secondReadyWhileQuiet(room, step);
      const seen = record(room);
      room.guest.send({ type: "set-name", name: "Sammy" });
      expect(await movedSoon(room.code, step)).toBe(true);
      // (Read from what each screen was sent, without taking it off the queue.)
      for (
        let i = 0;
        i < 40 && !(["host", "guest"] as const).every((w) => seen()[w].some(step.moved));
        i++
      )
        await settle();
      // Once: exactly one move on each screen, and the Readys used up.
      for (const who of ["host", "guest"] as const) {
        const told = seen()[who];
        const firstMoved = told.findIndex((b) => step.moved(b));
        expect(told.slice(0, firstMoved).some((b) => step.moved(b))).toBe(false);
        expect(told[firstMoved]!.ready).toEqual({ host: false, guest: false });
      }
    });
  }

  it("the quiet one sitting back down (a reload with its seat key) starts it", async () => {
    const step = STEPS[0]!;
    const room = await step.setup();
    await secondReadyWhileQuiet(room, step);
    const back = await joined(room.code, person(), { seatKey: room.guestKey, name: "Sam" });
    await back.next("welcome");
    expect(await movedSoon(room.code, step)).toBe(true);
  });

  it("back by keep-alives only (its page's timers were asleep): the next message from either of you starts it", async () => {
    // A keep-alive doesn't wake the room (the runtime answers it), so the room learns at its next message, from
    // anyone. The runtime stamps keep-alives with the real clock, so this test uses it.
    vi.mocked(Date.now).mockRestore();
    const step = STEPS[0]!;
    const room = await step.setup();
    const msg = await step.ready(room);
    room.guest.send(msg as never);
    await untilBoth(room, (b) => loose(b).ready.guest);
    await goSilent(room.code, 1);
    room.host.send(msg as never);
    await untilBoth(room, (b) => loose(b).ready.host && loose(b).ready.guest);
    await settle();
    expect(step.moved(await roomBooth(room.code))).toBe(false);
    room.guest.send("ping");
    await room.guest.nextRaw("pong");
    room.host.send({ type: "set-name", name: "Alexa" });
    expect(await movedSoon(room.code, step)).toBe(true);
  });
});

/** Makes a seat's connection look silent on the real clock (nothing heard from it for ages). */
async function goSilent(code: string, seat: number) {
  await runInDurableObject(roomStub(code), async (_i, state) => {
    for (const ws of state.getWebSockets()) {
      const a = ws.deserializeAttachment() as {
        seat?: number;
        lastSeenAt?: number;
        connectedAt: number;
      };
      if (a.seat === seat) ws.serializeAttachment({ ...a, lastSeenAt: 0, connectedAt: 0 });
    }
  });
}

describe("#84 P1 (M2): negatives", () => {
  const step = STEPS[0]!;

  it("nobody quiet: unchanged (the second Ready starts it at once)", async () => {
    const room = await step.setup();
    const msg = await step.ready(room);
    room.guest.send(msg as never);
    await untilBoth(room, (b) => loose(b).ready.guest);
    room.host.send(msg as never);
    await untilBoth(room, (b) => step.moved(loose(b)));
  });

  it("still quiet: other messages from the one who's here start nothing", async () => {
    const room = await step.setup();
    await secondReadyWhileQuiet(room, step);
    room.host.send({ type: "set-name", name: "Alexa" });
    await room.guest.next("peer-updated");
    await settle();
    expect(step.moved(await roomBooth(room.code))).toBe(false);
  });

  it("a Ready taken back while the partner was quiet: nothing starts when they return", async () => {
    const room = await step.setup();
    const msg = (await secondReadyWhileQuiet(room, step)) as Record<string, unknown>;
    room.host.send({ ...msg, ready: false } as never);
    await until(room.host, (b) => !loose(b).ready.host);
    room.guest.send({ type: "set-name", name: "Sammy" });
    await room.host.next("peer-updated");
    await settle();
    const b = await roomBooth(room.code);
    expect(b.step).toBe("lobby");
    expect(b.ready).toEqual({ host: false, guest: true });
  });

  it("a Ready that no longer fits (the pick changed): nothing starts when they return", async () => {
    const room = await step.setup();
    await secondReadyWhileQuiet(room, step);
    // The host picks something else: the Readys were for the Photobooth.
    room.host.send({ type: "set-activity", activity: "colour-match" } as never);
    await until(
      room.host,
      (b) =>
        loose(b).picks !== undefined &&
        (loose(b).picks as { host: string }).host === "colour-match",
    );
    room.guest.send({ type: "set-name", name: "Sam" });
    await settle();
    await settle();
    expect((await roomBooth(room.code)).step).toBe("lobby");
  });

  it("the quiet one leaving instead: nothing starts, and both Readys clear", async () => {
    const room = await step.setup();
    await secondReadyWhileQuiet(room, step);
    room.guest.send({ type: "leave" } as never);
    await room.host.next("peer-left");
    await settle();
    const b = await roomBooth(room.code);
    expect(b.step).toBe("lobby");
    expect(b.ready).toEqual({ host: false, guest: false });
  });
});

describe("#84 P1 (M2): races and attacks", () => {
  const step = STEPS[1]!; // Layout → the shoot

  it("a burst of messages from the returning seat starts it once (never two steps on)", async () => {
    const room = await step.setup();
    await secondReadyWhileQuiet(room, step);
    const seen = record(room);
    for (let i = 0; i < 5; i++) room.guest.send({ type: "set-name", name: `Sam${i}` });
    expect(await movedSoon(room.code, step)).toBe(true);
    await settle();
    const b = await roomBooth(room.code);
    expect(b.step).toBe("shoot");
    // Only the shoot's first screen: the Readys were used up, so nothing went further (no run started).
    expect((b.shoot as { screen: string; run: unknown }).screen).toBe("get-ready");
    expect((b.shoot as { run: unknown }).run).toBeNull();
    expect(
      seen().host.filter((x, i, all) => x.step === "shoot" && all[i - 1]?.step !== "shoot"),
    ).toHaveLength(1);
  });

  it("the returning seat can't start anything its partner didn't agree to: alone Ready, the partner never pressed", async () => {
    const room = await step.setup();
    const msg = await step.ready(room);
    room.guest.send(msg as never);
    await untilBoth(room, (b) => loose(b).ready.guest);
    guestGoesQuiet();
    room.host.send({ type: "set-name", name: "Alexa" }); // (refused on Layout, but heard)
    await settle();
    // The quiet guest comes back, and says Ready again (a replay of its own), many times.
    for (let i = 0; i < 3; i++) room.guest.send(msg as never);
    room.guest.send({ type: "set-name", name: "Sam" });
    await settle();
    await settle();
    const b = await roomBooth(room.code);
    expect(b.step).toBe("layout");
    expect(b.ready).toEqual({ host: false, guest: true });
  });

  it("the same seat key in a second tab while quiet: starts once", async () => {
    const lobby = STEPS[0]!;
    const room = await lobby.setup();
    await secondReadyWhileQuiet(room, lobby);
    const tab = await joined(room.code, person(), { seatKey: room.guestKey, name: "Sam" });
    await tab.next("welcome");
    expect(await movedSoon(room.code, lobby)).toBe(true);
    const b = await roomBooth(room.code);
    expect(b.step).toBe("layout");
    expect(b.ready).toEqual({ host: false, guest: false });
  });
});
