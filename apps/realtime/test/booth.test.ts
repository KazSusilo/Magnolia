import { env, runInDurableObject } from "cloudflare:test";
import { CLOSE_CODES } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Room } from "../src/room";
import { join, joined, mockTurnstile, newRoomWithKey, person, roomWithHost } from "./helpers";

/**
 * The booth's shared choices (tests written before the feature): the strip layout and who's on which side.
 * Group decisions: either person changes them, both see it, the room keeps the order.
 */
beforeEach(() => {
  mockTurnstile(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const roomStub = (code: string) => env.ROOMS.get(env.ROOMS.idFromName(code));
const settle = (ms = 100) => new Promise((r) => setTimeout(r, ms));
/** The minimum gap between two changes (half a second), plus a little. */
const AFTER_GAP = 600;

describe("the booth's layout and sides", () => {
  it("a new booth: the classic strip, the host on the left (in the welcome)", async () => {
    const host = person();
    const { code, hostKey } = await newRoomWithKey(host);
    const socket = await joined(code, host, { seatKey: hostKey, name: "Alex" });
    expect((await socket.next("welcome")).booth).toEqual({ layout: "strip-4", left: "host" });
  });

  it("either person can choose the layout; both see it, with who chose it", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    guest.send({ type: "set-layout", layout: "grid-2x2" });
    const update = { type: "booth", booth: { layout: "grid-2x2", left: "host" }, by: "guest" };
    expect(await host.next("booth")).toEqual(update);
    expect(await guest.next("booth")).toEqual(update);
    await settle(AFTER_GAP);
    host.send({ type: "set-layout", layout: "single" });
    expect((await guest.next("booth")).booth.layout).toBe("single");
  });

  it("Swap sides flips who's on the left, on both screens; again flips it back", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    host.send({ type: "swap-sides" });
    expect((await guest.next("booth")).booth.left).toBe("guest");
    expect((await host.next("booth")).booth.left).toBe("guest");
    await settle(AFTER_GAP);
    guest.send({ type: "swap-sides" });
    expect((await host.next("booth")).booth.left).toBe("host");
  });

  it("the layout and sides are kept for someone joining (or reloading) later", async () => {
    const { code, host, guest, guestKey, guestPerson } = await roomWithHost({ guest: true });
    host.send({ type: "set-layout", layout: "strip-3" });
    await host.next("booth");
    await settle(AFTER_GAP);
    host.send({ type: "swap-sides" });
    await host.next("booth");
    guest.ws.close(1000, "reload");
    await guest.waitForClose();
    const again = await joined(code, guestPerson, { seatKey: guestKey, name: "Sam" });
    expect((await again.next("welcome")).booth).toEqual({ layout: "strip-3", left: "guest" });
  });

  it("after your partner reloads, either of you can keep changing things", async () => {
    const { code, host, guest, guestKey, guestPerson } = await roomWithHost({ guest: true });
    guest.send({ type: "swap-sides" });
    await host.next("booth");
    guest.ws.close(1000, "reload");
    await guest.waitForClose();
    const again = await joined(code, guestPerson, { seatKey: guestKey, name: "Sam" });
    await again.next("welcome");
    await settle(AFTER_GAP);
    host.send({ type: "swap-sides" });
    expect((await again.next("booth")).booth.left).toBe("host");
    await host.next("booth"); // (the host's own copy)
    await settle(AFTER_GAP);
    again.send({ type: "set-layout", layout: "single" });
    expect((await host.next("booth")).booth).toEqual({ layout: "single", left: "host" });
  });

  it("…and survive the room being unloaded from memory between changes (what Cloudflare does to a quiet room)", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const seated = (state: DurableObjectState, role: "host" | "guest") =>
      state.getWebSockets().find((w) => {
        const a = w.deserializeAttachment() as { state: string; seat?: number };
        return a.state === "seated" && a.seat === (role === "host" ? 0 : 1);
      })!;
    await runInDurableObject(roomStub(code), async (_instance, state) => {
      // Each change goes to a brand-new Room object: nothing it knows comes from memory.
      await new Room(state, env).webSocketMessage(
        seated(state, "host"),
        JSON.stringify({ type: "set-layout", layout: "strip-2" }),
      );
      now += 60_000;
      await new Room(state, env).webSocketMessage(
        seated(state, "guest"),
        JSON.stringify({ type: "swap-sides" }),
      );
    });
    expect((await guest.next("booth")).booth).toEqual({ layout: "strip-2", left: "host" });
    expect((await host.next("booth")).booth).toEqual({ layout: "strip-2", left: "host" }); // (same, for the host)
    expect((await guest.next("booth")).booth).toEqual({ layout: "strip-2", left: "guest" }); // the layout remembered
  });

  it("…and when both leave and come back (before the empty booth closes)", async () => {
    const { code, host, hostKey, hostPerson, guest } = await roomWithHost({ guest: true });
    guest.send({ type: "set-layout", layout: "grid-2x2" });
    await host.next("booth");
    guest.ws.close(1000, "bye");
    host.ws.close(1000, "bye");
    await guest.waitForClose();
    await host.waitForClose();
    await settle();
    const back = await joined(code, hostPerson, { seatKey: hostKey, name: "Alex" });
    expect((await back.next("welcome")).booth.layout).toBe("grid-2x2");
  });

  it("changing the booth writes nothing to storage (saved once, only when the last person leaves)", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    const writes: string[] = [];
    await runInDurableObject(roomStub(code), async (_instance, state) => {
      const storage = state.storage as unknown as Record<string, (...a: unknown[]) => unknown>;
      for (const name of ["put", "delete", "deleteAll", "setAlarm"]) {
        const original = storage[name]!.bind(state.storage);
        vi.spyOn(storage, name as never).mockImplementation(((...args: unknown[]) => {
          writes.push(name);
          return original(...args);
        }) as never);
      }
    });
    host.send({ type: "set-layout", layout: "single" });
    await guest.next("booth");
    await settle(AFTER_GAP);
    guest.send({ type: "swap-sides" });
    await host.next("booth");
    expect(writes).toEqual([]);
    // (The spy does catch writes: someone leaving writes, as it always has.)
    guest.ws.close(1000, "bye");
    await guest.waitForClose();
    await settle();
    expect(writes).toContain("put");
  });

  it("alone in the booth, your own connection being replaced (a network change, a second tab) keeps the layout", async () => {
    const hostPerson = person();
    const { code, hostKey } = await newRoomWithKey(hostPerson);
    const first = await joined(code, hostPerson, { seatKey: hostKey, name: "Alex" });
    await first.next("welcome");
    first.send({ type: "set-layout", layout: "grid-2x2" });
    await first.next("booth");
    // The old connection is still open when the new one says hello.
    const second = await joined(code, hostPerson, { seatKey: hostKey, name: "Alex" });
    expect((await second.next("welcome")).booth.layout).toBe("grid-2x2");
  });

  it("choosing the layout that's already chosen changes nothing: no update, and your partner isn't blocked", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    host.send({ type: "set-layout", layout: "strip-4" }); // already the classic strip
    guest.send({ type: "set-layout", layout: "single" }); // right after: a real change
    expect(await guest.next("booth")).toEqual({
      type: "booth",
      booth: { layout: "single", left: "host" },
      by: "guest",
    });
    await settle();
    expect(host.messages.filter((m) => m.type === "booth")).toHaveLength(1); // only the real one
  });

  it("Refresh room keeps the layout and sides for the new booth", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    guest.send({ type: "set-layout", layout: "strip-3" });
    await host.next("booth");
    await settle(AFTER_GAP);
    guest.send({ type: "swap-sides" });
    await host.next("booth");
    host.send({ type: "refresh-room" });
    const moved = await host.next("room-moved");
    const again = await joined(moved.code, person(), { seatKey: moved.seatKey, name: "Alex" });
    expect((await again.next("welcome")).booth).toEqual({ layout: "strip-3", left: "guest" });
  });

  it("a made-up layout is refused and changes nothing", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    host.send({ type: "set-layout", layout: "poster" });
    expect((await host.next("error")).code).toBe("bad-message");
    await settle();
    expect(guest.messages.filter((m) => m.type === "booth")).toEqual([]);
  });

  it("before saying hello, changing the booth closes the connection", async () => {
    const owner = person();
    const { code } = await newRoomWithKey(owner);
    const { socket } = await join(code, person(), { hello: false });
    socket!.send({ type: "swap-sides" });
    expect((await socket!.waitForClose()).code).toBe(CLOSE_CODES.badMessage);
  });

  it("changes closer together than half a second are ignored, so nobody can flicker the partner's screen", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    host.send({ type: "swap-sides" });
    await guest.next("booth");
    for (let i = 0; i < 10; i++) host.send({ type: "swap-sides" }); // spamming
    await settle(300);
    expect(guest.messages.filter((m) => m.type === "booth")).toEqual([]);
    await settle(AFTER_GAP);
    host.send({ type: "swap-sides" });
    expect((await guest.next("booth")).booth.left).toBe("host"); // a calm change goes through again
  });

  it("both pressing Swap sides at the same instant: one wins, and both screens agree", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    host.send({ type: "swap-sides" });
    guest.send({ type: "swap-sides" });
    await settle(300);
    const seenByHost = host.messages.filter((m) => m.type === "booth");
    const seenByGuest = guest.messages.filter((m) => m.type === "booth");
    expect(seenByHost).toHaveLength(1);
    expect(seenByGuest).toEqual(seenByHost);
  });

  it("booth changes count towards the person's hourly budget: change 1,000 is fine, 1,001 disconnects them", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const accepted = await runInDurableObject(roomStub(code), async (room, state) => {
      const ws = state.getWebSockets().find((w) => {
        const a = w.deserializeAttachment() as { state: string; seat?: number };
        return a.state === "seated" && a.seat === 0;
      })!;
      for (let i = 0; i < 1001; i++) {
        now += 600; // past the half-second gap, so each one is a real change
        await room.webSocketMessage(ws, JSON.stringify({ type: "swap-sides" }));
      }
      return true;
    });
    expect(accepted).toBe(true);
    expect((await host.waitForClose()).code).toBe(CLOSE_CODES.tooManyMessages);
    expect(guest.closed).toBeNull();
  });
});
