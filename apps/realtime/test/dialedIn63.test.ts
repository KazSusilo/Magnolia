import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joined, mockTurnstile, roomWithHost, type PairRoom } from "./helpers";

/**
 * #63 Dialed In, the room as the referee (tests written from docs/specs/63-dialed-in.md before the code). The clock
 * is faked. The game is live (#66), so the tests use the room's real list (they pretended it was available until then). The numbers
 * are the spec's: 3 s of 3-2-1; hear 1/3/5 s; answer 10/20/30 s or no limit; first to 3 or 5 (at most 5 or 9
 * rounds); 150-1,200 Hz; notes 166-1,081 Hz (whole Hz); 100 only exactly on the note; 1 s of grace; 0.5 s early.
 */
let now = 0;
beforeEach(() => {
  mockTurnstile(true);
  now = Date.now();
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
type Settings = { hear: 1 | 3 | 5; answer: 10 | 20 | 30 | null; firstTo: 3 | 5 };
// (The game's own part of the booth: read loosely, so these tests don't lean on the code's types.)
type Game = {
  picks: { host: Settings; guest: Settings };
  settings: Settings;
  screen: "settings" | "round" | "reveal" | "end";
  round: {
    startedAt: number;
    pausedAt: number | null;
    target: number;
    locked: { host: boolean; guest: boolean };
    guesses: { host: number | null; guest: number | null };
  } | null;
  rounds: Array<{
    target: number;
    guesses: { host: number | null; guest: number | null };
    scores: { host: number; guest: number };
    point: "host" | "guest" | "both" | "none";
  }>;
};
const game = (b: Booth) => (b as unknown as { dialedIn: Game | null }).dialedIn!;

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

const DEFAULTS: Settings = { hear: 3, answer: 20, firstTo: 3 };
const NO_LIMIT: Settings = { hear: 3, answer: null, firstTo: 3 };
const setSettings = (who: Socket, s: Settings) => who.send({ type: "set-dialed-settings", ...s });
const ready = (who: Socket, s: Settings, on = true) =>
  who.send({ type: "set-ready", ready: on, layout: "4-cut", dialedIn: s });
const nextRound = (who: Socket, round: number, on = true) =>
  who.send({ type: "set-ready", ready: on, layout: "4-cut", round });
const lock = (who: Socket, round: number, guess: number | null) =>
  who.send({ type: "dialed-lock", round, guess });
const up = (hz: number, cents: number) => hz * Math.pow(2, cents / 1200);
/** Clamped onto the dial (150-1,200 Hz), as a browser's guess always is. */
const onDial = (hz: number) => Math.min(1200, Math.max(150, hz));
const far = (t: number) => onDial(up(t, 700));

/** A pair in the lobby who both pick Dialed In and press Ready: on its settings screen. */
async function inDialedIn(): Promise<PairRoom> {
  const room = await roomWithHost({ guest: true, lobby: true });
  for (const who of [room.host, room.guest])
    who.send({ type: "set-activity", activity: "dialed-in" });
  await untilBoth(
    room,
    (b) => b.picks.host === ("dialed-in" as never) && b.picks.guest === ("dialed-in" as never),
  );
  for (const who of [room.host, room.guest])
    who.send({ type: "set-ready", ready: true, layout: "4-cut", activity: "dialed-in" });
  await untilBoth(room, (b) => b.step === ("dialed-in" as never));
  return room;
}

/** …then both Ready on `s`: the first round has started (its 3-2-1). */
async function playing(s: Settings = DEFAULTS) {
  const room = await inDialedIn();
  if (JSON.stringify(s) !== JSON.stringify(DEFAULTS)) {
    setSettings(room.host, s);
    setSettings(room.guest, s);
    await untilBoth(
      room,
      (b) =>
        JSON.stringify(game(b).picks.host) === JSON.stringify(s) &&
        JSON.stringify(game(b).picks.guest) === JSON.stringify(s),
    );
  }
  ready(room.host, s);
  ready(room.guest, s);
  const started = await untilBoth(room, (b) => game(b).screen === "round");
  return { room, started };
}

/** Moves past the 3-2-1 and the note (3 s + `hear`) to the matching. */
const toMatching = (s: Settings = DEFAULTS) => later(3000 + s.hear * 1000);

/** Plays a round to its reveal: both lock in (host exactly on the note, guest `guestGuess`). */
async function playRound(
  room: PairRoom,
  index: number,
  guestGuess: (t: number) => number | null = far,
  s: Settings = DEFAULTS,
) {
  const target = game(await roomBooth(room.code)).round!.target;
  toMatching(s);
  lock(room.host, index, target);
  lock(room.guest, index, guestGuess(target));
  return untilBoth(room, (x) => game(x).rounds.length === index + 1);
}
async function next(room: PairRoom, index: number) {
  nextRound(room.host, index);
  nextRound(room.guest, index);
  await untilBoth(room, (b) => game(b).screen === "round" && game(b).rounds.length === index + 1);
}

describe("#63: off until it was finished (live since #66)", () => {
  it("live (#66 P19; was Coming soon until part 3): the lobby can pick Dialed In without the switch", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send({ type: "set-activity", activity: "dialed-in" });
    await until(room.host, (b) => b.picks.host === "dialed-in");
  });

  it("the lobby starts it, on its settings screen (pretended until it went live, #66)", async () => {
    const room = await inDialedIn();
    const b = await roomBooth(room.code);
    expect(b.step).toBe("dialed-in");
    expect(game(b).screen).toBe("settings");
  });

  it("no Dialed In state outside it (the lobby and the other games stay as small as before)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    expect(((await roomBooth(room.code)) as unknown as { dialedIn: unknown }).dialedIn).toBeNull();
  });
});

describe("#63 P19: Random can land on it (the owner, learning from Suit Yourself)", () => {
  /** The room's next random number is `u` (in [0, 1)). */
  const rigRandom = (u: number) =>
    vi
      .spyOn(crypto, "getRandomValues")
      .mockImplementation(((a: Uint32Array) => a.fill(Math.floor(u * 2 ** 32))) as never);

  it.each([
    // (From the Photobooth, Random chooses among the other five, in the lobby's order: #73 added Stacked, #83 Doodle.)
    ["photobooth", 0.1, "colour-match"],
    ["photobooth", 0.3, "suit-yourself"],
    ["photobooth", 0.5, "dialed-in"],
    // (From Colour Match, the first of the others is the Photobooth.)
    ["colour-match", 0.1, "photobooth"],
  ])("from %s, a roll of %s lands on %s (#66: live, no switch needed)", async (from, u, to) => {
    const room = await roomWithHost({ guest: true, lobby: true });
    if (from !== "photobooth") {
      room.host.send({ type: "set-activity", activity: from });
      await until(room.host, (b) => b.picks.host === from);
    }
    rigRandom(u);
    room.host.send({ type: "roll" });
    const b = await until(room.host, (x) => x.roll !== null);
    expect(b.roll!.activity).toBe(to);
    expect(b.picks).toEqual({ host: to, guest: to });
  });

  it("and only live games: never on Word Chain (Coming soon), even on the highest roll (changed by #83: Doodle is live)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    rigRandom(0.999);
    room.host.send({ type: "roll" });
    const b = await until(room.host, (x) => x.roll !== null);
    // (#73: the last live one was Stacked; #83: it's Doodle now.)
    expect(b.roll!.activity).toBe("draw");
  });
});

describe("#63 P1: the settings, agreed together", () => {
  it("starts on the settings screen with the defaults picked for both (3 s, 20 s, first to 3)", async () => {
    const room = await inDialedIn();
    const g = game(await roomBooth(room.code));
    expect(g.picks).toEqual({ host: DEFAULTS, guest: DEFAULTS });
    expect(g.rounds).toEqual([]);
    expect(g.round).toBeNull();
  });

  it("each person's pick is their own, and both see it", async () => {
    const room = await inDialedIn();
    setSettings(room.guest, { hear: 5, answer: null, firstTo: 5 });
    const b = await until(room.host, (x) => game(x).picks.guest.hear === 5);
    expect(game(b).picks.guest).toEqual({ hear: 5, answer: null, firstTo: 5 });
    expect(game(b).picks.host).toEqual(DEFAULTS);
  });

  it("Ready can't count while you differ", async () => {
    const room = await inDialedIn();
    setSettings(room.guest, { hear: 1, answer: 20, firstTo: 3 });
    await until(room.host, (x) => game(x).picks.guest.hear === 1);
    ready(room.host, DEFAULTS);
    ready(room.guest, { hear: 1, answer: 20, firstTo: 3 });
    await settle();
    const b = await roomBooth(room.code);
    expect(b.ready).toEqual({ host: false, guest: false });
    expect(game(b).screen).toBe("settings");
  });

  it("once you agree, both Ready starts the first round on those settings", async () => {
    const s: Settings = { hear: 5, answer: 30, firstTo: 5 };
    const { started } = await playing(s);
    expect(game(started.host).settings).toEqual(s);
    expect(game(started.host).round!.startedAt).toBe(now);
  });

  it("one Ready alone doesn't start it", async () => {
    const room = await inDialedIn();
    ready(room.host, DEFAULTS);
    await until(room.guest, (b) => b.ready.host);
    expect(game(await roomBooth(room.code)).screen).toBe("settings");
  });

  it("changing any setting takes back both Readys", async () => {
    const room = await inDialedIn();
    ready(room.host, DEFAULTS);
    await until(room.guest, (b) => b.ready.host);
    later(1000);
    setSettings(room.guest, { hear: 3, answer: 10, firstTo: 3 });
    const b = await until(room.host, (x) => game(x).picks.guest.answer === 10);
    expect(b.ready).toEqual({ host: false, guest: false });
  });

  it("attack: a Ready for settings you no longer have doesn't count", async () => {
    const room = await inDialedIn();
    ready(room.host, { hear: 5, answer: 20, firstTo: 3 });
    await settle();
    expect((await roomBooth(room.code)).ready.host).toBe(false);
  });

  it("attack: a Ready without the settings doesn't count", async () => {
    const room = await inDialedIn();
    room.host.send({ type: "set-ready", ready: true, layout: "4-cut" });
    await settle();
    expect((await roomBooth(room.code)).ready.host).toBe(false);
  });

  it.each([
    { hear: 2, answer: 20, firstTo: 3 },
    { hear: 3, answer: 15, firstTo: 3 },
    { hear: 3, answer: 20, firstTo: 4 },
    { hear: 3, answer: 20, firstTo: 7 },
  ])("attack: other values are refused: %j", async (bad) => {
    const room = await inDialedIn();
    room.host.send({ type: "set-dialed-settings", ...bad });
    await settle();
    expect(game(await roomBooth(room.code)).picks.host).toEqual(DEFAULTS);
  });

  it("attack: settings can't change during the match", async () => {
    const { room } = await playing();
    later(1000);
    setSettings(room.host, { hear: 1, answer: 10, firstTo: 5 });
    await settle();
    expect(game(await roomBooth(room.code)).picks.host).toEqual(DEFAULTS);
  });

  it("attack: not on the photobooth's steps", async () => {
    const pb = await roomWithHost({ guest: true });
    setSettings(pb.host, { hear: 1, answer: 10, firstTo: 5 });
    await settle();
    expect(((await roomBooth(pb.code)) as unknown as { dialedIn: unknown }).dialedIn).toBeNull();
  });

  it("attack (review): Dialed In's messages leave a Colour Match room as it was", async () => {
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
    const before = await roomBooth(room.code);
    const cm = { see: 5, answer: null, bestOf: 5 };
    for (const who of [room.host, room.guest]) {
      setSettings(who, { hear: 1, answer: 10, firstTo: 5 });
      // (A Ready carrying both kinds of settings, and one for a round only Dialed In has.)
      who.send({
        type: "set-ready",
        ready: true,
        layout: "4-cut",
        colourMatch: cm,
        dialedIn: DEFAULTS,
      });
      who.send({ type: "set-ready", ready: true, layout: "4-cut", round: 8 });
      lock(who, 0, 440);
    }
    await settle();
    const after = await roomBooth(room.code);
    expect(after.ready).toEqual({ host: false, guest: false });
    expect((after as unknown as { colourMatch: unknown }).colourMatch).toEqual(
      (before as unknown as { colourMatch: unknown }).colourMatch,
    );
    expect((after as unknown as { dialedIn: unknown }).dialedIn).toBeNull();
  });

  it("attack: a Colour Match Ready doesn't start Dialed In", async () => {
    const room = await inDialedIn();
    for (const who of [room.host, room.guest])
      who.send({
        type: "set-ready",
        ready: true,
        layout: "4-cut",
        colourMatch: { see: 5, answer: null, bestOf: 5 },
      });
    await settle();
    expect(game(await roomBooth(room.code)).screen).toBe("settings");
  });

  it("many at once: both Ready at the same instant start it once", async () => {
    const room = await inDialedIn();
    ready(room.host, DEFAULTS);
    ready(room.guest, DEFAULTS);
    await untilBoth(room, (b) => game(b).screen === "round");
    await settle();
    const g = game(await roomBooth(room.code));
    expect(g.rounds).toEqual([]);
    expect(g.round!.startedAt).toBe(now);
  });

  it("needs both of you here: a partner who pressed Ready and went silent doesn't count", async () => {
    const room = await inDialedIn();
    ready(room.guest, DEFAULTS);
    await until(room.host, (b) => b.ready.guest);
    await runInDurableObject(roomStub(room.code), async (_i, state) => {
      for (const ws of state.getWebSockets()) {
        const a = ws.deserializeAttachment() as {
          seat?: number;
          lastSeenAt?: number;
          connectedAt: number;
        };
        if (a.seat !== 0) ws.serializeAttachment({ ...a, lastSeenAt: 0, connectedAt: 0 });
      }
    });
    ready(room.host, DEFAULTS);
    await until(room.guest, (b) => b.ready.host);
    expect(game(await roomBooth(room.code)).screen).toBe("settings");
  });
});

describe("#63 P2: the note", () => {
  it("the room picks it, the same for both, between 166 and 1,082 Hz", async () => {
    const { started } = await playing();
    const t = game(started.host).round!.target;
    expect(t).toBe(game(started.guest).round!.target);
    expect(t).toBeGreaterThanOrEqual(166);
    expect(t).toBeLessThanOrEqual(1082);
  });

  it("from the room's random number: the lowest and highest it can be", async () => {
    vi.spyOn(crypto, "getRandomValues").mockImplementation(((a: Uint32Array) =>
      a.fill(0)) as never);
    const low = await playing();
    expect(game(low.started.host).round!.target).toBeCloseTo(166.4, 0);
  });

  it("reaches the browsers only when the round starts (not on the settings screen)", async () => {
    const room = await inDialedIn();
    const b = await roomBooth(room.code);
    expect(JSON.stringify(game(b))).not.toMatch(/target/);
    expect(game(b).round).toBeNull();
  });

  it("is a new one each round (random)", async () => {
    const { room, started } = await playing({ hear: 1, answer: null, firstTo: 5 });
    const seen = new Set([game(started.host).round!.target]);
    for (let i = 0; i < 4; i++) {
      await playRound(room, i, far, { hear: 1, answer: null, firstTo: 5 });
      const r = await roomBooth(room.code);
      if (game(r).screen !== "reveal") break;
      await next(room, i);
      seen.add(game(await roomBooth(room.code)).round!.target);
    }
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe("#63 P3: matching it", () => {
  it("your partner sees that you locked in, never your guess, until you've both locked in", async () => {
    const { room } = await playing();
    toMatching();
    // (A guess that's nowhere in the room's booth yet, not the note either: checked exactly, below.)
    const guess = unused(await roomBooth(room.code), 500);
    lock(room.host, 0, guess);
    const b = await until(room.guest, (x) => game(x).round!.locked.host);
    expect(game(b).round!.guesses.host).toBeNull();
    expect(numbersIn(b).filter(([, n]) => n === guess)).toEqual([]);
    // …but you see your own.
    expect(
      game(await until(room.host, (x) => game(x).round!.locked.host)).round!.guesses.host,
    ).toBe(guess);
  });

  it("both in: both guesses and both scores reach both", async () => {
    const { room } = await playing();
    const b = await playRound(room, 0, () => 300);
    for (const x of [b.host, b.guest]) {
      const r = game(x).rounds[0]!;
      expect(r.guesses.guest).toBe(300);
      expect(r.scores.host).toBe(100);
      expect(game(x).screen).toBe("reveal");
    }
  });

  it("attack: a second lock-in is refused (your guess can't change)", async () => {
    const { room } = await playing();
    toMatching();
    lock(room.host, 0, 400);
    await until(room.guest, (x) => game(x).round!.locked.host);
    lock(room.host, 0, 900);
    await settle();
    expect(game(await roomBooth(room.code)).round!.guesses.host).toBe(400);
  });

  it("attack: not during the 3-2-1 or while the note plays (only from 0.5 s before it ends)", async () => {
    const { room } = await playing();
    lock(room.host, 0, 400);
    await settle();
    expect(game(await roomBooth(room.code)).round!.locked.host).toBe(false);
    // (3 s of 3-2-1 and 3 s of the note: 6 s. 5.4 s is too early; 5.5 s counts.)
    later(5400);
    lock(room.host, 0, 400);
    await settle();
    expect(game(await roomBooth(room.code)).round!.locked.host).toBe(false);
    later(100);
    lock(room.host, 0, 400);
    await until(room.guest, (x) => game(x).round!.locked.host);
  });

  it("attack: a lock-in for another round doesn't count", async () => {
    const { room } = await playing();
    toMatching();
    lock(room.host, 1, 400);
    await settle();
    expect(game(await roomBooth(room.code)).round!.locked.host).toBe(false);
  });

  it.each([149, 1201, -1, 0])("attack: a guess of %s Hz (off the dial) is refused", async (hz) => {
    const { room } = await playing();
    toMatching();
    lock(room.host, 0, hz);
    await settle();
    expect(game(await roomBooth(room.code)).round!.locked.host).toBe(false);
  });

  it("boundary: the dial's ends, 150 and 1,200 Hz, are fine", async () => {
    const { room } = await playing();
    toMatching();
    lock(room.host, 0, 150);
    lock(room.guest, 0, 1200);
    const b = await until(room.host, (x) => game(x).rounds.length === 1);
    expect(game(b).rounds[0]!.guesses).toEqual({ host: 150, guest: 1200 });
  });

  it("attack: not on the settings screen, the reveal, or the photobooth's steps", async () => {
    const room = await inDialedIn();
    lock(room.host, 0, 400);
    await settle();
    expect(game(await roomBooth(room.code)).round).toBeNull();
    const pb = await roomWithHost({ guest: true });
    lock(pb.host, 0, 400);
    await settle();
    expect(((await roomBooth(pb.code)) as unknown as { dialedIn: unknown }).dialedIn).toBeNull();
  });

  it("a refused lock-in is said out loud", async () => {
    const { room } = await playing();
    lock(room.host, 0, 400);
    expect((await room.host.next("error")).code).toBe("not-allowed");
  });

  it("no answer (null): 0, and the other gets the point (if they scored)", async () => {
    const { room } = await playing();
    const b = await playRound(room, 0, () => null);
    const r = game(b.host).rounds[0]!;
    expect(r.guesses.guest).toBeNull();
    expect(r.scores.guest).toBe(0);
    expect(r.point).toBe("host");
  });

  describe("with a time limit (10 s, hearing it for 1 s)", () => {
    const s: Settings = { hear: 1, answer: 10, firstTo: 3 };

    it("boundary: a lock-in up to 1 s after time's up still counts (network delay)", async () => {
      const { room } = await playing(s);
      later(3000 + 1000 + 10_000 + 1000);
      lock(room.host, 0, 400);
      await until(room.guest, (b) => game(b).round!.locked.host);
    });

    it("boundary: one later than that doesn't", async () => {
      const { room } = await playing(s);
      later(3000 + 1000 + 10_000 + 1001);
      lock(room.host, 0, 400);
      await settle();
      expect(game(await roomBooth(room.code)).round?.guesses.host ?? null).toBeNull();
    });

    it("the room sets its alarm for 1 s after time's up (3 s + 1 s + 10 s + 1 s)", async () => {
      const { room, started } = await playing(s);
      // (Past the joins' own 10 s hello deadlines, which come first.)
      later(10_000);
      await runDurableObjectAlarm(roomStub(room.code));
      expect(await alarmAt(room.code)).toBe(game(started.host).round!.startedAt + 15_000);
    });

    it("a browser that sent nothing by then (a stuck tab) gets no answer: 0, and the point goes to the other", async () => {
      const { room } = await playing(s);
      const target = game(await roomBooth(room.code)).round!.target;
      later(3000 + 1000 + 5000);
      lock(room.host, 0, target);
      await until(room.guest, (b) => game(b).round!.locked.host);
      later(5000 + 1000);
      await runDurableObjectAlarm(roomStub(room.code));
      const b = await until(room.host, (x) => game(x).rounds.length === 1);
      const r = game(b).rounds[0]!;
      expect(r.guesses.guest).toBeNull();
      expect(r.scores).toEqual({ host: 100, guest: 0 });
      expect(r.point).toBe("host");
    });

    it("not before then", async () => {
      const { room } = await playing(s);
      later(3000 + 1000 + 10_000 + 999);
      await runDurableObjectAlarm(roomStub(room.code));
      await settle();
      expect(game(await roomBooth(room.code)).rounds).toEqual([]);
    });

    it("neither sent anything: no answer for both, nobody gets the point", async () => {
      const { room } = await playing(s);
      later(15_000);
      await runDurableObjectAlarm(roomStub(room.code));
      const b = await until(room.host, (x) => game(x).rounds.length === 1);
      expect(game(b).rounds[0]!.scores).toEqual({ host: 0, guest: 0 });
      expect(game(b).rounds[0]!.point).toBe("none");
    });
  });

  it("no limit: no alarm for the round, and it waits for both however long", async () => {
    const { room } = await playing(NO_LIMIT);
    later(10_000);
    await runDurableObjectAlarm(roomStub(room.code));
    const at = await alarmAt(room.code);
    expect(at === null || at > now + 60 * 60 * 1000).toBe(true);
    later(10 * 60 * 1000);
    await runDurableObjectAlarm(roomStub(room.code));
    expect(game(await roomBooth(room.code)).rounds).toEqual([]);
  });
});

describe("#63 P4, P5: scoring and the point, by the room", () => {
  it("on the note scores 100; a semitone off: 100 × 0.5^(cents ÷ 300) on the whole Hz kept (#65)", async () => {
    const { room } = await playing(NO_LIMIT);
    const b = await playRound(room, 0, (t) => up(t, 100), NO_LIMIT);
    const r = game(b.host).rounds[0]!;
    const kept = r.guesses.guest!;
    expect(Number.isInteger(kept)).toBe(true);
    const cents = Math.abs(1200 * Math.log2(kept / r.target));
    expect(r.scores).toEqual({
      host: 100,
      guest: Math.round(1000 * Math.pow(0.5, cents / 300)) / 10,
    });
    // About a semitone off (79.4 exactly; a whole Hz either way moves it a little).
    expect(r.scores.guest).toBeGreaterThan(76);
    expect(r.scores.guest).toBeLessThan(83);
    expect(r.point).toBe("host");
  });

  it("equal scores: fewer whole Hz off gets the point (the owner, round 14; #65 whole Hz)", async () => {
    const { room } = await playing(NO_LIMIT);
    const t = game(await roomBooth(room.code)).round!.target;
    toMatching(NO_LIMIT);
    lock(room.host, 0, t + 1);
    lock(room.guest, 0, t);
    const b = await until(room.host, (x) => game(x).rounds.length === 1);
    expect(game(b).rounds[0]!.scores.guest).toBe(100);
    expect(game(b).rounds[0]!.point).toBe("guest");
  });

  it("#65, the owner's 243 and 243: what each browser sends past the whole Hz doesn't count", async () => {
    const { room } = await playing(NO_LIMIT);
    const t = game(await roomBooth(room.code)).round!.target;
    toMatching(NO_LIMIT);
    lock(room.host, 0, t + 20.4);
    lock(room.guest, 0, t + 19.6);
    const b = await until(room.host, (x) => game(x).rounds.length === 1);
    const r = game(b).rounds[0]!;
    expect(r.guesses).toEqual({ host: t + 20, guest: t + 20 });
    expect(r.scores.host).toBe(r.scores.guest);
    expect(r.point).toBe("both");
  });

  it("exactly as close: a point each", async () => {
    const { room } = await playing(NO_LIMIT);
    const t = game(await roomBooth(room.code)).round!.target;
    toMatching(NO_LIMIT);
    lock(room.host, 0, t);
    lock(room.guest, 0, t);
    const b = await until(room.host, (x) => game(x).rounds.length === 1);
    expect(game(b).rounds[0]!.point).toBe("both");
  });

  it("two bad misses still score, and the nearer one gets the point (#65: no cliff at 0)", async () => {
    const { room } = await playing(NO_LIMIT);
    const t = game(await roomBooth(room.code)).round!.target;
    toMatching(NO_LIMIT);
    // (The dial's far end from the note, and 7 semitones off.)
    lock(room.host, 0, t < 400 ? 1200 : 150);
    lock(room.guest, 0, far(t));
    const b = await until(room.host, (x) => game(x).rounds.length === 1);
    const r = game(b).rounds[0]!;
    expect(r.scores.guest).toBeGreaterThan(r.scores.host);
    expect(r.scores.guest).toBeGreaterThan(0);
    expect(r.point).toBe("guest");
  });

  it("attack: nothing a browser sends sets a score or the note", async () => {
    const { room } = await playing(NO_LIMIT);
    const t = game(await roomBooth(room.code)).round!.target;
    toMatching(NO_LIMIT);
    room.host.send({ type: "dialed-lock", round: 0, guess: t, score: 100, target: 440 } as never);
    lock(room.guest, 0, far(t));
    const b = await until(room.host, (x) => game(x).rounds.length === 1);
    expect(game(b).rounds[0]!.target).toBe(t);
    expect(game(b).rounds[0]!.scores.guest).toBeLessThan(100);
  });
});

describe("#63 P6: rounds and the end", () => {
  it("after a reveal, both press Next round; the next note's 3-2-1 starts once you're both ready", async () => {
    const { room } = await playing();
    await playRound(room, 0);
    later(2000);
    nextRound(room.host, 0);
    await until(room.guest, (b) => b.ready.host);
    expect(game(await roomBooth(room.code)).screen).toBe("reveal");
    nextRound(room.guest, 0);
    const b = await untilBoth(room, (x) => game(x).screen === "round");
    expect(game(b.host).round!.startedAt).toBe(now);
    expect(game(b.host).rounds).toHaveLength(1);
  });

  it("attack: a Next round for an earlier round doesn't count", async () => {
    const { room } = await playing({ hear: 1, answer: null, firstTo: 5 });
    await playRound(room, 0, far, { hear: 1, answer: null, firstTo: 5 });
    await next(room, 0);
    await playRound(room, 1, far, { hear: 1, answer: null, firstTo: 5 });
    nextRound(room.host, 0);
    await settle();
    expect((await roomBooth(room.code)).ready.host).toBe(false);
  });

  it("first to 3: the match ends the moment someone gets there", async () => {
    const { room } = await playing();
    for (let i = 0; i < 3; i++) {
      await playRound(room, i);
      if (i < 2) await next(room, i);
    }
    const g = game(await roomBooth(room.code));
    expect(g.screen).toBe("end");
    expect(g.rounds.map((r) => r.point)).toEqual(["host", "host", "host"]);
  });

  it("first to 5: not over at 3", async () => {
    const s: Settings = { hear: 1, answer: null, firstTo: 5 };
    const { room } = await playing(s);
    for (let i = 0; i < 3; i++) {
      await playRound(room, i, far, s);
      await next(room, i);
    }
    expect(game(await roomBooth(room.code)).screen).toBe("round");
  });

  it("both getting there on the same round: a draw (the match ends)", async () => {
    const { room } = await playing(NO_LIMIT);
    for (let i = 0; i < 3; i++) {
      // (Both exactly on the note: a point each, every round.)
      await playRound(room, i, (t) => t, NO_LIMIT);
      if (i < 2) await next(room, i);
    }
    const g = game(await roomBooth(room.code));
    expect(g.screen).toBe("end");
    expect(g.rounds.map((r) => r.point)).toEqual(["both", "both", "both"]);
  });

  it("first to 3 that nobody answers: over after round 5, a draw", async () => {
    const { room } = await playing(NO_LIMIT);
    for (let i = 0; i < 5; i++) {
      const t = game(await roomBooth(room.code)).round!.target;
      toMatching(NO_LIMIT);
      lock(room.host, i, null);
      lock(room.guest, i, null);
      await untilBoth(room, (x) => game(x).rounds.length === i + 1);
      void t;
      if (i < 4) {
        expect(game(await roomBooth(room.code)).screen).toBe("reveal");
        await next(room, i);
      }
    }
    expect(game(await roomBooth(room.code)).screen).toBe("end");
  });

  it("first to 5 lasts at most 9 rounds", async () => {
    const s: Settings = { hear: 1, answer: null, firstTo: 5 };
    const { room } = await playing(s);
    for (let i = 0; i < 9; i++) {
      toMatching(s);
      lock(room.host, i, null);
      lock(room.guest, i, null);
      await untilBoth(room, (x) => game(x).rounds.length === i + 1);
      if (i < 8) {
        expect(game(await roomBooth(room.code)).screen).toBe("reveal");
        await next(room, i);
      }
    }
    expect(game(await roomBooth(room.code)).screen).toBe("end");
    expect(game(await roomBooth(room.code)).rounds).toHaveLength(9);
  });
});

describe("#63 P7: Lobby / Again", () => {
  const s: Settings = { hear: 1, answer: 30, firstTo: 3 };
  async function ended() {
    const { room } = await playing(s);
    for (let i = 0; i < 3; i++) {
      await playRound(room, i, far, s);
      if (i < 2) await next(room, i);
    }
    return room;
  }

  it("Again: the settings screen, with the last match's settings picked for both", async () => {
    const room = await ended();
    for (const who of [room.host, room.guest])
      who.send({ type: "set-ready", ready: true, layout: "4-cut", again: true });
    const b = await untilBoth(room, (x) => game(x).screen === "settings");
    expect(b.host.step).toBe("dialed-in");
    expect(game(b.host).picks).toEqual({ host: s, guest: s });
    expect(game(b.host).rounds).toEqual([]);
  });

  it("Lobby: back to the lobby, on Dialed In", async () => {
    const room = await ended();
    for (const who of [room.host, room.guest])
      who.send({ type: "set-ready", ready: true, layout: "4-cut", lobby: true });
    const b = await untilBoth(room, (x) => x.step === "lobby");
    expect(b.host.picks).toEqual({ host: "dialed-in", guest: "dialed-in" });
    expect((b.host as unknown as { dialedIn: unknown }).dialedIn).toBeNull();
  });

  it("attack: Again or Lobby mid-match does nothing", async () => {
    const { room } = await playing();
    for (const who of [room.host, room.guest])
      who.send({ type: "set-ready", ready: true, layout: "4-cut", lobby: true });
    await settle();
    expect((await roomBooth(room.code)).step).toBe("dialed-in");
    expect(game(await roomBooth(room.code)).screen).toBe("round");
  });

  it("on the end screen, alone after a dropout, Lobby goes on its own at 30 s", async () => {
    const room = await ended();
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    room.host.send({ type: "set-ready", ready: true, layout: "4-cut", lobby: true });
    await settle();
    later(30_000);
    await runDurableObjectAlarm(roomStub(room.code));
    expect((await until(room.host, (b) => b.step === "lobby")).step).toBe("lobby");
  });
});

describe("#63 P8: your partner leaves, or you reload", () => {
  const s: Settings = { hear: 1, answer: 10, firstTo: 3 };

  it("the match waits: nothing counts down while they're away", async () => {
    const { room } = await playing(s);
    later(5000);
    const awayAt = now;
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    const paused = await until(room.host, (b) => game(b).round!.pausedAt !== null);
    expect(game(paused).round!.pausedAt).toBe(awayAt);
    later(60_000);
    await runDurableObjectAlarm(roomStub(room.code));
    expect(game(await roomBooth(room.code)).rounds).toEqual([]);
  });

  it("coming back: the same step, the clock carries on where it stood", async () => {
    const { room, started } = await playing(s);
    const startedAt = game(started.host).round!.startedAt;
    later(5000);
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    later(20_000);
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    const welcome = await back.next("welcome");
    const g = await until(room.host, (b) => game(b).round!.pausedAt === null);
    expect(game(g).round!.startedAt).toBe(startedAt + 20_000);
    expect(welcome.booth.step).toBe("dialed-in");
    expect(game(welcome.booth).screen).toBe("round");
  });

  it("a guess you'd locked in stays locked (and you see it again after a reload)", async () => {
    const { room } = await playing(s);
    toMatching(s);
    lock(room.guest, 0, 333);
    await until(room.host, (b) => game(b).round!.locked.guest);
    room.guest.ws.close(1001, "reload");
    await room.host.next("peer-left");
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    const welcome = await back.next("welcome");
    expect(game(welcome.booth).round!.locked.guest).toBe(true);
    expect(game(welcome.booth).round!.guesses.guest).toBe(333);
  });

  it("while they're away you can still lock in (and they still can't see it)", async () => {
    const { room } = await playing(s);
    toMatching(s);
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    lock(room.host, 0, 777);
    await until(room.host, (b) => game(b).round!.locked.host);
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    const welcome = await back.next("welcome");
    expect(game(welcome.booth).round!.locked.host).toBe(true);
    expect(game(welcome.booth).round!.guesses.host).toBeNull();
  });

  it("the scores so far are kept", async () => {
    const { room } = await playing(NO_LIMIT);
    await playRound(room, 0, far, NO_LIMIT);
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    const welcome = await back.next("welcome");
    expect(game(welcome.booth).rounds.map((r) => r.point)).toEqual(["host"]);
    expect(game(welcome.booth).screen).toBe("reveal");
  });

  it("leaving during the 3-2-1 (review): it stands still there, no lock-in while away, and carries on after", async () => {
    const st: Settings = { hear: 5, answer: 10, firstTo: 3 };
    const { room, started } = await playing(st);
    const startedAt = game(started.host).round!.startedAt;
    later(2000);
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    const paused = await until(room.host, (b) => game(b).round!.pausedAt !== null);
    expect(game(paused).round!.pausedAt).toBe(startedAt + 2000);
    // Long after the note would have ended: still the 3-2-1 for the room, so no lock-in.
    later(30_000);
    lock(room.host, 0, 440);
    await settle();
    expect(game(await roomBooth(room.code)).round!.locked.host).toBe(false);
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    await back.next("welcome");
    const g = await until(room.host, (b) => game(b).round!.pausedAt === null);
    expect(game(g).round!.startedAt).toBe(startedAt + 30_000);
    // 1 s of 3-2-1 and 5 s of note still to come: not yet at 5 s, yes at 5.5 s (0.5 s early).
    later(5000);
    lock(room.host, 0, 440);
    await settle();
    expect(game(await roomBooth(room.code)).round!.locked.host).toBe(false);
    later(500);
    lock(room.host, 0, 440);
    await until(room.host, (b) => game(b).round!.locked.host);
  });

  it("leaving while the note plays: its time stands still too", async () => {
    const st: Settings = { hear: 5, answer: 10, firstTo: 3 };
    const { room, started } = await playing(st);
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

  it("a silent partner at time's up: let go (the round stands still for them), not a 0", async () => {
    const { room } = await playing(s);
    await runInDurableObject(roomStub(room.code), async (_i, state) => {
      for (const ws of state.getWebSockets()) {
        const a = ws.deserializeAttachment() as {
          seat?: number;
          lastSeenAt?: number;
          connectedAt: number;
        };
        if (a.seat !== 0) ws.serializeAttachment({ ...a, lastSeenAt: 0, connectedAt: 0 });
      }
    });
    later(15_000);
    await runDurableObjectAlarm(roomStub(room.code));
    await settle();
    const g = game(await roomBooth(room.code));
    expect(g.rounds).toEqual([]);
    expect(g.round!.pausedAt).not.toBeNull();
    expect((await room.guest.waitForClose()).code).toBe(4016);
  });
});

describe("#63: cost (the 5 questions)", () => {
  it("the longest match (9 rounds), with the longest names, fits Cloudflare's check on each connection's record", async () => {
    const { room } = await playing({ hear: 5, answer: 30, firstTo: 5 });
    const long = "😀".repeat(24);
    await runInDurableObject(roomStub(room.code), async (_i, state) => {
      const ws = state.getWebSockets().find((w) => w.readyState === WebSocket.OPEN)!;
      const a = ws.deserializeAttachment() as { booth: Booth } & Record<string, unknown>;
      const hz = 1081.99;
      const big = 9_999_999_999_999;
      const worst = {
        ...a,
        name: long,
        booth: {
          ...a.booth,
          names: { host: long, guest: long },
          dialedIn: {
            ...game(a.booth),
            screen: "round",
            round: {
              startedAt: big,
              pausedAt: big,
              target: hz,
              locked: { host: true, guest: true },
              guesses: { host: 1199.99, guest: 1199.99 },
            },
            rounds: Array(9).fill({
              target: hz,
              guesses: { host: 1199.99, guest: 1199.99 },
              scores: { host: 99.9, guest: 99.9 },
              point: "both",
            }),
          },
        },
      };
      expect(new TextEncoder().encode(JSON.stringify(worst)).byteLength).toBeLessThan(8000);
      expect(() => ws.serializeAttachment(worst)).not.toThrow();
      ws.serializeAttachment(a);
    });
  });

  it("guesses are kept as the whole Hz the dial shows, whatever the browser sends (#65)", async () => {
    const { room } = await playing(NO_LIMIT);
    toMatching(NO_LIMIT);
    lock(room.host, 0, 440.5);
    const b = await until(room.host, (x) => game(x).round!.locked.host);
    expect(game(b).round!.guesses.host).toBe(441);
  });

  it("the note is a whole Hz (#65)", async () => {
    const { room } = await playing(NO_LIMIT);
    expect(Number.isInteger(game(await roomBooth(room.code)).round!.target)).toBe(true);
  });

  it("no storage writes and no new alarms for a whole round with no limit", async () => {
    const { room } = await playing(NO_LIMIT);
    const puts: string[] = [];
    await runInDurableObject(roomStub(room.code), async (_instance, state) => {
      const storage = state.storage as unknown as Record<string, (...a: unknown[]) => unknown>;
      for (const name of ["put", "delete", "deleteAll", "setAlarm"]) {
        const original = storage[name]!.bind(state.storage);
        vi.spyOn(storage, name as never).mockImplementation(((...args: unknown[]) => {
          puts.push(name);
          return original(...args);
        }) as never);
      }
    });
    await playRound(room, 0, far, NO_LIMIT);
    await next(room, 0);
    expect(puts).toEqual([]);
  });

  it("a timed round costs at most 2 storage writes (its alarm) and no saves", async () => {
    const s: Settings = { hear: 1, answer: 10, firstTo: 3 };
    const { room } = await playing(s);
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
    later(15_000);
    await runDurableObjectAlarm(roomStub(room.code));
    await until(room.host, (b) => game(b).rounds.length === 1);
    expect(writes.filter((w) => w !== "setAlarm")).toEqual([]);
    expect(writes.length).toBeLessThanOrEqual(2);
  });

  it("a settings change inside the 250 ms gap is refused out loud", async () => {
    const room = await inDialedIn();
    setSettings(room.host, { hear: 1, answer: 20, firstTo: 3 });
    setSettings(room.host, { hear: 5, answer: 20, firstTo: 3 });
    // (Changed by #84 P2: about the settings, so the website sends your latest again after the gap.)
    expect(await room.host.next("error")).toMatchObject({
      code: "rate-limited",
      about: "settings",
    });
  });
});
