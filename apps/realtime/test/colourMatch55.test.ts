import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { activityRules } from "@magnolia/shared";
import realtimeWrangler from "../wrangler.jsonc?raw";
import webWrangler from "../../web/wrangler.jsonc?raw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joined, mockTurnstile, roomWithHost, type PairRoom } from "./helpers";

/**
 * #55 Colour Match, the room as the referee (tests written from docs/specs/55-colour-match.md before the code). The
 * clock is faked. The game is still Coming soon (P10), so most tests pretend it's available, as it will be.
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
type Hsb = { h: number; s: number; b: number };
type Settings = { see: 1 | 3 | 5; answer: 10 | 20 | 30 | null; bestOf: 3 | 5 | 7 };
// (The game's own part of the booth: read loosely, so these tests don't lean on the code's types.)
type Game = {
  picks: { host: Settings; guest: Settings };
  settings: Settings;
  screen: "settings" | "round" | "reveal" | "end";
  round: {
    startedAt: number;
    pausedAt: number | null;
    target: Hsb;
    locked: { host: boolean; guest: boolean };
    guesses: { host: Hsb | null; guest: Hsb | null };
  } | null;
  rounds: Array<{
    target: Hsb;
    guesses: { host: Hsb | null; guest: Hsb | null };
    scores: { host: number; guest: number };
    point: "host" | "guest" | "both";
  }>;
};
const game = (b: Booth) => (b as unknown as { colourMatch: Game }).colourMatch;

const pretendAvailable = () =>
  vi.spyOn(activityRules, "availableIds").mockReturnValue(["photobooth", "colour-match"] as never);

/** The next booth update on this socket that passes `ok`. */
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

// #59 P11: the defaults are best of 5 (was best of 3); the tests below written for best of 3 still play it.
const DEFAULTS: Settings = { see: 5, answer: null, bestOf: 5 };
const BO3: Settings = { see: 5, answer: null, bestOf: 3 };
const setSettings = (who: Socket, s: Settings) => who.send({ type: "set-colour-settings", ...s });
const ready = (who: Socket, s: Settings, on = true) =>
  who.send({ type: "set-ready", ready: on, layout: "4-cut", colourMatch: s });
const nextRound = (who: Socket, round: number, on = true) =>
  who.send({ type: "set-ready", ready: on, layout: "4-cut", round });
const lock = (who: Socket, round: number, guess: Hsb) =>
  who.send({ type: "colour-lock", round, guess });

/** A pair in the lobby who both pick Colour Match and press Ready: on its settings screen. */
async function inColourMatch(): Promise<PairRoom> {
  pretendAvailable();
  const room = await roomWithHost({ guest: true, lobby: true });
  for (const who of [room.host, room.guest])
    who.send({ type: "set-activity", activity: "colour-match" });
  await untilBoth(room, (b) => b.picks.host === "colour-match" && b.picks.guest === "colour-match");
  for (const who of [room.host, room.guest])
    who.send({ type: "set-ready", ready: true, layout: "4-cut", activity: "colour-match" });
  await untilBoth(room, (b) => b.step === ("colour-match" as never));
  return room;
}

/** …then both Ready on `s`: the first round has started (the colour is showing). */
async function playing(s: Settings = BO3) {
  const room = await inColourMatch();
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

/** Moves past the colour (`see` seconds) to the matching. */
const toMatching = (s: Settings = DEFAULTS) => later(s.see * 1000);

/** Plays a round to its reveal: both lock in (host exact, guest `guestGuess`). */
async function playRound(
  room: PairRoom,
  index: number,
  guestGuess?: (t: Hsb) => Hsb,
  s = DEFAULTS,
) {
  const b = await roomBooth(room.code);
  const target = game(b).round!.target;
  toMatching(s);
  lock(room.host, index, target);
  lock(room.guest, index, guestGuess ? guestGuess(target) : target);
  return untilBoth(room, (x) => game(x).rounds.length === index + 1);
}
const far = (t: Hsb): Hsb => ({ h: (t.h + 180) % 360, s: t.s, b: t.b });

describe("#55 P10: off until it's finished", () => {
  it("live (changed by #58): the lobby can start Colour Match without pretending", async () => {
    vi.restoreAllMocks();
    mockTurnstile(true);
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const room = await roomWithHost({ guest: true, lobby: true });
    for (const who of [room.host, room.guest])
      who.send({ type: "set-activity", activity: "colour-match" });
    await untilBoth(
      room,
      (b) => b.picks.host === "colour-match" && b.picks.guest === "colour-match",
    );
    for (const who of [room.host, room.guest])
      who.send({ type: "set-ready", ready: true, layout: "4-cut", activity: "colour-match" });
    await untilBoth(room, (b) => b.step === ("colour-match" as never));
  });

  it("a game still Coming soon (Word Chain; #83: Doodle is live) can't be started", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send({ type: "set-activity", activity: "word-chain" });
    const err = await room.host.next("error");
    expect(err.about).toBe("activity");
    expect((await roomBooth(room.code)).picks.host).toBe("photobooth");
  });
});

describe("#55 P1: the settings, agreed together", () => {
  it("starts on the settings screen with the defaults picked for both (5 s, no limit, best of 5: #59 P11)", async () => {
    const room = await inColourMatch();
    const g = game(await roomBooth(room.code));
    expect(g.screen).toBe("settings");
    expect(g.picks).toEqual({ host: DEFAULTS, guest: DEFAULTS });
    expect(g.round).toBeNull();
    expect(g.rounds).toEqual([]);
  });

  it("each person's pick is their own, and both see it", async () => {
    const room = await inColourMatch();
    setSettings(room.host, { see: 1, answer: 20, bestOf: 7 });
    const seen = await untilBoth(room, (b) => game(b).picks.host.see === 1);
    for (const b of [seen.host, seen.guest]) {
      expect(game(b).picks.host).toEqual({ see: 1, answer: 20, bestOf: 7 });
      expect(game(b).picks.guest).toEqual(DEFAULTS);
    }
  });

  it("Ready can't count while you differ", async () => {
    const room = await inColourMatch();
    const mine: Settings = { see: 3, answer: null, bestOf: 3 };
    setSettings(room.host, mine);
    await until(room.host, (b) => game(b).picks.host.see === 3);
    ready(room.host, mine);
    await settle();
    expect((await roomBooth(room.code)).ready.host).toBe(false);
  });

  it("Ready counts once you agree; both Ready starts the match on the agreed settings", async () => {
    const s: Settings = { see: 1, answer: 10, bestOf: 5 };
    const { started } = await playing(s);
    expect(game(started.host).settings).toEqual(s);
    expect(game(started.host).round).not.toBeNull();
  });

  it("one Ready alone doesn't start it", async () => {
    const room = await inColourMatch();
    ready(room.host, DEFAULTS);
    await until(room.host, (b) => b.ready.host);
    expect(game(await roomBooth(room.code)).screen).toBe("settings");
  });

  it("changing any setting takes back both Readys", async () => {
    const room = await inColourMatch();
    ready(room.host, DEFAULTS);
    await until(room.guest, (b) => b.ready.host);
    setSettings(room.guest, { see: 5, answer: 30, bestOf: 3 });
    const b = await until(room.host, (x) => game(x).picks.guest.answer === 30);
    expect(b.ready).toEqual({ host: false, guest: false });
  });

  it("attack: a Ready for settings you no longer have doesn't count (a race with your own change)", async () => {
    const room = await inColourMatch();
    ready(room.host, { see: 1, answer: null, bestOf: 3 });
    await settle();
    expect((await roomBooth(room.code)).ready.host).toBe(false);
  });

  it("attack: a Ready without the settings doesn't count", async () => {
    const room = await inColourMatch();
    room.host.send({ type: "set-ready", ready: true, layout: "4-cut" });
    await settle();
    expect((await roomBooth(room.code)).ready.host).toBe(false);
  });

  it.each([
    { see: 2, answer: null, bestOf: 3 },
    { see: 5, answer: 15, bestOf: 3 },
    { see: 5, answer: null, bestOf: 4 },
  ])("attack: other values are refused: %j", async (bad) => {
    const room = await inColourMatch();
    room.host.send({ type: "set-colour-settings", ...bad });
    expect((await room.host.next("error")).code).toBe("bad-message");
    expect(game(await roomBooth(room.code)).picks.host).toEqual(DEFAULTS);
  });

  it("attack: settings can't change during the match", async () => {
    const { room } = await playing();
    setSettings(room.host, { see: 1, answer: 10, bestOf: 7 });
    await settle();
    const g = game(await roomBooth(room.code));
    // (Playing best of 3, as written: #59 P11 made best of 5 the default.)
    expect(g.picks.host).toEqual(BO3);
    expect(g.settings).toEqual(BO3);
  });

  it("attack: not on the photobooth's steps either", async () => {
    const room = await roomWithHost({ guest: true });
    setSettings(room.host, { see: 1, answer: 10, bestOf: 7 });
    await settle();
    expect((await roomBooth(room.code)).step).toBe("layout");
    expect(game(await roomBooth(room.code))).toBeNull();
  });

  it("attack: the photobooth's Ready doesn't start the match", async () => {
    const room = await inColourMatch();
    for (const who of [room.host, room.guest])
      who.send({ type: "set-ready", ready: true, layout: "4-cut" });
    await settle();
    expect(game(await roomBooth(room.code)).screen).toBe("settings");
  });

  it("many at once: both Ready at the same instant start it once", async () => {
    const { room, started } = await playing();
    await settle();
    expect(game(await roomBooth(room.code)).round!.startedAt).toBe(
      game(started.host).round!.startedAt,
    );
    expect(game(await roomBooth(room.code)).rounds).toEqual([]);
  });

  it("needs both of you here: a partner who pressed Ready and went silent doesn't count", async () => {
    const room = await inColourMatch();
    ready(room.guest, DEFAULTS);
    await until(room.host, (b) => b.ready.guest);
    // (Their connection goes silent: no close, no keep-alive, past the 90 s.)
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

describe("#55 P2: the colour", () => {
  it("the room picks it, the same for both, in the ranges (hue 0-359, saturation and brightness 30-100)", async () => {
    const { started } = await playing();
    const t = game(started.host).round!.target;
    expect(game(started.guest).round!.target).toEqual(t);
    expect(Number.isInteger(t.h) && t.h >= 0 && t.h <= 359).toBe(true);
    expect(Number.isInteger(t.s) && t.s >= 30 && t.s <= 100).toBe(true);
    expect(Number.isInteger(t.b) && t.b >= 30 && t.b <= 100).toBe(true);
  });

  it("starts on the room's clock, when you're both ready", async () => {
    const { started } = await playing();
    expect(game(started.host).round!.startedAt).toBe(now);
    expect(game(started.host).round!.pausedAt).toBeNull();
  });

  it("reaches the browsers only when its countdown starts", async () => {
    const room = await inColourMatch();
    ready(room.host, DEFAULTS);
    await settle();
    const before = [...room.host.messages, ...room.guest.messages];
    expect(before.some((m) => m.type === "booth" && game(m.booth).round !== null)).toBe(false);
  });

  it("is a new one each round (random)", async () => {
    const targets = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const { started } = await playing();
      targets.add(JSON.stringify(game(started.host).round!.target));
    }
    expect(targets.size).toBeGreaterThan(1);
  });
});

describe("#55 P3: matching it", () => {
  it("your partner sees that you locked in, never your guess, until you've both locked in", async () => {
    const { room } = await playing();
    toMatching();
    const guess = { h: 10, s: 20, b: 30 };
    lock(room.host, 0, guess);
    const seen = await untilBoth(room, (b) => game(b).round!.locked.host);
    expect(game(seen.guest).round!.guesses.host).toBeNull();
    expect(JSON.stringify(room.guest.messages)).not.toContain('"h":10,"s":20,"b":30');
    // You see your own (e.g. after a reload).
    expect(game(seen.host).round!.guesses.host).toEqual(guess);
  });

  it("both in: both guesses and both scores reach both", async () => {
    const { room } = await playing();
    const both = await playRound(room, 0, far);
    for (const b of [both.host, both.guest]) {
      const r = game(b).rounds[0]!;
      expect(r.guesses.host).toEqual(r.target);
      expect(r.guesses.guest).toEqual(far(r.target));
      expect(game(b).round).toBeNull();
    }
  });

  it("attack: a second lock-in is refused (your guess can't change)", async () => {
    const { room } = await playing();
    toMatching();
    lock(room.host, 0, { h: 1, s: 2, b: 3 });
    await until(room.guest, (b) => game(b).round!.locked.host);
    lock(room.host, 0, { h: 100, s: 50, b: 50 });
    await settle();
    expect(game(await roomBooth(room.code)).round!.guesses.host).toEqual({ h: 1, s: 2, b: 3 });
  });

  it("attack: not while the colour is showing (only from the end of its time)", async () => {
    const s: Settings = { see: 3, answer: null, bestOf: 3 };
    const { room } = await playing(s);
    later(2000);
    lock(room.host, 0, { h: 1, s: 2, b: 3 });
    await settle();
    expect(game(await roomBooth(room.code)).round!.locked.host).toBe(false);
    later(1000);
    lock(room.host, 0, { h: 1, s: 2, b: 3 });
    await until(room.guest, (b) => game(b).round!.locked.host);
  });

  it.each([
    { h: 360, s: 50, b: 50 },
    { h: 10, s: 101, b: 50 },
    { h: 10, s: 50, b: -1 },
    { h: 1.5, s: 50, b: 50 },
  ])("attack: a guess outside the ranges is refused: %j", async (bad) => {
    const { room } = await playing();
    toMatching();
    lock(room.host, 0, bad);
    expect((await room.host.next("error")).code).toBe("bad-message");
    expect(game(await roomBooth(room.code)).round!.locked.host).toBe(false);
  });

  it("attack: a lock-in for another round doesn't count", async () => {
    const { room } = await playing();
    toMatching();
    lock(room.host, 1, { h: 1, s: 2, b: 3 });
    await settle();
    expect(game(await roomBooth(room.code)).round!.locked.host).toBe(false);
  });

  it("attack: not on the settings screen, the reveal or the photobooth's steps", async () => {
    const room = await inColourMatch();
    lock(room.host, 0, { h: 1, s: 2, b: 3 });
    await settle();
    expect(game(await roomBooth(room.code)).round).toBeNull();
    const pb = await roomWithHost({ guest: true });
    lock(pb.host, 0, { h: 1, s: 2, b: 3 });
    await settle();
    expect(game(await roomBooth(pb.code))).toBeNull();
  });

  describe("with a time limit (10 s)", () => {
    const s: Settings = { see: 1, answer: 10, bestOf: 3 };

    it("boundary: a lock-in up to 1 s after time's up still counts (network delay)", async () => {
      const { room } = await playing(s);
      later(1000 + 10_000 + 1000);
      lock(room.host, 0, { h: 1, s: 2, b: 3 });
      await until(room.guest, (b) => game(b).round!.locked.host);
    });

    it("boundary: one later than that doesn't", async () => {
      const { room } = await playing(s);
      later(1000 + 10_000 + 1001);
      lock(room.host, 0, { h: 1, s: 2, b: 3 });
      await settle();
      expect(game(await roomBooth(room.code)).round?.guesses.host ?? null).toBeNull();
    });

    it("the room sets its alarm for 1 s after time's up", async () => {
      const { room, started } = await playing(s);
      // (Past the joins' own 10 s hello deadlines, which come first.)
      later(10_000);
      await runDurableObjectAlarm(roomStub(room.code));
      expect(await alarmAt(room.code)).toBe(game(started.host).round!.startedAt + 12_000);
    });

    it("#84: a message just after the round's due time, before its alarm has gone off, keeps that alarm (it used to be moved to the 8-hour cap, so the round never ended: seen on CI)", async () => {
      const { room, started } = await playing(s);
      later(10_000); // (past the joins' own 10 s hello deadlines, which come first)
      await runDurableObjectAlarm(roomStub(room.code));
      const due = game(started.host).round!.startedAt + 12_000;
      expect(await alarmAt(room.code)).toBe(due);
      // 5 ms late (a busy machine), a lock-in arrives before the alarm runs (too late to count; any message will do).
      now = due + 5;
      lock(room.host, 0, { h: 1, s: 2, b: 3 });
      await settle();
      expect(await alarmAt(room.code)).toBe(due);
      await runDurableObjectAlarm(roomStub(room.code));
      const b = await until(room.host, (x) => game(x).rounds.length === 1);
      expect(game(b).rounds[0]!.point).toBe("none");
    });

    it("#84 (cost): once that round has ended, a message doesn't set an alarm for straight away (nothing to wake for)", async () => {
      const { room, started } = await playing(s);
      later(10_000);
      await runDurableObjectAlarm(roomStub(room.code));
      const due = game(started.host).round!.startedAt + 12_000;
      now = due + 5;
      await runDurableObjectAlarm(roomStub(room.code));
      await until(room.host, (x) => game(x).rounds.length === 1);
      now = due + 50;
      lock(room.host, 0, { h: 1, s: 2, b: 3 });
      await settle();
      expect(await alarmAt(room.code)).toBeGreaterThan(now + 60_000);
    });

    it("a browser that sent nothing by then (a stuck tab) gets no answer: 0, and the point goes to the other", async () => {
      const { room } = await playing(s);
      const target = game(await roomBooth(room.code)).round!.target;
      later(1000 + 5000);
      lock(room.host, 0, target);
      await until(room.guest, (b) => game(b).round!.locked.host);
      later(5000 + 1000);
      await runDurableObjectAlarm(roomStub(room.code));
      const b = await until(room.host, (x) => game(x).rounds.length === 1);
      const r = game(b).rounds[0]!;
      expect(r.guesses.guest).toBeNull();
      expect(r.scores.guest).toBe(0);
      expect(r.scores.host).toBe(100);
      expect(r.point).toBe("host");
    });

    it("not before then", async () => {
      const { room } = await playing(s);
      later(1000 + 10_000 + 999);
      await runDurableObjectAlarm(roomStub(room.code));
      await settle();
      expect(game(await roomBooth(room.code)).rounds).toEqual([]);
    });

    it("neither sent anything: no answer for both, nobody gets the point (the owner, after part 1)", async () => {
      const { room } = await playing(s);
      later(12_000);
      await runDurableObjectAlarm(roomStub(room.code));
      const b = await until(room.host, (x) => game(x).rounds.length === 1);
      expect(game(b).rounds[0]!.scores).toEqual({ host: 0, guest: 0 });
      expect(game(b).rounds[0]!.point).toBe("none");
    });
  });

  it("no limit: no alarm for the round, and it waits for both however long", async () => {
    const { room } = await playing();
    // (Past the joins' own 10 s hello deadlines, which come first.)
    later(10_000);
    await runDurableObjectAlarm(roomStub(room.code));
    const at = await alarmAt(room.code);
    expect(at === null || at > now + 60 * 60 * 1000).toBe(true);
    later(10 * 60 * 1000);
    await runDurableObjectAlarm(roomStub(room.code));
    expect(game(await roomBooth(room.code)).rounds).toEqual([]);
  });
});

describe("#55 P4: scoring, by the room", () => {
  it("the same colour scores 100; the closer guess gets the point", async () => {
    const { room } = await playing();
    const both = await playRound(room, 0, far);
    const r = game(both.host).rounds[0]!;
    expect(r.scores.host).toBe(100);
    expect(r.scores.guest).toBeLessThan(100);
    expect(r.scores.guest).toBeGreaterThanOrEqual(0);
    expect(Math.round(r.scores.guest * 10) / 10).toBe(r.scores.guest);
    expect(r.point).toBe("host");
  });

  it("equal scores: a point each", async () => {
    const { room } = await playing();
    const both = await playRound(room, 0);
    expect(game(both.host).rounds[0]!.point).toBe("both");
  });

  it("attack: nothing a browser sends sets a score", async () => {
    const { room } = await playing();
    const target = game(await roomBooth(room.code)).round!.target;
    toMatching();
    room.host.send({ type: "colour-lock", round: 0, guess: far(target), score: 100 });
    lock(room.guest, 0, far(target));
    const b = await until(room.host, (x) => game(x).rounds.length === 1);
    expect(game(b).rounds[0]!.scores.host).toBeLessThan(100);
  });
});

describe("#55 P5: rounds and the end", () => {
  it("after a reveal, both press Next round; the next colour shows once you're both ready", async () => {
    const { room } = await playing();
    const after = await playRound(room, 0, far);
    expect(game(after.host).screen).toBe("reveal");
    later(4000);
    nextRound(room.host, 0);
    await until(room.guest, (b) => b.ready.host);
    expect(game(await roomBooth(room.code)).screen).toBe("reveal");
    nextRound(room.guest, 0);
    const next = await untilBoth(room, (b) => game(b).screen === "round");
    expect(game(next.host).round!.startedAt).toBe(now);
    expect(game(next.host).round!.locked).toEqual({ host: false, guest: false });
    expect(next.host.ready).toEqual({ host: false, guest: false });
  });

  it("attack: a Next round for an earlier round doesn't count", async () => {
    const { room } = await playing({ see: 5, answer: null, bestOf: 5 });
    await playRound(room, 0, far, { see: 5, answer: null, bestOf: 5 });
    nextRound(room.host, 0);
    nextRound(room.guest, 0);
    await untilBoth(room, (b) => game(b).screen === "round");
    await playRound(room, 1, far, { see: 5, answer: null, bestOf: 5 });
    nextRound(room.host, 0);
    await settle();
    expect((await roomBooth(room.code)).ready.host).toBe(false);
  });

  it("best of 3: first to 2 wins, and the match ends the moment they get there", async () => {
    const { room } = await playing();
    await playRound(room, 0, far);
    nextRound(room.host, 0);
    nextRound(room.guest, 0);
    await untilBoth(room, (b) => game(b).screen === "round");
    const end = await playRound(room, 1, far);
    expect(game(end.host).screen).toBe("end");
    expect(game(end.host).rounds.map((r) => r.point)).toEqual(["host", "host"]);
    // (No Next round after the deciding one.)
    nextRound(room.host, 1);
    nextRound(room.guest, 1);
    await settle();
    expect(game(await roomBooth(room.code)).screen).toBe("end");
    expect(game(await roomBooth(room.code)).round).toBeNull();
  });

  it("you both get there on the same round: a draw (the match ends)", async () => {
    const { room } = await playing();
    await playRound(room, 0);
    nextRound(room.host, 0);
    nextRound(room.guest, 0);
    await untilBoth(room, (b) => game(b).screen === "round");
    const end = await playRound(room, 1);
    expect(game(end.host).screen).toBe("end");
    expect(game(end.host).rounds.map((r) => r.point)).toEqual(["both", "both"]);
  });

  it("best of 7: first to 4", async () => {
    const s: Settings = { see: 5, answer: null, bestOf: 7 };
    const { room } = await playing(s);
    for (let i = 0; i < 4; i++) {
      const b = await playRound(room, i, far, s);
      expect(game(b.host).screen).toBe(i < 3 ? "reveal" : "end");
      if (i < 3) {
        nextRound(room.host, i);
        nextRound(room.guest, i);
        await untilBoth(room, (x) => game(x).screen === "round");
      }
    }
  });
});

describe("#55 P6: after the match (the room's side)", () => {
  async function ended() {
    const s: Settings = { see: 1, answer: 20, bestOf: 3 };
    const { room } = await playing(s);
    await playRound(room, 0, far, s);
    nextRound(room.host, 0);
    nextRound(room.guest, 0);
    await untilBoth(room, (b) => game(b).screen === "round");
    await playRound(room, 1, far, s);
    return { room, s };
  }

  it("Again: the settings screen, with the last match's settings picked for both", async () => {
    const { room, s } = await ended();
    for (const who of [room.host, room.guest])
      who.send({ type: "set-ready", ready: true, layout: "4-cut", again: true });
    const b = await untilBoth(room, (x) => game(x).screen === "settings");
    expect(b.host.step).toBe("colour-match");
    expect(game(b.host).picks).toEqual({ host: s, guest: s });
    expect(game(b.host).rounds).toEqual([]);
  });

  it("Lobby: back to the lobby", async () => {
    const { room } = await ended();
    for (const who of [room.host, room.guest])
      who.send({ type: "set-ready", ready: true, layout: "4-cut", lobby: true });
    const b = await untilBoth(room, (x) => x.step === "lobby");
    expect(b.host.picks).toEqual({ host: "colour-match", guest: "colour-match" });
  });

  it("attack: Again or Lobby mid-match does nothing", async () => {
    const { room } = await playing();
    for (const who of [room.host, room.guest])
      who.send({ type: "set-ready", ready: true, layout: "4-cut", lobby: true });
    await settle();
    expect((await roomBooth(room.code)).step).toBe("colour-match");
    expect(game(await roomBooth(room.code)).screen).toBe("round");
  });
});

describe("#55 P7: your partner leaves, or you reload", () => {
  const s: Settings = { see: 1, answer: 10, bestOf: 3 };

  it("the match waits: nothing counts down while they're away", async () => {
    const { room } = await playing(s);
    later(3000);
    const awayAt = now;
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    const paused = await until(room.host, (b) => game(b).round!.pausedAt !== null);
    expect(game(paused).round!.pausedAt).toBe(awayAt);
    // Long past the time limit: no "no answer" while they're away.
    later(60_000);
    await runDurableObjectAlarm(roomStub(room.code));
    expect(game(await roomBooth(room.code)).rounds).toEqual([]);
  });

  it("coming back: the same step, the same scores, the clock carries on where it stood", async () => {
    const { room, started } = await playing(s);
    const startedAt = game(started.host).round!.startedAt;
    later(3000);
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    later(20_000);
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    const welcome = await back.next("welcome");
    const g = await until(room.host, (b) => game(b).round!.pausedAt === null);
    expect(game(g).round!.startedAt).toBe(startedAt + 20_000);
    expect(game(welcome.booth).screen).toBe("round");
    expect(welcome.booth.step).toBe("colour-match");
  });

  it("a guess you'd locked in stays locked (and you see it again after a reload)", async () => {
    const { room } = await playing(s);
    toMatching(s);
    const guess = { h: 33, s: 44, b: 55 };
    lock(room.guest, 0, guess);
    await until(room.host, (b) => game(b).round!.locked.guest);
    room.guest.ws.close(1001, "reload");
    await room.host.next("peer-left");
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    const welcome = await back.next("welcome");
    expect(game(welcome.booth).round!.locked.guest).toBe(true);
    expect(game(welcome.booth).round!.guesses.guest).toEqual(guess);
  });

  it("while they're away you can still lock in (and they still can't see it)", async () => {
    const { room } = await playing(s);
    toMatching(s);
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    lock(room.host, 0, { h: 9, s: 9, b: 9 });
    await until(room.host, (b) => game(b).round!.locked.host);
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    const welcome = await back.next("welcome");
    expect(game(welcome.booth).round!.locked.host).toBe(true);
    expect(game(welcome.booth).round!.guesses.host).toBeNull();
  });

  it("you reload: the same (the match waits for you too)", async () => {
    const { room, started } = await playing(s);
    room.host.ws.close(1001, "reload");
    await room.guest.next("peer-left");
    await until(room.guest, (b) => game(b).round!.pausedAt !== null);
    later(30_000);
    const back = await joined(room.code, room.hostPerson, { seatKey: room.hostKey, name: "Alex" });
    const welcome = await back.next("welcome");
    expect(game(welcome.booth).round!.pausedAt).toBeNull();
    expect(game(welcome.booth).round!.startedAt).toBe(game(started.host).round!.startedAt + 30_000);
    expect(game(welcome.booth).rounds).toEqual([]);
  });

  it("the scores so far are kept", async () => {
    const { room } = await playing({ see: 5, answer: null, bestOf: 5 });
    await playRound(room, 0, far, { see: 5, answer: null, bestOf: 5 });
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    const welcome = await back.next("welcome");
    expect(game(welcome.booth).rounds.map((r) => r.point)).toEqual(["host"]);
    expect(game(welcome.booth).screen).toBe("reveal");
  });
});

describe("#55: cost (the 5 questions)", () => {
  it("the longest match, with the longest names, fits Cloudflare's own check on each connection's record", async () => {
    const s: Settings = { see: 5, answer: 30, bestOf: 7 };
    const { room } = await playing(s);
    const long = "😀".repeat(24);
    await runInDurableObject(roomStub(room.code), async (_i, state) => {
      const ws = state.getWebSockets().find((w) => w.readyState === WebSocket.OPEN)!;
      const a = ws.deserializeAttachment() as { booth: Booth } & Record<string, unknown>;
      const c = { h: 359, s: 100, b: 100 };
      const big = 9_999_999_999_999;
      const worst = {
        ...a,
        name: long,
        booth: {
          ...a.booth,
          names: { host: long, guest: long },
          colourMatch: {
            ...game(a.booth),
            screen: "round",
            round: {
              startedAt: big,
              pausedAt: big,
              target: c,
              locked: { host: true, guest: true },
              guesses: { host: c, guest: c },
            },
            rounds: Array(7).fill({
              target: c,
              guesses: { host: c, guest: c },
              scores: { host: 99.9, guest: 99.9 },
              point: "both",
            }),
          },
        },
      };
      // (Cloudflare's limit is 16,384 bytes; the local runtime enforces the same.)
      expect(new TextEncoder().encode(JSON.stringify(worst)).byteLength).toBeLessThan(8000);
      expect(() => ws.serializeAttachment(worst)).not.toThrow();
      ws.serializeAttachment(a);
    });
  });

  it("no storage writes and no new alarms for a whole round with no limit (the colour, lock-ins, the reveal, Next)", async () => {
    const { room } = await playing();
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
    await playRound(room, 0, far);
    nextRound(room.host, 0);
    nextRound(room.guest, 0);
    await untilBoth(room, (b) => game(b).screen === "round");
    expect(puts).toEqual([]);
  });
});

describe("#55 review (independent review, part 1)", () => {
  const s: Settings = { see: 1, answer: 10, bestOf: 3 };
  /** The guest's connection goes silent (no close, no keep-alive): a phone that lost signal. */
  const silentGuest = (room: PairRoom) =>
    runInDurableObject(roomStub(room.code), async (_i, state) => {
      for (const ws of state.getWebSockets()) {
        const a = ws.deserializeAttachment() as {
          seat?: number;
          lastSeenAt?: number;
          connectedAt: number;
        };
        if (a.seat !== 0) ws.serializeAttachment({ ...a, lastSeenAt: 0, connectedAt: 0 });
      }
    });

  it("M1: a silent partner at time's up: the room lets them go (the round stands still), not a 0", async () => {
    const { room } = await playing(s);
    await silentGuest(room);
    later(12_000);
    await runDurableObjectAlarm(roomStub(room.code));
    await settle();
    const g = game(await roomBooth(room.code));
    expect(g.rounds).toEqual([]);
    expect(g.round!.pausedAt).not.toBeNull();
    // Their silent connection is closed, so their browser reconnects (and the round carries on).
    expect((await room.guest.waitForClose()).code).toBe(4016);
    // (Not past the time limit: they get their time back.)
    expect(g.round!.pausedAt!).toBeLessThanOrEqual(g.round!.startedAt + 11_000);
  });

  it("M1: …and when they reconnect they can still lock in", async () => {
    const { room } = await playing(s);
    await silentGuest(room);
    later(12_000);
    await runDurableObjectAlarm(roomStub(room.code));
    await settle();
    later(5_000);
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    await back.next("welcome");
    // (Silent all round: the whole round again, the colour first.)
    later(1000);
    lock(back, 0, { h: 1, s: 2, b: 3 });
    await until(room.host, (b) => game(b).round?.locked.guest === true);
  });

  it("M2: a timed round costs at most 2 storage writes (its alarm) and no saves", async () => {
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
    later(12_000);
    await runDurableObjectAlarm(roomStub(room.code));
    await until(room.host, (b) => game(b).rounds.length === 1);
    expect(writes.filter((w) => w !== "setAlarm")).toEqual([]);
    expect(writes.length).toBeLessThanOrEqual(2);
  });

  it("L1: a settings change inside the 250 ms gap is refused out loud (the screen can put it back)", async () => {
    const room = await inColourMatch();
    setSettings(room.host, { see: 1, answer: null, bestOf: 3 });
    setSettings(room.host, { see: 3, answer: null, bestOf: 3 });
    // (Changed by #84 P2: about the settings, so the website sends your latest again after the gap.)
    expect(await room.host.next("error")).toMatchObject({
      code: "rate-limited",
      about: "settings",
    });
  });

  it("L1: a refused lock-in is said out loud", async () => {
    const { room } = await playing();
    lock(room.host, 0, { h: 1, s: 2, b: 3 });
    expect((await room.host.next("error")).code).toBe("not-allowed");
  });

  it("L3: on the end screen, alone after a dropout, Lobby goes on its own at 30 s (as on Done, #42 P13)", async () => {
    const st: Settings = { see: 1, answer: 20, bestOf: 3 };
    const { room } = await playing(st);
    await playRound(room, 0, far, st);
    nextRound(room.host, 0);
    nextRound(room.guest, 0);
    await untilBoth(room, (b) => game(b).screen === "round");
    await playRound(room, 1, far, st);
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    room.host.send({ type: "set-ready", ready: true, layout: "4-cut", lobby: true });
    await settle();
    later(30_000);
    await runDurableObjectAlarm(roomStub(room.code));
    expect((await until(room.host, (b) => b.step === "lobby")).step).toBe("lobby");
  });
});

describe("#57: no answer (the owner, after part 1)", () => {
  /** Time ran out with the bars never moved: the browser locks in "no answer". */
  const untouched = (who: Socket, round: number) =>
    who.send({ type: "colour-lock", round, guess: null });

  it("bars never moved: no answer, 0, and the other gets the point (even a poor guess)", async () => {
    const { room } = await playing();
    const target = game(await roomBooth(room.code)).round!.target;
    toMatching();
    untouched(room.host, 0);
    lock(room.guest, 0, far(target));
    const b = await until(room.host, (x) => game(x).rounds.length === 1);
    const r = game(b).rounds[0]!;
    expect(r.guesses.host).toBeNull();
    expect(r.scores.host).toBe(0);
    expect(r.point).toBe("guest");
  });

  it("neither answered: no points, and the match goes on", async () => {
    const { room } = await playing();
    toMatching();
    untouched(room.host, 0);
    untouched(room.guest, 0);
    const b = await until(room.host, (x) => game(x).rounds.length === 1);
    expect(game(b).rounds[0]!.point).toBe("none");
    expect(game(b).screen).toBe("reveal");
  });

  async function noAnswerRound(room: PairRoom, i: number) {
    toMatching();
    untouched(room.host, i);
    untouched(room.guest, i);
    await untilBoth(room, (x) => game(x).rounds.length === i + 1);
  }
  async function next(room: PairRoom, i: number) {
    nextRound(room.host, i);
    nextRound(room.guest, i);
    await untilBoth(room, (x) => game(x).screen === "round");
  }

  it("best of 3 nobody ever answers: over after round 3, a draw", async () => {
    const { room } = await playing();
    await noAnswerRound(room, 0);
    await next(room, 0);
    await noAnswerRound(room, 1);
    await next(room, 1);
    await noAnswerRound(room, 2);
    const g = game(await roomBooth(room.code));
    expect(g.screen).toBe("end");
    expect(g.rounds.map((r) => r.point)).toEqual(["none", "none", "none"]);
    // (No round 4.)
    nextRound(room.host, 2);
    nextRound(room.guest, 2);
    await settle();
    expect(game(await roomBooth(room.code)).round).toBeNull();
  });

  it("ahead after round N: you win, even short of 2 points", async () => {
    const { room } = await playing();
    await playRound(room, 0, far);
    await next(room, 0);
    await noAnswerRound(room, 1);
    await next(room, 1);
    await noAnswerRound(room, 2);
    const g = game(await roomBooth(room.code));
    expect(g.screen).toBe("end");
    expect(g.rounds.map((r) => r.point)).toEqual(["host", "none", "none"]);
  });

  it("attack: no answer can't be sent twice, or after a real lock-in", async () => {
    const { room } = await playing();
    toMatching();
    lock(room.host, 0, { h: 1, s: 2, b: 3 });
    await until(room.guest, (b) => game(b).round!.locked.host);
    untouched(room.host, 0);
    expect((await room.host.next("error")).code).toBe("not-allowed");
    expect(game(await roomBooth(room.code)).round!.guesses.host).toEqual({ h: 1, s: 2, b: 3 });
  });
});

describe("#57 P10: switched on early only where it's set (local trying-out)", () => {
  // (Switched on, it's played whole in the real-browser test, e2e/colourMatch57.spec.ts, whose servers set it: the
  // test servers here share their settings between files, so they can't switch it on for one test.)
  it("production's settings never switch it on", async () => {
    const files = [realtimeWrangler, webWrangler];
    for (const text of files) expect(text.length).toBeGreaterThan(100);
    for (const text of files) expect(text).not.toContain("PREVIEW_ACTIVITIES");
  });
});
