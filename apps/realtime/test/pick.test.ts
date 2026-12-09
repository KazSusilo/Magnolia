import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bothPickLayout, joined, mockTurnstile, roomWithHost, type PairRoom } from "./helpers";

/**
 * #18: the Pick step, with the room as the referee (tests written from docs/specs/18-pick.md before the code).
 * The clock is faked, so "31 s later" is exact.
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
type Booth =
  Awaited<ReturnType<Socket["next"]>> extends infer M
    ? M extends { type: "booth"; booth: infer B }
      ? B
      : never
    : never;
type Layout = "4-cut" | "2-cut" | "polaroid";

async function untilBoth(room: PairRoom, ok: (b: Booth) => boolean): Promise<Booth> {
  let found: Booth | null = null;
  for (const who of [room.host, room.guest]) {
    for (;;) {
      const msg = await who.next("booth");
      if (ok(msg.booth)) {
        if (who === room.host) found = msg.booth;
        break;
      }
    }
  }
  return found!;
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

/** A whole shoot, automatic 10 s, for `layout` (2-cut: 4 photos; 4-cut: 6; Polaroid: 3). Ends 1 s after the last. */
async function shot(layout: Layout = "2-cut") {
  const room = await roomWithHost({ guest: true });
  // (changed by #30 P33: each of you picks the layout; the card's changes once you both picked it)
  if (layout !== "4-cut") await bothPickLayout(room, layout);
  for (const who of [room.host, room.guest]) who.send({ type: "set-ready", ready: true, layout });
  await untilBoth(room, (b) => b.step === "shoot");
  const settings = { timer: 10, oneByOne: false } as const;
  room.host.send({ type: "set-shoot", ...settings });
  await untilBoth(room, (b) => !b.shoot.oneByOne);
  later(600);
  for (const who of [room.host, room.guest]) {
    who.send({ type: "set-ready", ready: true, layout, shoot: settings });
  }
  const started = await untilBoth(room, (b) => b.shoot.run !== null);
  later(started.shoot.run!.count * 10_000 + 1_000);
  return { ...room, layout };
}

/** "Put photo `photo` in slot `slot`, which I saw holding `was`." */
const move = (slot: number, photo: number | null, was: number | null) =>
  ({ type: "set-pick", slot, photo, was }) as const;

/** Next on Pick, naming the card you saw. */
const next = (layout: Layout, pick: Array<number | null>, ready = true) =>
  ({ type: "set-ready", ready, layout, pick }) as const;

describe("#18 P5: on to Pick with an empty card", () => {
  it("after the last photo, Pick, with one empty slot per layout photo (2 cut: 2)", async () => {
    const room = await shot("2-cut");
    room.guest.ws.close(1000, "reload");
    await room.host.next("peer-left");
    const again = await joined(room.code, room.guestPerson, {
      seatKey: room.guestKey,
      name: "Sam",
    });
    const { booth } = await again.next("welcome");
    expect(booth.step).toBe("pick");
    expect(booth.pick).toEqual([null, null]);
    expect(booth.shoot.photos).toHaveLength(4);
  });
});

describe("#18 P6, P7: one card, either of you moves photos, the room decides", () => {
  it("the host puts photo 3 in slot 0, the guest photo 1 in slot 1: both see the same card", async () => {
    const room = await shot();
    room.host.send(move(0, 3, null));
    expect((await untilBoth(room, (b) => b.pick[0] === 3)).step).toBe("pick");
    room.guest.send(move(1, 1, null));
    expect((await untilBoth(room, (b) => b.pick[1] === 1)).pick).toEqual([3, 1]);
  });

  it("every move counts: no half-second gap (three moves within 100 ms all land)", async () => {
    const room = await shot("4-cut");
    room.host.send(move(0, 0, null));
    room.host.send(move(1, 1, null));
    room.guest.send(move(2, 2, null));
    // (in whatever order they arrive)
    const all = await untilBoth(room, (b) => b.pick.filter((p) => p !== null).length === 3);
    expect(all.pick).toEqual([0, 1, 2, null]);
  });

  it("each photo only once: moving a photo on the card swaps it with what was there", async () => {
    const room = await shot();
    room.host.send(move(0, 3, null));
    room.host.send(move(1, 2, null));
    await untilBoth(room, (b) => b.pick[1] === 2);
    room.guest.send(move(1, 3, 2));
    expect((await untilBoth(room, (b) => b.pick[1] === 3)).pick).toEqual([2, 3]);
  });

  it("taking a photo off the card empties its slot", async () => {
    const room = await shot();
    room.host.send(move(0, 3, null));
    await untilBoth(room, (b) => b.pick[0] === 3);
    room.guest.send(move(0, null, 3));
    expect((await untilBoth(room, (b) => b.pick[0] === null)).pick).toEqual([null, null]);
  });

  it("P7 boundary: you both drop a photo in the same slot at the same instant: the first one stays", async () => {
    const room = await shot();
    room.host.send(move(0, 3, null));
    room.guest.send(move(0, 1, null)); // (saw it empty too)
    await untilBoth(room, (b) => b.pick[0] === 3);
    await settle();
    expect((await roomBooth(room.code)).pick).toEqual([3, null]);
  });

  it("attack: a slot or photo that doesn't exist, or a move before Pick, changes nothing", async () => {
    const room = await shot();
    room.host.send(move(2, 0, null)); // (2 cut: slots 0 and 1)
    room.host.send(move(0, 4, null)); // (4 photos: 0–3)
    await settle();
    expect((await roomBooth(room.code)).pick ?? []).not.toContain(4);

    const early = await roomWithHost({ guest: true });
    early.host.send(move(0, 0, null));
    await settle();
    expect((await roomBooth(early.code)).pick ?? []).toEqual([]);
  });

  it("attack: a malformed move is rejected as a bad message", async () => {
    const room = await shot();
    room.host.send({ type: "set-pick", slot: 0.5, photo: 1, was: null } as never);
    expect((await room.host.next("error")).code).toBe("bad-message");
    room.host.send({ type: "set-pick", slot: 0, photo: "1", was: null } as never);
    expect((await room.host.next("error")).code).toBe("bad-message");
    room.host.send({ type: "set-pick", slot: 99, photo: 1, was: null } as never);
    expect((await room.host.next("error")).code).toBe("bad-message");
  });
});

describe("#18 P8: Next, together", () => {
  it("both press Next on a full card: on to Style", async () => {
    const room = await shot();
    room.host.send(move(0, 3, null));
    room.host.send(move(1, 0, null));
    await untilBoth(room, (b) => b.pick[1] === 0);
    room.host.send(next("2-cut", [3, 0]));
    await untilBoth(room, (b) => b.ready.host);
    room.guest.send(next("2-cut", [3, 0]));
    const b = await untilBoth(room, (b) => b.step === "style");
    expect(b.ready).toEqual({ host: false, guest: false });
    expect(b.pick).toEqual([3, 0]);
  });

  it("negative: Next on a card with an empty slot doesn't count", async () => {
    const room = await shot();
    room.host.send(move(0, 3, null));
    await untilBoth(room, (b) => b.pick[0] === 3);
    room.host.send(next("2-cut", [3, null]));
    room.guest.send(next("2-cut", [3, null]));
    await settle();
    const b = await roomBooth(room.code);
    expect(b.step).toBe("pick");
    expect(b.ready).toEqual({ host: false, guest: false });
  });

  it("a move clears both Nexts; a Next for the card before a move doesn't count", async () => {
    const room = await shot();
    room.host.send(move(0, 3, null));
    room.host.send(move(1, 0, null));
    await untilBoth(room, (b) => b.pick[1] === 0);
    room.host.send(next("2-cut", [3, 0]));
    await untilBoth(room, (b) => b.ready.host);
    room.guest.send(move(1, 2, 0)); // (just before the guest's own Next for the old card)
    room.guest.send(next("2-cut", [3, 0]));
    await untilBoth(room, (b) => b.pick[1] === 2);
    await settle();
    const b = await roomBooth(room.code);
    expect(b.step).toBe("pick");
    expect(b.ready).toEqual({ host: false, guest: false });
  });

  it("Next without naming the card doesn't count", async () => {
    const room = await shot();
    room.host.send(move(0, 3, null));
    room.host.send(move(1, 0, null));
    await untilBoth(room, (b) => b.pick[1] === 0);
    for (const who of [room.host, room.guest]) {
      who.send({ type: "set-ready", ready: true, layout: "2-cut" });
    }
    await settle();
    expect((await roomBooth(room.code)).step).toBe("pick");
  });
});

describe("#18 P9: no going back from Pick", () => {
  it("Back on Pick is refused (no reshoot, no new layout) (changed by #30 P33)", async () => {
    const room = await shot();
    room.host.send(move(0, 3, null));
    await untilBoth(room, (b) => b.pick[0] === 3);
    later(600);
    room.host.send({ type: "step-back" });
    // (#30 P33: both send it, so a layout let through would change the card's; nor do your picks change.)
    room.host.send({ type: "set-layout", layout: "4-cut" });
    room.guest.send({ type: "set-layout", layout: "4-cut" });
    await settle();
    const b = await roomBooth(room.code);
    expect(b.step).toBe("pick");
    expect(b.layout).toBe("2-cut");
    expect(b.layouts).toEqual({ host: "2-cut", guest: "2-cut" });
  });
});

describe("#18 P10, P11: kept, and cheap", () => {
  it("the card survives a reload", async () => {
    const room = await shot();
    room.host.send(move(1, 2, null));
    await untilBoth(room, (b) => b.pick[1] === 2);
    room.guest.ws.close(1000, "reload");
    await room.host.next("peer-left");
    const again = await joined(room.code, room.guestPerson, {
      seatKey: room.guestKey,
      name: "Sam",
    });
    expect((await again.next("welcome")).booth.pick).toEqual([null, 2]);
  });

  it("the card survives you both leaving (the room saves the booth when the last person leaves)", async () => {
    const room = await shot();
    room.host.send(move(0, 1, null));
    await untilBoth(room, (b) => b.pick[0] === 1);
    room.guest.ws.close(1000, "bye");
    await room.host.next("peer-left");
    room.host.ws.close(1000, "bye");
    await settle();
    const again = await joined(room.code, room.hostPerson, { seatKey: room.hostKey, name: "Alex" });
    expect((await again.next("welcome")).booth.pick).toEqual([1, null]);
  });

  it("moves and Nexts write nothing to storage and set no alarms", async () => {
    const room = await shot();
    room.host.send(move(0, 0, null));
    await untilBoth(room, (b) => b.pick[0] === 0);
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
    room.guest.send(move(1, 3, null));
    await untilBoth(room, (b) => b.pick[1] === 3);
    room.host.send(next("2-cut", [0, 3]));
    await untilBoth(room, (b) => b.ready.host);
    expect(writes).toEqual([]);
  });
});

describe("#18 (review): a booth saved before Pick existed", () => {
  it("on Pick with no card: it gets an empty one, so photos can be placed and Next works", async () => {
    const room = await shot();
    // (as an older version left it: on Pick, no card)
    await runInDurableObject(roomStub(room.code), async (_i, state) => {
      for (const ws of state.getWebSockets()) {
        const a = ws.deserializeAttachment() as { booth?: Record<string, unknown> };
        if (a.booth) {
          const old = { ...a.booth };
          delete old.pick;
          ws.serializeAttachment({
            ...a,
            booth: {
              ...old,
              step: "pick",
              shoot: {
                ...(old.shoot as object),
                run: null,
                screen: "done",
                photos: ["host", "host", "host", "host"],
              },
            },
          });
        }
      }
    });
    room.host.send(move(1, 2, null));
    expect((await untilBoth(room, (b) => b.pick[1] === 2)).pick).toEqual([null, 2]);
  });

  it("all photos in but not yet on Pick (an older booth): Ready opens Pick with an empty card", async () => {
    const room = await shot();
    await runInDurableObject(roomStub(room.code), async (_i, state) => {
      for (const ws of state.getWebSockets()) {
        const a = ws.deserializeAttachment() as { booth?: Record<string, unknown> };
        if (a.booth) {
          const old = { ...a.booth };
          delete old.pick;
          const shoot = {
            ...(old.shoot as object),
            run: null,
            screen: "done",
            photos: ["host", "host", "host", "host"],
          };
          ws.serializeAttachment({ ...a, booth: { ...old, step: "shoot", shoot } });
        }
      }
    });
    for (const who of [room.host, room.guest]) {
      who.send({
        type: "set-ready",
        ready: true,
        layout: "2-cut",
        shoot: { timer: 10, oneByOne: false },
      });
    }
    const b = await untilBoth(room, (b) => b.step === "pick");
    expect(b.pick).toEqual([null, null]);
  });
});
