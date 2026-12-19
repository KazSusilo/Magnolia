import {
  DEFAULT_BOOTH,
  newDialedIn,
  type BoothState,
  type DialedInState,
  type Peer,
} from "@magnolia/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { cleanEvent, resetAnalytics, startAnalytics } from "@/lib/analytics";
import type { RoomState } from "./connection";
import { resetRoomStats, RoomStats } from "./roomStats";

/**
 * #66 P20: Dialed In's stats (tests written from docs/specs/63-dialed-in.md before the code): the activity's events,
 * and one dialed_in_done a match (from the host) with the settings, rounds, draw, no answers and each round's two
 * scores as whole numbers. No notes, guesses, names or codes.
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

const SETTINGS = { hear: 5, answer: null, firstTo: 3 } as const;
function room(m: Partial<DialedInState> | null, over: Partial<BoothState> = {}): RoomState {
  return {
    phase: "in-room",
    you: host,
    peers: [],
    reconnecting: false,
    notice: null,
    booth: {
      ...DEFAULT_BOOTH,
      activity: "dialed-in",
      picks: { host: "dialed-in", guest: "dialed-in" },
      step: m ? "dialed-in" : "lobby",
      dialedIn: m ? { ...newDialedIn(SETTINGS), ...m } : null,
      ...over,
    },
    colourWish: null,
    boothChangedBy: null,
    boothChange: null,
    clockOffset: 0,
  };
}
type Played = DialedInState["rounds"][number];
const played = (
  host: number,
  guest: number,
  point: Played["point"],
  g: Played["guesses"] = { host: 452, guest: 610 },
): Played => ({ target: 440, guesses: g, scores: { host, guest }, point });
const lobby = room(null);
const settings = room({});
const playing = room({
  screen: "round",
  round: {
    startedAt: 0,
    pausedAt: null,
    target: 440,
    locked: { host: false, guest: false },
    guesses: { host: null, guest: null },
  },
});
const reveal = room({ screen: "reveal", rounds: [played(87.7, 40.6, "host")] });
const ROUNDS = [
  played(87.7, 40.6, "host"),
  played(100, 54.2, "host"),
  played(0, 0, "none", { host: null, guest: null }),
  played(31.6, 68.3, "guest"),
  played(96.1, 19.8, "host"),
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

describe("#66 P20: Dialed In's activity events", () => {
  it("started, from the lobby", async () => {
    play(lobby, settings);
    await flush();
    expect(events("activity_started")).toEqual([
      expect.objectContaining({ activity: "dialed-in" }),
    ]);
  });

  it("finished: the who-won screen (with how long it took)", async () => {
    play(lobby, settings, playing, reveal, end);
    await flush();
    expect(events("activity_finished")).toEqual([
      expect.objectContaining({ activity: "dialed-in", seconds: 90 }),
    ]);
  });

  it("played again: Again (who won → settings)", async () => {
    play(lobby, settings, playing, end, settings);
    await flush();
    expect(events("played_again")).toEqual([expect.objectContaining({ activity: "dialed-in" })]);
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
      expect.objectContaining({ activity: "dialed-in", step: screen }),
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
      expect.objectContaining({ activity: "dialed-in", step: "round" }),
    ]);
  });
});

describe("#66 P20: dialed_in_done, once a match", () => {
  it("hear, answer (0 for no limit), first to, rounds, draw, no answers, the scores in whole numbers (host first)", async () => {
    play(lobby, settings, playing, end);
    await flush();
    expect(events("dialed_in_done")).toEqual([
      {
        booth: BOOTH,
        hear: 5,
        answer: 0,
        first_to: 3,
        rounds: 5,
        draw: false,
        no_answers: 1,
        scores: "88-41,100-54,0-0,32-68,96-20",
        lang: expect.any(String),
      },
    ]);
  });

  it("no answers: rounds someone didn't answer (two bad misses that score nobody aren't)", async () => {
    const missed = played(0, 0, "none", { host: 1190, guest: 160 });
    const oneQuiet = played(54, 0, "host", { host: 470, guest: null });
    const otherQuiet = played(0, 41, "guest", { host: null, guest: 395 });
    play(
      lobby,
      settings,
      room({ screen: "end", rounds: [missed, oneQuiet, otherQuiet, ROUNDS[0]!] }),
    );
    await flush();
    expect(events("dialed_in_done")).toEqual([
      expect.objectContaining({ rounds: 4, no_answers: 2, scores: "0-0,54-0,0-41,88-41" }),
    ]);
  });

  it("a draw is a draw (both to 3 on the same round)", async () => {
    const both = (s: number): Played => played(s, s, "both", { host: 440, guest: 440 });
    play(lobby, settings, room({ screen: "end", rounds: [both(100), both(100), both(100)] }));
    await flush();
    expect(events("dialed_in_done")).toEqual([
      expect.objectContaining({ rounds: 3, draw: true, no_answers: 0 }),
    ]);
  });

  it("one a match: the host's browser sends it (the guest's doesn't)", async () => {
    const s = new RoomStats(() => now);
    const me: Peer = { role: "guest", name: "Sam" };
    s.welcome({ you: me, boothId: BOOTH, openedAt: 1000, at: 2000 });
    s.update({ ...playing, you: me } as RoomState, { ...end, you: me } as RoomState);
    await flush();
    expect(events("dialed_in_done")).toEqual([]);
    expect(events("activity_finished")).toHaveLength(1);
  });

  it("two matches in a row: one each; a later update of the same who-won: none", async () => {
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
    expect(events("dialed_in_done")).toHaveLength(2);
  });

  it("never notes, guesses, names or codes (the allow-list keeps only what's on it)", () => {
    const ok = {
      booth: BOOTH,
      hear: 3,
      answer: 20,
      first_to: 5,
      rounds: 9,
      draw: false,
      no_answers: 0,
      scores: "88-41,100-54",
    };
    const kept = (props: Record<string, unknown>) =>
      cleanEvent({ event: "dialed_in_done", properties: props })?.properties ?? {};
    expect(kept(ok)).toMatchObject(ok);
    expect(kept({ ...ok, note: 440 })).not.toHaveProperty("note");
    expect(kept({ ...ok, guess: 452 })).not.toHaveProperty("guess");
    expect(kept({ ...ok, name: "Alex" })).not.toHaveProperty("name");
    expect(kept({ ...ok, code: "ABCDEF" })).not.toHaveProperty("code");
    // (Only the spec's values.)
    expect(kept({ ...ok, hear: 2 })).not.toHaveProperty("hear");
    expect(kept({ ...ok, answer: 15 })).not.toHaveProperty("answer");
    expect(kept({ ...ok, first_to: 7 })).not.toHaveProperty("first_to");
    expect(kept({ ...ok, rounds: 10 })).not.toHaveProperty("rounds");
    expect(kept({ ...ok, rounds: 0 })).not.toHaveProperty("rounds");
    expect(kept({ ...ok, no_answers: 10 })).not.toHaveProperty("no_answers");
    expect(kept({ ...ok, scores: "88.4-41" })).not.toHaveProperty("scores");
    expect(kept({ ...ok, scores: "440-452" })).not.toHaveProperty("scores");
    // (Up to 9 rounds' scores, no more.)
    const nine = Array(9).fill("100-100").join(",");
    expect(kept({ ...ok, scores: nine })).toHaveProperty("scores", nine);
    expect(kept({ ...ok, scores: `${nine},1-1` })).not.toHaveProperty("scores");
  });
});
