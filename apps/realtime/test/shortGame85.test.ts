import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { generateDeviceId, type ServerMessage } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joined, mockTurnstile, newIp, ORIGIN } from "./helpers";

/**
 * #85 P15: a test-only 2-round Stacked game (tests written from docs/specs/85-two-speed-ci.md before the code), so the
 * browser tests' Stacked smoke reaches who won without playing all 10 rounds in every browser. Honoured exactly when
 * the fast clock is: the server has E2E_FAST_CLOCK=true and is reached at a loopback address, and the room is fast.
 * Anything else plays 10, with nothing said. The room is played over its sockets on a pretend clock.
 */
const FAST = 4;
const LOOPBACK = "http://127.0.0.1:8788";
const REAL_SITE = "https://magnolia-realtime.oncf.workers.dev";
const TEST_SERVER = { E2E_FAST_CLOCK: "true" };

let now = 0;
beforeEach(() => {
  mockTurnstile(true);
  // (A year ahead, as stacked68's: the room's alarms for "now" never go off by themselves on the real clock.)
  now = Date.now() + 365 * 24 * 3_600_000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
});
afterEach(() => {
  vi.restoreAllMocks();
});
const later = (ms: number) => {
  now += ms;
};

const roomStub = (code: string) => env.ROOMS.get(env.ROOMS.idFromName(code));
type Socket = Awaited<ReturnType<typeof joined>>;
type Booth = Extract<ServerMessage, { type: "booth" }>["booth"];
type Game = {
  screen: "settings" | "round" | "reveal" | "end";
  round: { pile: { heights: number[][] } } | null;
  rounds: unknown[];
};
const game = (b: Booth) => (b as unknown as { stacked: Game | null }).stacked!;

async function until(who: Socket, ok: (b: Booth) => boolean): Promise<Booth> {
  for (;;) {
    const msg = await who.next("booth");
    if (ok(msg.booth)) return msg.booth;
  }
}

/** Makes a room through the Worker at `base`, with some of its settings swapped, asking with `body`. */
async function make(base: string, vars: Record<string, string | undefined>, body: object) {
  const { default: worker } = await import("../src/index");
  const host = { deviceId: generateDeviceId(), ip: newIp() };
  const res = await worker.fetch(
    new Request(`${base}/rooms`, {
      method: "POST",
      headers: { Origin: ORIGIN, "CF-Connecting-IP": host.ip, "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: host.deviceId, turnstileToken: "valid-token", ...body }),
    }) as Request<unknown, IncomingRequestCfProperties>,
    { ...env, ...vars } as Env,
  );
  expect(res.status).toBe(201);
  const made = (await res.json()) as { code: string; seatKey: string };
  return { code: made.code, hostKey: made.seatKey, host };
}

/** Runs the room's alarms that are due (#74: building piles chains alarms for "now"). */
async function buildAll(code: string) {
  for (let i = 0; i < 300; i++) {
    const at = await runInDurableObject(roomStub(code), (_i, s) => s.storage.getAlarm());
    if (at === null || at > now) return;
    await runDurableObjectAlarm(roomStub(code));
  }
}

/** Both seated, both on Stacked, both Ready on Easy: the first round. */
async function playing(made: Awaited<ReturnType<typeof make>>) {
  const a = await joined(made.code, made.host, { seatKey: made.hostKey, name: "Alex" });
  const b = await joined(made.code, { deviceId: generateDeviceId(), ip: newIp() }, { name: "Sam" });
  for (const who of [a, b]) who.send({ type: "set-activity", activity: "stacked" } as never);
  for (const who of [a, b]) await until(who, (x) => x.picks.guest === ("stacked" as never));
  for (const who of [a, b])
    who.send({ type: "set-ready", ready: true, layout: "4-cut", activity: "stacked" } as never);
  for (const who of [a, b]) await until(who, (x) => x.step === ("stacked" as never));
  for (const who of [a, b]) who.send({ type: "set-stacked-settings", level: "easy" } as never);
  for (const who of [a, b])
    await until(
      who,
      (x) =>
        (game(x) as unknown as { picks: { guest: { level: string } } }).picks.guest.level ===
        "easy",
    );
  for (const who of [a, b])
    who.send({
      type: "set-ready",
      ready: true,
      layout: "4-cut",
      stacked: { level: "easy" },
    } as never);
  const started = await until(a, (x) => game(x).screen === "round");
  await buildAll(made.code);
  return { a, b, started };
}

/** Plays round `index` (both lock in, well inside the time, on any clock) to its reveal or who won. */
async function playRound(a: Socket, b: Socket, code: string, index: number): Promise<Booth> {
  // (12 s of real time: past the 3-2-1 and the pile at real speed, and inside the 60 s to count at 4× (48 s of game
  // time); 20 s would be 80 s of game time, past it.)
  later(12_000);
  for (const who of [a, b])
    who.send({ type: "stacked-lock", round: index, count: 3, ms: 2000 } as never);
  const done = await until(a, (x) => game(x).rounds.length === index + 1);
  await buildAll(code);
  return done;
}
async function next(a: Socket, b: Socket, index: number) {
  for (const who of [a, b])
    who.send({ type: "set-ready", ready: true, layout: "4-cut", round: index });
  await until(a, (x) => game(x).screen === "round" && game(x).rounds.length === index + 1);
}

/** Plays rounds until the room says who won; returns how many it took (at most 10). */
async function toWhoWon(made: Awaited<ReturnType<typeof make>>) {
  const { a, b } = await playing(made);
  for (let i = 0; i < 10; i++) {
    const after = await playRound(a, b, made.code, i);
    if (game(after).screen === "end") return i + 1;
    expect(game(after).screen).toBe("reveal");
    await next(a, b, i);
  }
  throw new Error("no who won after 10 rounds");
}

describe("#85 P15: a fast test room can ask for a 2-round Stacked game", () => {
  it("positive: on a test server on this machine, a fast room that asks for 2 rounds reaches who won after 2", async () => {
    const made = await make(LOOPBACK, TEST_SERVER, { clock: FAST, stackedRounds: 2 });
    expect(await toWhoWon(made)).toBe(2);
  });

  it("negative: a fast room that doesn't ask plays 10", async () => {
    const made = await make(LOOPBACK, TEST_SERVER, { clock: FAST });
    expect(await toWhoWon(made)).toBe(10);
  });

  it("negative: asking for 2 rounds without the fast clock: 10 (only a fast test room can be short)", async () => {
    const made = await make(LOOPBACK, TEST_SERVER, { stackedRounds: 2 });
    expect(await toWhoWon(made)).toBe(10);
  });

  it("attack: the real site (not a loopback address) plays 10, whatever is asked", async () => {
    const made = await make(REAL_SITE, TEST_SERVER, { clock: FAST, stackedRounds: 2 });
    expect(await toWhoWon(made)).toBe(10);
  });

  it("attack: a server without the test setting plays 10, whatever is asked", async () => {
    for (const vars of [{}, { E2E_FAST_CLOCK: "1" }]) {
      const made = await make(LOOPBACK, vars, { clock: FAST, stackedRounds: 2 });
      expect(await toWhoWon(made)).toBe(10);
    }
  });

  it.each([0, 1, 3, 11, "2", 2.5])(
    "boundary: only 2 is taken: %j plays 10",
    async (asked) => {
      const made = await make(LOOPBACK, TEST_SERVER, { clock: FAST, stackedRounds: asked });
      expect(await toWhoWon(made)).toBe(10);
    },
    30_000,
  );

  it("a short game's second game (Again) is short too; the room keeps the count for its whole life", async () => {
    const made = await make(LOOPBACK, TEST_SERVER, { clock: FAST, stackedRounds: 2 });
    const { a, b } = await playing(made);
    await playRound(a, b, made.code, 0);
    await next(a, b, 0);
    expect(game(await playRound(a, b, made.code, 1)).screen).toBe("end");
    for (const who of [a, b])
      who.send({ type: "set-ready", ready: true, layout: "4-cut", again: true });
    await until(a, (x) => game(x).screen === "settings");
    for (const who of [a, b])
      who.send({
        type: "set-ready",
        ready: true,
        layout: "4-cut",
        stacked: { level: "easy" },
      } as never);
    await until(a, (x) => game(x).screen === "round");
    await buildAll(made.code);
    await playRound(a, b, made.code, 0);
    await next(a, b, 0);
    expect(game(await playRound(a, b, made.code, 1)).screen).toBe("end");
  });

  it("cost: a 2-round game builds piles for its 2 rounds only (none for rounds 3-10)", async () => {
    const built = async (code: string) =>
      runInDurableObject(roomStub(code), async (i) => {
        const m = await (
          i as unknown as { maker(): Promise<{ game: { piles: unknown[] } | null }> }
        ).maker();
        return m.game!.piles.filter((p) => p !== null).length;
      });
    const short = await make(LOOPBACK, TEST_SERVER, { clock: FAST, stackedRounds: 2 });
    await playing(short);
    expect(await built(short.code)).toBe(1); // round 2's (round 1's was built before the game)
    // (A 10-round game builds rounds 2-10's: 9.)
    const full = await make(LOOPBACK, TEST_SERVER, { clock: FAST });
    await playing(full);
    expect(await built(full.code)).toBe(9);
  });
});
