import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { activityRules } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joined, mockTurnstile, roomWithHost, type PairRoom } from "./helpers";

/**
 * #59 Suit Yourself, the room as the referee (written from docs/specs/59-suit-yourself.md before the code). The
 * clock is faked. The game is still Coming soon until part 3, so most tests pretend it's available, as it will be.
 * The numbers are the spec's: 52 cards, fewer than 10, 30 s + 1 s, 5.5 s for the opening, 2 time-outs.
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
const later = (ms: number) => {
  now += ms;
};
type Socket = PairRoom["host"];
type Role = "host" | "guest";
type Booth = Extract<Socket["messages"][number], { type: "booth" }>["booth"];
// (The game's part of the booth, read loosely so these tests don't lean on the code's types.)
type Game = {
  game: number;
  deck: string[];
  left: number;
  run: string[];
  usedTop: string | null;
  turn: Role;
  starter: Role;
  rebuttal: Role | null;
  picks: number;
  last: {
    by: Role;
    guess: string;
    card: string;
    verdict: "right" | "wrong" | "free";
    timedOut: boolean;
  } | null;
  timer: { startsAt: number; pausedAt: number | null } | null;
  paused: boolean;
  outcome: Role | "draw" | null;
  shuffles: number;
};
const game = (b: Booth) => (b as unknown as { suitYourself: Game }).suitYourself;

const pretendAvailable = () =>
  vi
    .spyOn(activityRules, "availableIds")
    .mockReturnValue(["photobooth", "colour-match", "suit-yourself"] as never);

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
/** Sets the room's next cards (the rest of its deck after them), in every connection's copy. A test's setup only. */
async function rig(code: string, next: string[], left?: number) {
  await runInDurableObject(roomStub(code), async (_i, state) => {
    for (const ws of state.getWebSockets()) {
      const a = ws.deserializeAttachment() as { booth?: Booth };
      if (!a.booth) continue;
      const g = game(a.booth);
      const rest = g.deck.filter((c) => !next.includes(c));
      const deck = [...next, ...rest].slice(0, left ?? 52);
      ws.serializeAttachment({
        ...a,
        booth: { ...a.booth, suitYourself: { ...g, deck, left: deck.length } },
      });
    }
  });
}
const alarmAt = (code: string) =>
  runInDurableObject(roomStub(code), (_i, state) => state.storage.getAlarm());

const sockets = (room: PairRoom) => ({ host: room.host, guest: room.guest });
/**
 * From here on the room's random numbers are all 0, so a time-out picks each trial's first choice (red, higher…):
 * with rigged cards, which way it goes is then known (otherwise a random miss would pass the turn).
 */
const zeroRandom = () =>
  vi.spyOn(crypto, "getRandomValues").mockImplementation(((a: Uint32Array) => a.fill(0)) as never);
const pickMsg = (seq: number, guess: string) => ({ type: "suit-pick", seq, guess });

/** A pair in the lobby who both pick Suit Yourself and press Ready: the first game has started. */
async function playing(): Promise<{ room: PairRoom; g: Game }> {
  pretendAvailable();
  const room = await roomWithHost({ guest: true, lobby: true });
  for (const who of [room.host, room.guest])
    who.send({ type: "set-activity", activity: "suit-yourself" });
  await untilBoth(
    room,
    (b) => b.picks.host === "suit-yourself" && b.picks.guest === "suit-yourself",
  );
  for (const who of [room.host, room.guest])
    who.send({ type: "set-ready", ready: true, layout: "4-cut", activity: "suit-yourself" });
  const both = await untilBoth(room, (b) => b.step === ("suit-yourself" as never));
  return { room, g: game(both.host) };
}
/** Whoever's turn it is picks `guess`, once the pick is open; resolves with both browsers' copies after it. */
async function pickNow(room: PairRoom, guess: string) {
  const g = game(await roomBooth(room.code));
  if (g.timer && now < g.timer.startsAt) now = g.timer.startsAt;
  sockets(room)[g.turn].send(pickMsg(g.picks, guess));
  return untilBoth(room, (b) => game(b).picks === g.picks + 1);
}

describe("#59 part 1: off until it's finished", () => {
  it("live (#62 P19): the lobby can pick Suit Yourself (was Coming soon until part 3)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send({ type: "set-activity", activity: "suit-yourself" });
    for (;;) if ((await room.host.next("booth")).booth.picks.host === "suit-yourself") break;
  });
});

describe("#59 P1: one real deck, kept by the room", () => {
  it("both Ready: the game starts with a fresh shuffled deck of 52 different cards", async () => {
    const { room, g } = await playing();
    expect(g.game).toBe(1);
    expect(g.left).toBe(52);
    expect(g.run).toEqual([]);
    const own = game(await roomBooth(room.code));
    expect(own.deck).toHaveLength(52);
    expect(new Set(own.deck).size).toBe(52);
  });

  it("attack: the deck's order never reaches a browser, in any message, all game long", async () => {
    const { room } = await playing();
    // (Six black cards, each guessed red: every pick misses and the turn passes, so the game can't end before the
    // sixth. With a shuffled deck it sometimes did, the next pick was refused and the test hung: #82's CI, 1 in 25
    // here. The rest of the deck stays shuffled and hidden, which is what's checked.)
    await rig(room.code, ["2c", "3s", "4c", "5s", "6c", "7s"]);
    for (let i = 0; i < 6; i++) await pickNow(room, "red");
    const own = game(await roomBooth(room.code));
    for (const who of [room.host, room.guest]) {
      const text = JSON.stringify(who.messages);
      // Every copy sent says the deck is empty…
      for (const m of who.messages) if (m.type === "booth") expect(game(m.booth).deck).toEqual([]);
      // …and no undrawn card appears anywhere.
      for (const c of own.deck) expect(text).not.toContain(`"${c}"`);
    }
  });

  it("a pick draws the room's next card, and both see the same card", async () => {
    const { room } = await playing();
    const next = game(await roomBooth(room.code)).deck[0]!;
    const after = await pickNow(room, "red");
    expect(game(after.host).last!.card).toBe(next);
    expect(game(after.guest).last!.card).toBe(next);
    expect(game(after.host).left).toBe(51);
  });

  it("two games in a row get different shuffles", async () => {
    const a = game(await roomBooth((await playing()).room.code)).deck;
    const b = game(await roomBooth((await playing()).room.code)).deck;
    expect(a).not.toEqual(b);
  });
});

describe("#59 P2, P3: the trials, refereed", () => {
  it("right: the card stays in the run, the same person carries on", async () => {
    const { room, g } = await playing();
    await rig(room.code, ["5h"]);
    const after = await pickNow(room, "red");
    expect(game(after.host).run).toEqual(["5h"]);
    expect(game(after.host).turn).toBe(g.turn);
    expect(game(after.host).last!.verdict).toBe("right");
  });

  it("wrong: the run goes, it's the other's turn", async () => {
    const { room, g } = await playing();
    await rig(room.code, ["5c"]);
    const after = await pickNow(room, "red");
    expect(game(after.host).run).toEqual([]);
    expect(game(after.host).turn).not.toBe(g.turn);
    expect(game(after.host).usedTop).toBe("5c");
  });

  it("a free pass: the same trial again with the next card", async () => {
    const { room } = await playing();
    await rig(room.code, ["7h", "7c"]);
    await pickNow(room, "red");
    const after = await pickNow(room, "higher");
    expect(game(after.host).last!.verdict).toBe("free");
    expect(game(after.host).run).toEqual(["7h"]);
  });

  it("attack: the person whose turn it isn't can't pick (refused out loud, nothing changes)", async () => {
    const { room, g } = await playing();
    now = g.timer!.startsAt;
    const notTurn = g.turn === "host" ? room.guest : room.host;
    notTurn.send(pickMsg(0, "red"));
    expect((await notTurn.next("error")).code).toBe("not-allowed");
    expect(game(await roomBooth(room.code)).picks).toBe(0);
  });

  it("attack: a choice that isn't this trial's, or a repeated pick, is refused", async () => {
    const { room, g } = await playing();
    now = g.timer!.startsAt;
    const mine = sockets(room)[g.turn];
    mine.send(pickMsg(0, "higher"));
    expect((await mine.next("error")).code).toBe("not-allowed");
    await pickNow(room, "red");
    mine.send(pickMsg(0, "black"));
    // (Whoever's turn it is now, the old pick number doesn't count.)
    const after = game(await roomBooth(room.code));
    expect(after.picks).toBe(1);
  });

  it("attack: a malformed pick is a bad message", async () => {
    const { room, g } = await playing();
    sockets(room)[g.turn].send({ type: "suit-pick", seq: 0, guess: "joker" });
    expect((await sockets(room)[g.turn].next("error")).code).toBe("bad-message");
  });

  it("attack: not during the opening (more than 1 s before the first 30 s start)", async () => {
    const { room, g } = await playing();
    now = g.timer!.startsAt - 1001;
    sockets(room)[g.turn].send(pickMsg(0, "red"));
    expect((await sockets(room)[g.turn].next("error")).code).toBe("not-allowed");
  });

  it("attack: not outside the game (the photobooth's steps, the lobby)", async () => {
    pretendAvailable();
    const room = await roomWithHost({ guest: true });
    room.host.send(pickMsg(0, "red"));
    expect((await room.host.next("error")).code).toBe("not-allowed");
  });

  it("many at once: two tabs sending the same pick count once", async () => {
    const { room, g } = await playing();
    now = g.timer!.startsAt;
    sockets(room)[g.turn].send(pickMsg(0, "red"));
    sockets(room)[g.turn].send(pickMsg(0, "red"));
    await until(room.host, (b) => game(b).picks === 1);
    expect(game(await roomBooth(room.code)).picks).toBe(1);
  });
});

describe("#59 P4: shuffling only when it must", () => {
  it("9 left when a turn starts: all 52 back, shuffled; the browsers see it happened", async () => {
    const { room } = await playing();
    await rig(room.code, ["5c"], 10);
    const after = await pickNow(room, "red"); // a miss: 9 left for the next turn
    expect(game(after.host).shuffles).toBe(1);
    expect(game(after.host).left).toBe(52);
    expect(game(await roomBooth(room.code)).deck).toHaveLength(52);
  });

  it("10 left: no shuffle", async () => {
    const { room } = await playing();
    await rig(room.code, ["5c"], 11);
    const after = await pickNow(room, "red");
    expect(game(after.host).shuffles).toBe(0);
    expect(game(after.host).left).toBe(10);
  });
});

describe("#59 P5, P6, P9: the end, and again", () => {
  const STREAK = ["5h", "9c", "7s", "2d"];
  async function finish(room: PairRoom) {
    for (const guess of ["red", "higher", "between", "diamonds"]) await pickNow(room, guess);
  }

  it("the starter finishes: the rebuttal; the rebuttal misses: the starter wins", async () => {
    const { room, g } = await playing();
    await rig(room.code, STREAK);
    await finish(room);
    const mid = game(await roomBooth(room.code));
    expect(mid.rebuttal).not.toBe(g.starter);
    expect(mid.outcome).toBeNull();
    await rig(room.code, ["4c"]);
    const end = await pickNow(room, "red");
    expect(game(end.host).outcome).toBe(g.starter);
  });

  it("Again (both): a new game, a fresh deck, the loser starts", async () => {
    const { room, g } = await playing();
    await rig(room.code, STREAK);
    await finish(room);
    await rig(room.code, ["4c"]);
    await pickNow(room, "red");
    for (const who of [room.host, room.guest])
      who.send({ type: "set-ready", ready: true, layout: "4-cut", again: true });
    const next = await untilBoth(room, (b) => game(b)?.game === 2);
    const loser: Role = g.starter === "host" ? "guest" : "host";
    expect(game(next.host).starter).toBe(loser);
    expect(game(next.host).turn).toBe(loser);
    expect(game(next.host).left).toBe(52);
    expect(game(next.host).outcome).toBeNull();
  });

  it("Lobby (both): back to the lobby, the game gone", async () => {
    const { room } = await playing();
    await rig(room.code, STREAK);
    await finish(room);
    await rig(room.code, ["4c"]);
    await pickNow(room, "red");
    for (const who of [room.host, room.guest])
      who.send({ type: "set-ready", ready: true, layout: "4-cut", lobby: true });
    const back = await untilBoth(room, (b) => b.step === "lobby");
    expect((back.host as unknown as { suitYourself: unknown }).suitYourself).toBeNull();
  });

  it("attack: Again or Lobby mid-game does nothing", async () => {
    const { room } = await playing();
    room.host.send({ type: "set-ready", ready: true, layout: "4-cut", again: true });
    room.guest.send({ type: "set-ready", ready: true, layout: "4-cut", again: true });
    await pickNow(room, "red");
    const b = await roomBooth(room.code);
    expect(game(b).game).toBe(1);
    expect(b.ready).toEqual({ host: false, guest: false });
  });
});

describe("#59 P7: 30 seconds a pick, on the room's clock", () => {
  it("the room's alarm is set for 1 s after the pick's time is up", async () => {
    const { room, g } = await playing();
    const due = g.timer!.startsAt + 30_000 + 1000;
    // (The room may have an earlier alarm of its own; alarms are only ever moved earlier, never past the pick's.)
    expect(await alarmAt(room.code)).toBeLessThanOrEqual(due);
    // Once that one has gone off, the next is exactly the pick's.
    now = g.timer!.startsAt;
    await runDurableObjectAlarm(roomStub(room.code));
    expect(await alarmAt(room.code)).toBe(due);
  });

  it("time's up: the room picks at random for them, and both are told", async () => {
    const { room, g } = await playing();
    now = g.timer!.startsAt + 31_000;
    await runDurableObjectAlarm(roomStub(room.code));
    const after = await until(room.host, (b) => game(b).picks === 1);
    expect(game(after).last!.timedOut).toBe(true);
    expect(game(after).last!.by).toBe(g.turn);
    expect(["red", "black"]).toContain(game(after).last!.guess);
  });

  it("not before then", async () => {
    const { room, g } = await playing();
    now = g.timer!.startsAt + 30_999;
    await runDurableObjectAlarm(roomStub(room.code));
    expect(game(await roomBooth(room.code)).picks).toBe(0);
  });

  it("nobody there: after 2 time-outs in a row the game pauses, and sets no more alarms for it", async () => {
    const { room } = await playing();
    await rig(room.code, ["5h", "9c"]);
    zeroRandom(); // (red on 5h, higher on 9c: both right, so both time-outs are the same person's)
    for (let i = 0; i < 2; i++) {
      const g = game(await roomBooth(room.code));
      now = g.timer!.startsAt + 31_000;
      await runDurableObjectAlarm(roomStub(room.code));
      await until(room.host, (b) => game(b).picks === i + 1);
    }
    const paused = game(await roomBooth(room.code));
    expect(paused.paused).toBe(true);
    expect(paused.timer).toBeNull();
    const alarm = await alarmAt(room.code);
    // (Only the room's own far-off alarms are left, not one every 30 s.)
    expect(alarm === null || alarm > now + 60_000).toBe(true);
  });

  it("Continue (either of you): it carries on, with a fresh 30 s", async () => {
    const { room } = await playing();
    await rig(room.code, ["5h", "9c"]);
    zeroRandom(); // (red on 5h, higher on 9c: both right, so both time-outs are the same person's)
    for (let i = 0; i < 2; i++) {
      const g = game(await roomBooth(room.code));
      now = g.timer!.startsAt + 31_000;
      await runDurableObjectAlarm(roomStub(room.code));
      await until(room.host, (b) => game(b).picks === i + 1);
    }
    room.guest.send({ type: "suit-continue" });
    const on = await until(room.host, (b) => !game(b).paused);
    expect(game(on).timer!.startsAt).toBe(now);
  });
});

describe("#59 P8: partner away, or a reload", () => {
  it("the clock stands still while they're away; picks wait", async () => {
    const { room, g } = await playing();
    now = g.timer!.startsAt + 5000;
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    const paused = await until(room.host, (b) => game(b).timer?.pausedAt !== null);
    expect(game(paused).timer!.pausedAt).toBe(now);
    later(120_000);
    await runDurableObjectAlarm(roomStub(room.code));
    expect(game(await roomBooth(room.code)).picks).toBe(0);
  });

  it("coming back: everything as it was, the clock carries on where it stood", async () => {
    const { room, g } = await playing();
    await rig(room.code, ["5h"]);
    await pickNow(room, "red");
    const before = game(await roomBooth(room.code));
    later(500);
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    later(20_000);
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    const welcome = await back.next("welcome");
    const w = game(welcome.booth);
    expect(welcome.booth.step).toBe("suit-yourself");
    expect(w.run).toEqual(["5h"]);
    expect(w.turn).toBe(before.turn);
    expect(w.left).toBe(before.left);
    expect(w.deck).toEqual([]);
    const resumed = await until(room.host, (b) => game(b).timer?.pausedAt === null);
    expect(game(resumed).timer!.startsAt).toBe(before.timer!.startsAt + 20_000);
    void g;
  });
});

describe("#59: cost (the 5 questions)", () => {
  it("the largest game, with the longest names, fits each connection's record", async () => {
    const { room } = await playing();
    const long = "😀".repeat(24);
    await runInDurableObject(roomStub(room.code), async (_i, state) => {
      const ws = state.getWebSockets().find((w) => w.readyState === WebSocket.OPEN)!;
      const a = ws.deserializeAttachment() as { booth: Booth } & Record<string, unknown>;
      const big = 9_999_999_999_999;
      const worst = {
        ...a,
        name: long,
        booth: {
          ...a.booth,
          names: { host: long, guest: long },
          suitYourself: {
            ...game(a.booth),
            game: big,
            picks: big,
            shuffles: big,
            usedCount: 52,
            usedTop: "10h",
            run: ["10h", "10d", "10c"],
            last: {
              by: "guest",
              trial: 3,
              guess: "diamonds",
              card: "10s",
              verdict: "wrong",
              timedOut: true,
            },
            timer: { startsAt: big, pausedAt: big },
          },
        },
      };
      expect(new TextEncoder().encode(JSON.stringify(worst)).byteLength).toBeLessThan(8000);
      expect(() => ws.serializeAttachment(worst)).not.toThrow();
      ws.serializeAttachment(a);
    });
  });

  it("a pick costs at most one storage write (its alarm), and no saves", async () => {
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
    await rig(room.code, ["5h"]);
    await pickNow(room, "red");
    expect(writes.filter((w) => w !== "setAlarm")).toEqual([]);
    expect(writes.filter((w) => w === "setAlarm").length).toBeLessThanOrEqual(1);
  });
});

describe("#59 review (independent review, part 1)", () => {
  /** Two time-outs in a row by whoever's turn it is (red on 5h, higher on 9c): the game pauses. */
  async function pausedGame() {
    const { room } = await playing();
    await rig(room.code, ["5h", "9c"]);
    zeroRandom();
    for (let i = 0; i < 2; i++) {
      const g = game(await roomBooth(room.code));
      now = g.timer!.startsAt + 31_000;
      await runDurableObjectAlarm(roomStub(room.code));
      await until(room.host, (b) => game(b).picks === i + 1);
    }
    expect(game(await roomBooth(room.code)).paused).toBe(true);
    return room;
  }

  it("M1: Continue while your partner's away: the clock stands still until they're back, then the full 30 s", async () => {
    const room = await pausedGame();
    room.guest.ws.close(1001, "wifi");
    await room.host.next("peer-left");
    room.host.send({ type: "suit-continue" });
    const on = await until(room.host, (b) => !game(b).paused);
    expect(game(on).timer!.pausedAt).toBe(now);
    // Long after: nothing picked for anyone while they're away.
    later(120_000);
    room.host.send({ type: "set-time", offset: 120 }); // (the host is still here: heard from)
    await until(room.host, (b) => b.times.host === 120);
    await runDurableObjectAlarm(roomStub(room.code));
    expect(game(await roomBooth(room.code)).picks).toBe(2);
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    await back.next("welcome");
    const resumed = await until(room.host, (b) => game(b).timer?.pausedAt === null);
    expect(game(resumed).timer!.startsAt).toBe(now);
  });

  it("M1: your partner silent at time's up: let go, the clock stands still, and back they still have their time", async () => {
    const { room, g } = await playing();
    // The guest's connection goes quiet without closing (a phone that lost signal); the host keeps talking.
    now = g.timer!.startsAt + 31_000 + 90_000;
    room.host.send({ type: "set-time", offset: 60 });
    await until(room.host, (b) => b.times.host === 60);
    await runDurableObjectAlarm(roomStub(room.code));
    // Not a random pick for them: the clock stands still instead.
    const own = game(await roomBooth(room.code));
    expect(own.picks).toBe(0);
    expect(own.timer!.pausedAt).not.toBeNull();
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    await back.next("welcome");
    const resumed = await until(room.host, (b) => game(b).timer?.pausedAt === null);
    // The pick isn't already over when they're back (no instant time-out).
    expect(game(resumed).timer!.startsAt + 30_000 + 1000).toBeGreaterThan(now);
  });

  it("P5: who starts the first game is random: either of you", async () => {
    const starters = new Set<string>();
    for (const bit of [0, 1]) {
      pretendAvailable();
      const room = await roomWithHost({ guest: true, lobby: true });
      for (const who of [room.host, room.guest])
        who.send({ type: "set-activity", activity: "suit-yourself" });
      await untilBoth(
        room,
        (b) => b.picks.host === "suit-yourself" && b.picks.guest === "suit-yourself",
      );
      const spy = vi
        .spyOn(crypto, "getRandomValues")
        .mockImplementation(((a: Uint32Array) => a.fill(bit)) as never);
      for (const who of [room.host, room.guest])
        who.send({ type: "set-ready", ready: true, layout: "4-cut", activity: "suit-yourself" });
      const b = await until(room.host, (x) => x.step === ("suit-yourself" as never));
      spy.mockRestore();
      starters.add(game(b).starter);
    }
    expect(starters).toEqual(new Set(["host", "guest"]));
  });

  it("P6: the rebuttal finishes too: a draw (through the room)", async () => {
    const { room } = await playing();
    await rig(room.code, ["5h", "9c", "7s", "2d"]);
    for (const guess of ["red", "higher", "between", "diamonds"]) await pickNow(room, guess);
    await rig(room.code, ["6h", "Qc", "8s", "3d"]);
    for (const guess of ["red", "higher", "between", "diamonds"]) await pickNow(room, guess);
    expect(game(await roomBooth(room.code)).outcome).toBe("draw");
  });

  it("P6: whoever went second finishes: they win at once (through the room)", async () => {
    const { room, g } = await playing();
    await rig(room.code, ["5c"]);
    await pickNow(room, "red"); // the starter misses
    await rig(room.code, ["5h", "9c", "7s", "2d"]);
    for (const guess of ["red", "higher", "between", "diamonds"]) await pickNow(room, guess);
    expect(game(await roomBooth(room.code)).outcome).toBe(g.starter === "host" ? "guest" : "host");
  });
});
