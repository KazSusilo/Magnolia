import { env, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { LIMITS } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { check, join, mockTurnstile, newIp, newRoom, person, roomWithHost } from "./helpers";

beforeEach(() => {
  mockTurnstile(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const stubFor = (code: string) => env.ROOMS.get(env.ROOMS.idFromName(code));

/** A room whose host pressed Refresh room: returns the old (now retired) code. */
async function refreshedCode() {
  const { code, host } = await roomWithHost();
  host.send({ type: "refresh-room" });
  await host.next("room-moved");
  return code;
}

/** A room that ended because it sat empty too long: returns its code. */
async function endedCode() {
  const code = await newRoom();
  const stub = stubFor(code);
  await runInDurableObject(stub, async (_obj, state) => {
    const meta = (await state.storage.get<{ emptySince: number }>("meta"))!;
    await state.storage.put("meta", {
      ...meta,
      emptySince: meta.emptySince - LIMITS.emptyRoomTtlMs - 1000,
    });
  });
  await runDurableObjectAlarm(stub);
  return code;
}

describe("old links to a refreshed or ended booth", () => {
  it("a refreshed booth's old code says so (410), instead of 'no booth'", async () => {
    const code = await refreshedCode();
    const res = await check(code, person());
    expect(res.status).toBe(410);
    expect(await res.json()).toMatchObject({ error: "room-refreshed" });
  });

  it("an ended booth's code says it ended", async () => {
    const code = await endedCode();
    expect(await (await check(code, person())).json()).toMatchObject({ error: "room-ended" });
  });

  it("old links never count as wrong codes (no countdown, no block)", async () => {
    const partner = person();
    const old = await refreshedCode();
    for (let i = 0; i < LIMITS.wrongCodesPerDevice + 3; i++) {
      expect((await check(old, partner)).status).toBe(410);
    }
    // Their first real typo is still their first: all 5 attempts are left (minus this one).
    const typo = await check("ZZZZZZ", partner);
    expect(await typo.json()).toMatchObject({
      error: "room-not-found",
      attemptsLeft: LIMITS.wrongCodesPerDevice - 1,
    });
  });

  it("old links do count toward the network's check budget (like every check), so they can't be hammered for free", async () => {
    const ip = newIp();
    const old = await refreshedCode();
    for (let i = 0; i < LIMITS.codeChecksPerIpBeforeChallenge; i++) {
      expect((await check(old, person(ip))).status).toBe(410);
    }
    expect(await (await check(old, person(ip))).json()).toMatchObject({
      error: "challenge-required",
    });
  });

  it("codes that never existed still count as wrong guesses", async () => {
    const guesser = person();
    const res = await check("ZZZZZY", guesser);
    expect(await res.json()).toMatchObject({ error: "room-not-found" });
    expect(await (await check("ZZZZZX", guesser)).json()).toMatchObject({
      attemptsLeft: LIMITS.wrongCodesPerDevice - 2,
    });
  });

  it("joining an old code over the WebSocket is refused with the same answer", async () => {
    const code = await refreshedCode();
    const { res } = await join(code, person());
    expect(res.status).toBe(410);
    expect(await res.json()).toMatchObject({ error: "room-refreshed" });
  });

  it("checked OK, then the host refreshed a moment before you connected: you're told it was refreshed", async () => {
    const { code, host } = await roomWithHost();
    const partner = person();
    expect((await check(code, partner)).status).toBe(200); // gets a join pass
    host.send({ type: "refresh-room" });
    await host.next("room-moved");
    const { res } = await join(code, partner); // uses the pass
    expect(res.status).toBe(410);
    expect(await res.json()).toMatchObject({ error: "room-refreshed" });
  });

  it("a retired code isn't handed to a new room while old links may still be around", async () => {
    const code = await refreshedCode();
    expect(await stubFor(code).create(2, "someone-new")).toBe(false);
  });

  it("the note keeps nothing about the room (no keys, names or times beyond its own expiry)", async () => {
    const code = await refreshedCode();
    const stored = await runInDurableObject(stubFor(code), async (_obj, state) => [
      ...(await state.storage.list()).keys(),
    ]);
    expect(stored).toEqual(["retired"]);
  });

  it("after a day the note is deleted: the code is free again and counts as unknown", async () => {
    const code = await refreshedCode();
    const stub = stubFor(code);
    await runInDurableObject(stub, async (_obj, state) => {
      await state.storage.put("retired", { reason: "refreshed", until: Date.now() - 1 });
    });
    await runDurableObjectAlarm(stub);
    const stored = await runInDurableObject(
      stub,
      async (_obj, state) => (await state.storage.list()).size,
    );
    expect(stored).toBe(0);
    expect(await (await check(code, person())).json()).toMatchObject({ error: "room-not-found" });
    expect(await stub.create(2, "someone-new")).toBe(true);
  });

  it("an expired note is ignored even before its cleanup alarm runs", async () => {
    const code = await refreshedCode();
    await runInDurableObject(stubFor(code), async (_obj, state) => {
      await state.storage.put("retired", { reason: "refreshed", until: Date.now() - 1 });
    });
    expect(await (await check(code, person())).json()).toMatchObject({ error: "room-not-found" });
  });

  it("the cleanup alarm is set for when the note expires", async () => {
    const code = await refreshedCode();
    const [alarm, until] = await runInDurableObject(stubFor(code), async (_obj, state) => [
      await state.storage.getAlarm(),
      (await state.storage.get<{ until: number }>("retired"))!.until,
    ]);
    expect(alarm).toBe(until);
    expect(until - Date.now()).toBeGreaterThan(LIMITS.retiredCodeTtlMs - 60_000);
  });
});
