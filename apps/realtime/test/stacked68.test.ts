import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { STACKED_SET } from "@magnolia/shared/stacked-set";
import { encodePile, stackedRule } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joined, mockTurnstile, roomWithHost, worstMaker, type PairRoom } from "./helpers";

/**
 * #68 Stacked, the room as the referee (tests written from docs/specs/68-stacked.md before the code). The clock is
 * faked. The game is live (#73), so the tests use the room's real list (they pretended it was available until then). The numbers are
 * the spec's and the mockup's table: Easy / Normal / Hard (Normal by default); 10 rounds; 3 s of 3-2-1, then the pile
 * for its round's time; counts 0-99; 60 s of counting, then locked in, with 1 s of grace; the browser's time kept
 * unless under 0 or over what the room saw + 1 s; 0.5 s early; 5 s a cube off; ties to one decimal.
 */
/** The real clock (Date.now is pretend in these tests). */
const realNow = Date.now.bind(Date);
let now = 0;
beforeEach(() => {
  mockTurnstile(true);
  // (#80, as stackedRandom74's: a year ahead, so the room's alarms for "now" never go off by themselves on the real
  // clock; only the ones a test runs do.)
  now = Date.now() + 365 * 24 * 3_600_000;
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
type Booth = Extract<Socket["messages"][number], { type: "booth" }>["booth"];
type Level = "easy" | "normal" | "hard";
type Seats<T> = { host: T; guest: T };
type Pile = {
  heights: number[][];
  at: [number, number];
  balls: { x: number; y: number; z: number }[];
};
// (The game's own part of the booth: read loosely, so these tests don't lean on the code's types.)
type Game = {
  picks: Seats<{ level: Level }>;
  settings: { level: Level };
  screen: "settings" | "round" | "reveal" | "end";
  round: {
    startedAt: number;
    pausedAt: number | null;
    from: "live" | "bank";
    pile: Pile;
    locked: Seats<boolean>;
    counts: Seats<number | null>;
    ms: Seats<number | null>;
  } | null;
  rounds: Array<{
    from: "live" | "bank";
    pile: Pile;
    count: number;
    counts: Seats<number>;
    ms: Seats<number>;
    auto: Seats<boolean>;
    totals: Seats<number>;
    won: "host" | "guest" | "both";
  }>;
};
const game = (b: Booth) => (b as unknown as { stacked: Game | null }).stacked!;
const cubes = (p: Pile) => p.heights.flat().reduce((a, b) => a + b, 0);

/** The spec's table: how long each round's pile shows (ms), by level. */
const SHOW_MS: Record<Level, number[]> = {
  easy: [3000, 3000, 3400, 2600, 3200, 1500, 2200, 2800, 1000, 1800],
  normal: [3000, 3400, 2600, 3000, 2400, 1200, 2800, 2000, 900, 2600],
  hard: [2800, 3000, 2400, 900, 2800, 2000, 800, 2400, 600, 1600],
};

async function until(who: Socket, ok: (b: Booth) => boolean): Promise<Booth> {
  for (;;) {
    const msg = await who.next("booth");
    if (ok(msg.booth)) return msg.booth;
  }
}
async function untilBoth(room: PairRoom, ok: (b: Booth) => boolean) {
  return { host: await until(room.host, ok), guest: await until(room.guest, ok) };
}

/** The room's own booth (with what it keeps hidden): the newest copy any connection holds. */
/**
 * Every number anywhere in a booth, with where it is ("dialedIn.round.target"): to check a hidden value appears
 * nowhere, exactly (a raw string check failed when a timestamp happened to contain the same digits).
 */
function numbersIn(x: unknown, at = ""): Array<[string, number]> {
  if (typeof x === "number") return [[at, x]];
  if (!x || typeof x !== "object") return [];
  return Object.entries(x).flatMap(([k, v]) => numbersIn(v, at ? `${at}.${k}` : k));
}
/** A whole number from `from` up that's nowhere in the booth yet, so a leak of it can't be a coincidence. */
const unused = (b: unknown, from: number) => {
  const taken = new Set(numbersIn(b).map(([, n]) => n));
  let n = from;
  while (taken.has(n)) n++;
  return n;
};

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
const alarmAt = (code: string) =>
  runInDurableObject(roomStub(code), (_i, state) => state.storage.getAlarm());
/** Runs the room's alarms that are due (#74: building piles chains alarms for "now"), until none is. */
async function buildAll(code: string, max = 300) {
  for (let i = 0; i < max; i++) {
    const at = await alarmAt(code);
    if (at === null || at > now) return;
    await runDurableObjectAlarm(roomStub(code));
  }
  throw new Error("still building after " + max + " alarms");
}

/** Makes a seat's connection look silent (nothing heard from it for ages). */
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

const setLevel = (who: Socket, level: string) =>
  who.send({ type: "set-stacked-settings", level } as never);
const ready = (who: Socket, level: Level, on = true) =>
  who.send({ type: "set-ready", ready: on, layout: "4-cut", stacked: { level } } as never);
const nextRound = (who: Socket, round: number, on = true) =>
  who.send({ type: "set-ready", ready: on, layout: "4-cut", round });
const lock = (who: Socket, round: number, count: number, ms: number) =>
  who.send({ type: "stacked-lock", round, count, ms } as never);

/** A pair in the lobby who both pick Stacked and press Ready: on its settings screen. */
async function inStacked(): Promise<PairRoom> {
  const room = await roomWithHost({ guest: true, lobby: true });
  for (const who of [room.host, room.guest])
    who.send({ type: "set-activity", activity: "stacked" } as never);
  await untilBoth(
    room,
    (b) => b.picks.host === ("stacked" as never) && b.picks.guest === ("stacked" as never),
  );
  for (const who of [room.host, room.guest])
    who.send({ type: "set-ready", ready: true, layout: "4-cut", activity: "stacked" } as never);
  await untilBoth(room, (b) => b.step === ("stacked" as never));
  return room;
}

/** …then both Ready on `level`: the first round has started (its 3-2-1). */
async function playing(level: Level = "normal") {
  const room = await inStacked();
  if (level !== "normal") {
    setLevel(room.host, level);
    setLevel(room.guest, level);
    await untilBoth(
      room,
      (b) => game(b).picks.host.level === level && game(b).picks.guest.level === level,
    );
  }
  ready(room.host, level);
  const pressed = now;
  ready(room.guest, level);
  const started = await untilBoth(room, (b) => game(b).screen === "round");
  // (#80, a flake since #74: the piles are built one slice an alarm, chained "now". With the clock a year ahead none
  // goes off by itself, so they're all run here, by hand, before any test moves the clock: nothing can end a round
  // under a test. See "#80: the tests' own clock" below.)
  await buildAll(room.code);
  // (#73, the owner: the 3-2-1 starts 0.5 s after both Ready; the tests count from there.)
  later(500);
  return { room, started, pressed };
}

/** Moves past round `index`'s 3-2-1 (3 s) and its pile: counting has just started. */
const toCounting = (index: number, level: Level = "normal") => later(3000 + SHOW_MS[level][index]!);

/** The pile being played, as the room has it. */
const pileNow = async (room: PairRoom) => game(await roomBooth(room.code)).round!.pile;

/**
 * Plays a round to its reveal, 3 s into counting: the host exact in 2 s, the guest `guestOff` cubes off in 2.5 s.
 */
async function playRound(room: PairRoom, index: number, guestOff = 2, level: Level = "normal") {
  const n = cubes(await pileNow(room));
  toCounting(index, level);
  later(3000);
  lock(room.host, index, n, 2000);
  lock(room.guest, index, Math.max(0, n + guestOff), 2500);
  return untilBoth(room, (x) => game(x).rounds.length === index + 1);
}
async function next(room: PairRoom, index: number) {
  nextRound(room.host, index);
  nextRound(room.guest, index);
  await untilBoth(room, (b) => game(b).screen === "round" && game(b).rounds.length === index + 1);
}

describe("#68: Coming soon until part 3 (live since #73)", () => {
  it("#73 P17: live (was Coming soon until part 3): the lobby can pick Stacked without the switch", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send({ type: "set-activity", activity: "stacked" } as never);
    await until(room.host, (b) => b.picks.host === "stacked");
  });

  it("#73 P17: Random can land on it with no switch (a roll of 0.7 from the Photobooth: the fourth of the other five; #83 added Doodle after it)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    vi.spyOn(crypto, "getRandomValues").mockImplementation(((a: Uint32Array) =>
      a.fill(Math.floor(0.7 * 2 ** 32))) as never);
    room.host.send({ type: "roll" });
    const b = await until(room.host, (x) => x.roll !== null);
    expect(b.roll!.activity).toBe("stacked");
    expect(b.picks).toEqual({ host: "stacked", guest: "stacked" });
  });

  it("#73 P17: and Versus' highest roll lands on it, never on Word Chain (Coming soon) (changed by #83: in All the highest is Doodle, live)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    vi.spyOn(crypto, "getRandomValues").mockImplementation(((a: Uint32Array) =>
      a.fill(Math.floor(0.999 * 2 ** 32))) as never);
    room.host.send({ type: "roll", tab: "play" });
    const b = await until(room.host, (x) => x.roll !== null);
    expect(b.roll!.activity).toBe("stacked");
  });

  it("the lobby starts it, on its settings screen (pretended until it went live, #73)", async () => {
    const room = await inStacked();
    const b = await roomBooth(room.code);
    expect(b.step).toBe("stacked");
    expect(game(b).screen).toBe("settings");
  });

  it("no Stacked state outside it (the lobby and the other games stay as small as before)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    expect(((await roomBooth(room.code)) as unknown as { stacked: unknown }).stacked).toBeNull();
  });
});

describe("#68 P1: the settings, agreed together", () => {
  it("starts on the settings screen with Normal picked for both", async () => {
    const room = await inStacked();
    const g = game(await roomBooth(room.code));
    expect(g.picks).toEqual({ host: { level: "normal" }, guest: { level: "normal" } });
    expect(g.rounds).toEqual([]);
    expect(g.round).toBeNull();
  });

  it("each person's pick is their own, and both see it", async () => {
    const room = await inStacked();
    setLevel(room.guest, "hard");
    const b = await until(room.host, (x) => game(x).picks.guest.level === "hard");
    expect(game(b).picks.host.level).toBe("normal");
  });

  it("Ready can't count while you differ", async () => {
    const room = await inStacked();
    setLevel(room.guest, "easy");
    await until(room.host, (x) => game(x).picks.guest.level === "easy");
    ready(room.host, "normal");
    ready(room.guest, "easy");
    await settle();
    const b = await roomBooth(room.code);
    expect(b.ready).toEqual({ host: false, guest: false });
    expect(game(b).screen).toBe("settings");
  });

  it("once you agree, both Ready starts the first round on that level, on the room's clock", async () => {
    const { started, pressed } = await playing("hard");
    expect(game(started.host).settings).toEqual({ level: "hard" });
    // (#73, the owner: 0.5 s after the second Ready.)
    expect(game(started.host).round!.startedAt).toBe(pressed + 500);
    expect(game(started.guest).round!.startedAt).toBe(pressed + 500);
  });

  it("one Ready alone doesn't start it", async () => {
    const room = await inStacked();
    ready(room.host, "normal");
    await until(room.guest, (b) => b.ready.host);
    expect(game(await roomBooth(room.code)).screen).toBe("settings");
  });

  it("changing it takes back both Readys", async () => {
    const room = await inStacked();
    ready(room.host, "normal");
    await until(room.guest, (b) => b.ready.host);
    later(1000);
    setLevel(room.guest, "easy");
    const b = await until(room.host, (x) => game(x).picks.guest.level === "easy");
    expect(b.ready).toEqual({ host: false, guest: false });
  });

  it("Not ready: taking your Ready back (review)", async () => {
    const room = await inStacked();
    ready(room.host, "normal");
    await until(room.guest, (b) => b.ready.host);
    ready(room.host, "normal", false);
    await until(room.guest, (b) => !b.ready.host);
    ready(room.guest, "normal");
    await until(room.host, (b) => b.ready.guest);
    expect(game(await roomBooth(room.code)).screen).toBe("settings");
  });

  it("attack (review): a Ready naming Stacked's level doesn't start a Colour Match round", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    for (const who of [room.host, room.guest])
      who.send({ type: "set-activity", activity: "colour-match" });
    await untilBoth(
      room,
      (b) => b.picks.host === "colour-match" && b.picks.guest === "colour-match",
    );
    for (const who of [room.host, room.guest])
      who.send({ type: "set-ready", ready: true, layout: "4-cut", activity: "colour-match" });
    await untilBoth(room, (b) => b.step === "colour-match");
    for (const who of [room.host, room.guest])
      who.send({
        type: "set-ready",
        ready: true,
        layout: "4-cut",
        colourMatch: { see: 3, answer: 20, bestOf: 5 },
        stacked: { level: "normal" },
      } as never);
    await settle();
    const after = await roomBooth(room.code);
    expect(after.ready).toEqual({ host: false, guest: false });
    expect((after as unknown as { colourMatch: { round: unknown } }).colourMatch.round).toBeNull();
  });

  it("attack: a Ready for a level you no longer have doesn't count", async () => {
    const room = await inStacked();
    ready(room.host, "hard");
    await settle();
    expect((await roomBooth(room.code)).ready.host).toBe(false);
  });

  it("attack: a Ready without the level doesn't count", async () => {
    const room = await inStacked();
    room.host.send({ type: "set-ready", ready: true, layout: "4-cut" });
    await settle();
    expect((await roomBooth(room.code)).ready.host).toBe(false);
  });

  it.each(["Easy", "medium", "insane", ""])(
    "attack: any other value is refused: %j",
    async (bad) => {
      const room = await inStacked();
      setLevel(room.host, bad);
      expect((await room.host.next("error")).code).toBe("bad-message");
      expect(game(await roomBooth(room.code)).picks.host.level).toBe("normal");
    },
  );

  it("attack: the level can't change during the game", async () => {
    const { room } = await playing();
    later(1000);
    setLevel(room.host, "easy");
    await settle();
    expect(game(await roomBooth(room.code)).picks.host.level).toBe("normal");
  });

  it("attack: not on the photobooth's steps", async () => {
    const pb = await roomWithHost({ guest: true });
    setLevel(pb.host, "easy");
    await settle();
    expect(((await roomBooth(pb.code)) as unknown as { stacked: unknown }).stacked).toBeNull();
  });

  it("attack: Stacked's messages leave a Dialed In room as it was", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    for (const who of [room.host, room.guest])
      who.send({ type: "set-activity", activity: "dialed-in" });
    await untilBoth(room, (b) => b.picks.host === "dialed-in" && b.picks.guest === "dialed-in");
    for (const who of [room.host, room.guest])
      who.send({ type: "set-ready", ready: true, layout: "4-cut", activity: "dialed-in" });
    await untilBoth(room, (b) => b.step === "dialed-in");
    const before = await roomBooth(room.code);
    for (const who of [room.host, room.guest]) {
      setLevel(who, "easy");
      // (A Ready carrying both games' settings, and one with Stacked's alone.)
      who.send({
        type: "set-ready",
        ready: true,
        layout: "4-cut",
        dialedIn: { hear: 3, answer: 20, firstTo: 3 },
        stacked: { level: "normal" },
      } as never);
      ready(who, "normal");
      lock(who, 0, 5, 1000);
    }
    await settle();
    const after = await roomBooth(room.code);
    expect(after.ready).toEqual({ host: false, guest: false });
    expect((after as unknown as { dialedIn: unknown }).dialedIn).toEqual(
      (before as unknown as { dialedIn: unknown }).dialedIn,
    );
    expect((after as unknown as { stacked: unknown }).stacked).toBeNull();
  });

  it("attack: a Dialed In Ready doesn't start Stacked", async () => {
    const room = await inStacked();
    for (const who of [room.host, room.guest])
      who.send({
        type: "set-ready",
        ready: true,
        layout: "4-cut",
        dialedIn: { hear: 3, answer: 20, firstTo: 3 },
      });
    await settle();
    expect(game(await roomBooth(room.code)).screen).toBe("settings");
  });

  it("many at once: both Ready at the same instant start it once", async () => {
    const room = await inStacked();
    ready(room.host, "normal");
    ready(room.guest, "normal");
    await untilBoth(room, (b) => game(b).screen === "round");
    await settle();
    const g = game(await roomBooth(room.code));
    expect(g.rounds).toEqual([]);
    expect(g.round!.startedAt).toBe(now + 500);
  });

  it("needs both of you here: a partner who pressed Ready and went silent doesn't count", async () => {
    const room = await inStacked();
    ready(room.guest, "normal");
    await until(room.host, (b) => b.ready.guest);
    await goSilent(room.code, 1);
    ready(room.host, "normal");
    await until(room.guest, (b) => b.ready.host);
    expect(game(await roomBooth(room.code)).screen).toBe("settings");
  });
});

describe("#68 P4: a new game every time, the same on both screens", () => {
  // (#74: piles are built live, with the 100-a-round set only a fallback. Its own tests are in stackedRandom74.test.ts.)
  it("the room picks the round's pile, the same for both: built live, or one of the set's 100 for that round", async () => {
    const { started } = await playing("easy");
    const r = game(started.host).round!;
    expect(game(started.guest).round!.pile).toEqual(r.pile);
    expect(["live", "bank"]).toContain(r.from);
    if (r.from === "bank") expect(STACKED_SET.easy[0]).toContain(encodePile(r.pile as never));
  });

  it("a pile reaches the browsers only when its round's 3-2-1 starts (none on the settings screen or at a reveal)", async () => {
    const room = await inStacked();
    expect(JSON.stringify(game(await roomBooth(room.code)))).not.toMatch(/heights/);
    ready(room.host, "normal");
    ready(room.guest, "normal");
    await untilBoth(room, (b) => game(b).screen === "round");
    await playRound(room, 0);
    // At the reveal, the room holds only the round just played: the next pile isn't chosen yet.
    const atReveal = JSON.stringify(game(await roomBooth(room.code)));
    expect(atReveal.match(/heights/g)).toHaveLength(1);
    await next(room, 0);
    const b = game(await roomBooth(room.code));
    // (#73, the owner: 0.72 s after the second Next.)
    expect(b.round!.startedAt).toBe(now + 720);
    expect(b.round!.pile.heights).toHaveLength(stackedRule("normal", 1).size);
  });

  it("each round's pile is its own round's (the table's size for that round)", async () => {
    const { room } = await playing("hard");
    // Hard: round 1 is 3 × 3, round 2 is 4 × 4, round 4 is 5 × 5.
    const sizes: number[] = [];
    for (let i = 0; i < 4; i++) {
      sizes.push((await pileNow(room)).heights.length);
      await playRound(room, i, 0, "hard");
      await next(room, i);
    }
    expect(sizes).toEqual([3, 4, 4, 5]);
  });

  it("random: not always the same pile", async () => {
    const seen = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const { started } = await playing();
      seen.add(encodePile(game(started.host).round!.pile as never));
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe("#80: the tests' own clock (a flake since #74)", () => {
  // (The room builds its piles one slice an alarm, each set for "now". This file's pretend clock started at the real
  // time, so every one of those alarms was already due on the real clock and the runtime ran it on its own, whenever
  // it got round to it: sometimes after a test had moved the clock 61 s on, when it found the 60 s up and ended the
  // round under the test. `playing()` thought building was done as soon as the alarm was past the pretend clock, but
  // the runtime keeps a past alarm at the real time: it returned before one slice had run.)
  it("playing() hands over a room with every pile built, and no alarm the runtime would run on its own", async () => {
    const { room } = await playing();
    const s = await runInDurableObject(roomStub(room.code), async (_i, state) => {
      type Made = { v: number; game: { piles: Array<string | null> } | null; first: object };
      let best: Made | null = null;
      for (const ws of state.getWebSockets()) {
        const a = ws.deserializeAttachment() as { stackedMaker?: Made };
        if (a.stackedMaker && (!best || a.stackedMaker.v > best.v)) best = a.stackedMaker;
      }
      return { alarm: await state.storage.getAlarm(), maker: best };
    });
    expect(s.maker!.game!.piles.slice(1).filter((p) => p === null)).toEqual([]);
    expect(Object.keys(s.maker!.first).sort()).toEqual(["easy", "hard", "normal"]);
    expect(s.alarm).not.toBeNull();
    expect(s.alarm!).toBeGreaterThan(realNow() + 3_600_000);
  });
});

describe("#68 P5: counting", () => {
  it("your partner sees that you locked in, never your count or time, until you've both locked in", async () => {
    const { room } = await playing();
    toCounting(0);
    later(3000);
    // (A count and a time that are nowhere in the room's booth yet: checked exactly, below.)
    const before = await roomBooth(room.code);
    const count = unused(before, 37);
    const ms = unused(before, 2345);
    lock(room.host, 0, count, ms);
    const b = await until(room.guest, (x) => game(x).round!.locked.host);
    expect(game(b).round!.counts.host).toBeNull();
    expect(game(b).round!.ms.host).toBeNull();
    expect(numbersIn(b).filter(([, n]) => n === count || n === ms)).toEqual([]);
    // …but you see your own.
    const mine = game(await until(room.host, (x) => game(x).round!.locked.host)).round!;
    expect(mine.counts.host).toBe(count);
    expect(mine.ms.host).toBe(ms);
  });

  it("both in: both counts, times and totals reach both, and the reveal", async () => {
    const { room } = await playing();
    const n = cubes(await pileNow(room));
    const b = await playRound(room, 0, 2);
    for (const x of [b.host, b.guest]) {
      const r = game(x).rounds[0]!;
      expect(r.count).toBe(n);
      expect(r.counts).toEqual({ host: n, guest: n + 2 });
      expect(r.ms).toEqual({ host: 2000, guest: 2500 });
      expect(game(x).screen).toBe("reveal");
    }
  });

  it("attack: a second lock-in is refused (your count can't change)", async () => {
    const { room } = await playing();
    toCounting(0);
    later(3000);
    lock(room.host, 0, 7, 2000);
    await until(room.guest, (x) => game(x).round!.locked.host);
    lock(room.host, 0, 9, 1000);
    expect((await room.host.next("error")).code).toBe("not-allowed");
    expect(game(await roomBooth(room.code)).round!.counts.host).toBe(7);
  });

  it.each([-1, 100, 1.5, 1e9])(
    "attack: a count of %s is refused, and the browser is told",
    async (count) => {
      const { room } = await playing();
      toCounting(0);
      later(3000);
      lock(room.host, 0, count, 2000);
      expect((await room.host.next("error")).code).toBe("bad-message");
      expect(game(await roomBooth(room.code)).round!.locked.host).toBe(false);
    },
  );

  it("boundary: 0 and 99 are fine", async () => {
    const { room } = await playing();
    toCounting(0);
    later(3000);
    lock(room.host, 0, 0, 2000);
    lock(room.guest, 0, 99, 2000);
    const b = await until(room.host, (x) => game(x).rounds.length === 1);
    expect(game(b).rounds[0]!.counts).toEqual({ host: 0, guest: 99 });
  });

  it("attack: not during the 3-2-1 or while the pile shows (only from 0.5 s before it's gone)", async () => {
    const { room } = await playing();
    lock(room.host, 0, 5, 0);
    expect((await room.host.next("error")).code).toBe("not-allowed");
    expect(game(await roomBooth(room.code)).round!.locked.host).toBe(false);
    // (Normal round 1: 3 s of 3-2-1 and 3 s of the pile: gone at 6 s. 5.499 s is too early; 5.5 s counts.)
    later(5499);
    lock(room.host, 0, 5, 0);
    expect((await room.host.next("error")).code).toBe("not-allowed");
    expect(game(await roomBooth(room.code)).round!.locked.host).toBe(false);
    later(1);
    lock(room.host, 0, 5, 0);
    await until(room.guest, (x) => game(x).round!.locked.host);
  });

  it("a flying pile is gone once it's across: Normal round 2 flies for 3.4 s", async () => {
    const { room } = await playing();
    await playRound(room, 0);
    await next(room, 0);
    // (#73: its 3-2-1 starts 0.72 s after Next.)
    later(720 + 3000 + 3400 - 501);
    lock(room.host, 1, 5, 0);
    await settle();
    expect(game(await roomBooth(room.code)).round!.locked.host).toBe(false);
    later(1);
    lock(room.host, 1, 5, 0);
    await until(room.guest, (x) => game(x).round!.locked.host);
  });

  it("attack: a lock-in for another round doesn't count", async () => {
    const { room } = await playing();
    toCounting(0);
    lock(room.host, 1, 5, 0);
    expect((await room.host.next("error")).code).toBe("not-allowed");
    expect(game(await roomBooth(room.code)).round!.locked.host).toBe(false);
  });

  it("attack: not on the settings screen, the reveal, or the photobooth's steps", async () => {
    const room = await inStacked();
    lock(room.host, 0, 5, 0);
    expect((await room.host.next("error")).code).toBe("not-allowed");
    expect(game(await roomBooth(room.code)).round).toBeNull();
    ready(room.host, "normal");
    ready(room.guest, "normal");
    await untilBoth(room, (b) => game(b).screen === "round");
    await playRound(room, 0);
    lock(room.host, 1, 5, 0);
    expect((await room.host.next("error")).code).toBe("not-allowed");
    lock(room.host, 0, 5, 0);
    expect((await room.host.next("error")).code).toBe("not-allowed");
    expect(game(await roomBooth(room.code)).rounds).toHaveLength(1);
    expect(game(await roomBooth(room.code)).round).toBeNull();
    const pb = await roomWithHost({ guest: true });
    lock(pb.host, 0, 5, 0);
    await settle();
    expect(((await roomBooth(pb.code)) as unknown as { stacked: unknown }).stacked).toBeNull();
  });

  describe("your time: measured in your browser, checked by the room", () => {
    it("your browser's time is kept when it's within what the room saw + 1 s", async () => {
      const { room } = await playing();
      toCounting(0);
      later(3000);
      // (The room saw 3 s: anything 0 to 4 s is believed.)
      lock(room.host, 0, 5, 2468);
      lock(room.guest, 0, 5, 4000);
      const b = await until(room.host, (x) => game(x).rounds.length === 1);
      expect(game(b).rounds[0]!.ms).toEqual({ host: 2468, guest: 4000 });
    });

    it("attack: more than the room saw + 1 s, or under 0: the room keeps its own", async () => {
      const { room } = await playing();
      toCounting(0);
      later(3000);
      lock(room.host, 0, 5, 4001);
      lock(room.guest, 0, 5, -1);
      const b = await until(room.host, (x) => game(x).rounds.length === 1);
      expect(game(b).rounds[0]!.ms).toEqual({ host: 3000, guest: 3000 });
    });

    it("attack: a claimed 0 ms long after the pile went is believed only to the room's bound (0 is within it)", async () => {
      // (A hacked page can claim a quicker time, never less than 0: the spec's accepted risk.)
      const { room } = await playing();
      toCounting(0);
      later(9000);
      lock(room.host, 0, 5, 0);
      const b = await until(room.host, (x) => game(x).round!.locked.host);
      expect(game(b).round!.ms.host).toBe(0);
    });
  });

  describe("after 60 s of counting, whatever you have is locked in for you, at 60 s", () => {
    it("your browser locks in what you have at 60 s itself: kept, marked as the 60 s's", async () => {
      const { room } = await playing();
      toCounting(0);
      later(60_000);
      lock(room.host, 0, 6, 60_000);
      lock(room.guest, 0, 7, 3000);
      const b = await until(room.host, (x) => game(x).rounds.length === 1);
      const r = game(b).rounds[0]!;
      expect(r.counts.host).toBe(6);
      expect(r.ms.host).toBe(60_000);
      expect(r.auto).toEqual({ host: true, guest: false });
    });

    it("boundary: a lock-in up to 1 s after the 60 s still counts (network delay), at 60 s", async () => {
      const { room } = await playing();
      toCounting(0);
      later(61_000);
      lock(room.host, 0, 6, 60_900);
      const b = await until(room.host, (x) => game(x).round!.locked.host);
      expect(game(b).round!.ms.host).toBe(60_000);
    });

    it("review: a lock-in pressed in the grace second isn't counted as the 60 s's, though its time is 60 s", async () => {
      const { room } = await playing();
      toCounting(0);
      later(60_500);
      // (A time out of bounds: the room's own, 60.5 s, kept as 60 s.)
      lock(room.host, 0, 6, 99_999);
      lock(room.guest, 0, 6, 60_000);
      const b = await until(room.host, (x) => game(x).rounds.length === 1);
      const r = game(b).rounds[0]!;
      expect(r.ms).toEqual({ host: 60_000, guest: 60_000 });
      expect(r.auto).toEqual({ host: false, guest: true });
    });

    it("review: your browser's own 60 s lock-in after your partner was away counts as the 60 s's, though the room keeps less", async () => {
      const { room } = await playing();
      toCounting(0);
      later(30_000);
      room.guest.ws.close(1001, "wifi");
      await room.host.next("peer-left");
      later(30_000);
      // (The browser's stopwatch ran on through the time away; the room saw 30 s.)
      lock(room.host, 0, 6, 60_000);
      const b = await until(room.host, (x) => game(x).round!.locked.host);
      expect(game(b).round!.ms.host).toBe(30_000);
      const back = await joined(room.code, room.guestPerson, {
        seatKey: room.guestKey,
        name: "Sam",
      });
      await back.next("welcome");
      lock(back, 0, 6, 1000);
      const done = await until(room.host, (x) => game(x).rounds.length === 1);
      expect(game(done).rounds[0]!.auto).toEqual({ host: true, guest: false });
    });

    it("your browser's time with a fraction of a ms (review): rounded, not refused", async () => {
      const { room } = await playing();
      toCounting(0);
      later(3000);
      lock(room.host, 0, 6, 2345.6);
      const b = await until(room.host, (x) => game(x).round!.locked.host);
      expect(game(b).round!.ms.host).toBe(2346);
    });

    it("boundary: one later than that doesn't", async () => {
      const { room } = await playing();
      toCounting(0);
      later(61_001);
      lock(room.host, 0, 6, 60_000);
      expect((await room.host.next("error")).code).toBe("not-allowed");
      expect(game(await roomBooth(room.code)).round?.locked.host ?? false).toBe(false);
    });

    it("the room sets its alarm for 1 s after the 60 s (3 s + 3 s + 60 s + 1 s)", async () => {
      const { room, started } = await playing();
      // (Past the joins' own 10 s hello deadlines, which come first.)
      later(10_000);
      await buildAll(room.code);
      expect(await alarmAt(room.code)).toBe(game(started.host).round!.startedAt + 67_000);
    });

    it("a browser that sent nothing by then (a stuck tab): locked in with 0 at 60 s, and scored", async () => {
      const { room } = await playing();
      const n = cubes(await pileNow(room));
      toCounting(0);
      later(4000);
      lock(room.host, 0, n, 4000);
      await until(room.guest, (b) => game(b).round!.locked.host);
      later(57_000);
      await runDurableObjectAlarm(roomStub(room.code));
      const b = await until(room.host, (x) => game(x).rounds.length === 1);
      const r = game(b).rounds[0]!;
      expect(r.counts.guest).toBe(0);
      expect(r.ms.guest).toBe(60_000);
      expect(r.auto).toEqual({ host: false, guest: true });
      expect(r.totals).toEqual({ host: 4000, guest: 60_000 + 5000 * n });
      expect(r.won).toBe("host");
    });

    it("not before then", async () => {
      const { room } = await playing();
      toCounting(0);
      later(60_999);
      await runDurableObjectAlarm(roomStub(room.code));
      await settle();
      expect(game(await roomBooth(room.code)).rounds).toEqual([]);
    });

    it("neither sent anything: both locked in with 0 at 60 s", async () => {
      const { room } = await playing();
      toCounting(0);
      later(61_000);
      await runDurableObjectAlarm(roomStub(room.code));
      const b = await until(room.host, (x) => game(x).rounds.length === 1);
      const r = game(b).rounds[0]!;
      expect(r.counts).toEqual({ host: 0, guest: 0 });
      expect(r.auto).toEqual({ host: true, guest: true });
      expect(r.won).toBe("both");
    });

    it("a silent partner at the 60 s: let go (the round waits for them), not a 0", async () => {
      const { room } = await playing();
      await goSilent(room.code, 1);
      toCounting(0);
      later(61_000);
      await runDurableObjectAlarm(roomStub(room.code));
      await settle();
      const g = game(await roomBooth(room.code));
      expect(g.rounds).toEqual([]);
      expect(g.round!.pausedAt).not.toBeNull();
      expect((await room.guest.waitForClose()).code).toBe(4016);
    });
  });

  it("attack: nothing a browser sends sets a total, the pile or who won", async () => {
    const { room } = await playing();
    const pile = await pileNow(room);
    const n = cubes(pile);
    toCounting(0);
    later(3000);
    room.host.send({
      type: "stacked-lock",
      round: 0,
      count: n + 3,
      ms: 1000,
      totals: { host: 0, guest: 99_999 },
      won: "host",
      pile: { heights: [[0]], at: [0, 0], balls: [] },
    } as never);
    lock(room.guest, 0, n, 2000);
    const b = await until(room.host, (x) => game(x).rounds.length === 1);
    const r = game(b).rounds[0]!;
    expect(r.pile).toEqual(pile);
    expect(r.totals).toEqual({ host: 1000 + 15_000, guest: 2000 });
    expect(r.won).toBe("guest");
  });
});

describe("#68 P6: scoring, by the room", () => {
  it("each round: your time + 5 s for every cube off; the lower total is the quicker", async () => {
    const { room } = await playing();
    const b = await playRound(room, 0, -2);
    const r = game(b.host).rounds[0]!;
    // (Host exact in 2 s; guest two short in 2.5 s: 2.5 + 5 × 2 = 12.5 s.)
    expect(r.totals).toEqual({ host: 2000, guest: 12_500 });
    expect(r.won).toBe("host");
  });

  it("a round tie, equal to one decimal: both glow", async () => {
    const { room } = await playing();
    const n = cubes(await pileNow(room));
    toCounting(0);
    later(3000);
    lock(room.host, 0, n, 2040);
    lock(room.guest, 0, n, 2000);
    const b = await until(room.host, (x) => game(x).rounds.length === 1);
    expect(game(b).rounds[0]!.won).toBe("both");
  });

  it("a game: 10 rounds, then who won (the end screen, nobody pressing Next)", async () => {
    const { room } = await playing("easy");
    for (let i = 0; i < 10; i++) {
      await playRound(room, i, 1, "easy");
      if (i < 9) await next(room, i);
    }
    const g = game(await roomBooth(room.code));
    expect(g.screen).toBe("end");
    expect(g.rounds).toHaveLength(10);
    expect(g.rounds.every((r) => r.won === "host")).toBe(true);
    // (Each round, host 2 s; guest 2.5 s + 5 s.)
    expect(g.rounds.reduce((t, r) => t + r.totals.guest, 0)).toBe(75_000);
  }, 30_000);

  it("a game with every round tied: both glow every round", async () => {
    const { room } = await playing("easy");
    for (let i = 0; i < 10; i++) {
      const n = cubes(await pileNow(room));
      toCounting(i, "easy");
      later(3000);
      lock(room.host, i, n, 2000);
      lock(room.guest, i, n, 2000);
      await untilBoth(room, (x) => game(x).rounds.length === i + 1);
      if (i < 9) await next(room, i);
    }
    const g = game(await roomBooth(room.code));
    expect(g.screen).toBe("end");
    expect(g.rounds.every((r) => r.won === "both")).toBe(true);
  }, 30_000);
});

describe("#68 P7: rounds and the end", () => {
  it("after a reveal, both press Next; the next round's 3-2-1 starts once you're both ready", async () => {
    const { room } = await playing();
    await playRound(room, 0);
    later(2000);
    nextRound(room.host, 0);
    await until(room.guest, (b) => b.ready.host);
    expect(game(await roomBooth(room.code)).screen).toBe("reveal");
    nextRound(room.guest, 0);
    const b = await untilBoth(room, (x) => game(x).screen === "round");
    // (#73, the owner: 0.72 s after the second Next, once the reveal has slid away.)
    expect(game(b.host).round!.startedAt).toBe(now + 720);
    expect(game(b.host).rounds).toHaveLength(1);
  });

  describe("#73 (the owner): after Ready and Next, the 3-2-1 starts once the screen before has slid away, so the 3 shows a whole second", () => {
    it("0.72 s after the second Next (the reveal slides out 0.32 s, the round slides in 0.42 s)", async () => {
      const { room } = await playing();
      await playRound(room, 0);
      later(2000);
      nextRound(room.host, 0);
      await until(room.guest, (b) => b.ready.host);
      later(1500);
      const pressed = now;
      nextRound(room.guest, 0);
      const b = await untilBoth(room, (x) => game(x).screen === "round");
      expect(game(b.host).round!.startedAt).toBe(pressed + 720);
      expect(game(b.guest).round!.startedAt).toBe(pressed + 720);
    });

    it("the first round: 0.5 s after both Ready (the settings slide away, the round slides in over 0.42 s)", async () => {
      const { started, pressed } = await playing();
      expect(game(started.host).round!.startedAt).toBe(pressed + 500);
      expect(game(started.guest).round!.startedAt).toBe(pressed + 500);
    });

    it("the pile, the 60 s and the alarm all count from the later start (0.72 s + 3 s + its pile + 60 s + 1 s)", async () => {
      const { room, started } = await playing();
      await playRound(room, 0);
      later(2000);
      const pressed = now;
      await next(room, 0);
      // (Past the joins' own 10 s hello deadlines, which come first.)
      later(10_000);
      await buildAll(room.code);
      // (#80: round 1's own alarm, for its 60 s, is still set: the room only moves its alarm earlier, and one that goes
      // off early just sets the next. Before, a building alarm the runtime ran by itself had set it again.)
      const first = game(started.host).round!.startedAt + 67_000;
      expect(await alarmAt(room.code)).toBe(first);
      later(first - now);
      await runDurableObjectAlarm(roomStub(room.code));
      expect(await alarmAt(room.code)).toBe(pressed + 720 + 3000 + SHOW_MS.normal[1]! + 61_000);
    });

    it("attack: a lock-in in the 0.72 s before the 3-2-1 doesn't count", async () => {
      const { room } = await playing();
      await playRound(room, 0);
      await next(room, 0);
      later(500);
      lock(room.host, 1, 5, 100);
      expect((await room.host.next("error")).code).toBe("not-allowed");
      expect(game(await roomBooth(room.code)).round!.locked.host).toBe(false);
    });
  });

  it("Not yet: taking Next back", async () => {
    const { room } = await playing();
    await playRound(room, 0);
    nextRound(room.host, 0);
    await until(room.guest, (b) => b.ready.host);
    nextRound(room.host, 0, false);
    await until(room.guest, (b) => !b.ready.host);
    nextRound(room.guest, 0);
    await until(room.host, (b) => b.ready.guest);
    expect(game(await roomBooth(room.code)).screen).toBe("reveal");
  });

  it("attack: a Next for an earlier round doesn't count", async () => {
    const { room } = await playing();
    await playRound(room, 0);
    await next(room, 0);
    await playRound(room, 1);
    nextRound(room.host, 0);
    await settle();
    expect((await roomBooth(room.code)).ready.host).toBe(false);
  });

  it("attack: no Next during a round", async () => {
    const { room } = await playing();
    nextRound(room.host, 0);
    await settle();
    expect((await roomBooth(room.code)).ready.host).toBe(false);
  });
});

describe("#68 P8: Lobby / Again", () => {
  async function ended() {
    const { room } = await playing("hard");
    for (let i = 0; i < 10; i++) {
      await playRound(room, i, 1, "hard");
      if (i < 9) await next(room, i);
    }
    return room;
  }

  it("Again: the settings screen, with the last level picked for both", async () => {
    const room = await ended();
    for (const who of [room.host, room.guest])
      who.send({ type: "set-ready", ready: true, layout: "4-cut", again: true });
    const b = await untilBoth(room, (x) => game(x).screen === "settings");
    expect(b.host.step).toBe("stacked");
    expect(game(b.host).picks).toEqual({ host: { level: "hard" }, guest: { level: "hard" } });
    expect(game(b.host).rounds).toEqual([]);
  }, 30_000);

  it("Lobby: back to the lobby, on Stacked", async () => {
    const room = await ended();
    for (const who of [room.host, room.guest])
      who.send({ type: "set-ready", ready: true, layout: "4-cut", lobby: true });
    const b = await untilBoth(room, (x) => x.step === "lobby");
    expect(b.host.picks).toEqual({ host: "stacked", guest: "stacked" });
    expect((b.host as unknown as { stacked: unknown }).stacked).toBeNull();
  }, 30_000);

  it("choosing differently: neither, and you're told to pick the same one", async () => {
    const room = await ended();
    room.host.send({ type: "set-ready", ready: true, layout: "4-cut", again: true });
    await until(room.guest, (b) => b.ready.host && b.choice === "again");
    room.guest.send({ type: "set-ready", ready: true, layout: "4-cut", lobby: true });
    const b = await until(room.host, (x) => x.clash);
    expect(b.ready).toEqual({ host: false, guest: false });
    expect(b.step).toBe("stacked");
  }, 30_000);

  it("attack: Again or Lobby mid-game does nothing", async () => {
    const { room } = await playing();
    for (const who of [room.host, room.guest])
      who.send({ type: "set-ready", ready: true, layout: "4-cut", lobby: true });
    await settle();
    expect((await roomBooth(room.code)).step).toBe("stacked");
    expect(game(await roomBooth(room.code)).screen).toBe("round");
  });

  it("on who won, alone after a dropout, Lobby goes on its own at 30 s", async () => {
    const room = await ended();
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    room.host.send({ type: "set-ready", ready: true, layout: "4-cut", lobby: true });
    await settle();
    later(30_000);
    await runDurableObjectAlarm(roomStub(room.code));
    expect((await until(room.host, (b) => b.step === "lobby")).step).toBe("lobby");
  }, 30_000);
});

describe("#68 P9: your partner leaves, or you reload", () => {
  it("the game waits: nothing counts while they're away, the 60 s too", async () => {
    const { room } = await playing();
    toCounting(0);
    later(5000);
    const awayAt = now;
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    const paused = await until(room.host, (b) => game(b).round!.pausedAt !== null);
    expect(game(paused).round!.pausedAt).toBe(awayAt);
    later(120_000);
    await runDurableObjectAlarm(roomStub(room.code));
    await settle();
    expect(game(await roomBooth(room.code)).rounds).toEqual([]);
  });

  it("coming back: the same step, the clock carries on where it stood", async () => {
    const { room, started } = await playing();
    const startedAt = game(started.host).round!.startedAt;
    toCounting(0);
    later(5000);
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    later(20_000);
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    const welcome = await back.next("welcome");
    const g = await until(room.host, (b) => game(b).round!.pausedAt === null);
    expect(game(g).round!.startedAt).toBe(startedAt + 20_000);
    expect(welcome.booth.step).toBe("stacked");
    expect(game(welcome.booth).screen).toBe("round");
  });

  it("the 60 s wait too: after coming back, 55 s more counting before it locks you in", async () => {
    const { room } = await playing();
    toCounting(0);
    later(5000);
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    later(20_000);
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    await back.next("welcome");
    const resumed = await until(room.host, (b) => game(b).round!.pausedAt === null);
    // (Review: an alarm is set for no later than the moved-on 60 s: the join's own 10 s hello deadline may come first.)
    const alarm = await alarmAt(room.code);
    expect(alarm).not.toBeNull();
    expect(alarm!).toBeLessThanOrEqual(game(resumed).round!.startedAt + 67_000);
    later(55_999);
    await runDurableObjectAlarm(roomStub(room.code));
    await settle();
    expect(game(await roomBooth(room.code)).rounds).toEqual([]);
    later(1);
    await runDurableObjectAlarm(roomStub(room.code));
    const b = await until(room.host, (x) => game(x).rounds.length === 1);
    expect(game(b).rounds[0]!.ms).toEqual({ host: 60_000, guest: 60_000 });
  });

  it("a count you'd locked in stays locked (and you see it again after a reload)", async () => {
    const { room } = await playing();
    toCounting(0);
    later(3000);
    lock(room.guest, 0, 33, 2500);
    await until(room.host, (b) => game(b).round!.locked.guest);
    room.guest.ws.close(1001, "reload");
    await room.host.next("peer-left");
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    const welcome = await back.next("welcome");
    expect(game(welcome.booth).round!.locked.guest).toBe(true);
    expect(game(welcome.booth).round!.counts.guest).toBe(33);
    expect(game(welcome.booth).round!.ms.guest).toBe(2500);
  });

  it("while they're away you can still lock in (and they still can't see it)", async () => {
    const { room } = await playing();
    toCounting(0);
    later(3000);
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    lock(room.host, 0, 44, 2000);
    await until(room.host, (b) => game(b).round!.locked.host);
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    const welcome = await back.next("welcome");
    expect(game(welcome.booth).round!.locked.host).toBe(true);
    expect(game(welcome.booth).round!.counts.host).toBeNull();
  });

  it("the rounds so far are kept", async () => {
    const { room } = await playing();
    await playRound(room, 0);
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    const welcome = await back.next("welcome");
    expect(game(welcome.booth).rounds.map((r) => r.won)).toEqual(["host"]);
    expect(game(welcome.booth).screen).toBe("reveal");
  });

  it("leaving during the 3-2-1: it stands still there, no lock-in while away, and carries on after", async () => {
    const { room, started } = await playing();
    const startedAt = game(started.host).round!.startedAt;
    later(2000);
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    const paused = await until(room.host, (b) => game(b).round!.pausedAt !== null);
    expect(game(paused).round!.pausedAt).toBe(startedAt + 2000);
    // Long after the pile would have gone: still the 3-2-1 for the room, so no lock-in.
    later(30_000);
    lock(room.host, 0, 5, 0);
    await settle();
    expect(game(await roomBooth(room.code)).round!.locked.host).toBe(false);
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    await back.next("welcome");
    const g = await until(room.host, (b) => game(b).round!.pausedAt === null);
    expect(game(g).round!.startedAt).toBe(startedAt + 30_000);
    // 1 s of 3-2-1 and 3 s of pile still to come: not yet at 3.4 s, yes at 3.5 s (0.5 s early).
    later(3499);
    lock(room.host, 0, 5, 0);
    await settle();
    expect(game(await roomBooth(room.code)).round!.locked.host).toBe(false);
    later(1);
    lock(room.host, 0, 5, 0);
    await until(room.host, (b) => game(b).round!.locked.host);
  });

  it("leaving while the pile shows: its time stands still too", async () => {
    const { room, started } = await playing();
    const startedAt = game(started.host).round!.startedAt;
    later(4000);
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    const paused = await until(room.host, (b) => game(b).round!.pausedAt !== null);
    expect(game(paused).round!.pausedAt).toBe(startedAt + 4000);
    later(10_000);
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    await back.next("welcome");
    const g = await until(room.host, (b) => game(b).round!.pausedAt === null);
    expect(game(g).round!.startedAt).toBe(startedAt + 10_000);
  });

  it("a lock-in while away is timed by the room only up to when they left", async () => {
    const { room } = await playing();
    toCounting(0);
    later(3000);
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    later(20_000);
    // (The browser's own stopwatch ran on through the 20 s away: more than the room saw + 1 s, so the room's 3 s.)
    lock(room.host, 0, 5, 23_000);
    const b = await until(room.host, (x) => game(x).round!.locked.host);
    expect(game(b).round!.ms.host).toBe(3000);
  });
});

describe("#68: cost (the 5 questions)", () => {
  it("a whole game, with the longest names, fits Cloudflare's check on each connection's record", async () => {
    const { room } = await playing("hard");
    const long = "😀".repeat(24);
    await runInDurableObject(roomStub(room.code), async (_i, state) => {
      const ws = state.getWebSockets().find((w) => w.readyState === WebSocket.OPEN)!;
      const a = ws.deserializeAttachment() as { booth: Booth } & Record<string, unknown>;
      const big = 9_999_999_999_999;
      const pile = {
        heights: Array(5).fill([4, 4, 4, 4, 4]),
        at: [0, 0],
        balls: [
          { x: 4, y: 4, z: 4 },
          { x: 3, y: 4, z: 4 },
        ],
      };
      const worst = {
        ...a,
        name: long,
        // (#74: the building's record rides along, at its largest.)
        stackedMaker: worstMaker(),
        booth: {
          ...a.booth,
          names: { host: long, guest: long },
          stacked: {
            ...game(a.booth),
            screen: "round",
            round: {
              startedAt: big,
              pausedAt: big,
              from: "live",
              pile,
              locked: { host: true, guest: true },
              counts: { host: 99, guest: 99 },
              ms: { host: 60_000, guest: 60_000 },
            },
            rounds: Array(9).fill({
              from: "live",
              pile,
              count: 100,
              counts: { host: 99, guest: 99 },
              ms: { host: 60_000, guest: 60_000 },
              auto: { host: true, guest: true },
              totals: { host: 9_999_999, guest: 9_999_999 },
              won: "both",
            }),
          },
        },
      };
      expect(new TextEncoder().encode(JSON.stringify(worst)).byteLength).toBeLessThan(8000);
      expect(() => ws.serializeAttachment(worst)).not.toThrow();
      ws.serializeAttachment(a);
    });
  });

  it("a round costs at most 2 storage writes (its alarm) and no saves", async () => {
    const { room } = await playing();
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
    await playRound(room, 0);
    await next(room, 0);
    expect(writes.filter((w) => w !== "setAlarm")).toEqual([]);
    expect(writes.length).toBeLessThanOrEqual(2);
  });
});

describe("#84 P2: a level changed inside the room's 250 ms", () => {
  it("is refused out loud, about the settings (so the website sends the latest again)", async () => {
    const room = await inStacked();
    setLevel(room.host, "easy");
    setLevel(room.host, "hard");
    expect(await room.host.next("error")).toMatchObject({
      code: "rate-limited",
      about: "settings",
    });
  });
});
