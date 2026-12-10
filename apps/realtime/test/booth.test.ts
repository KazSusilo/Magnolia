import { env, runInDurableObject } from "cloudflare:test";
import { CLOSE_CODES } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Room } from "../src/room";
import {
  bothPickLayout,
  join,
  joined,
  mockTurnstile,
  newRoomWithKey,
  person,
  roomWithHost,
} from "./helpers";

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
    expect((await socket.next("welcome")).booth).toMatchObject({ layout: "4-cut", left: "host" });
  });

  it("either person can choose the layout; both see it, with who chose it (changed by #30 P33)", async () => {
    // (#30 P33: each of you picks; the card's layout changes once you both picked the same.)
    const room = await roomWithHost({ guest: true });
    const { host, guest } = room;
    guest.send({ type: "set-layout", layout: "grid" });
    const picked = {
      booth: { layout: "4-cut", layouts: { host: "4-cut", guest: "grid" } },
      by: "guest",
    };
    expect(await host.next("booth")).toMatchObject(picked); // the guest's pick, seen by both
    expect(await guest.next("booth")).toMatchObject(picked);
    host.send({ type: "set-layout", layout: "grid" });
    const update = { type: "booth", booth: { layout: "grid", left: "host" }, by: "host" };
    expect(await host.next("booth")).toMatchObject(update);
    expect(await guest.next("booth")).toMatchObject(update);
    await settle(AFTER_GAP);
    await bothPickLayout(room, "polaroid"); // (the host first this time)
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

  it("the layout and sides are kept for someone joining (or reloading) later (changed by #30 P33)", async () => {
    const room = await roomWithHost({ guest: true });
    const { code, host, guest, guestKey, guestPerson } = room;
    await bothPickLayout(room, "2-cut"); // (changed by #30 P33: both pick it)
    await settle(AFTER_GAP);
    host.send({ type: "swap-sides" });
    await host.next("booth");
    guest.ws.close(1000, "reload");
    await guest.waitForClose();
    const again = await joined(code, guestPerson, { seatKey: guestKey, name: "Sam" });
    expect((await again.next("welcome")).booth).toMatchObject({ layout: "2-cut", left: "guest" });
  });

  it("after your partner reloads, either of you can keep changing things (changed by #30 P33)", async () => {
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
    again.send({ type: "set-layout", layout: "polaroid" });
    expect((await host.next("booth")).booth).toMatchObject({
      layouts: { guest: "polaroid" },
      left: "host",
    });
    host.send({ type: "set-layout", layout: "polaroid" }); // (#30 P33: both pick it)
    for (;;) if ((await again.next("booth")).booth.layout === "polaroid") break; // (after its own copy)
    expect((await host.next("booth")).booth).toMatchObject({ layout: "polaroid", left: "host" });
  });

  it("…and survive the room being unloaded from memory between changes (what Cloudflare does to a quiet room) (changed by #30 P33)", async () => {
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
        JSON.stringify({ type: "set-layout", layout: "2-cut" }),
      );
      now += 60_000;
      // (#30 P33: the guest picks it too, so it's the card's; the host's pick has to be remembered for that.)
      await new Room(state, env).webSocketMessage(
        seated(state, "guest"),
        JSON.stringify({ type: "set-layout", layout: "2-cut" }),
      );
      now += 60_000;
      await new Room(state, env).webSocketMessage(
        seated(state, "guest"),
        JSON.stringify({ type: "swap-sides" }),
      );
    });
    expect((await guest.next("booth")).booth).toMatchObject({
      layout: "4-cut",
      layouts: { host: "2-cut" },
    });
    expect((await guest.next("booth")).booth).toMatchObject({ layout: "2-cut", left: "host" }); // the host's pick remembered
    for (let i = 0; i < 2; i++) await host.next("booth"); // (the same two, for the host)
    expect((await host.next("booth")).booth).toMatchObject({ layout: "2-cut", left: "guest" }); // (same, for the host)
    expect((await guest.next("booth")).booth).toMatchObject({ layout: "2-cut", left: "guest" }); // the layout remembered
  });

  it("…and when both leave and come back (before the empty booth closes) (changed by #30 P33)", async () => {
    const room = await roomWithHost({ guest: true });
    const { code, host, hostKey, hostPerson, guest } = room;
    await bothPickLayout(room, "grid"); // (#30 P33: both pick it)
    guest.ws.close(1000, "bye");
    host.ws.close(1000, "bye");
    await guest.waitForClose();
    await host.waitForClose();
    await settle();
    const back = await joined(code, hostPerson, { seatKey: hostKey, name: "Alex" });
    expect((await back.next("welcome")).booth.layout).toBe("grid");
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
    host.send({ type: "set-layout", layout: "polaroid" });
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

  it("alone in the booth, your own connection being replaced (a network change, a second tab) keeps the layout (changed by #30 P33)", async () => {
    // (#20: alone on Layout means your partner was here and left: the lobby comes first.)
    // (#30 P33: alone, what you choose is your own pick; the card's layout waits for your partner's.)
    const { code, hostKey, hostPerson, host: first, guest } = await roomWithHost({ guest: true });
    guest.ws.close(1000, "bye");
    await guest.waitForClose();
    await first.next("peer-left");
    first.send({ type: "set-layout", layout: "grid" });
    for (;;) if ((await first.next("booth")).booth.layouts.host === "grid") break;
    // The old connection is still open when the new one says hello.
    const second = await joined(code, hostPerson, { seatKey: hostKey, name: "Alex" });
    expect((await second.next("welcome")).booth).toMatchObject({
      layout: "4-cut",
      layouts: { host: "grid" },
    });
  });

  it("choosing the layout that's already chosen changes nothing: no update, and your partner isn't blocked (changed by #30 P33)", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    host.send({ type: "set-layout", layout: "4-cut" }); // already the classic strip (and the host's pick)
    guest.send({ type: "set-layout", layout: "polaroid" }); // right after: a real change (the guest's pick)
    expect(await guest.next("booth")).toMatchObject({
      type: "booth",
      booth: { layout: "4-cut", layouts: { host: "4-cut", guest: "polaroid" }, left: "host" },
      by: "guest",
    });
    await settle();
    expect(host.messages.filter((m) => m.type === "booth")).toHaveLength(1); // only the real one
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

describe("Ready: you both move on together (tests written before the feature)", () => {
  const readyOf = async (socket: {
    next: (t: "booth") => Promise<{ booth: { ready: unknown; step: string } }>;
  }) => (await socket.next("booth")).booth;

  it("once both have pressed Ready, you both move on to the Shoot step, and Ready clears", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    host.send({ type: "set-ready", ready: true, layout: "4-cut" });
    expect(await readyOf(guest)).toMatchObject({
      step: "layout",
      ready: { host: true, guest: false },
    });
    expect(await readyOf(host)).toMatchObject({ ready: { host: true, guest: false } });
    guest.send({ type: "set-ready", ready: true, layout: "4-cut" });
    expect(await readyOf(host)).toEqual(
      expect.objectContaining({ step: "shoot", ready: { host: false, guest: false } }),
    );
    expect((await readyOf(guest)).step).toBe("shoot");
  });

  it("pressing it again takes it back", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    host.send({ type: "set-ready", ready: true, layout: "4-cut" });
    await readyOf(guest);
    host.send({ type: "set-ready", ready: false, layout: "4-cut" });
    expect(await readyOf(guest)).toMatchObject({ ready: { host: false, guest: false } });
  });

  it("both pressing Ready at the same instant: both count (Ready has no half-second gap)", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    host.send({ type: "set-ready", ready: true, layout: "4-cut" });
    guest.send({ type: "set-ready", ready: true, layout: "4-cut" });
    await settle(300);
    const last = host.messages.filter((m) => m.type === "booth").at(-1) as {
      booth: { step: string };
    };
    expect(last.booth.step).toBe("shoot");
  });

  it("changing the layout clears your own Ready only (changed by #30 P33, then by #32 P12)", async () => {
    // (#32 P12: each Select is for its own pick; changing yours clears yours, your partner's stays.)
    const { host, guest } = await roomWithHost({ guest: true });
    host.send({ type: "set-ready", ready: true, layout: "4-cut" });
    await readyOf(guest);
    await readyOf(host); // (the host's own copy)
    guest.send({ type: "set-layout", layout: "grid" });
    expect(await readyOf(host)).toMatchObject({
      layout: "4-cut",
      layouts: { guest: "grid" },
      ready: { host: true, guest: false },
    });
  });

  it("swapping sides doesn't clear Ready (the strip is the same)", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    host.send({ type: "set-ready", ready: true, layout: "4-cut" });
    await readyOf(guest);
    await readyOf(host); // (the host's own copy)
    await settle(AFTER_GAP);
    guest.send({ type: "swap-sides" });
    expect(await readyOf(host)).toMatchObject({
      left: "guest",
      ready: { host: true, guest: false },
    });
  });

  it("alone, Ready can't move the booth on (you wait for your partner)", async () => {
    // (#20: alone on Layout means your partner was here and left.)
    const { host, guest } = await roomWithHost({ guest: true });
    guest.ws.close(1000, "bye");
    await guest.waitForClose();
    await host.next("peer-left");
    host.send({ type: "set-ready", ready: true, layout: "4-cut" });
    expect(await readyOf(host)).toMatchObject({
      step: "layout",
      ready: { host: true, guest: false },
    });
  });

  it("when someone leaves, Ready clears for both (you agree again when they're back)", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    guest.send({ type: "set-ready", ready: true, layout: "4-cut" });
    await readyOf(host);
    host.send({ type: "set-ready", ready: false, layout: "4-cut" }); // (nothing to change: no update)
    guest.ws.close(1000, "bye");
    await guest.waitForClose();
    expect(await readyOf(host)).toMatchObject({ ready: { host: false, guest: false } });
  });

  it("no Back from the Shoot step to Layout (changed by #32 P18: it used to work on Get ready)", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    host.send({ type: "set-ready", ready: true, layout: "4-cut" });
    guest.send({ type: "set-ready", ready: true, layout: "4-cut" });
    await settle(300);
    host.messages.splice(0);
    guest.send({ type: "step-back" });
    await settle();
    expect(host.messages.filter((m) => m.type === "booth")).toEqual([]);
  });

  it("Ready only works on the Layout step (the Shoot step has no Ready yet), and Back does nothing on Layout", async () => {
    const { host, guest } = await roomWithHost({ guest: true });
    host.send({ type: "step-back" }); // already on Layout
    await settle();
    expect(guest.messages.filter((m) => m.type === "booth")).toEqual([]);
    host.send({ type: "set-ready", ready: true, layout: "4-cut" });
    guest.send({ type: "set-ready", ready: true, layout: "4-cut" });
    await settle(300);
    const onShoot = guest.messages.filter((m) => m.type === "booth").at(-1) as {
      booth: { step: string };
    };
    expect(onShoot.booth.step).toBe("shoot"); // (really on Shoot first)
    guest.messages.splice(0);
    host.send({ type: "set-ready", ready: true, layout: "4-cut" }); // on Shoot now
    await settle();
    expect(guest.messages.filter((m) => m.type === "booth")).toEqual([]);
  });

  it("the step and Ready are kept for someone joining later, and cost no storage writes", async () => {
    const { code, host, guest, guestKey, guestPerson } = await roomWithHost({ guest: true });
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
    host.send({ type: "set-ready", ready: true, layout: "4-cut" });
    guest.send({ type: "set-ready", ready: true, layout: "4-cut" });
    await settle(300);
    guest.send({ type: "step-back" });
    await settle(AFTER_GAP);
    host.send({ type: "set-ready", ready: true, layout: "4-cut" });
    guest.send({ type: "set-ready", ready: true, layout: "4-cut" });
    await settle(300);
    expect(writes).toEqual([]);
    const third = await join(code, guestPerson, { hello: { seatKey: guestKey, name: "Sam" } });
    expect((await third.socket!.next("welcome")).booth).toMatchObject({ step: "shoot" });
  });
});

describe("review fixes for Ready (tests written before the fixes)", () => {
  it("a Ready for your own layout counts even if your partner just switched away; nobody moves on (changed by #30 P33, then by #32 P12)", async () => {
    // (#32 P12: you can Select while you differ; you only move on once you both selected the same one.)
    const { host, guest } = await roomWithHost({ guest: true });
    guest.send({ type: "set-layout", layout: "grid" });
    host.send({ type: "set-ready", ready: true, layout: "4-cut" }); // Alex still saw the 4-cut
    await settle(300);
    const last = guest.messages.filter((m) => m.type === "booth").at(-1) as {
      booth: { layout: string; ready: { host: boolean } };
    };
    expect(last.booth).toMatchObject({
      step: "layout",
      layout: "4-cut",
      layouts: { host: "4-cut", guest: "grid" },
      ready: { host: true },
    });
  });

  it("a partner whose connection went silent (gone for 90 s) doesn't count as here: your Ready can't move on without them", async () => {
    const { code, host, guest } = await roomWithHost({ guest: true });
    guest.send({ type: "set-ready", ready: true, layout: "4-cut" });
    await host.next("booth");
    let now = Date.now() + 120_000; // two minutes later; the guest has said nothing since
    vi.spyOn(Date, "now").mockImplementation(() => now);
    await runInDurableObject(roomStub(code), async (room, state) => {
      const hostWs = state.getWebSockets().find((w) => {
        const a = w.deserializeAttachment() as { state: string; seat?: number };
        return a.state === "seated" && a.seat === 0;
      })!;
      now += 1;
      await room.webSocketMessage(
        hostWs,
        JSON.stringify({ type: "set-ready", ready: true, layout: "4-cut" }),
      );
    });
    const last = host.messages.filter((m) => m.type === "booth").at(-1) as {
      booth: { step: string };
    };
    expect(last.booth.step).toBe("layout");
    expect(guest.closed).toBeNull(); // (just quiet, not gone)
  });

  it("after your own connection is replaced, the newest booth state wins (not the old connection's copy) (changed by #30 P33)", async () => {
    // (#20: alone on Layout means your partner was here and left: the lobby comes first.)
    const { code, hostKey, hostPerson, host: first, guest } = await roomWithHost({ guest: true });
    guest.ws.close(1000, "bye");
    await guest.waitForClose();
    await first.next("peer-left");
    // (#30 P33: alone, it's your own pick that changes.)
    first.send({ type: "set-layout", layout: "grid" });
    for (;;) if ((await first.next("booth")).booth.layouts.host === "grid") break;
    // A second connection (a new network, a second tab) replaces the first, then changes the layout again.
    const second = await joined(code, hostPerson, { seatKey: hostKey, name: "Alex" });
    await second.next("welcome");
    await settle(AFTER_GAP);
    second.send({ type: "set-layout", layout: "polaroid" });
    await second.next("booth");
    const third = await joined(code, hostPerson, { seatKey: hostKey, name: "Alex" });
    expect((await third.next("welcome")).booth.layouts.host).toBe("polaroid");
  });
});
