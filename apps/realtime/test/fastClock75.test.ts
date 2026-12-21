import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { generateDeviceId, type ServerMessage } from "@magnolia/shared";
import realtimeWrangler from "../wrangler.jsonc?raw";
import webWrangler from "../../web/wrangler.jsonc?raw";
import devVarsExample from "../.dev.vars.example?raw";
import webEnvExample from "../../web/.env.example?raw";
import playwrightConfig from "../../web/playwright.config.ts?raw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { joined, mockTurnstile, newIp, ORIGIN } from "./helpers";

/**
 * #75 P3, P4: the test-only fast clock (tests written from docs/specs/75-faster-tests.md before the code). A room
 * runs its game clock faster only when the browser tests ask for it AND the server is a test server on this machine:
 * E2E_FAST_CLOCK=true and reached at a loopback address. Anything else is real speed, with nothing said. Timed with
 * the room's own clock (its alarm and the times it sends), on a pretend clock.
 */
const FAST = 8;
const LOOPBACK = "http://127.0.0.1:8788";
const REAL_SITE = "https://magnolia-realtime.oncf.workers.dev";

let now = 0;
beforeEach(() => {
  mockTurnstile(true);
  now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => now);
});
afterEach(() => {
  vi.restoreAllMocks();
});
const later = (ms: number) => {
  now += ms;
};

const roomStub = (code: string) => env.ROOMS.get(env.ROOMS.idFromName(code));
const alarmAt = (code: string) =>
  runInDurableObject(roomStub(code), (_i, state) => state.storage.getAlarm());

/** Makes a room through the Worker at `base`, with some of its settings swapped, asking for `clock`. */
async function make(
  base: string,
  vars: Record<string, string | undefined>,
  body: Record<string, unknown> = { clock: FAST },
  headers: Record<string, string> = {},
): Promise<{ code: string; hostKey: string; host: { deviceId: string; ip: string } }> {
  const { default: worker } = await import("../src/index");
  const host = { deviceId: generateDeviceId(), ip: newIp() };
  const res = await worker.fetch(
    new Request(`${base}/rooms`, {
      method: "POST",
      headers: {
        Origin: ORIGIN,
        "CF-Connecting-IP": host.ip,
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify({ deviceId: host.deviceId, turnstileToken: "valid-token", ...body }),
    }) as Request<unknown, IncomingRequestCfProperties>,
    { ...env, ...vars } as Env,
  );
  expect(res.status).toBe(201);
  const made = (await res.json()) as { code: string; seatKey: string };
  return { code: made.code, hostKey: made.seatKey, host };
}

type Socket = Awaited<ReturnType<typeof joined>>;
type Booth = Extract<ServerMessage, { type: "booth" }>["booth"];
type Welcome = Extract<ServerMessage, { type: "welcome" }>;
type Round = { startedAt: number };
const colour = (b: Booth) =>
  (b as unknown as { colourMatch: { screen: string; round: Round | null; rounds: unknown[] } })
    .colourMatch;

async function until(who: Socket, ok: (b: Booth) => boolean): Promise<Booth> {
  for (;;) {
    const msg = await who.next("booth");
    if (ok(msg.booth)) return msg.booth;
  }
}

/** Both seated; both pick Colour Match; 1 s to see, 10 s to answer, best of 3; both Ready: the first round. */
async function colourRound(code: string, hostKey: string, host: { deviceId: string; ip: string }) {
  const a = await joined(code, host, { seatKey: hostKey, name: "Alex" });
  const welcome = (await a.next("welcome")) as Welcome;
  const b = await joined(code, { deviceId: generateDeviceId(), ip: newIp() }, { name: "Sam" });
  const guestWelcome = (await b.next("welcome")) as Welcome;
  for (const who of [a, b]) who.send({ type: "set-activity", activity: "colour-match" });
  for (const who of [a, b]) await until(who, (x) => x.picks.guest === "colour-match");
  for (const who of [a, b])
    who.send({ type: "set-ready", ready: true, layout: "4-cut", activity: "colour-match" });
  for (const who of [a, b]) await until(who, (x) => x.step === "colour-match");
  const s = { see: 1, answer: 10, bestOf: 3 };
  for (const who of [a, b]) who.send({ type: "set-colour-settings", ...s });
  for (const who of [a, b]) await until(who, (x) => sameAs(x, s));
  // (Some real time after the room was made, so game time and real time differ.)
  later(5_000);
  const realStart = Date.now();
  for (const who of [a, b])
    who.send({ type: "set-ready", ready: true, layout: "4-cut", colourMatch: s });
  const started = await until(a, (x) => colour(x)?.screen === "round");
  return { a, b, welcome, guestWelcome, started, realStart };
}
const sameAs = (b: Booth, s: object) => {
  const picks = (b as unknown as { colourMatch: { picks: { host: object; guest: object } } })
    .colourMatch.picks;
  return (
    JSON.stringify(picks.host) === JSON.stringify(s) &&
    JSON.stringify(picks.guest) === JSON.stringify(s)
  );
};

/**
 * The round's no-answer alarm: 1 s to see + 10 s to answer + 1 s of grace = 12 s of game time after it started.
 * Real speed: 12 s of real time. The fast clock: 12/8 = 1.5 s.
 */
async function noAnswerAlarm(code: string) {
  // (Past the joins' own 10 s hello deadlines, which come first at real speed: an alarm that goes off just sets the
  // next one.)
  for (let i = 0; i < 3; i++) await runDurableObjectAlarm(roomStub(code));
  return alarmAt(code);
}

describe("#75 P3: a test can ask a room to run its game clock faster", () => {
  const TEST_SERVER = { E2E_FAST_CLOCK: "true" };

  it("positive: on a test server on this machine, the room runs 8× faster: its times on the room's game clock", async () => {
    const { code, hostKey, host } = await make(LOOPBACK, TEST_SERVER);
    const { welcome, guestWelcome, started, realStart } = await colourRound(code, hostKey, host);
    // Both screens are told the room's clock (so the times on screen match the room's).
    expect(welcome.clock).toEqual({ speed: FAST, origin: expect.any(Number) });
    expect(guestWelcome.clock).toEqual(welcome.clock);
    const origin = welcome.clock!.origin;
    // The round started at the room's game time for "now".
    expect(colour(started)!.round!.startedAt).toBe(origin + (realStart - origin) * FAST);
    // Its time's up, by the real clock, 12 s / 8 later.
    expect(await alarmAt(code)).toBeLessThanOrEqual(realStart + 12_000 / FAST);
  });

  it("positive: time's up comes 8× sooner: a round nobody answers is over 1.5 s (real) after it starts", async () => {
    const { code, hostKey, host } = await make(LOOPBACK, TEST_SERVER);
    const { a } = await colourRound(code, hostKey, host);
    later(1499);
    await runDurableObjectAlarm(roomStub(code));
    expect(a.messages.some((m) => m.type === "booth" && colour(m.booth)!.rounds.length === 1)).toBe(
      false,
    );
    later(1);
    await runDurableObjectAlarm(roomStub(code));
    const over = await until(a, (x) => colour(x)!.rounds.length === 1);
    expect(colour(over)!.rounds).toHaveLength(1);
  });

  it("negative: a room made without asking runs at real speed, even on the same test server", async () => {
    const { code, hostKey, host } = await make(LOOPBACK, TEST_SERVER, {});
    const { welcome, started, realStart } = await colourRound(code, hostKey, host);
    expect(welcome.clock).toBeUndefined();
    expect(colour(started)!.round!.startedAt).toBe(realStart);
    expect(await noAnswerAlarm(code)).toBe(realStart + 12_000);
  });

  it.each([0, -1, 1000, "fast", 4.5, 2, null, { speed: FAST }, [FAST]])(
    "boundary: only the allowed speeds are taken: %j is refused, and the room is real speed",
    async (asked) => {
      const { code, hostKey, host } = await make(LOOPBACK, TEST_SERVER, { clock: asked });
      const { welcome, realStart } = await colourRound(code, hostKey, host);
      expect(welcome.clock).toBeUndefined();
      expect(await noAnswerAlarm(code)).toBe(realStart + 12_000);
    },
  );

  it("boundary: the speed is fixed for the room's whole life: no message can change it", async () => {
    const { code, hostKey, host } = await make(LOOPBACK, TEST_SERVER, {});
    const a = await joined(code, host, { seatKey: hostKey, name: "Alex" });
    await a.next("welcome");
    // A made-up message, and a hello carrying a clock: neither does anything.
    a.send({ type: "set-clock", speed: FAST });
    expect((await a.next("error")).code).toBe("bad-message");
    const b = await joined(code, { deviceId: generateDeviceId(), ip: newIp() }, {
      name: "Sam",
      clock: FAST,
    } as never);
    expect(((await b.next("welcome")) as Welcome).clock).toBeUndefined();
    const saved = await runInDurableObject(roomStub(code), (_i, state) =>
      state.storage.get<{ clock?: unknown }>("meta"),
    );
    expect(saved!.clock).toBeUndefined();
  });
});

type Suit = {
  turn: "host" | "guest";
  picks: number;
  timer: { startsAt: number } | null;
  last: { timedOut: boolean } | null;
};
const suit = (b: Booth) => (b as unknown as { suitYourself: Suit | null }).suitYourself;

describe("#75 P3: on the fast clock, every game's moves are timed on the game clock", () => {
  it("positive: Suit Yourself: a pick 2 s (real) into a turn counts, not a time-out (16 s of the 30 s, game time)", async () => {
    const { code, hostKey, host } = await make(LOOPBACK, { E2E_FAST_CLOCK: "true" });
    const a = await joined(code, host, { seatKey: hostKey, name: "Alex" });
    const { clock } = (await a.next("welcome")) as Welcome;
    const b = await joined(code, { deviceId: generateDeviceId(), ip: newIp() }, { name: "Sam" });
    await b.next("welcome");
    for (const who of [a, b]) who.send({ type: "set-activity", activity: "suit-yourself" });
    for (const who of [a, b]) await until(who, (x) => x.picks.guest === "suit-yourself");
    // (Some real time after the room was made, so game time and real time differ.)
    later(5_000);
    const realStart = Date.now();
    for (const who of [a, b])
      who.send({ type: "set-ready", ready: true, layout: "4-cut", activity: "suit-yourself" });
    const g = suit(await until(a, (x) => suit(x)?.timer != null))!;
    // The first turn opens after the Ready, on the game clock (after the opening's deal).
    expect(g.timer!.startsAt).toBeGreaterThan(clock!.origin + (realStart - clock!.origin) * FAST);
    // Its time's up (30 s + 1 s of grace, game time) is set by the room's real clock: 31 s / 8 after the turn opens.
    const realOf = (game: number) => Math.ceil(clock!.origin + (game - clock!.origin) / FAST);
    expect(await alarmAt(code)).toBeLessThanOrEqual(realOf(g.timer!.startsAt + 31_000));
    // The turn opens at a game time; 2 s of real time after that (by the room's own clock) is 16 s of game time.
    now = realOf(g.timer!.startsAt) + 2_000;
    (g.turn === "host" ? a : b).send({ type: "suit-pick", seq: 0, guess: "red" });
    const after = suit(await until(a, (x) => suit(x)!.picks === 1))!;
    expect(after.last!.timedOut).toBe(false);
  });
});

describe("#75 P4: production can't be sped up: it fails closed", () => {
  it("attack: (a) the setting on, but the real address: real speed", async () => {
    const { code, hostKey, host } = await make(REAL_SITE, { E2E_FAST_CLOCK: "true" });
    const { welcome, realStart } = await colourRound(code, hostKey, host);
    expect(welcome.clock).toBeUndefined();
    expect(await noAnswerAlarm(code)).toBe(realStart + 12_000);
  });

  it("attack: (b) on loopback, without the setting: real speed", async () => {
    const { code, hostKey, host } = await make(LOOPBACK, { E2E_FAST_CLOCK: undefined });
    const { welcome, realStart } = await colourRound(code, hostKey, host);
    expect(welcome.clock).toBeUndefined();
    expect(await noAnswerAlarm(code)).toBe(realStart + 12_000);
  });

  it("attack: (c) neither: real speed", async () => {
    const { code, hostKey, host } = await make(REAL_SITE, { E2E_FAST_CLOCK: undefined });
    const { welcome, realStart } = await colourRound(code, hostKey, host);
    expect(welcome.clock).toBeUndefined();
    expect(await noAnswerAlarm(code)).toBe(realStart + 12_000);
  });

  it.each(["1", "TRUE", "yes", "on", " true"])(
    'attack: only exactly "true" switches it on (%j does not)',
    async (value) => {
      const { code, hostKey, host } = await make(LOOPBACK, { E2E_FAST_CLOCK: value });
      const { welcome } = await colourRound(code, hostKey, host);
      expect(welcome.clock).toBeUndefined();
    },
  );

  it("attack: a crafted header or query that 'says' it's a test is ignored (the server decides from its own settings and address)", async () => {
    const forged = {
      Host: "localhost",
      "X-Forwarded-Host": "127.0.0.1",
      "X-Magnolia-Test": "1",
      "X-E2E-Fast-Clock": "true",
      "CF-Connecting-IP": "127.0.0.1",
    };
    // (The setting is on: only the address the server is reached at can stop it, whatever the caller claims.)
    const { code, hostKey, host } = await make(
      REAL_SITE,
      { E2E_FAST_CLOCK: "true" },
      { clock: FAST, E2E_FAST_CLOCK: "true", loopback: true },
      forged,
    );
    expect((await colourRound(code, hostKey, host)).welcome.clock).toBeUndefined();
    // (The query on the real address, too.)
    const { default: worker } = await import("../src/index");
    const who = { deviceId: generateDeviceId(), ip: newIp() };
    const res = await worker.fetch(
      new Request(`${REAL_SITE}/rooms?E2E_FAST_CLOCK=true&clock=${FAST}`, {
        method: "POST",
        headers: { Origin: ORIGIN, "CF-Connecting-IP": who.ip, "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: who.deviceId, turnstileToken: "t", clock: FAST }),
      }) as Request<unknown, IncomingRequestCfProperties>,
      { ...env, E2E_FAST_CLOCK: "true" } as Env,
    );
    expect(res.status).toBe(201);
    const made = (await res.json()) as { code: string; seatKey: string };
    const { welcome } = await colourRound(made.code, made.seatKey, who);
    expect(welcome.clock).toBeUndefined();
  });

  it("attack: the guest can't speed up the host's game (the room's speed is set once, when it's made)", async () => {
    const { code, hostKey, host } = await make(REAL_SITE, { E2E_FAST_CLOCK: "true" });
    const { guestWelcome, realStart } = await colourRound(code, hostKey, host);
    expect(guestWelcome.clock).toBeUndefined();
    expect(await noAnswerAlarm(code)).toBe(realStart + 12_000);
  });
});

describe("#75 P4: the setting is never in a deploy", () => {
  const workflows = import.meta.glob("../../../.github/workflows/*.yml", {
    query: "?raw",
    import: "default",
    eager: true,
  }) as Record<string, string>;

  it("not in wrangler.jsonc (any environment, the realtime server's or the website's)", () => {
    expect(realtimeWrangler).toContain('"staging"');
    expect(realtimeWrangler).not.toMatch(/E2E_FAST_CLOCK/);
    expect(webWrangler).not.toMatch(/FAST_CLOCK/);
  });

  it("not in any workflow (no deploy step can set it), nor the example settings people copy", () => {
    expect(Object.keys(workflows).length).toBeGreaterThanOrEqual(3);
    for (const [file, text] of Object.entries(workflows))
      expect(text, file).not.toMatch(/FAST_CLOCK/);
    expect(devVarsExample).not.toMatch(/FAST_CLOCK/);
    expect(webEnvExample).not.toMatch(/FAST_CLOCK/);
  });

  it("only the browser tests' own servers set it (playwright.config.ts's wrangler dev line, on 127.0.0.1)", () => {
    expect(playwrightConfig).toMatch(/--var E2E_FAST_CLOCK:true/);
    expect(playwrightConfig).toMatch(/wrangler dev --ip 127\.0\.0\.1/);
  });
});
