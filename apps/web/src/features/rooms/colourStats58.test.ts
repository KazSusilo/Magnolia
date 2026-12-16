import {
  DEFAULT_BOOTH,
  newColourMatch,
  type BoothState,
  type ColourMatchState,
  type Peer,
} from "@magnolia/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { cleanEvent, pageName, resetAnalytics, startAnalytics } from "@/lib/analytics";
import type { RoomState } from "./connection";
import { resetRoomStats, RoomStats } from "./roomStats";

/** #58 P9: Colour Match's stats (tests written from docs/specs/55-colour-match.md before the code). */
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

const C = { h: 210, s: 50, b: 80 };
function room(m: Partial<ColourMatchState> | null, over: Partial<BoothState> = {}): RoomState {
  return {
    phase: "in-room",
    you: host,
    peers: [],
    reconnecting: false,
    notice: null,
    booth: {
      ...DEFAULT_BOOTH,
      activity: "colour-match",
      picks: { host: "colour-match", guest: "colour-match" },
      step: m ? "colour-match" : "lobby",
      colourMatch: m ? { ...newColourMatch({ see: 3, answer: 20, bestOf: 3 }), ...m } : null,
      ...over,
    },
    colourWish: null,
    boothChangedBy: null,
    boothChange: null,
    clockOffset: 0,
  };
}
type Played = ColourMatchState["rounds"][number];
const played = (host: number, guest: number, point: Played["point"], g = true): Played => ({
  target: C,
  guesses: g ? { host: C, guest: C } : { host: null, guest: null },
  scores: { host, guest },
  point,
});
const lobby = room(null);
const settings = room({});
const playing = room({
  screen: "round",
  round: {
    startedAt: 0,
    pausedAt: null,
    target: C,
    locked: { host: false, guest: false },
    guesses: { host: null, guest: null },
  },
});
const reveal = room({ screen: "reveal", rounds: [played(82.6, 40.2, "host")] });
const end = room({
  screen: "end",
  rounds: [played(82.6, 40.2, "host"), played(91.4, 77.5, "host")],
});

function play(...states: RoomState[]) {
  const s = new RoomStats(() => now);
  s.welcome({ you: host, boothId: BOOTH, openedAt: 1000, at: 2000 });
  for (let i = 1; i < states.length; i++) {
    now += 30_000;
    s.update(states[i - 1]!, states[i]!);
  }
  return s;
}

describe("#58 P9: Colour Match's activity events", () => {
  it("started, from the lobby", async () => {
    play(lobby, settings);
    await flush();
    expect(events("activity_started")).toEqual([
      expect.objectContaining({ activity: "colour-match" }),
    ]);
  });

  it("finished: the who-won screen (with how long it took)", async () => {
    play(lobby, settings, playing, reveal, end);
    await flush();
    expect(events("activity_finished")).toEqual([
      expect.objectContaining({ activity: "colour-match", seconds: 90 }),
    ]);
  });

  it("played again: Again (who won → settings)", async () => {
    play(lobby, settings, playing, end, settings);
    await flush();
    expect(events("played_again")).toEqual([expect.objectContaining({ activity: "colour-match" })]);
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
      expect.objectContaining({ activity: "colour-match", step: screen }),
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
      expect.objectContaining({ activity: "colour-match", step: "round" }),
    ]);
  });
});

describe("#58 P9: colour_match_done, once a match", () => {
  it("the settings, the rounds, a draw or not, no answers, and the scores (whole numbers, yours first)", async () => {
    const done = room({
      screen: "end",
      rounds: [played(82.6, 40.2, "host"), played(0, 0, "none", false), played(91.4, 77.5, "host")],
    });
    play(lobby, settings, playing, done);
    await flush();
    expect(events("colour_match_done")).toEqual([
      expect.objectContaining({
        see: 3,
        answer: 20,
        best_of: 3,
        rounds: 3,
        draw: false,
        no_answers: 1,
        scores: "83-40,0-0,91-78",
      }),
    ]);
  });

  it("no limit is 0; a draw is a draw", async () => {
    const m = { ...newColourMatch({ see: 5, answer: null, bestOf: 3 }) };
    const draw = room({
      ...m,
      screen: "end",
      rounds: [played(60, 70, "both"), played(55, 30, "both")],
    });
    play(room({ ...m }), draw);
    await flush();
    expect(events("colour_match_done")).toEqual([
      expect.objectContaining({ answer: 0, best_of: 3, draw: true, scores: "60-70,55-30" }),
    ]);
  });

  it("review: one a match: the host's browser sends it (the guest's doesn't), host's scores first", async () => {
    const s = new RoomStats(() => now);
    const me: Peer = { role: "guest", name: "Sam" };
    s.welcome({ you: me, boothId: BOOTH, openedAt: 1000, at: 2000 });
    s.update({ ...settings, you: me } as RoomState, { ...end, you: me } as RoomState);
    await flush();
    expect(events("colour_match_done")).toEqual([]);
    // (The guest still says it finished: each browser's own events, as for the photobooth.)
    expect(events("activity_finished")).toHaveLength(1);
  });

  it("review: two matches in a row: one each", async () => {
    play(lobby, settings, playing, end, settings, playing, end);
    await flush();
    expect(events("colour_match_done")).toHaveLength(2);
  });

  it("not again on a later update of the same who-won screen", async () => {
    play(lobby, settings, playing, end, end, { ...end, peers: [host] } as RoomState);
    await flush();
    expect(events("colour_match_done")).toHaveLength(1);
  });

  it("never colours, names or codes (the allow-list keeps only what's on it)", () => {
    const ok = {
      booth: BOOTH,
      see: 3,
      answer: 20,
      best_of: 3,
      rounds: 3,
      draw: false,
      no_answers: 0,
      scores: "83-40,91-78",
    };
    const kept = (props: Record<string, unknown>) =>
      cleanEvent({ event: "colour_match_done", properties: props })?.properties ?? {};
    expect(kept(ok)).toMatchObject(ok);
    expect(kept({ ...ok, scores: "#6699CC" })).not.toHaveProperty("scores");
    expect(kept({ ...ok, scores: "83-40,".repeat(8) + "1-1" })).not.toHaveProperty("scores");
    expect(kept({ ...ok, colour: "#6699CC", name: "Alex" })).not.toHaveProperty("colour");
    expect(kept({ ...ok, name: "Alex" })).not.toHaveProperty("name");
    expect(kept({ ...ok, see: 2 })).not.toHaveProperty("see");
    expect(kept({ ...ok, rounds: 8 })).not.toHaveProperty("rounds");
    expect(kept({ ...ok, answer: 15 })).not.toHaveProperty("answer");
  });
});

describe("#58 review: its page has its own name in the stats", () => {
  it("/colour-match is “colour-match”, not “other”", () => {
    expect(pageName("/colour-match")).toBe("colour-match");
  });
});
