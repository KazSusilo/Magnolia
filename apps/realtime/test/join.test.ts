import { CLOSE_CODES, LIMITS } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { env, runInDurableObject } from "cloudflare:test";
import { hashIdentity } from "../src/identity";
import {
  check,
  checkBack,
  fakeLimit,
  fillIpCounter,
  join,
  joined,
  mockTurnstile,
  newIp,
  newRoom,
  newRoomWithKey,
  person,
  roomWithHost,
} from "./helpers";

beforeEach(() => {
  mockTurnstile(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("joining a room", () => {
  it("the creator (with the host key) is host, their partner is guest; both learn about each other", async () => {
    const { code, hostKey } = await newRoomWithKey();
    const host = await joined(code, person(), { seatKey: hostKey, name: "Alex" });
    expect(await host.next("welcome")).toMatchObject({ you: { role: "host" }, peers: [] });

    const guest = await joined(code, person(), { name: "Sam" });
    expect(await guest.next("welcome")).toMatchObject({
      you: { role: "guest", name: "Sam" },
      peers: [{ role: "host", name: "Alex" }],
    });
    expect(await host.next("peer-joined")).toMatchObject({ peer: { role: "guest", name: "Sam" } });
  });

  it("shares names, cleaned and length-capped", async () => {
    const { code, host } = await roomWithHost();
    const guest = await joined(code, person(), {
      name: "  Sam\u0000\u0007   the   Great ".padEnd(80, "x"),
    });
    const welcome = await guest.next("welcome");
    expect(welcome.you.name.startsWith("Sam the Great")).toBe(true);
    expect(Array.from(welcome.you.name).length).toBeLessThanOrEqual(24);
    expect((await host.next("peer-joined")).peer.name).toBe(welcome.you.name);
  });

  it("name changes reach the partner (even right after joining), at most one per second", async () => {
    const { host, guest } = await roomWithHost({ guest: true, lobby: true });
    guest.send({ type: "set-name", name: "Sammy" });
    expect(await host.next("peer-updated")).toMatchObject({
      peer: { role: "guest", name: "Sammy" },
    });

    guest.send({ type: "set-name", name: "Spam" }); // straight away: too soon
    expect(await guest.next("error")).toMatchObject({ code: "rate-limited" });
    expect(host.messages.some((m) => m.type === "peer-updated")).toBe(false);
  });

  it("must say hello before anything else (anything else first closes the connection)", async () => {
    const code = await newRoom();
    const { socket } = await join(code, person(), { hello: false });
    socket!.send({ type: "set-name", name: "sneaky" });
    expect((await socket!.waitForClose()).code).toBe(CLOSE_CODES.badMessage);

    const ok = await joined(code, person(), { name: "ok" });
    expect(await ok.next("welcome")).toMatchObject({ you: { name: "ok" } });
    ok.send({ type: "hello", name: "twice" });
    expect(await ok.next("error")).toMatchObject({ code: "bad-message" });
  });

  it("junk before hello closes the connection too (bad JSON, oversized)", async () => {
    const code = await newRoom();
    for (const junk of ["{not json", "x".repeat(LIMITS.maxMessageBytes + 1)]) {
      const { socket } = await join(code, person(), { hello: false });
      socket!.send(junk);
      expect((await socket!.waitForClose()).code).toBe(CLOSE_CODES.badMessage);
    }
  });

  it("strangers spamming before hello can't stop real people joining (no shared budget to use up)", async () => {
    const code = await newRoom();
    for (let i = 0; i < 5; i++) {
      const { socket } = await join(code, person(), { hello: false });
      for (let j = 0; j < 40; j++) socket!.send({ type: "set-name", name: "spam" });
      await socket!.waitForClose();
    }
    const real = await joined(code, person(), { name: "Sam" });
    expect(await real.next("welcome")).toMatchObject({ you: { role: "guest" } });
  });

  it("only rooms that were created can be joined (no making rooms by guessing a URL)", async () => {
    const { res, socket } = await join("ZZZZZZ", person());
    expect(socket).toBeNull();
    expect(res.status).toBe(404);
  });

  it("joining an unknown code counts as a wrong guess too", async () => {
    const who = person();
    await join("ZZZZZZ", who);
    expect(await (await check("ZZZZZZ", who)).json()).toMatchObject({ attemptsLeft: 3 });
  });

  it("turns away a third person once both seats are taken", async () => {
    const { code } = await roomWithHost({ guest: true });
    // The check says "full" straight away (what the website shows)…
    expect(await (await check(code, person())).json()).toMatchObject({ error: "room-full" });
    // …and a direct join is let in only long enough to say hello, then turned away.
    const { socket } = await join(code, person());
    expect((await socket!.waitForClose()).code).toBe(CLOSE_CODES.roomFull);
  });

  it("a host whose old connection still looks alive (sudden Wi-Fi drop) can still get back in", async () => {
    const { code, hostKey, host, guest } = await roomWithHost({ guest: true });
    // The old connection hasn't been noticed as dead yet: both seats still look taken.
    const back = await joined(code, person(), { seatKey: hostKey });
    expect((await back.next("welcome")).you.role).toBe("host");
    expect((await host.waitForClose()).code).toBe(CLOSE_CODES.replaced);
    expect(guest.closed).toBeNull();
  });

  it("three extra people joining at the same moment: nobody gets past the two seats", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    const results = await Promise.all([
      join(code, person()),
      join(code, person()),
      join(code, person()),
    ]);
    for (const r of results) {
      // (#40 P7: a newcomer may take the waiting slot from one that hadn't said hello yet: closed 4015.)
      if (r.socket)
        expect([CLOSE_CODES.roomFull, CLOSE_CODES.helloTimedOut]).toContain(
          (await r.socket.waitForClose()).code,
        );
      else expect(r.res.status).toBe(409);
    }
    expect(host.closed).toBeNull();
    expect(guest.closed).toBeNull();
  });

  it("the creator and their partner joining at the same instant: the creator is always the host", async () => {
    for (let round = 0; round < 5; round++) {
      const { code, hostKey } = await newRoomWithKey();
      const [a, b] = await Promise.all([
        joined(code, person(), { seatKey: hostKey }),
        joined(code, person()),
      ]);
      expect((await a.next("welcome")).you.role).toBe("host");
      expect((await b.next("welcome")).you.role).toBe("guest");
    }
  });

  it("tells the remaining person when their partner leaves, and the guest seat opens up again", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    guest.send({ type: "leave" });
    expect(await host.next("peer-left")).toEqual({ type: "peer-left", role: "guest" });

    const rejoin = await joined(code, person());
    expect(await rejoin.next("welcome")).toMatchObject({ you: { role: "guest" } });
  });

  it("closing the tab or losing signal (no Leave button) tells the partner too", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    guest.ws.close(1001, "Tab closed"); // what the browser does when the page goes away
    expect(await host.next("peer-left")).toEqual({ type: "peer-left", role: "guest" });
    expect(host.closed).toBeNull();
  });

  it("if the host drops and comes back with their key, they're the host again", async () => {
    const { code, hostKey, hostPerson, host, guest } = await roomWithHost({ guest: true });
    host.ws.close(1001, "Network dropped");
    expect(await guest.next("peer-left")).toMatchObject({ role: "host" });

    const back = await joined(code, hostPerson, { seatKey: hostKey });
    expect(await back.next("welcome")).toMatchObject({
      you: { role: "host" },
      peers: [{ role: "guest" }],
    });
    expect(await guest.next("peer-joined")).toMatchObject({ peer: { role: "host" } });
  });

  it("answers keep-alive pings so dropped connections can be detected", async () => {
    const { host: a } = await roomWithHost();
    a.send("ping");
    await a.nextRaw("pong");
  });

  it("a device blocked for wrong codes can't join through a room link either", async () => {
    const code = await newRoom();
    const who = person();
    for (let i = 0; i < LIMITS.wrongCodesPerDevice; i++) await check("ZZZZZZ", who);
    const { res } = await join(code, who);
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ error: "too-many-attempts" });
  });

  it("requires a valid device ID and a WebSocket upgrade", async () => {
    const code = await newRoom();
    const bad = await join(code, { deviceId: "x", ip: newIp() });
    expect(bad.res.status).toBe(400);
  });
});

describe("join passes on busy networks", () => {
  it("after a successful check, the join itself isn't counted or challenged", async () => {
    const ip = newIp();
    const code = await newRoom();
    await fillIpCounter(ip, "code-checks", LIMITS.codeChecksPerIpBeforeChallenge);
    const who = person(ip);
    expect((await check(code, who, "valid-token")).status).toBe(200);
    expect((await join(code, who)).res.status).toBe(101);
  });

  it("the creator gets a pass too (they just passed the human check), so they aren't challenged twice", async () => {
    const ip = newIp();
    const creator = person(ip);
    const { code, hostKey } = await newRoomWithKey(creator);
    await fillIpCounter(ip, "code-checks", LIMITS.codeChecksPerIpBeforeChallenge);
    expect((await join(code, creator, { hello: { seatKey: hostKey } })).res.status).toBe(101);
  });

  it("without a check first, joining on a busy network asks for a human check (so the join can't be used to guess)", async () => {
    const ip = newIp();
    const code = await newRoom();
    await fillIpCounter(ip, "code-checks", LIMITS.codeChecksPerIpBeforeChallenge);
    const { res } = await join(code, person(ip));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "challenge-required" });
  });

  it("a pass works once, only for that device and that room", async () => {
    const ip = newIp();
    const code = await newRoom();
    const other = await newRoom();
    await fillIpCounter(ip, "code-checks", LIMITS.codeChecksPerIpBeforeChallenge);
    const who = person(ip);
    await check(code, who, "valid-token");

    expect((await join(other, who)).res.status).toBe(403); // different room
    expect((await join(code, person(ip))).res.status).toBe(403); // different device
    const { res, socket } = await join(code, who, { hello: false }); // the pass (not seated: never says hello)
    expect(res.status).toBe(101);
    socket!.ws.close();
    expect((await join(code, who)).res.status).toBe(403); // used up
  });

  it("once you've had a seat, you can reconnect to that room without a check (a rejoin pass)", async () => {
    const ip = newIp();
    const code = await newRoom();
    const who = person(ip);
    await check(code, who);
    const first = await joined(code, who);
    await first.next("welcome");
    first.ws.close(1001, "wifi blip");
    // The network is now busy (or blocked by someone else's guessing): reconnecting still works.
    await fillIpCounter(ip, "code-checks", LIMITS.codeChecksPerIpHardLimit);
    for (let i = 0; i < 3; i++) {
      const again = await joined(code, who);
      await again.next("welcome");
      again.ws.close(1001, "another blip");
    }
  });

  it("a rejoin pass is only for that device and that room", async () => {
    const ip = newIp();
    const code = await newRoom();
    const other = await newRoom();
    const who = person(ip);
    await check(code, who);
    const first = await joined(code, who);
    await first.next("welcome");
    await fillIpCounter(ip, "code-checks", LIMITS.codeChecksPerIpBeforeChallenge);
    expect((await join(other, who)).res.status).toBe(403); // a different room: needs a check
    expect((await join(code, person(ip))).res.status).toBe(403); // a different device: needs a check
  });

  it("rejoins are capped (#48 P4: 20 a minute per device per booth, in Cloudflare's memory), so a seated script can't reconnect for free forever", async () => {
    const ip = newIp();
    const code = await newRoom();
    const who = person(ip);
    await check(code, who);
    const first = await joined(code, who);
    await first.next("welcome");
    first.ws.close(1001, "blip");
    await fillIpCounter(ip, "code-checks", LIMITS.codeChecksPerIpBeforeChallenge); // busy network
    const overrides = { REJOINS: fakeLimit(20) };
    for (let i = 0; i < 20; i++) {
      const again = await join(code, who, { overrides });
      expect(again.res.status).toBe(101);
      await again.socket!.next("welcome");
      again.socket!.ws.close(1001, "blip");
    }
    // Past the cap: back to a normal check, which this busy network challenges.
    expect((await join(code, who, { overrides })).res.status).toBe(403);
  });

  it("a reload (code check) by someone who's had a seat isn't counted or challenged", async () => {
    const ip = newIp();
    const code = await newRoom();
    const who = person(ip);
    await check(code, who);
    const first = await joined(code, who);
    await first.next("welcome");
    await fillIpCounter(ip, "code-checks", LIMITS.codeChecksPerIpHardLimit); // the network is blocked
    expect((await checkBack(code, who)).status).toBe(200);
    expect((await check(code, person(ip))).status).toBe(429); // someone else on it is still blocked
  });

  it("an expired rejoin pass doesn't work", async () => {
    const ip = newIp();
    const code = await newRoom();
    const who = person(ip);
    await check(code, who);
    const first = await joined(code, who);
    await first.next("welcome");
    const hash = await hashIdentity(env.IP_HASH_SALT, "device", who.deviceId);
    await runInDurableObject(env.LIMITER.get(env.LIMITER.idFromName(`device:${hash}`)), (_o, s) =>
      s.storage.put(`rejoin:${code}`, { count: 1, resetAt: Date.now() - 1 }),
    );
    await fillIpCounter(ip, "code-checks", LIMITS.codeChecksPerIpBeforeChallenge);
    expect((await join(code, who)).res.status).toBe(403); // back to needing a check
  });

  it("a rejoin pass doesn't outlive the room's 8 hours", async () => {
    const who = person();
    const code = await newRoom();
    await check(code, who);
    const first = await joined(code, who);
    await first.next("welcome");
    const hash = await hashIdentity(env.IP_HASH_SALT, "device", who.deviceId);
    const until = await runInDurableObject(
      env.LIMITER.get(env.LIMITER.idFromName(`device:${hash}`)),
      async (_o, s) => (await s.storage.get<{ resetAt: number }>(`rejoin:${code}`))!.resetAt,
    );
    const createdAt = await runInDurableObject(
      env.ROOMS.get(env.ROOMS.idFromName(code)),
      async (_o, s) => (await s.storage.get<{ createdAt: number }>("meta"))!.createdAt,
    );
    expect(until).toBe(createdAt + LIMITS.maxSessionMs);
  });

  it("a pass stops working after 2 minutes", async () => {
    const ip = newIp();
    const code = await newRoom();
    await fillIpCounter(ip, "code-checks", LIMITS.codeChecksPerIpBeforeChallenge);
    const who = person(ip);
    await check(code, who, "valid-token");

    const hash = await hashIdentity(env.IP_HASH_SALT, "device", who.deviceId);
    await runInDurableObject(
      env.LIMITER.get(env.LIMITER.idFromName(`device:${hash}`)),
      (_obj, state) => state.storage.put(`pass:${code}`, { count: 1, resetAt: Date.now() - 1 }),
    );
    expect((await join(code, who)).res.status).toBe(403); // back to needing a human check
  });

  it("a pass for a room that expired since the check doesn't create the room", async () => {
    const who = person();
    const code = await newRoom();
    await check(code, who);
    await runInDurableObject(env.ROOMS.get(env.ROOMS.idFromName(code)), (_obj, state) =>
      state.storage.deleteAll(),
    );
    expect((await join(code, who)).res.status).toBe(404);
  });
});

describe("flooding", () => {
  it("disconnects a connection that sends a burst of more than 50 messages; the partner stays connected", async () => {
    // #84: the room refills 20 a second, by its clock: on a busy machine the 51 took long enough to earn a refill,
    // so nothing was cut off (a hang, seen on CI). The clock stands still here (a fixed time a year ahead, so no
    // alarm fires by itself): the burst is counted, not timed.
    vi.spyOn(Date, "now").mockReturnValue(Date.UTC(2031, 5, 10, 12, 0, 0));
    const { host: calm, guest: flooder } = await roomWithHost({ guest: true });
    for (let i = 0; i <= LIMITS.messageBurst; i++) {
      flooder.send({ type: "set-name", name: `n${i}` });
    }
    expect((await flooder.waitForClose()).code).toBe(CLOSE_CODES.tooManyMessages);
    expect(await calm.next("peer-left")).toMatchObject({ role: "guest" });
    expect(calm.closed).toBeNull();
  });

  it("rejects a message over 16 KB without crashing the room", async () => {
    const { host: a } = await roomWithHost();
    a.send("x".repeat(LIMITS.maxMessageBytes + 1));
    expect(await a.next("error")).toMatchObject({ code: "bad-message" });
    a.send("not json");
    expect(await a.next("error")).toMatchObject({ code: "bad-message" });
    a.send("ping");
    await a.nextRaw("pong"); // still connected and working
  });

  it("refuses the 31st connection attempt from one IP within a minute", async () => {
    const ip = newIp();
    const statuses: number[] = [];
    for (let i = 0; i <= LIMITS.connectionsPerIpPerMinute; i++) {
      statuses.push((await join("ZZZZZZ", person(ip))).res.status);
    }
    expect(statuses.at(-1)).toBe(429);
  });
});
