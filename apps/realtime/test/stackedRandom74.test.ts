import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { STACKED_SET } from "@magnolia/shared/stacked-set";
import { encodePile, stackedCodeFingerprint, stackedJob } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joined, mockTurnstile, roomWithHost, worstMaker, type PairRoom } from "./helpers";

/**
 * #74 Stacked, a new pile every round: the room builds each pile live, in slices, one per alarm (tests written from
 * docs/specs/74-stacked-random.md before the code). The clock is faked; alarms are run by hand, as many as the test
 * says ("the quickest pace": 7 between rounds, spec P6). The numbers are the spec's: 12 / 4 / 2 checks a slice
 * (3 × 3 / 4 × 4 / 5 × 5), round 1's three piles within 6 alarms, 1,000 slices an hour, the last 30 piles remembered,
 * at most 50 alarms added to a Hard game.
 */
let now = 0;
beforeEach(() => {
  mockTurnstile(true);
  // (A year ahead: the room's alarms for "now" never go off by themselves on the real clock, so only the ones the
  // test runs do.)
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
type Pile = {
  heights: number[][];
  at: [number, number];
  balls: { x: number; y: number; z: number }[];
};
type Round = { from: "live" | "bank"; pile: Pile; startedAt: number };
type Game = {
  screen: "settings" | "round" | "reveal" | "end";
  settings: { level: Level };
  round: Round | null;
  rounds: Array<{ from: "live" | "bank"; pile: Pile }>;
};
/** The room's building records, read loosely (only what the spec promises about them). */
type Maker = {
  first: Partial<Record<Level, string>>;
  game: { level: Level; piles: Array<string | null> } | null;
  inFlight: number;
  hour: { slices: number; resetAt: number };
  recent: string[];
  lastSlice: { size: number; checks: number } | null;
  job: unknown;
};
const game = (b: Booth) => (b as unknown as { stacked: Game | null }).stacked!;
const cubes = (p: Pile) => p.heights.flat().reduce((a, b) => a + b, 0);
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
/** The room's building records: the newest copy any connection holds, else the saved one. */
async function maker(code: string): Promise<Maker | null> {
  return runInDurableObject(roomStub(code), async (_i, state) => {
    let best: (Maker & { v: number }) | null = null;
    for (const ws of state.getWebSockets()) {
      const a = ws.deserializeAttachment() as { stackedMaker?: Maker & { v: number } };
      if (a.stackedMaker && (!best || a.stackedMaker.v > best.v)) best = a.stackedMaker;
    }
    if (!best) {
      const meta = await state.storage.get<{ stackedMaker?: Maker & { v: number } }>("meta");
      best = meta?.stackedMaker ?? null;
    }
    return best;
  });
}
/** Changes the room's building records (every copy), as a test's set-up. */
async function editMaker(code: string, edit: (m: Maker) => void) {
  await runInDurableObject(roomStub(code), async (_i, state) => {
    for (const ws of state.getWebSockets()) {
      const a = ws.deserializeAttachment() as { stackedMaker?: Maker };
      if (!a.stackedMaker) continue;
      edit(a.stackedMaker);
      ws.serializeAttachment(a);
    }
  });
}
const alarmAt = (code: string) =>
  runInDurableObject(roomStub(code), (_i, state) => state.storage.getAlarm());

/** Runs up to `n` of the room's alarms (fewer if none is set), as the runtime would, one after another. */
async function alarms(code: string, n: number): Promise<number> {
  let ran = 0;
  for (let i = 0; i < n; i++) {
    if (!(await runDurableObjectAlarm(roomStub(code)))) break;
    ran++;
  }
  await settle();
  return ran;
}
/** Runs the alarms set for now (the building's), until there are none (at most `max`). */
async function buildAll(code: string, max = 200): Promise<number> {
  let ran = 0;
  for (; ran < max; ran++) {
    const at = await alarmAt(code);
    if (at === null || at > now) break;
    await runDurableObjectAlarm(roomStub(code));
  }
  await settle();
  return ran;
}

const setLevel = (who: Socket, level: string) =>
  who.send({ type: "set-stacked-settings", level } as never);
const ready = (who: Socket, level: Level, on = true) =>
  who.send({ type: "set-ready", ready: on, layout: "4-cut", stacked: { level } } as never);
const nextRound = (who: Socket, round: number) =>
  who.send({ type: "set-ready", ready: true, layout: "4-cut", round });
const lock = (who: Socket, round: number, count: number, ms: number) =>
  who.send({ type: "stacked-lock", round, count, ms } as never);

async function pickStacked(): Promise<PairRoom> {
  const room = await roomWithHost({ guest: true, lobby: true });
  for (const who of [room.host, room.guest])
    who.send({ type: "set-activity", activity: "stacked" } as never);
  await untilBoth(
    room,
    (b) => b.picks.host === ("stacked" as never) && b.picks.guest === ("stacked" as never),
  );
  return room;
}
async function toSettings(room: PairRoom) {
  for (const who of [room.host, room.guest])
    who.send({ type: "set-ready", ready: true, layout: "4-cut", activity: "stacked" } as never);
  await untilBoth(room, (b) => b.step === ("stacked" as never));
}
async function start(room: PairRoom, level: Level) {
  const picks = (
    game(await roomBooth(room.code)) as unknown as {
      picks: { host: { level: Level }; guest: { level: Level } };
    }
  ).picks;
  if (picks.host.level !== level || picks.guest.level !== level) {
    setLevel(room.host, level);
    setLevel(room.guest, level);
    await untilBoth(
      room,
      (b) =>
        (game(b) as unknown as { picks: { host: { level: Level }; guest: { level: Level } } }).picks
          .guest.level === level &&
        (game(b) as unknown as { picks: { host: { level: Level } } }).picks.host.level === level,
    );
  }
  ready(room.host, level);
  ready(room.guest, level);
  const b = await untilBoth(room, (x) => game(x).screen === "round");
  later(500);
  return b;
}
/** Plays round `index` as quickly as can be: both lock in 0.5 s before the pile is gone, then both press Next. */
async function quickRound(room: PairRoom, index: number, level: Level, last = false) {
  const n = cubes(game(await roomBooth(room.code)).round!.pile);
  later(3000 + SHOW_MS[level][index]! - 500);
  lock(room.host, index, n, 0);
  lock(room.guest, index, n, 0);
  await untilBoth(room, (x) => game(x).rounds.length === index + 1);
  if (last) return;
  nextRound(room.host, index);
  nextRound(room.guest, index);
  await untilBoth(room, (b) => game(b).screen === "round" && game(b).rounds.length === index + 1);
  later(720);
}
/** A whole game at the quickest pace, the room getting `between` alarms between rounds. */
async function wholeGame(room: PairRoom, level: Level, between = 7) {
  for (let i = 0; i < 10; i++) {
    await alarms(room.code, between);
    await quickRound(room, i, level, i === 9);
  }
  return game(await roomBooth(room.code));
}
const inBank = (level: Level, index: number, p: Pile) =>
  STACKED_SET[level][index]!.includes(encodePile(p as never));

describe("#74 P6: ready in time", () => {
  it("round 1's piles for Easy, Normal and Hard are built within 6 alarms of Stacked being picked; round 1 is then live", async () => {
    const room = await pickStacked();
    // Straight away: the alarm is for now, not the next deadline seconds away.
    expect((await alarmAt(room.code))!).toBeLessThanOrEqual(now);
    await alarms(room.code, 6);
    const m = await maker(room.code);
    expect(Object.keys(m!.first).sort()).toEqual(["easy", "hard", "normal"]);
    await toSettings(room);
    const b = await start(room, "hard");
    expect(game(b.host).round!.from).toBe("live");
    expect(encodePile(game(b.host).round!.pile as never)).toBe(m!.first.hard);
  });

  it("P6, P7: 20 whole games at the quickest pace, 7 alarms between rounds: every round live", async () => {
    const levels: Level[] = ["easy", "normal", "hard"];
    const bank: string[] = [];
    for (let g = 0; g < 20; g++) {
      const level = levels[g % 3]!;
      const room = await pickStacked();
      await alarms(room.code, 6);
      await toSettings(room);
      await start(room, level);
      const done = await wholeGame(room, level);
      done.rounds.forEach((r, i) => {
        if (r.from !== "live") bank.push(`${level} game ${g} round ${i + 1}`);
      });
    }
    expect(bank).toEqual([]);
  }, 300_000);
});

describe("#74 P6 on #75's fast game clock (the browser tests' servers)", () => {
  it("building stays on the real clock: its alarms are for real 'now', round 1's piles in 6 alarms, then a game's in order", async () => {
    const room = await pickStacked();
    // (The room's game clock 4× fast, as a room made fast on a browser-test server holds it.)
    await runInDurableObject(roomStub(room.code), async (instance) => {
      const r = instance as unknown as {
        clock: { speed: number; origin: number };
        clockRead: boolean;
      };
      r.clock = { speed: 4, origin: now };
      r.clockRead = true;
    });
    const at = await alarmAt(room.code);
    expect(at).not.toBeNull();
    expect(at!).toBeLessThanOrEqual(now);
    expect(await alarms(room.code, 6)).toBeGreaterThan(0);
    expect(Object.keys((await maker(room.code))!.first)).toHaveLength(3);
    await toSettings(room);
    const b = await start(room, "normal");
    expect(game(b.host).round!.from).toBe("live");
    expect((await alarmAt(room.code))!).toBeLessThanOrEqual(now);
    await buildAll(room.code);
    const m = (await maker(room.code))!;
    for (let i = 1; i < 10; i++) expect(m.game!.piles[i]).toBeTruthy();
  });
});

describe("#74 P7: the bank, a rare fallback", () => {
  it("a Next with no alarm run in between: that round takes a bank pile, marked so", async () => {
    const room = await pickStacked();
    await alarms(room.code, 6);
    await toSettings(room);
    await start(room, "normal");
    await quickRound(room, 0, "normal");
    const r = game(await roomBooth(room.code)).round!;
    expect(r.from).toBe("bank");
    expect(inBank("normal", 1, r.pile)).toBe(true);
  });

  it("round 1 with no alarm run since Stacked was picked: the bank too", async () => {
    const room = await pickStacked();
    await toSettings(room);
    const b = await start(room, "easy");
    expect(game(b.host).round!.from).toBe("bank");
    expect(inBank("easy", 0, game(b.host).round!.pile)).toBe(true);
  });

  it("a played round keeps where its pile came from (for the stats)", async () => {
    const room = await pickStacked();
    await alarms(room.code, 6);
    await toSettings(room);
    await start(room, "easy");
    await quickRound(room, 0, "easy");
    const g = game(await roomBooth(room.code));
    expect(g.rounds[0]!.from).toBe("live");
    expect(g.round!.from).toBe("bank");
  });
});

describe("#74 P8: secret until its round, the same on both screens", () => {
  it("no message to either browser holds a round's pile before that round starts, or anything of the building", async () => {
    const room = await pickStacked();
    const seen: Array<{ who: string; text: string }> = [];
    const watch = (who: string, s: Socket) =>
      s.ws.addEventListener("message", (e) => seen.push({ who, text: String(e.data) }));
    watch("host", room.host);
    watch("guest", room.guest);
    await alarms(room.code, 6);
    await toSettings(room);
    const b = await start(room, "hard");
    expect(game(b.guest).round!.pile).toEqual(game(b.host).round!.pile);
    const done = await wholeGame(room, "hard");
    const piles = done.rounds.map((r) => JSON.stringify(r.pile));
    // For each message, which round was on (from its booth): no later round's pile may be in it.
    for (const { who, text } of seen) {
      expect(text).not.toMatch(/stackedMaker|"rng"|"job"|"seed"|"first"/);
      const msg = JSON.parse(text) as { type: string; booth?: Booth };
      if (msg.type !== "booth" || !msg.booth?.stacked) continue;
      const g = game(msg.booth);
      const on = g.rounds.length + (g.round ? 1 : 0);
      for (let k = on; k < 10; k++)
        expect(text.includes(piles[k]!), `${who}: round ${k + 1}'s pile, early`).toBe(false);
    }
  }, 60_000);

  it("a reload mid-game gets the same piles (nothing new is built or sent early)", async () => {
    const room = await pickStacked();
    await alarms(room.code, 6);
    await toSettings(room);
    await start(room, "normal");
    await buildAll(room.code);
    const before = (await maker(room.code))!.game!.piles;
    room.guest.ws.close(1001, "reload");
    await room.host.next("peer-left");
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    const welcome = await back.next("welcome");
    expect(JSON.stringify(welcome)).not.toMatch(/stackedMaker|"rng"/);
    for (const p of before.slice(1)) if (p) expect(JSON.stringify(welcome)).not.toContain(p);
    expect((await maker(room.code))!.game!.piles).toEqual(before);
  });
});

describe("#74 P9 (the independent review): a reload in a new tab keeps the building's records", () => {
  it("both of you reload (a new tab replacing the old) in the lobby: round 1's piles, the hour's count and the memory stay", async () => {
    const room = await pickStacked();
    await alarms(room.code, 6);
    const before = (await maker(room.code))!;
    expect(Object.keys(before.first)).toHaveLength(3);
    const h2 = await joined(room.code, room.hostPerson, { seatKey: room.hostKey, name: "Alex" });
    await h2.next("welcome");
    await settle();
    const g2 = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    await g2.next("welcome");
    await settle();
    const after = (await maker(room.code))!;
    expect(after).not.toBeNull();
    expect(after.first).toEqual(before.first);
    expect(after.hour).toEqual(before.hour);
    expect(after.recent).toEqual(before.recent);
  });

  it("both reload mid-game, between rounds: the next round is still live (its pile was built)", async () => {
    const room = await pickStacked();
    await alarms(room.code, 6);
    await toSettings(room);
    await start(room, "normal");
    await buildAll(room.code);
    const h2 = await joined(room.code, room.hostPerson, { seatKey: room.hostKey, name: "Alex" });
    await h2.next("welcome");
    await settle();
    const g2 = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    await g2.next("welcome");
    await settle();
    const again = { ...room, host: h2, guest: g2 } as PairRoom;
    await quickRound(again, 0, "normal");
    expect(game(await roomBooth(room.code)).round!.from).toBe("live");
  });

  it("after you've both left and come back, a reload doesn't bring back a round 1 pile already shown (no repeat)", async () => {
    const room = await pickStacked();
    await alarms(room.code, 6);
    room.guest.ws.close(1001, "away");
    await room.host.next("peer-left");
    room.host.ws.close(1001, "away");
    await settle();
    const h2 = await joined(room.code, room.hostPerson, { seatKey: room.hostKey, name: "Alex" });
    await h2.next("welcome");
    const g2 = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    await g2.next("welcome");
    await settle();
    const back = { ...room, host: h2, guest: g2 } as PairRoom;
    await toSettings(back);
    const b = await start(back, "normal");
    const shown = encodePile(game(b.host).round!.pile as never);
    await buildAll(room.code);
    g2.ws.close(1001, "bye");
    await h2.next("peer-left");
    await settle();
    const h3 = await joined(room.code, room.hostPerson, { seatKey: room.hostKey, name: "Alex" });
    await h3.next("welcome");
    await settle();
    const after = (await maker(room.code))!;
    expect(after.first.normal).not.toBe(shown);
    expect(after.game).not.toBeNull();
  });
});

describe("#74 P4: nothing alike", () => {
  it("three games in a room: no round shows a pile the room showed in them before", async () => {
    const room = await pickStacked();
    await alarms(room.code, 6);
    await toSettings(room);
    const shown: string[] = [];
    for (let g = 0; g < 3; g++) {
      await start(room, "easy");
      const done = await wholeGame(room, "easy");
      for (const r of done.rounds) shown.push(JSON.stringify(r.pile));
      for (const who of [room.host, room.guest])
        who.send({ type: "set-ready", ready: true, layout: "4-cut", again: true });
      await untilBoth(room, (x) => game(x).screen === "settings");
      await alarms(room.code, 6);
    }
    expect(new Set(shown).size).toBe(30);
  }, 120_000);

  it("with every seed the same, a second game can't repeat the first: its piles are built again or come from the bank, never the same", async () => {
    const room = await pickStacked();
    // (After the room exists: every random number the same from here, so the same seeds make the same piles.)
    vi.spyOn(crypto, "getRandomValues").mockImplementation(((a: Uint32Array) =>
      a.fill(123_456_789)) as never);
    await alarms(room.code, 6);
    await toSettings(room);
    await start(room, "normal");
    const first = await wholeGame(room, "normal");
    for (const who of [room.host, room.guest])
      who.send({ type: "set-ready", ready: true, layout: "4-cut", again: true });
    await untilBoth(room, (x) => game(x).screen === "settings");
    await alarms(room.code, 6);
    await start(room, "normal");
    const second = await wholeGame(room, "normal", 30);
    const before = new Set(first.rounds.map((r) => JSON.stringify(r.pile)));
    for (const r of second.rounds) expect(before.has(JSON.stringify(r.pile))).toBe(false);
    // (And it stops trying: no alarm left for now.)
    const at = await alarmAt(room.code);
    expect(at === null || at > now).toBe(true);
  }, 60_000);

  it("the room remembers the last 30 piles shown, no more", async () => {
    const room = await pickStacked();
    await alarms(room.code, 6);
    await toSettings(room);
    for (let g = 0; g < 4; g++) {
      await start(room, "easy");
      await wholeGame(room, "easy");
      for (const who of [room.host, room.guest])
        who.send({ type: "set-ready", ready: true, layout: "4-cut", again: true });
      await untilBoth(room, (x) => game(x).screen === "settings");
      await alarms(room.code, 6);
    }
    expect((await maker(room.code))!.recent).toHaveLength(30);
  }, 120_000);
});

describe("#74 P5: slices that always fit", () => {
  it("no alarm does more than one slice: 12 checks on a 3 × 3 pile, 4 on a 4 × 4, 2 on a 5 × 5", async () => {
    const room = await pickStacked();
    const most: Record<number, number> = { 3: 0, 4: 0, 5: 0 };
    for (let i = 0; i < 6; i++) {
      if (!(await alarms(room.code, 1))) break;
      const s = (await maker(room.code))!.lastSlice;
      if (s) most[s.size] = Math.max(most[s.size]!, s.checks);
    }
    await toSettings(room);
    await start(room, "hard");
    for (let i = 0; i < 200; i++) {
      if (!(await alarms(room.code, 1))) break;
      const s = (await maker(room.code))!.lastSlice;
      if (s) most[s.size] = Math.max(most[s.size]!, s.checks);
      const at = await alarmAt(room.code);
      if (at === null || at > now) break;
    }
    expect(most[3]).toBeLessThanOrEqual(12);
    expect(most[4]).toBeLessThanOrEqual(4);
    expect(most[5]).toBeLessThanOrEqual(2);
    expect(most[5]).toBeGreaterThan(0);
  }, 30_000);

  it("a slice cut off twice (it started but never finished) gives its pile up: that round takes the bank", async () => {
    const room = await pickStacked();
    await alarms(room.code, 6);
    await toSettings(room);
    await start(room, "hard");
    // The room was building round 2's pile and was cut off twice in a row (each slice noted as started, never done).
    await editMaker(room.code, (m) => {
      m.job = stackedJob("hard", 1, 1);
      m.inFlight = 2;
    });
    await alarms(room.code, 1);
    expect((await maker(room.code))!.game!.piles[1]).toBe("x");
    await buildAll(room.code);
    await quickRound(room, 0, "hard");
    expect(game(await roomBooth(room.code)).round!.from).toBe("bank");
  });

  it("(the review) a slice that really throws, twice: the third alarm gives its pile up, no loop", async () => {
    const room = await pickStacked();
    await alarms(room.code, 6);
    await toSettings(room);
    await start(room, "hard");
    // Round 2's job, broken so the generator throws (a stand-in for the runtime cutting the slice off).
    await editMaker(room.code, (m) => {
      m.job = { ...stackedJob("hard", 1, 1), heights: [[]] };
      m.inFlight = 0;
    });
    const runAlarm = () =>
      runInDurableObject(roomStub(room.code), (instance) =>
        (instance as unknown as { alarm(): Promise<void> }).alarm(),
      );
    await expect(runAlarm()).rejects.toThrow();
    await expect(runAlarm()).rejects.toThrow();
    expect((await maker(room.code))!.inFlight).toBe(2);
    await runAlarm();
    expect((await maker(room.code))!.game!.piles[1]).toBe("x");
  });
});

describe("#74 P7 (the review): a bank pile isn't one shown lately", () => {
  it("with round 1's first 30 bank piles shown lately, the bank's lowest pick is the 31st", async () => {
    const room = await pickStacked();
    await alarms(room.code, 6);
    await toSettings(room);
    const bank = STACKED_SET.normal[0]!;
    // Round 1's piles all given up (so it takes the bank), and the room's memory full of the bank's first 30.
    await editMaker(room.code, (m) => {
      m.first = { easy: "x", normal: "x", hard: "x" };
      m.recent = bank.slice(0, 30).map((c) => stackedCodeFingerprint(c));
    });
    // (The room's random number the lowest: without the memory it would pick the bank's first pile.)
    vi.spyOn(crypto, "getRandomValues").mockImplementation(((a: Uint32Array) =>
      a.fill(0)) as never);
    const b = await start(room, "normal");
    const r = game(b.host).round!;
    expect(r.from).toBe("bank");
    expect(bank.indexOf(encodePile(r.pile as never))).toBe(30);
  });
});

describe("#74 P9: leaving, reloading, Again", () => {
  it("both leave mid-game: what's built is saved with the booth, and building carries on when someone is back", async () => {
    const room = await pickStacked();
    await alarms(room.code, 6);
    await toSettings(room);
    await start(room, "hard");
    await alarms(room.code, 3);
    const before = await maker(room.code);
    room.guest.ws.close(1001, "away");
    await room.host.next("peer-left");
    room.host.ws.close(1001, "away");
    await settle();
    const saved = await maker(room.code);
    expect(saved!.game).toEqual(before!.game);
    // Nobody here: no building (any alarm that goes off meanwhile builds nothing).
    await alarms(room.code, 5);
    expect(await maker(room.code)).toEqual(saved);
    const at = await alarmAt(room.code);
    expect(at === null || at > now).toBe(true);
    const back = await joined(room.code, room.hostPerson, { seatKey: room.hostKey, name: "Alex" });
    await back.next("welcome");
    await settle();
    await buildAll(room.code);
    const m = await maker(room.code);
    for (let i = 1; i < 10; i++) expect(m!.game!.piles[i]).toBeTruthy();
  });

  it("Again starts with round 1's pile, kept (built during the game)", async () => {
    const room = await pickStacked();
    await alarms(room.code, 6);
    await toSettings(room);
    await start(room, "easy");
    await wholeGame(room, "easy");
    await buildAll(room.code);
    expect((await maker(room.code))!.first.easy).toBeTruthy();
    for (const who of [room.host, room.guest])
      who.send({ type: "set-ready", ready: true, layout: "4-cut", again: true });
    await untilBoth(room, (x) => game(x).screen === "settings");
    const b = await start(room, "easy");
    expect(game(b.host).round!.from).toBe("live");
  }, 30_000);
});

describe("#74 P10: nothing a person does makes the room build more", () => {
  it("once round 1's are built, 200 presses of Ready, Not ready and the level start no building", async () => {
    const room = await pickStacked();
    await alarms(room.code, 6);
    await toSettings(room);
    await buildAll(room.code);
    const slices = (await maker(room.code))!.hour.slices;
    for (let i = 0; i < 50; i++) {
      later(600);
      ready(room.host, "normal", true);
      ready(room.host, "normal", false);
      setLevel(room.guest, i % 2 ? "hard" : "easy");
      setLevel(room.guest, "normal");
    }
    await settle();
    const at = await alarmAt(room.code);
    expect(at === null || at > now).toBe(true);
    await alarms(room.code, 5);
    expect((await maker(room.code))!.hour.slices).toBe(slices);
  });

  it("the 1,000th slice in an hour is built; the 1,001st isn't (rounds take the bank); after the hour it builds again", async () => {
    const room = await pickStacked();
    await alarms(room.code, 6);
    await toSettings(room);
    await start(room, "normal");
    await editMaker(room.code, (m) => {
      m.hour = { slices: 999, resetAt: now + 3_600_000 };
    });
    await alarms(room.code, 1);
    expect((await maker(room.code))!.hour.slices).toBe(1000);
    const at = await alarmAt(room.code);
    expect(at === null || at > now).toBe(true);
    await alarms(room.code, 3);
    expect((await maker(room.code))!.hour.slices).toBe(1000);
    later(3_600_000);
    setLevel(room.host, "easy"); // (any message: the room looks again)
    lock(room.host, 0, 1, 0);
    await settle();
    expect(await alarms(room.code, 1)).toBe(1);
    expect((await maker(room.code))!.hour.slices).toBe(1);
  });
});

describe("#74 P11: a game's cost has a ceiling", () => {
  it.each([
    ["hard", 50],
    ["normal", 35],
    ["easy", 35],
  ] as const)(
    "a whole %s game adds at most %i alarms",
    async (level, most) => {
      const room = await pickStacked();
      await alarms(room.code, 6);
      await toSettings(room);
      let sets = 0;
      await runInDurableObject(roomStub(room.code), async (_i, state) => {
        const original = state.storage.setAlarm.bind(state.storage);
        vi.spyOn(state.storage, "setAlarm").mockImplementation((async (...a: unknown[]) => {
          sets++;
          return original(...(a as [number]));
        }) as never);
      });
      await start(room, level);
      for (let i = 0; i < 10; i++) {
        await buildAll(room.code);
        await quickRound(room, i, level, i === 9);
      }
      await buildAll(room.code);
      expect(sets).toBeLessThanOrEqual(most);
    },
    30_000,
  );

  it("the building's records stay small: under 2,000 bytes at their largest", async () => {
    const room = await pickStacked();
    await alarms(room.code, 6);
    await toSettings(room);
    await start(room, "hard");
    await alarms(room.code, 2);
    const m = (await maker(room.code))!;
    expect(m).toBeDefined();
    const full = worstMaker();
    expect(new TextEncoder().encode(JSON.stringify(full)).byteLength).toBeLessThan(2000);
  });
});

describe("#74 P13: past the brake, no building", () => {
  it("with the brake on (the day's rows written at 90%), no building alarm is set and every round takes the bank", async () => {
    // (A day of its own, so no other test's figures are in the brake's memory.)
    now = Date.UTC(2031, 5, 1 + Math.floor(Math.random() * 1000), 12, 0, 0);
    const room = await pickStacked();
    // The room's own copy of the brake reads Cloudflare's figures: the rows written are at 95% of 100,000.
    vi.spyOn(globalThis, "fetch").mockImplementation((async () =>
      Response.json({
        data: {
          viewer: {
            accounts: [
              {
                workers: [{ sum: { requests: 10 } }],
                objects: [{ sum: { requests: 10 } }],
                periodic: [{ sum: { activeTime: 1, rowsWritten: 95_000 } }],
              },
            ],
          },
        },
      })) as never);
    await runInDurableObject(roomStub(room.code), async (instance) => {
      (instance as unknown as { env: Env }).env = {
        ...env,
        CF_ANALYTICS_TOKEN: "test-token",
        CF_ACCOUNT_ID: "test-account",
      } as Env;
    });
    await alarms(room.code, 6);
    await toSettings(room);
    await start(room, "normal");
    const done = await wholeGame(room, "normal");
    expect(done.rounds.every((r) => r.from === "bank")).toBe(true);
    expect((await maker(room.code))?.hour.slices ?? 0).toBe(0);
    // No building alarm: none set for now.
    const at = await alarmAt(room.code);
    expect(at === null || at > now).toBe(true);
    // Off again (the next read, over 5 minutes later, says 1%): building starts again.
    vi.spyOn(globalThis, "fetch").mockImplementation((async () =>
      Response.json({
        data: {
          viewer: {
            accounts: [
              {
                workers: [{ sum: { requests: 10 } }],
                objects: [{ sum: { requests: 10 } }],
                periodic: [{ sum: { activeTime: 1, rowsWritten: 1_000 } }],
              },
            ],
          },
        },
      })) as never);
    later(6 * 60_000);
    for (const who of [room.host, room.guest])
      who.send({ type: "set-ready", ready: true, layout: "4-cut", again: true });
    await settle();
    expect(await alarms(room.code, 3)).toBeGreaterThan(0);
    expect((await maker(room.code))!.hour.slices).toBeGreaterThan(0);
  }, 30_000);

  it("(the review) while the brake is on, messages don't ask Cloudflare's figures or log the brake each time", async () => {
    now = Date.UTC(2031, 5, 1 + Math.floor(Math.random() * 1000), 12, 0, 0);
    const room = await pickStacked();
    const reads = vi.spyOn(globalThis, "fetch").mockImplementation((async () =>
      Response.json({
        data: {
          viewer: {
            accounts: [
              {
                workers: [{ sum: { requests: 10 } }],
                objects: [{ sum: { requests: 10 } }],
                periodic: [{ sum: { activeTime: 1, rowsWritten: 95_000 } }],
              },
            ],
          },
        },
      })) as never);
    const logs = vi.spyOn(console, "log");
    await runInDurableObject(roomStub(room.code), async (instance) => {
      (instance as unknown as { env: Env }).env = {
        ...env,
        CF_ANALYTICS_TOKEN: "test-token",
        CF_ACCOUNT_ID: "test-account",
      } as Env;
    });
    for (let i = 0; i < 40; i++) {
      setLevel(room.host, i % 2 ? "easy" : "hard");
      later(100);
    }
    await settle();
    await settle();
    const figures = reads.mock.calls.filter((c) => String(c[0]).includes("graphql"));
    expect(figures.length).toBeLessThanOrEqual(1);
    const brakeLogs = logs.mock.calls.filter((c) => String(c[0]).includes("brakeAt"));
    expect(brakeLogs.length).toBeLessThanOrEqual(2);
  }, 30_000);
});
