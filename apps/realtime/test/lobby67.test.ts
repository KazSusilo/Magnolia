import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { activityRules } from "@magnolia/shared";
import { mockTurnstile, roomWithHost, type PairRoom } from "./helpers";

/**
 * #67 the lobby: Random picks from the open tab and keeps both screens on it (tests written from
 * docs/specs/67-lobby-versus-coop.md P4 before the code). The room as the referee, with today's real activities
 * (Versus: Colour Match, Suit Yourself, Dialed In, Stacked; Co-op: Photobooth, Doodle, live since #83). The clock is faked.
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
const roll = (tab?: unknown) => (tab === undefined ? { type: "roll" } : { type: "roll", tab });
const pick = (activity: string) => ({ type: "set-activity", activity });
// (#73: Stacked joins Versus.)
const VERSUS = ["colour-match", "suit-yourself", "dialed-in", "stacked"];
// (#83: Doodle joins Co-op, live.)
const COOP = ["photobooth", "draw"];
type Roll = NonNullable<Booth["roll"]> & { tab?: string };

describe("P4: Random picks from the open tab", () => {
  it("Versus: both picks go to a Versus one (not the one you're on), both Readys clear, the roll says Versus", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(pick("colour-match"));
    await until(room.guest, (b) => b.picks.host === "colour-match");
    room.host.send({ type: "set-ready", ready: true, layout: "4-cut", activity: "colour-match" });
    await until(room.guest, (b) => b.ready.host);
    room.host.send(roll("play"));
    const b = await until(room.host, (b) => b.roll !== null);
    const r = b.roll as Roll;
    // (#73: Stacked too.)
    expect(["suit-yourself", "dialed-in", "stacked"]).toContain(r.activity);
    expect(r.tab).toBe("play");
    expect(b.picks).toEqual({ host: r.activity, guest: r.activity });
    expect(b.ready).toEqual({ host: false, guest: false });
    // Your partner's screen gets the same roll, tab and all (so it goes to Versus too).
    expect((await until(room.guest, (x) => x.roll !== null)).roll).toEqual(b.roll);
  });

  it("Versus, many times: always a Versus one, never Photobooth", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    for (let i = 0; i < 6; i++) {
      room.guest.send(roll("play"));
      const b = await until(room.guest, (b) => b.roll?.at === now);
      expect(VERSUS).toContain(b.roll!.activity);
      later(3000);
    }
  });

  it("Co-op (#83: the Photobooth and Doodle): never the one you're on", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    // (A new room: both on Photobooth.)
    room.host.send(roll("make"));
    const b = await until(room.host, (b) => b.roll !== null);
    expect(b.roll).toMatchObject({ activity: "draw", tab: "make", at: now });
    expect(b.picks).toEqual({ host: "draw", guest: "draw" });
    later(3000);
    room.guest.send(roll("make"));
    const c = await until(room.host, (b) => b.roll?.at === now);
    expect(c.roll!.activity).toBe("photobooth");
  });

  it("boundary: Co-op with one available (the Photobooth, as before #83: Doodle pretended off): it lands on it, even when you're both on it already", async () => {
    vi.spyOn(activityRules, "availableIds").mockReturnValue([
      "photobooth",
      "colour-match",
      "suit-yourself",
      "dialed-in",
      "stacked",
    ]);
    const room = await roomWithHost({ guest: true, lobby: true });
    // (A new room: both on Photobooth.)
    room.host.send(roll("make"));
    const b = await until(room.host, (b) => b.roll !== null);
    expect(b.roll).toMatchObject({ activity: "photobooth", tab: "make", at: now });
    expect(b.picks).toEqual({ host: "photobooth", guest: "photobooth" });
    later(3000);
    room.host.send(pick("dialed-in"));
    await until(room.host, (b) => b.picks.host === "dialed-in");
    later(3000);
    room.guest.send(roll("make"));
    const c = await until(room.host, (b) => b.roll?.at === now);
    expect(c.roll!.activity).toBe("photobooth");
    expect(c.picks).toEqual({ host: "photobooth", guest: "photobooth" });
  });

  it("All: from all of them (as today), and the roll says All", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(roll("all"));
    const b = await until(room.host, (b) => b.roll !== null);
    // (From the Photobooth: any of the others, Versus and Co-op.)
    expect([...VERSUS, ...COOP.filter((id) => id !== "photobooth")]).toContain(b.roll!.activity);
    expect((b.roll as Roll).tab).toBe("all");
  });

  it("no tab said (an older page): All", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(roll());
    const b = await until(room.host, (b) => b.roll !== null);
    expect((b.roll as Roll).tab).toBe("all");
  });

  it("boundary: a tab with none available (Spend time: nothing in it) is refused: 'Nothing to pick here yet.'", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(roll("time"));
    const e = await room.host.next("error");
    expect(e.message).toBe("Nothing to pick here yet.");
    expect(e.code).toBe("not-allowed");
    expect((await roomBooth(room.code)).roll).toBeNull();
  });

  it("attack: a tab that isn't one of the groups is refused, and nothing changes", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    for (const tab of ["Versus", "spend", "", 7, null]) {
      room.host.send(roll(tab));
      expect((await room.host.next("error")).code, String(tab)).toBe("bad-message");
    }
    await settle();
    const b = await roomBooth(room.code);
    expect(b.roll).toBeNull();
    expect(b.picks).toEqual({ host: "photobooth", guest: "photobooth" });
  });

  it("attack: outside the lobby, refused (any tab)", async () => {
    const room = await roomWithHost({ guest: true });
    room.host.send(roll("make"));
    expect((await room.host.next("error")).code).toBe("not-allowed");
    expect((await roomBooth(room.code)).roll).toBeNull();
  });

  it("abuse, many at once: both press it in different tabs: one roll wins, the other is ignored for 3 s", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(roll("make"));
    room.guest.send(roll("play"));
    const first = (await until(room.host, (b) => b.roll !== null)).roll as Roll;
    await settle();
    expect((await roomBooth(room.code)).roll).toEqual(first);
    later(2999);
    room.guest.send(roll("play"));
    await settle();
    expect((await roomBooth(room.code)).roll).toEqual(first);
    later(1);
    room.guest.send(roll("play"));
    const next = (await until(room.host, (b) => b.roll?.at === now)).roll as Roll;
    expect(next.tab).toBe("play");
    expect(VERSUS).toContain(next.activity);
  });
});
