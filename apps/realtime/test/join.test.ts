import { CLOSE_CODES, LIMITS } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { env, runInDurableObject } from "cloudflare:test";
import { hashIdentity } from "../src/identity";
import {
  check,
  fillIpCounter,
  join,
  joined,
  mockTurnstile,
  newIp,
  newRoom,
  person,
} from "./helpers";

beforeEach(() => {
  mockTurnstile(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("joining a room", () => {
  it("first person is host, second is guest; both learn about each other", async () => {
    const code = await newRoom();
    const host = await joined(code, person());
    expect(await host.next("welcome")).toMatchObject({ you: { role: "host" }, peers: [] });

    const guest = await joined(code, person());
    expect(await guest.next("welcome")).toMatchObject({
      you: { role: "guest" },
      peers: [{ role: "host", name: "" }],
    });
    expect(await host.next("peer-joined")).toMatchObject({ peer: { role: "guest" } });
  });

  it("shares names, cleaned and length-capped", async () => {
    const code = await newRoom();
    const host = await joined(code, person());
    await host.next("welcome");
    const guest = await joined(code, person());
    await guest.next("welcome");
    await host.next("peer-joined");

    guest.send({ type: "hello", name: "  Sam\u0000\u0007   the   Great ".padEnd(80, "x") });
    const update = await host.next("peer-updated");
    expect(update.peer.name.startsWith("Sam the Great")).toBe(true);
    expect(Array.from(update.peer.name).length).toBeLessThanOrEqual(24);

    guest.send({ type: "set-name", name: "Sammy" });
    expect(await host.next("peer-updated")).toMatchObject({
      peer: { role: "guest", name: "Sammy" },
    });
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

  it("turns away a third person", async () => {
    const code = await newRoom();
    await joined(code, person());
    await joined(code, person());
    const { res } = await join(code, person());
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: "room-full" });
    expect(await (await check(code, person())).json()).toMatchObject({ error: "room-full" });
  });

  it("three people joining at the exact same moment: only two get in", async () => {
    const code = await newRoom();
    const results = await Promise.all([
      join(code, person()),
      join(code, person()),
      join(code, person()),
    ]);
    const accepted = results.filter((r) => r.res.status === 101);
    const refused = results.filter((r) => r.res.status === 409);
    expect(accepted).toHaveLength(LIMITS.defaultMaxParticipants);
    expect(refused).toHaveLength(1);
  });

  it("two people joining an empty room at the same instant get one host and one guest, never two hosts", async () => {
    for (let round = 0; round < 5; round++) {
      const code = await newRoom();
      const [a, b] = await Promise.all([joined(code, person()), joined(code, person())]);
      const roles = [(await a.next("welcome")).you.role, (await b.next("welcome")).you.role].sort();
      expect(roles).toEqual(["guest", "host"]);
    }
  });

  it("tells the remaining person when their partner leaves, and the seat opens up again", async () => {
    const code = await newRoom();
    const host = await joined(code, person());
    await host.next("welcome");
    const guest = await joined(code, person());
    await guest.next("welcome");
    await host.next("peer-joined");

    guest.send({ type: "leave" });
    expect(await host.next("peer-left")).toEqual({ type: "peer-left", role: "guest" });

    const rejoin = await joined(code, person());
    expect(await rejoin.next("welcome")).toMatchObject({ you: { role: "guest" } });
  });

  it("closing the tab or losing signal (no Leave button) tells the partner too", async () => {
    const code = await newRoom();
    const host = await joined(code, person());
    await host.next("welcome");
    const guest = await joined(code, person());
    await guest.next("welcome");
    await host.next("peer-joined");

    guest.ws.close(1001, "Tab closed"); // what the browser does when the page goes away
    expect(await host.next("peer-left")).toEqual({ type: "peer-left", role: "guest" });
    expect(host.closed).toBeNull();
  });

  it("if the host drops and comes back, they're the host again", async () => {
    const code = await newRoom();
    const hostPerson = person();
    const host = await joined(code, hostPerson);
    await host.next("welcome");
    const guest = await joined(code, person());
    await guest.next("welcome");

    host.ws.close(1001, "Network dropped");
    await guest.next("peer-left");

    const back = await joined(code, hostPerson);
    expect(await back.next("welcome")).toMatchObject({
      you: { role: "host" },
      peers: [{ role: "guest" }],
    });
    expect(await guest.next("peer-joined")).toMatchObject({ peer: { role: "host" } });
  });

  it("answers keep-alive pings so dropped connections can be detected", async () => {
    const code = await newRoom();
    const a = await joined(code, person());
    await a.next("welcome");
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
    await fillIpCounter(ip, "wrong-codes", LIMITS.wrongCodesPerIpBeforeChallenge);
    const who = person(ip);
    expect((await check(code, who, "valid-token")).status).toBe(200);
    expect((await join(code, who)).res.status).toBe(101);
  });

  it("without a check first, joining on a busy network asks for a human check (so the join can't be used to guess)", async () => {
    const ip = newIp();
    const code = await newRoom();
    await fillIpCounter(ip, "wrong-codes", LIMITS.wrongCodesPerIpBeforeChallenge);
    const { res } = await join(code, person(ip));
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "challenge-required" });
  });

  it("a pass works once, only for that device and that room", async () => {
    const ip = newIp();
    const code = await newRoom();
    const other = await newRoom();
    await fillIpCounter(ip, "wrong-codes", LIMITS.wrongCodesPerIpBeforeChallenge);
    const who = person(ip);
    await check(code, who, "valid-token");

    expect((await join(other, who)).res.status).toBe(403); // different room
    expect((await join(code, person(ip))).res.status).toBe(403); // different device
    expect((await join(code, who)).res.status).toBe(101); // the pass
    expect((await join(code, who)).res.status).toBe(403); // used up
  });

  it("a pass stops working after 2 minutes", async () => {
    const ip = newIp();
    const code = await newRoom();
    await fillIpCounter(ip, "wrong-codes", LIMITS.wrongCodesPerIpBeforeChallenge);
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
    const code = await newRoom();
    const calm = await joined(code, person());
    await calm.next("welcome");
    const flooder = await joined(code, person());
    await flooder.next("welcome");

    for (let i = 0; i <= LIMITS.messageBurst; i++)
      flooder.send({ type: "set-name", name: `n${i}` });
    expect((await flooder.waitForClose()).code).toBe(CLOSE_CODES.tooManyMessages);
    expect(await calm.next("peer-left")).toMatchObject({ role: "guest" });
    expect(calm.closed).toBeNull();
  });

  it("rejects a message over 16 KB without crashing the room", async () => {
    const code = await newRoom();
    const a = await joined(code, person());
    await a.next("welcome");
    a.send("x".repeat(LIMITS.maxMessageBytes + 1));
    expect(await a.next("error")).toMatchObject({ code: "bad-message" });
    a.send({ type: "set-name", name: "still works" });
    a.send("not json");
    expect(await a.next("error")).toMatchObject({ code: "bad-message" });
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
