import { env, runInDurableObject } from "cloudflare:test";
import { activityRules } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  joined,
  mockTurnstile,
  newRoomWithKey,
  person,
  roomWithHost,
  type PairRoom,
} from "./helpers";

/**
 * #30 the new look: each of you picks (P15), Random (P17) and your local time (P11), with the room as the referee
 * (tests written from docs/specs/30-ui-revamp.md before the code). The clock is faked.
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
async function until(who: Socket, ok: (b: Booth) => boolean): Promise<Booth> {
  for (;;) {
    const m = await who.next("booth");
    if (ok(m.booth)) return m.booth;
  }
}
const pick = (activity: string) => ({ type: "set-activity", activity });
const ready = (activity: string, r = true) => ({
  type: "set-ready",
  ready: r,
  layout: "4-cut",
  activity,
});
/** Pretend more activities are available (as they will be): the room asks the shared rules. */
const pretendAvailable = (ids: string[]) =>
  vi.spyOn(activityRules, "availableIds").mockReturnValue(ids as never);

describe("#30 P15: each of you picks", () => {
  // (Picking needs more than one available activity: pretend they all are, as they will be. P22 is below.)
  beforeEach(() => {
    pretendAvailable(["photobooth", "draw", "word-chain", "colour-match"]);
  });
  it("your pick is yours: your partner's stays where it was", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.guest.send(pick("word-chain"));
    const b = await until(room.host, (b) => b.picks.guest === "word-chain");
    expect(b.picks.host).toBe("photobooth");
  });

  it("attack: one that isn't on the list isn't a message at all", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(pick("poker"));
    expect((await room.host.next("error")).code).toBe("bad-message");
  });

  it("joining starts on the host's pick", async () => {
    const hostPerson = person();
    const { code, hostKey } = await newRoomWithKey(hostPerson);
    const host = await joined(code, hostPerson, { seatKey: hostKey, name: "Alex" });
    await host.next("welcome");
    host.send(pick("word-chain"));
    await until(host, (b) => b.picks.host === "word-chain");
    const guest = await joined(code, person(), { name: "Sam" });
    expect((await guest.next("welcome")).booth.picks).toEqual({
      host: "word-chain",
      guest: "word-chain",
    });
  });

  it("agreed and both Ready, on an available one: it starts (the Photobooth's Layout)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(ready("photobooth"));
    room.guest.send(ready("photobooth"));
    const b = await until(room.host, (b) => b.step === "layout");
    expect(b.activity).toBe("photobooth");
  });

  it("attack: a Ready when your picks differ is refused (nothing starts)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.guest.send(pick("word-chain"));
    await until(room.host, (b) => b.picks.guest === "word-chain");
    later(1000);
    room.host.send(ready("photobooth"));
    room.guest.send(ready("word-chain"));
    await settle();
    expect(await roomBooth(room.code)).toMatchObject({
      step: "lobby",
      ready: { host: false, guest: false },
    });
  });

  it("a Ready for a pick you've since changed doesn't count", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(pick("word-chain"));
    await until(room.host, (b) => b.picks.host === "word-chain");
    later(1000);
    room.host.send(ready("photobooth")); // (sent before the browser saw its own change)
    await settle();
    expect((await roomBooth(room.code)).ready.host).toBe(false);
  });

  it("changing your pick clears your own Ready only (changed by #32 P12)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(ready("photobooth"));
    await until(room.guest, (b) => b.ready.host);
    room.guest.send(pick("word-chain"));
    const b = await until(room.host, (b) => b.picks.guest === "word-chain");
    expect(b.ready).toEqual({ host: true, guest: false });
  });

  it("cost: your own picks are at most one per 250 ms; your partner's don't wait for yours", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(pick("draw"));
    await until(room.host, (b) => b.picks.host === "draw");
    later(100);
    room.host.send(pick("word-chain")); // too soon: ignored
    room.guest.send(pick("colour-match")); // the partner's own: counts
    await settle();
    expect((await roomBooth(room.code)).picks).toEqual({ host: "draw", guest: "colour-match" });
    later(250);
    room.host.send(pick("word-chain"));
    await until(room.host, (b) => b.picks.host === "word-chain");
  });

  it("many at once: both change at the same instant: both count, and nothing starts", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(pick("draw"));
    room.guest.send(pick("word-chain"));
    await settle();
    expect(await roomBooth(room.code)).toMatchObject({
      step: "lobby",
      picks: { host: "draw", guest: "word-chain" },
    });
  });

  it("only in the lobby: in an activity, a pick is refused", async () => {
    const room = await roomWithHost({ guest: true });
    room.host.send(pick("word-chain"));
    expect((await room.host.next("error")).code).toBe("not-allowed");
  });
});

describe("#30 P22: Coming soon can't be picked", () => {
  it("attack: picking one that isn't available is refused; your pick stays (#83: Word Chain; Doodle is live)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(pick("word-chain"));
    expect((await room.host.next("error")).code).toBe("not-allowed");
    await settle();
    expect((await roomBooth(room.code)).picks.host).toBe("photobooth");
  });

  it("an activity that stops being available after you both picked it can't start", async () => {
    const spy = pretendAvailable(["photobooth", "draw"]);
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(pick("draw"));
    room.guest.send(pick("draw"));
    await until(room.host, (b) => b.picks.host === "draw" && b.picks.guest === "draw");
    spy.mockReturnValue(["photobooth"] as never); // (e.g. switched off while you were choosing)
    later(1000);
    room.host.send(ready("draw"));
    room.guest.send(ready("draw"));
    await settle();
    expect((await roomBooth(room.code)).step).toBe("lobby");
  });

  it("…and nothing unavailable can ever start (Ready names only your own, available, pick)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(ready("draw"));
    room.guest.send(ready("draw"));
    await settle();
    expect((await roomBooth(room.code)).step).toBe("lobby");
  });
});

describe("#30 P17: Random (the room chooses)", () => {
  it("boundary: with 1 available the room refuses a roll (changed by #58: 2 are live today, so pretend 1)", async () => {
    pretendAvailable(["photobooth"]);
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send({ type: "roll" });
    expect((await room.host.next("error")).code).toBe("not-allowed");
    expect((await roomBooth(room.code)).roll).toBeNull();
  });

  it("with more available: sets both picks to an available one (not the current one), clears both Readys", async () => {
    pretendAvailable(["photobooth", "draw", "word-chain"]);
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(ready("photobooth"));
    await until(room.guest, (b) => b.ready.host);
    room.guest.send({ type: "roll" });
    const b = await until(room.host, (b) => b.roll !== null);
    expect(["draw", "word-chain"]).toContain(b.roll!.activity);
    expect(b.picks).toEqual({ host: b.roll!.activity, guest: b.roll!.activity });
    expect(b.ready).toEqual({ host: false, guest: false });
    expect(b.roll!.at).toBe(now);
    // Both screens get the same roll.
    expect((await until(room.guest, (x) => x.roll !== null)).roll).toEqual(b.roll);
  });

  it("boundary: exactly 2 available: always lands on the other one", async () => {
    pretendAvailable(["photobooth", "draw"]);
    const room = await roomWithHost({ guest: true, lobby: true });
    for (const expected of ["draw", "photobooth", "draw"]) {
      room.host.send({ type: "roll" });
      const b = await until(room.host, (b) => b.roll?.at === now);
      expect(b.roll!.activity).toBe(expected);
      later(3000);
    }
  });

  it("abuse: one roll per room every 3 s (either of you); after 3 s, again", async () => {
    pretendAvailable(["photobooth", "draw", "word-chain"]);
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send({ type: "roll" });
    const first = (await until(room.host, (b) => b.roll !== null)).roll!;
    later(2999);
    room.guest.send({ type: "roll" });
    await settle();
    expect((await roomBooth(room.code)).roll).toEqual(first);
    later(1);
    room.guest.send({ type: "roll" });
    expect((await until(room.host, (b) => b.roll!.at === now)).roll!.at).toBe(first.at + 3000);
  });

  it("while a roll plays (2.5 s), picks and Ready are paused for both; then they work", async () => {
    pretendAvailable(["photobooth", "draw", "word-chain"]);
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send({ type: "roll" });
    const landed = (await until(room.host, (b) => b.roll !== null)).roll!.activity;
    later(2499);
    const other = landed === "draw" ? "word-chain" : "draw";
    room.guest.send(pick(other));
    room.host.send(ready(landed));
    await settle();
    expect(await roomBooth(room.code)).toMatchObject({
      picks: { host: landed, guest: landed },
      ready: { host: false, guest: false },
    });
    later(1);
    room.host.send(ready(landed));
    await until(room.guest, (b) => b.ready.host);
  });

  it("it never starts anything: you both still press Ready", async () => {
    pretendAvailable(["photobooth", "draw", "word-chain"]);
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send({ type: "roll" });
    await until(room.host, (b) => b.roll !== null);
    later(5000);
    await settle();
    expect((await roomBooth(room.code)).step).toBe("lobby");
  });

  it("only in the lobby", async () => {
    pretendAvailable(["photobooth", "draw", "word-chain"]);
    const room = await roomWithHost({ guest: true });
    room.host.send({ type: "roll" });
    expect((await room.host.next("error")).code).toBe("not-allowed");
  });
});

describe("#30 P11: your local time", () => {
  it("the offset you join with is your seat's; your partner gets it", async () => {
    const hostPerson = person();
    const { code, hostKey } = await newRoomWithKey(hostPerson);
    const host = await joined(code, hostPerson, { seatKey: hostKey, name: "Alex", offset: -300 });
    await host.next("welcome");
    const guest = await joined(code, person(), { name: "Sam", offset: 540 });
    expect((await guest.next("welcome")).booth.times).toEqual({ host: -300, guest: 540 });
    expect((await until(host, (b) => b.times.guest === 540)).times.host).toBe(-300);
  });

  it("switching it off (null) hides it for both; on again sends the offset", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.guest.send({ type: "set-time", offset: 540 });
    await until(room.host, (b) => b.times.guest === 540);
    later(250);
    room.guest.send({ type: "set-time", offset: null });
    expect((await until(room.host, (b) => b.times.guest === null)).times.guest).toBeNull();
  });

  it("attack: an impossible offset isn't a message; the time isn't shown", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.guest.send({ type: "set-time", offset: 900 });
    expect((await room.guest.next("error")).code).toBe("bad-message");
    expect((await roomBooth(room.code)).times.guest).toBeNull();
  });

  it("cost: at most one change per 250 ms each", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.guest.send({ type: "set-time", offset: 540 });
    await until(room.host, (b) => b.times.guest === 540);
    later(249);
    room.guest.send({ type: "set-time", offset: 600 });
    await settle();
    expect((await roomBooth(room.code)).times.guest).toBe(540);
    later(1);
    room.guest.send({ type: "set-time", offset: 600 });
    await until(room.host, (b) => b.times.guest === 600);
  });

  it("privacy: never saved: once you've both left, the room's storage has no offsets", async () => {
    const hostPerson = person();
    const { code, hostKey } = await newRoomWithKey(hostPerson);
    const host = await joined(code, hostPerson, { seatKey: hostKey, name: "Alex", offset: 547 });
    await host.next("welcome");
    const guest = await joined(code, person(), { name: "Sam", offset: -217 });
    await guest.next("welcome");
    await until(host, (b) => b.times.guest === -217);
    guest.send({ type: "leave" });
    await guest.waitForClose();
    host.send({ type: "leave" });
    await host.waitForClose();
    await settle();
    // (Parsed, not searched for "547": those digits can turn up by chance inside a saved timestamp.)
    const stored = await runInDurableObject(roomStub(code), async (_i, state) =>
      Object.fromEntries((await state.storage.list()).entries()),
    );
    const saved = (stored.meta as { booth?: { times: unknown } } | undefined)?.booth;
    expect(saved).toBeDefined(); // (the booth was saved: something to check)
    expect(saved!.times).toEqual({ host: null, guest: null });
    // …and no offset kept anywhere else in storage either.
    const offsets: unknown[] = [];
    JSON.stringify(stored, (key, value) => {
      if (key === "offset" || key === "times") offsets.push(value);
      return value;
    });
    expect(offsets).toEqual([{ host: null, guest: null }]);
  });

  it("works in an activity too (it's your clock, not a lobby choice)", async () => {
    const room = await roomWithHost({ guest: true });
    room.host.send({ type: "set-time", offset: 60 });
    expect((await until(room.guest, (b) => b.times.host === 60)).step).toBe("layout");
  });
});
