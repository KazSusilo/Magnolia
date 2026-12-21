import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ServerMessage } from "@magnolia/shared";
import { mockTurnstile, roomWithHost, type PairRoom } from "./helpers";

/**
 * #74 P9: a Ready pressed straight after a pick isn't lost (tests written from docs/specs/74-faster-tests.md before the
 * code). Two CI traces showed a lobby with Dialed In picked by both but one person's Ready not counted: is it the
 * room? Both pick a game and press Ready with no pause at all (each pick and Ready sent back to back, both people at
 * the same instant too), 50 times: the game's settings open every time.
 */
beforeEach(() => {
  mockTurnstile(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});

type Booth = Extract<ServerMessage, { type: "booth" }>["booth"];
async function until(who: PairRoom["host"], ok: (b: Booth) => boolean): Promise<Booth> {
  for (;;) {
    const msg = await who.next("booth");
    if (ok(msg.booth)) return msg.booth;
  }
}

const GAMES = [
  ["colour-match", "colour-match"],
  ["dialed-in", "dialed-in"],
  ["stacked", "stacked"],
  ["suit-yourself", "suit-yourself"],
] as const;

describe("#74 P9: pick, then Ready, with no pause", () => {
  it("both at the same instant, 50 times (each game in turn): the game opens every time", async () => {
    for (let i = 0; i < 50; i++) {
      const [activity, step] = GAMES[i % GAMES.length]!;
      const room = await roomWithHost({ guest: true, lobby: true });
      const both = [room.host, room.guest];
      // (Each person's pick and Ready leave together, the two people's at the same instant.)
      for (const who of both) {
        who.send({ type: "set-activity", activity });
        who.send({ type: "set-ready", ready: true, layout: "4-cut", activity });
      }
      for (const who of both) expect((await until(who, (b) => b.step !== "lobby")).step).toBe(step);
      for (const who of both) who.ws.close();
    }
  }, 60_000);

  it("one after the other: Alex picks and is Ready, then Sam picks and is Ready at once", async () => {
    for (let i = 0; i < 12; i++) {
      const [activity, step] = GAMES[i % GAMES.length]!;
      const room = await roomWithHost({ guest: true, lobby: true });
      room.host.send({ type: "set-activity", activity });
      room.host.send({ type: "set-ready", ready: true, layout: "4-cut", activity });
      await until(room.guest, (b) => b.ready.host);
      room.guest.send({ type: "set-activity", activity });
      room.guest.send({ type: "set-ready", ready: true, layout: "4-cut", activity });
      for (const who of [room.host, room.guest])
        expect((await until(who, (b) => b.step !== "lobby")).step).toBe(step);
      for (const who of [room.host, room.guest]) who.ws.close();
    }
  }, 30_000);
});
