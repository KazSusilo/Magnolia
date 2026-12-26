import { env, runInDurableObject } from "cloudflare:test";
import { LIMITS } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bothPickFrame,
  bothPickLayout,
  joined,
  mockTurnstile,
  person,
  roomWithHost,
  type PairRoom,
} from "./helpers";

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

/** The photobooth to Shoot, in 2 cut, with its settings agreed (the Ready to start the shoot is next). */
const SHOOT = { timer: 10, oneByOne: false } as const;
async function atShoot(): Promise<PairRoom> {
  const room = await roomWithHost({ guest: true });
  await bothPickLayout(room, "2-cut");
  for (const who of [room.host, room.guest])
    who.send({ type: "set-ready", ready: true, layout: "2-cut" } as never);
  await untilBoth(room, (b) => b.step === "shoot");
  room.host.send({ type: "set-shoot", ...SHOOT } as never);
  await untilBoth(room, (b) => !(b as unknown as { shoot: { oneByOne: boolean } }).shoot.oneByOne);
  now += 600;
  return room;
}
/** …shot (both Ready, the shoot run to its end), on Pick with photos 3 and 0 picked. */
async function atPick(): Promise<PairRoom> {
  const room = await atShoot();
  for (const who of [room.host, room.guest])
    who.send({ type: "set-ready", ready: true, layout: "2-cut", shoot: SHOOT } as never);
  const started = await untilBoth(
    room,
    (b) => loose(b).shoot !== undefined && (loose(b).shoot as { run: unknown }).run !== null,
  );
  now += (loose(started.host).shoot as { run: { count: number } }).run.count * 10_000 + 1_000;
  room.host.send({ type: "set-pick", slot: 0, photo: 3, was: null } as never);
  room.host.send({ type: "set-pick", slot: 1, photo: 0, was: null } as never);
  await untilBoth(room, (b) => (loose(b).pick as Array<number | null>)[1] === 0);
  return room;
}
const nextOnPick = { type: "set-ready", ready: true, layout: "2-cut", pick: [3, 0] };
/** …on Style, both on Gradient. */
async function atStyle(): Promise<PairRoom> {
  const room = await atPick();
  for (const who of [room.host, room.guest]) who.send(nextOnPick as never);
  await untilBoth(room, (b) => b.step === "style");
  await bothPickFrame(room, "gradient");
  return room;
}
const doneOnStyle = { type: "set-ready", ready: true, layout: "2-cut", frame: "gradient" };
/** Colour Match, its first round played to its reveal. */
async function atColourReveal(): Promise<PairRoom> {
  const room = await intoGame("colour-match");
  const settings = game(await roomBooth(room.code), "colourMatch").picks.host;
  for (const who of [room.host, room.guest])
    who.send({ type: "set-ready", ready: true, layout: "4-cut", colourMatch: settings } as never);
  await untilBoth(room, (b) => game(loose(b), "colourMatch").screen === "round");
  const target = (
    game(await roomBooth(room.code), "colourMatch") as unknown as { round: { target: unknown } }
  ).round.target;
  now += (settings as { see: number }).see * 1000;
  for (const who of [room.host, room.guest])
    who.send({ type: "colour-lock", round: 0, guess: target } as never);
  await untilBoth(room, (b) => game(loose(b), "colourMatch").screen === "reveal");
  return room;
}
const rounds = (b: Loose, key: string) =>
  (b[key] as { rounds?: unknown[] } | undefined)?.rounds?.length;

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
    name: "Shoot (starting the shoot)",
    setup: atShoot,
    ready: async () => ({ type: "set-ready", ready: true, layout: "2-cut", shoot: SHOOT }),
    moved: (b) => (b.shoot as { run: unknown } | undefined)?.run != null,
  },
  {
    name: "Pick's Next",
    setup: atPick,
    ready: async () => nextOnPick,
    moved: (b) => b.step === "style",
  },
  {
    name: "Style's Done",
    setup: atStyle,
    ready: async () => doneOnStyle,
    moved: (b) => b.step === "done",
  },
  {
    name: "Done's Go again",
    setup: async () => {
      const room = await atStyle();
      for (const who of [room.host, room.guest]) who.send(doneOnStyle as never);
      await untilBoth(room, (b) => b.step === "done");
      return room;
    },
    ready: async () => ({ type: "set-ready", ready: true, layout: "2-cut", again: true }),
    moved: (b) => b.step === "layout",
  },
  {
    name: "Colour Match's Next round, after a reveal",
    setup: atColourReveal,
    ready: async () => ({ type: "set-ready", ready: true, layout: "4-cut", round: 0 }),
    moved: (b) => rounds(b, "colourMatch") === 1 && game(b, "colourMatch").screen === "round",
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

/** Where the room has got to: the step, each game's screen and rounds played, the shoot's run. */
const progress = (b: Loose) => ({
  step: b.step,
  ready: b.ready,
  shoot: (b.shoot as { run: unknown } | undefined)?.run ?? null,
  games: ["colourMatch", "dialedIn", "stacked", "doodle"].map((k) => [
    (b[k] as { screen?: string } | undefined)?.screen ?? null,
    rounds(b, k) ?? null,
  ]),
});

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
      // And never again: more messages from both (each one re-checks) don't start anything more.
      const after = progress(await roomBooth(room.code));
      room.guest.send({ type: "set-name", name: "Sam" });
      room.host.send({ type: "set-name", name: "Alexa" });
      await untilBoth(room, () => true); // (both told of the new names)
      for (let i = 0; i < 10; i++) await settle();
      expect(progress(await roomBooth(room.code))).toEqual(after);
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
