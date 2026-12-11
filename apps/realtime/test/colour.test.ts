import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  joined,
  mockTurnstile,
  newRoomWithKey,
  person,
  roomWithHost,
  startPhotobooth,
  type PairRoom,
} from "./helpers";

/**
 * #20 your name and colour, set in the lobby (tests written from docs/specs/20-lobby.md before the code). The
 * clock is faked.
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
type Booth = Extract<Socket["messages"][number], { type: "booth" }>["booth"];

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

const colour = (c: string) => ({ type: "set-colour", colour: c }) as never;

/** A host (with a remembered colour or none) alone in a new room; returns the welcome's booth too. */
async function hostAlone(hostColour?: string) {
  const hostPerson = person();
  const { code, hostKey } = await newRoomWithKey(hostPerson);
  const host = await joined(code, hostPerson, {
    seatKey: hostKey,
    name: "Alex",
    ...(hostColour ? { colour: hostColour } : {}),
  });
  return { code, hostKey, hostPerson, host, welcome: await host.next("welcome") };
}

describe("#20 P13, P14: your colour when you arrive", () => {
  it("to start: the host Pink and the guest Blue", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    expect((await roomBooth(room.code)).colours).toEqual({ host: "pink", guest: "blue" });
  });

  it("P16: your remembered colour (sent in your hello) when it's free (changed by #36 P3: Teal is gone, Lime instead)", async () => {
    const { code, host, welcome } = await hostAlone("lime");
    expect(welcome.booth.colours.host).toBe("lime");
    const guest = await joined(code, person(), { name: "Sam", colour: "violet" });
    expect((await guest.next("welcome")).booth.colours).toEqual({ host: "lime", guest: "violet" });
    expect((await host.next("booth")).booth.colours.guest).toBe("violet");
  });

  it("P14: a clash on arriving gives the next free one (the guest remembering the host's colour)", async () => {
    const { code } = await hostAlone("blue");
    // The guest's remembered Blue is taken: from their starting Blue on, Pink is the first free.
    const guest = await joined(code, person(), { name: "Sam", colour: "blue" });
    expect((await guest.next("welcome")).booth.colours).toEqual({ host: "blue", guest: "pink" });
  });

  it("P14: a guest with nothing remembered whose starting Blue is taken gets Pink (the next in the list)", async () => {
    const { code } = await hostAlone("blue");
    const guest = await joined(code, person(), { name: "Sam" });
    expect((await guest.next("welcome")).booth.colours.guest).toBe("pink");
  });

  it("P16: a late partner sees the colour you picked while alone", async () => {
    const { code, host } = await hostAlone();
    host.send(colour("green"));
    expect((await host.next("booth")).booth.colours.host).toBe("green");
    const guest = await joined(code, person(), { name: "Sam" });
    expect((await guest.next("welcome")).booth.colours).toEqual({ host: "green", guest: "blue" });
  });
});

describe("#20 P12: choosing a colour in the lobby", () => {
  it("either of you changes your own; both see it, with who changed it (changed by #36 P3: Teal is gone, Lime instead)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.guest.send(colour("lime"));
    let msg = await room.host.next("booth");
    while (msg.booth.colours.guest !== "lime") msg = await room.host.next("booth");
    expect(msg).toMatchObject({ by: "guest", booth: { colours: { host: "pink", guest: "lime" } } });
    let own = await room.guest.next("booth");
    while (own.booth.colours.guest !== "lime") own = await room.guest.next("booth");
    expect(own.by).toBe("guest");
  });

  it("choosing your own colour again changes nothing (no message)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    await settle();
    const before = room.host.messages.filter((m) => m.type === "booth").length;
    room.host.send(colour("pink"));
    await settle();
    expect(room.host.messages.filter((m) => m.type === "booth").length).toBe(before);
  });

  it("a colour change doesn't clear anyone's Ready", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send({ type: "set-ready", ready: true, layout: "4-cut", activity: "photobooth" });
    await untilBoth(room, (b) => b.ready.host);
    room.guest.send(colour("violet"));
    expect((await untilBoth(room, (b) => b.colours.guest === "violet")).ready.host).toBe(true);
  });
});

describe("#20 P14: never the same colour", () => {
  it("attack: your partner's colour is refused (nothing changes)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.guest.send(colour("pink"));
    expect((await room.guest.next("error")).code).toBe("not-allowed");
    await settle();
    expect((await roomBooth(room.code)).colours).toEqual({ host: "pink", guest: "blue" });
  });

  it("both clicking the same free colour at the same instant: the room keeps the first (changed by #36 P3: Teal is gone, Lime instead)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(colour("lime"));
    room.guest.send(colour("lime"));
    await untilBoth(room, (b) => b.colours.host === "lime");
    expect((await room.guest.next("error")).code).toBe("not-allowed");
    await settle();
    expect((await roomBooth(room.code)).colours).toEqual({ host: "lime", guest: "blue" });
  });

  it("the colour your partner just left is free again (changed by #36 P3: Teal is gone, Lime instead)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(colour("lime"));
    await untilBoth(room, (b) => b.colours.host === "lime");
    room.guest.send(colour("pink"));
    expect((await untilBoth(room, (b) => b.colours.guest === "pink")).colours.host).toBe("lime");
  });
});

describe("#20 P21: a colour change is cheap and checked", () => {
  it("attack: a made-up colour isn't a message (bad-message), nothing changes", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(colour("#000000"));
    expect((await room.host.next("error")).code).toBe("bad-message");
    expect((await roomBooth(room.code)).colours.host).toBe("pink");
  });

  it("at most one per 250 ms each: a second within 250 ms doesn't count; at 250 ms it does (changed by #36 P3: Yellow is gone, Baby Blue instead)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(colour("red"));
    await untilBoth(room, (b) => b.colours.host === "red");
    later(249);
    room.host.send(colour("green"));
    await settle();
    expect((await roomBooth(room.code)).colours.host).toBe("red");
    later(1);
    room.host.send(colour("baby-blue"));
    expect((await untilBoth(room, (b) => b.colours.host === "baby-blue")).colours.host).toBe(
      "baby-blue",
    );
  });

  it("the gap is your own: your partner's change at the same moment counts", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(colour("red"));
    room.guest.send(colour("green"));
    const b = await untilBoth(room, (b) => b.colours.host === "red" && b.colours.guest === "green");
    expect(b.colours).toEqual({ host: "red", guest: "green" });
  });

  it("colour changes write nothing to storage and set no alarms (changed by #36 P3: Teal is gone, Lime instead)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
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
    room.host.send(colour("lime"));
    await untilBoth(room, (b) => b.colours.host === "lime");
    later(300);
    room.guest.send(colour("violet"));
    await untilBoth(room, (b) => b.colours.guest === "violet");
    expect(writes).toEqual([]);
  });
});

describe("#20 P10: name and colour only in the lobby", () => {
  it("in the lobby, a name change reaches your partner", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    later(1_000);
    room.guest.send({ type: "set-name", name: "Sammy" });
    expect((await room.host.next("peer-updated")).peer).toMatchObject({
      role: "guest",
      name: "Sammy",
    });
  });

  it("attack: in an activity, the room refuses a colour change (changed by #36 P3: Teal is gone, Lime instead)", async () => {
    const room = await roomWithHost({ guest: true });
    room.guest.send(colour("lime"));
    expect((await room.guest.next("error")).code).toBe("not-allowed");
    await settle();
    expect((await roomBooth(room.code)).colours.guest).toBe("blue");
  });

  it("attack: in an activity, the room refuses a name change (your partner sees no change)", async () => {
    const room = await roomWithHost({ guest: true });
    later(1_000);
    room.guest.send({ type: "set-name", name: "Mallory" });
    expect((await room.guest.next("error")).code).toBe("not-allowed");
    await settle();
    expect(room.host.messages.filter((m) => m.type === "peer-updated")).toEqual([]);
  });

  it("a reconnect in an activity keeps the name and colour the room has for your seat (changed by #36 P3: Teal is gone, Lime instead)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.guest.send(colour("lime"));
    await untilBoth(room, (b) => b.colours.guest === "lime");
    await startPhotobooth(room);
    room.guest.ws.close(1000, "reload");
    await room.guest.waitForClose();
    const back = await joined(room.code, room.guestPerson, {
      seatKey: room.guestKey,
      name: "Somebody else",
      colour: "red",
    });
    const welcome = await back.next("welcome");
    expect(welcome.you.name).toBe("Sam");
    expect(welcome.booth.colours.guest).toBe("lime");
    const seen = await room.host.next("peer-joined");
    expect(seen.peer.name).toBe("Sam");
  });

  it("P16: a reload in the lobby keeps your colour (the room's), with nothing remembered", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.guest.send(colour("violet"));
    await untilBoth(room, (b) => b.colours.guest === "violet");
    room.guest.ws.close(1000, "reload");
    await room.guest.waitForClose();
    const back = await joined(room.code, room.guestPerson, { seatKey: room.guestKey, name: "Sam" });
    expect((await back.next("welcome")).booth.colours.guest).toBe("violet");
  });

  it("in the lobby, a reconnect uses the name you come back with", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.guest.ws.close(1000, "reload");
    await room.guest.waitForClose();
    const back = await joined(room.code, room.guestPerson, {
      seatKey: room.guestKey,
      name: "Sammy",
    });
    expect((await back.next("welcome")).you.name).toBe("Sammy");
  });
});

describe("#20 review: the room always answers a colour change", () => {
  it("a change inside the 250 ms gap is answered (rate-limited, about your colour), not dropped silently", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(colour("red"));
    await untilBoth(room, (b) => b.colours.host === "red");
    later(100);
    room.host.send(colour("green"));
    expect(await room.host.next("error")).toMatchObject({ code: "rate-limited", about: "colour" });
  });

  it("a refused colour says it's about your colour (so the browser goes back to the room's)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.guest.send(colour("pink"));
    expect(await room.guest.next("error")).toMatchObject({ code: "not-allowed", about: "colour" });
  });

  it("a refused name says it's about your name", async () => {
    const room = await roomWithHost({ guest: true });
    later(1_000);
    room.guest.send({ type: "set-name", name: "Mallory" });
    expect(await room.guest.next("error")).toMatchObject({ code: "not-allowed", about: "name" });
  });
});

describe("#20 review: in an activity, a seat's colour stays (P10)", () => {
  async function limeGuestInActivity() {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.guest.send(colour("lime"));
    await untilBoth(room, (b) => b.colours.guest === "lime");
    await startPhotobooth(room);
    return room;
  }

  it("attack: rejoining without the seat key (a takeover) can't bring a new colour (changed by #36 P3: Teal is gone, Lime instead)", async () => {
    const room = await limeGuestInActivity();
    room.guest.ws.close(1000, "bye");
    await room.guest.waitForClose();
    await room.host.next("peer-left");
    const other = await joined(room.code, person(), { name: "Sam", colour: "red" });
    expect((await other.next("welcome")).booth.colours.guest).toBe("lime");
  });

  it("after you've both left mid-activity, coming back with another remembered colour keeps the room's (changed by #36 P3: Teal is gone, Lime instead)", async () => {
    const room = await limeGuestInActivity();
    for (const who of [room.guest, room.host]) {
      who.ws.close(1000, "bye");
      await who.waitForClose();
    }
    await settle();
    const host = await joined(room.code, room.hostPerson, { seatKey: room.hostKey, name: "Alex" });
    await host.next("welcome");
    const guest = await joined(room.code, room.guestPerson, {
      seatKey: room.guestKey,
      name: "Sam",
      colour: "red",
    });
    expect((await guest.next("welcome")).booth.colours.guest).toBe("lime");
  });
});
