import { DEFAULT_BOOTH, type BoothState, type Peer, type SuitState } from "@magnolia/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { cleanEvent, resetAnalytics, startAnalytics } from "@/lib/analytics";
import type { RoomState } from "./connection";
import { resetRoomStats, RoomStats } from "./roomStats";

/**
 * #62 P20: Suit Yourself's stats (tests written from docs/specs/59-suit-yourself.md before the code): the activity's
 * events, and one suit_yourself_done a game with only turns, time-outs and the result (the owner, part 3).
 */
const host: Peer = { role: "host", name: "Alex" };
const BOOTH = "k3m9x2pq7rtz4wcd";
let sent: Array<{ event: string; props: Record<string, unknown> }>;
let now: number;
const flush = () => new Promise((r) => setTimeout(r, 0));
const events = (name: string) => sent.filter((s) => s.event === name).map((s) => s.props);

beforeEach(async () => {
  resetAnalytics();
  resetRoomStats();
  sent = [];
  now = 5_000_000;
  startAnalytics({
    key: "phc_test",
    load: async () => ({
      init: () => {},
      capture: (event: string, props: Record<string, unknown>) => void sent.push({ event, props }),
    }),
  });
  await flush();
});

const game = (s: Partial<SuitState> = {}): SuitState => ({
  game: 1,
  deck: [],
  left: 40,
  usedTop: null,
  usedCount: 0,
  run: [],
  turn: "host",
  starter: "host",
  rebuttal: null,
  picks: 0,
  last: null,
  timer: { startsAt: 0, pausedAt: null },
  timeouts: { host: 0, guest: 0 },
  paused: false,
  shuffles: 2,
  freePasses: 3,
  timeoutsTotal: 0,
  turns: 1,
  outcome: null,
  ...s,
});
function room(s: Partial<SuitState> | null, over: Partial<BoothState> = {}): RoomState {
  return {
    phase: "in-room",
    you: host,
    peers: [],
    reconnecting: false,
    notice: null,
    booth: {
      ...DEFAULT_BOOTH,
      activity: "suit-yourself",
      picks: { host: "suit-yourself", guest: "suit-yourself" },
      step: s ? "suit-yourself" : "lobby",
      suitYourself: s ? game(s) : null,
      ...over,
    },
    colourWish: null,
    boothChangedBy: null,
    boothChange: null,
    clockOffset: 0,
  };
}
const lobby = room(null);
const playing = room({ picks: 5, turns: 3 });
const won = room({ picks: 30, turns: 9, timeoutsTotal: 2, outcome: "guest", timer: null });
const drawn = room({ picks: 40, turns: 12, outcome: "draw", timer: null });
const again = room({ game: 2, picks: 0, turns: 1 });

function play(...states: RoomState[]) {
  const s = new RoomStats(() => now);
  s.welcome({ you: host, boothId: BOOTH, openedAt: 1000, at: 2000 });
  for (let i = 1; i < states.length; i++) {
    now += 30_000;
    s.update(states[i - 1]!, states[i]!);
  }
  return s;
}

describe("#62 P20: Suit Yourself's activity events", () => {
  it("started, from the lobby", async () => {
    play(lobby, playing);
    await flush();
    expect(events("activity_started")).toEqual([
      expect.objectContaining({ activity: "suit-yourself" }),
    ]);
  });

  it("finished: who won (with how long it took)", async () => {
    play(lobby, playing, playing, won);
    await flush();
    expect(events("activity_finished")).toEqual([
      expect.objectContaining({ activity: "suit-yourself", seconds: 60 }),
    ]);
  });

  it("played again: Again (who won → a new game)", async () => {
    play(lobby, playing, won, again);
    await flush();
    expect(events("played_again")).toEqual([
      expect.objectContaining({ activity: "suit-yourself" }),
    ]);
    expect(events("activity_started")).toHaveLength(2);
  });

  it("left mid-game (to the lobby, or closing the tab): from “game”", async () => {
    play(lobby, playing, lobby);
    const s = play(lobby, playing);
    s.end();
    await flush();
    expect(events("activity_left")).toEqual([
      expect.objectContaining({ activity: "suit-yourself", step: "game" }),
      expect.objectContaining({ activity: "suit-yourself", step: "game" }),
    ]);
  });

  it("not left from who won (that's finished)", async () => {
    play(lobby, playing, won, lobby);
    await flush();
    expect(events("activity_left")).toEqual([]);
  });
});

describe("#62 P20: suit_yourself_done, once a game", () => {
  it("turns, time-outs and the result: nothing else (no shuffles, free passes or rebuttals)", async () => {
    play(lobby, playing, won);
    await flush();
    expect(events("suit_yourself_done")).toEqual([
      { booth: BOOTH, turns: 9, timeouts: 2, result: "win", lang: expect.any(String) },
    ]);
  });

  it("a draw is a draw", async () => {
    play(lobby, playing, drawn);
    await flush();
    expect(events("suit_yourself_done")).toEqual([
      expect.objectContaining({ turns: 12, timeouts: 0, result: "draw" }),
    ]);
  });

  it("one a game: the host's browser sends it (the guest's doesn't)", async () => {
    const s = new RoomStats(() => now);
    const me: Peer = { role: "guest", name: "Sam" };
    s.welcome({ you: me, boothId: BOOTH, openedAt: 1000, at: 2000 });
    s.update({ ...playing, you: me } as RoomState, { ...won, you: me } as RoomState);
    await flush();
    expect(events("suit_yourself_done")).toEqual([]);
    expect(events("activity_finished")).toHaveLength(1);
  });

  it("two games in a row: one each; a later update of the same who-won: none", async () => {
    play(lobby, playing, won, won, { ...won, peers: [host] } as RoomState, again, playing, drawn);
    await flush();
    expect(events("suit_yourself_done")).toHaveLength(2);
  });

  it("never cards, names or codes (the allow-list keeps only what's on it)", () => {
    const ok = { booth: BOOTH, turns: 9, timeouts: 2, result: "win" };
    const kept = (props: Record<string, unknown>) =>
      cleanEvent({ event: "suit_yourself_done", properties: props })?.properties ?? {};
    expect(kept(ok)).toMatchObject(ok);
    expect(kept({ ...ok, card: "Ah" })).not.toHaveProperty("card");
    expect(kept({ ...ok, name: "Alex" })).not.toHaveProperty("name");
    expect(kept({ ...ok, shuffles: 2 })).not.toHaveProperty("shuffles");
    expect(kept({ ...ok, result: "host" })).not.toHaveProperty("result");
    expect(kept({ ...ok, turns: 0 })).not.toHaveProperty("turns");
    expect(kept({ ...ok, timeouts: -1 })).not.toHaveProperty("timeouts");
  });
});
