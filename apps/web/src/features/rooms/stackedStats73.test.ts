import {
  DEFAULT_BOOTH,
  newStacked,
  type BoothState,
  type Peer,
  type StackedState,
} from "@magnolia/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { cleanEvent, resetAnalytics, startAnalytics } from "@/lib/analytics";
import type { RoomState } from "./connection";
import { resetRoomStats, RoomStats } from "./roomStats";

/**
 * #73 (#68 P18): Stacked's stats (tests written from docs/specs/68-stacked.md before the code): the activity's events
 * (started, finished, left, played again), and one stacked_done a game (from the host) with the level, the rounds
 * each of you got exactly, each round's two misses, each round's two times to one decimal, a draw and the rounds the
 * 60 s locked someone in. No counts you typed beyond those, no names or codes.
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

function room(m: Partial<StackedState> | null, over: Partial<BoothState> = {}): RoomState {
  return {
    phase: "in-room",
    you: host,
    peers: [],
    reconnecting: false,
    notice: null,
    booth: {
      ...DEFAULT_BOOTH,
      activity: "stacked",
      picks: { host: "stacked", guest: "stacked" },
      step: m ? "stacked" : "lobby",
      stacked: m ? { ...newStacked({ level: "hard" }), ...m } : null,
      ...over,
    } as BoothState,
    colourWish: null,
    boothChangedBy: null,
    boothChange: null,
    clockOffset: 0,
  };
}

const PILE = {
  heights: [
    [2, 1, 0],
    [1, 1, 0],
    [0, 0, 0],
  ],
  at: [1, 1],
  balls: [],
} as never;
type Played = StackedState["rounds"][number];
/** A played round of a 5-cube pile: each one's count and time (ms), and who the 60 s locked in. */
const played = (
  counts: [number, number],
  ms: [number, number],
  auto: [boolean, boolean] = [false, false],
  from: "live" | "bank" = "live",
): Played => {
  const totals = {
    host: ms[0] + 5000 * Math.abs(counts[0] - 5),
    guest: ms[1] + 5000 * Math.abs(counts[1] - 5),
  };
  return {
    from,
    pile: PILE,
    count: 5,
    counts: { host: counts[0], guest: counts[1] },
    ms: { host: ms[0], guest: ms[1] },
    auto: { host: auto[0], guest: auto[1] },
    totals,
    won: totals.host === totals.guest ? "both" : totals.host < totals.guest ? "host" : "guest",
  };
};
const lobby = room(null);
const settings = room({});
const playing = room({
  screen: "round",
  round: {
    startedAt: 0,
    pausedAt: null,
    from: "live",
    pile: PILE,
    locked: { host: false, guest: false },
    counts: { host: null, guest: null },
    ms: { host: null, guest: null },
    auto: { host: false, guest: false },
  },
});
const reveal = room({ screen: "reveal", rounds: [played([5, 4], [2400, 2800])] });
// (Ten rounds: the host perfect 7 times, the guest 5; 60 s locked someone in on rounds 4 and 9; #74: rounds 2 and 6
// took a bank pile.)
const ROUNDS: Played[] = [
  played([5, 4], [2400, 2800]),
  played([5, 5], [3150, 1949], [false, false], "bank"),
  played([7, 5], [2100, 2400]),
  played([5, 0], [12_345, 60_000], [false, true]),
  played([5, 6], [1000, 999]),
  played([5, 5], [4000, 4000], [false, false], "bank"),
  played([4, 5], [2000, 3000]),
  played([5, 3], [2500, 2500]),
  played([0, 5], [60_000, 60_000], [true, true]),
  played([5, 9], [1234, 5678]),
];
const end = room({ screen: "end", rounds: ROUNDS });

function play(...states: RoomState[]) {
  const s = new RoomStats(() => now);
  s.welcome({ you: host, boothId: BOOTH, openedAt: 1000, at: 2000 });
  for (let i = 1; i < states.length; i++) {
    now += 30_000;
    s.update(states[i - 1]!, states[i]!);
  }
  return s;
}

describe("#73 (#68 P18): Stacked's activity events", () => {
  it("started, from the lobby", async () => {
    play(lobby, settings);
    await flush();
    expect(events("activity_started")).toEqual([expect.objectContaining({ activity: "stacked" })]);
  });

  it("finished: the who-won screen (with how long it took)", async () => {
    play(lobby, settings, playing, reveal, end);
    await flush();
    expect(events("activity_finished")).toEqual([
      expect.objectContaining({ activity: "stacked", seconds: 90 }),
    ]);
  });

  it("played again: Again (who won → settings)", async () => {
    play(lobby, settings, playing, end, settings);
    await flush();
    expect(events("played_again")).toEqual([expect.objectContaining({ activity: "stacked" })]);
    expect(events("activity_started")).toHaveLength(2);
  });

  it.each([
    ["settings", settings],
    ["round", playing],
    ["reveal", reveal],
  ] as const)("left from %s: with that screen", async (screen, from) => {
    play(lobby, settings, from, lobby);
    await flush();
    expect(events("activity_left")).toEqual([
      expect.objectContaining({ activity: "stacked", step: screen }),
    ]);
  });

  it("not left from who won (that's finished)", async () => {
    play(lobby, settings, end, lobby);
    await flush();
    expect(events("activity_left")).toEqual([]);
  });

  it("closing the tab mid-round: left, from the round", async () => {
    const s = play(lobby, settings, playing);
    s.end();
    await flush();
    expect(events("activity_left")).toEqual([
      expect.objectContaining({ activity: "stacked", step: "round" }),
    ]);
  });
});

describe("#73 (#68 P18): stacked_done, once a game", () => {
  it("the level, perfects, each round's two misses, each round's two times to one decimal, draw, auto_locked (host first)", async () => {
    play(lobby, settings, playing, end);
    await flush();
    expect(events("stacked_done")).toEqual([
      {
        booth: BOOTH,
        level: "hard",
        perfects: "7-5",
        off: "0-1,0-0,2-0,0-5,0-1,0-0,1-0,0-2,5-0,0-4",
        seconds:
          "2.4-2.8,3.2-1.9,2.1-2.4,12.3-60.0,1.0-1.0,4.0-4.0,2.0-3.0,2.5-2.5,60.0-60.0,1.2-5.7",
        draw: false,
        auto_locked: 2,
        banked: 2,
        lang: expect.any(String),
      },
    ]);
  });

  it("a draw is a draw (the same game totals, as shown)", async () => {
    const same = Array.from({ length: 10 }, () => played([5, 5], [2000, 2000]));
    play(lobby, settings, room({ screen: "end", rounds: same, settings: { level: "easy" } }));
    await flush();
    expect(events("stacked_done")).toEqual([
      expect.objectContaining({
        level: "easy",
        draw: true,
        perfects: "10-10",
        auto_locked: 0,
        banked: 0,
      }),
    ]);
  });

  it("one a game: the host's browser sends it (the guest's doesn't)", async () => {
    const s = new RoomStats(() => now);
    const me: Peer = { role: "guest", name: "Sam" };
    s.welcome({ you: me, boothId: BOOTH, openedAt: 1000, at: 2000 });
    s.update({ ...playing, you: me } as RoomState, { ...end, you: me } as RoomState);
    await flush();
    expect(events("stacked_done")).toEqual([]);
    expect(events("activity_finished")).toHaveLength(1);
  });

  it("two games in a row: one each; a later update of the same who-won: none", async () => {
    play(
      lobby,
      settings,
      playing,
      end,
      end,
      { ...end, peers: [host] } as RoomState,
      settings,
      playing,
      end,
    );
    await flush();
    expect(events("stacked_done")).toHaveLength(2);
  });

  it("never the piles, the counts typed, names or codes (the allow-list keeps only what's on it)", () => {
    const ten = (pair: string) => Array(10).fill(pair).join(",");
    const ok = {
      booth: BOOTH,
      level: "normal",
      perfects: "10-0",
      off: ten("0-99"),
      seconds: ten("60.0-0.0"),
      draw: false,
      auto_locked: 10,
      banked: 10,
    };
    const kept = (props: Record<string, unknown>) =>
      cleanEvent({ event: "stacked_done", properties: props })?.properties ?? {};
    expect(kept(ok)).toMatchObject(ok);
    expect(kept({ ...ok, count: 14 })).not.toHaveProperty("count");
    expect(kept({ ...ok, counts: "14-13" })).not.toHaveProperty("counts");
    expect(kept({ ...ok, pile: "2,1,0" })).not.toHaveProperty("pile");
    expect(kept({ ...ok, name: "Alex" })).not.toHaveProperty("name");
    expect(kept({ ...ok, code: "ABCDEF" })).not.toHaveProperty("code");
    // (Only the spec's values.)
    expect(kept({ ...ok, level: "expert" })).not.toHaveProperty("level");
    expect(kept({ ...ok, perfects: "11-0" })).not.toHaveProperty("perfects");
    expect(kept({ ...ok, perfects: 7 })).not.toHaveProperty("perfects");
    expect(kept({ ...ok, auto_locked: 11 })).not.toHaveProperty("auto_locked");
    expect(kept({ ...ok, auto_locked: -1 })).not.toHaveProperty("auto_locked");
    // (#74 P7: how many rounds took a bank pile, 0-10, a whole number.)
    expect(kept({ ...ok, banked: 0 })).toMatchObject({ banked: 0 });
    expect(kept({ ...ok, banked: 11 })).not.toHaveProperty("banked");
    expect(kept({ ...ok, banked: -1 })).not.toHaveProperty("banked");
    expect(kept({ ...ok, banked: 2.5 })).not.toHaveProperty("banked");
    expect(kept({ ...ok, banked: "2" })).not.toHaveProperty("banked");
    expect(kept({ ...ok, draw: "no" })).not.toHaveProperty("draw");
    // (Misses are whole numbers 0-99; no sign, no counts.)
    expect(kept({ ...ok, off: "0-100" })).not.toHaveProperty("off");
    expect(kept({ ...ok, off: "0--1" })).not.toHaveProperty("off");
    expect(kept({ ...ok, off: "1.5-0" })).not.toHaveProperty("off");
    // (Times to one decimal, 0.0-60.0 s.)
    expect(kept({ ...ok, seconds: "2.45-1.0" })).not.toHaveProperty("seconds");
    expect(kept({ ...ok, seconds: "2-1.0" })).not.toHaveProperty("seconds");
    expect(kept({ ...ok, seconds: "60.1-1.0" })).not.toHaveProperty("seconds");
    expect(kept({ ...ok, seconds: "61.0-1.0" })).not.toHaveProperty("seconds");
    // (Exactly 10 rounds, a whole game: no fewer, no more; review.)
    expect(kept({ ...ok, off: "3-0" })).not.toHaveProperty("off");
    expect(kept({ ...ok, seconds: "1.0-1.0" })).not.toHaveProperty("seconds");
    // (No leading zeros: review.)
    expect(kept({ ...ok, off: ten("00-07") })).not.toHaveProperty("off");
    // (A leading zero in any one place: the host's or the guest's, an early round or the last.)
    const nine = (pair: string) => Array(9).fill(pair).join(",");
    expect(kept({ ...ok, off: `${nine("07-0")},0-0` })).not.toHaveProperty("off");
    expect(kept({ ...ok, off: `${nine("0-07")},0-0` })).not.toHaveProperty("off");
    expect(kept({ ...ok, off: `${nine("0-0")},07-0` })).not.toHaveProperty("off");
    expect(kept({ ...ok, off: `${nine("0-0")},0-07` })).not.toHaveProperty("off");
    expect(kept({ ...ok, seconds: ten("02.0-1.0") })).not.toHaveProperty("seconds");
    expect(kept({ ...ok, off: `${ten("0-0")},1-1` })).not.toHaveProperty("off");
    expect(kept({ ...ok, seconds: `${ten("1.0-1.0")},1.0-1.0` })).not.toHaveProperty("seconds");
    expect(kept({ ...ok, off: ten("3-10") })).toHaveProperty("off", ten("3-10"));
  });

  it("the activity can be named in the activity events (it's on the list)", () => {
    const kept = cleanEvent({
      event: "activity_started",
      properties: { booth: BOOTH, activity: "stacked" },
    })?.properties;
    expect(kept).toHaveProperty("activity", "stacked");
  });
});
