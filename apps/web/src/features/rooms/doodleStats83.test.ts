import { DEFAULT_BOOTH, type BoothState, type Peer } from "@magnolia/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { cleanEvent, resetAnalytics, startAnalytics, track } from "@/lib/analytics";
import type { RoomState } from "./connection";
import { resetRoomStats, RoomStats, setDoodleStatsSource, type DoodleStats } from "./roomStats";

/**
 * #83 (#80 P28, D14): Doodle's stats (tests written from docs/specs/83-doodle-live.md "The stats" before the code):
 * the activity's events with `activity` `draw` (started, finished when the last look opens, left from the page), and
 * one `doodle_done` per last look from the host only: minutes, "host-guest" actions and pictures, the paper, clears.
 * Nothing else (no colours, points, pictures, names or codes): the allow-list drops it.
 */
const host: Peer = { role: "host", name: "Alex" };
const guest: Peer = { role: "guest", name: "Sam" };
const BOOTH = "k3m9x2pq7rtz4wcd";
let sent: Array<{ event: string; props: Record<string, unknown> }>;
let now: number;
const flush = () => new Promise((r) => setTimeout(r, 0));
const events = (name: string) => sent.filter((s) => s.event === name).map((s) => s.props);

beforeEach(async () => {
  resetAnalytics();
  resetRoomStats();
  setDoodleStatsSource(null);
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

function room(screen: "draw" | "done" | null, you: Peer = host): RoomState {
  return {
    phase: "in-room",
    you,
    peers: [],
    reconnecting: false,
    notice: null,
    booth: {
      ...DEFAULT_BOOTH,
      activity: "draw",
      picks: { host: "draw", guest: "draw" },
      step: screen ? "draw" : "lobby",
      doodle: screen ? { page: 42, screen } : null,
    } as BoothState,
    colourWish: null,
    boothChangedBy: null,
    boothChange: null,
    clockOffset: 0,
  } as RoomState;
}

const STATS: DoodleStats = {
  actions: { host: 37, guest: 52 },
  pictures: { host: 1, guest: 2 },
  clears: 3,
  paper: { tone: "night", pattern: "grid" },
};

/** Each change 61 s after the last (so a whole session's minutes are known). */
function play(you: Peer, ...states: RoomState[]) {
  const s = new RoomStats(() => now);
  s.welcome({ you, boothId: BOOTH, openedAt: 1000, at: 2000 });
  for (let i = 1; i < states.length; i++) {
    now += 61_000;
    s.update(states[i - 1]!, states[i]!);
  }
  return s;
}

describe("#80 P28: Doodle's activity events", () => {
  it("started from the lobby, with activity draw", async () => {
    play(host, room(null), room("draw"));
    await flush();
    expect(events("activity_started")).toEqual([{ booth: BOOTH, lang: "en", activity: "draw" }]);
  });

  it("finished when the last look opens (its seconds)", async () => {
    play(host, room(null), room("draw"), room("done"));
    await flush();
    expect(events("activity_finished")).toEqual([
      { booth: BOOTH, lang: "en", activity: "draw", seconds: 61 },
    ]);
  });

  it("Keep drawing then Finish again: finished again, never a second start", async () => {
    play(host, room(null), room("draw"), room("done"), room("draw"), room("done"));
    await flush();
    expect(events("activity_started")).toHaveLength(1);
    expect(events("activity_finished")).toHaveLength(2);
    expect(events("played_again")).toEqual([]);
  });

  it("leaving from the page (the room ends): activity_left with step draw", async () => {
    const s = play(host, room(null), room("draw"));
    s.end();
    await flush();
    expect(events("activity_left")).toEqual([
      { booth: BOOTH, lang: "en", activity: "draw", step: "draw" },
    ]);
  });

  it("Lobby from the last look isn't leaving: no activity_left", async () => {
    const s = play(host, room(null), room("draw"), room("done"), room(null));
    s.end();
    await flush();
    expect(events("activity_left")).toEqual([]);
  });
});

describe("#80 P28, D14: doodle_done, one per last look, from the host", () => {
  it("the host's: minutes, actions and pictures host-guest, the paper, clears; exactly these keys", async () => {
    setDoodleStatsSource(() => STATS);
    const s = new RoomStats(() => now);
    s.welcome({ you: host, boothId: BOOTH, openedAt: 1000, at: 2000 });
    s.update(room(null), room("draw"));
    now += 7 * 60_000 + 59_000; // (7 whole minutes and 59 s)
    s.update(room("draw"), room("done"));
    await flush();
    expect(events("doodle_done")).toEqual([
      {
        booth: BOOTH,
        lang: "en", // (every event's own language, #52)
        minutes: 7,
        actions: "37-52",
        pictures: "1-2",
        paper: "night-grid",
        clears: 3,
      },
    ]);
  });

  it("the guest's browser never sends it", async () => {
    setDoodleStatsSource(() => STATS);
    play(guest, room(null, guest), room("draw", guest), room("done", guest));
    await flush();
    expect(events("doodle_done")).toEqual([]);
    expect(events("activity_finished")).toHaveLength(1);
  });

  it("one per last look: Keep drawing and Finish again is a second one; staying on it isn't", async () => {
    setDoodleStatsSource(() => STATS);
    play(host, room(null), room("draw"), room("done"), room("done"), room("draw"), room("done"));
    await flush();
    expect(events("doodle_done")).toHaveLength(2);
  });

  it("replay: the host reloading on the last look sends nothing again (it was counted when it opened)", async () => {
    setDoodleStatsSource(() => STATS);
    const s = new RoomStats(() => now);
    s.welcome({ you: host, boothId: BOOTH, openedAt: 1000, at: 2000 });
    const before = room("done");
    s.update({ ...before, phase: "connecting" } as unknown as RoomState, before);
    s.update(before, room("done"));
    await flush();
    expect(events("doodle_done")).toHaveLength(0);
    expect(events("activity_finished")).toHaveLength(0);
  });

  it("the paper's names: each of the six", async () => {
    const names: string[] = [];
    for (const tone of ["white", "night"] as const)
      for (const pattern of ["blank", "grid", "lined"] as const) {
        sent = [];
        setDoodleStatsSource(() => ({ ...STATS, paper: { tone, pattern } }));
        play(host, room(null), room("draw"), room("done"));
        await flush();
        names.push(String(events("doodle_done")[0]!.paper));
        resetRoomStats();
      }
    expect(names).toEqual([
      "white",
      "white-grid",
      "white-lined",
      "night",
      "night-grid",
      "night-lined",
    ]);
  });

  it("boundary: counts at 9999 and clears at 100 go as they are; beyond, held at the most (never dropped)", async () => {
    setDoodleStatsSource(() => ({
      actions: { host: 9999, guest: 12_000 },
      pictures: { host: 0, guest: 10_001 },
      clears: 150,
      paper: { tone: "white", pattern: "blank" },
    }));
    play(host, room(null), room("draw"), room("done"));
    await flush();
    expect(events("doodle_done")[0]).toMatchObject({
      actions: "9999-9999",
      pictures: "0-9999",
      clears: 100,
    });
  });

  it("started before this page loaded (a reload): minutes left out, the rest sent", async () => {
    setDoodleStatsSource(() => STATS);
    const s = new RoomStats(() => now);
    s.welcome({ you: host, boothId: BOOTH, openedAt: 1000, at: 2000 });
    s.update(room("draw"), room("done"));
    await flush();
    const [e] = events("doodle_done");
    expect(e).not.toHaveProperty("minutes");
    expect(e).toMatchObject({ actions: "37-52", clears: 3 });
  });

  it("minutes held at 480 (the longest a room lasts)", async () => {
    setDoodleStatsSource(() => STATS);
    const s = new RoomStats(() => now);
    s.welcome({ you: host, boothId: BOOTH, openedAt: 1000, at: 2000 });
    s.update(room(null), room("draw"));
    now += 600 * 60_000;
    s.update(room("draw"), room("done"));
    await flush();
    expect(events("doodle_done")[0]!.minutes).toBe(480);
  });

  it("no Doodle on screen to ask (no source): nothing sent, nothing breaks", async () => {
    play(host, room(null), room("draw"), room("done"));
    await flush();
    expect(events("doodle_done")).toEqual([]);
    expect(events("activity_finished")).toHaveLength(1);
  });
});

describe("#80 P28: the allow-list keeps only doodle_done's own values", () => {
  const ok = { minutes: 7, actions: "37-52", pictures: "1-2", paper: "night-grid", clears: 3 };
  const clean = (props: Record<string, unknown>) =>
    cleanEvent({ event: "doodle_done", properties: { booth: BOOTH, ...props } })?.properties;

  it("good values pass", () => {
    expect(clean(ok)).toMatchObject(ok);
  });

  it("attack: anything about the drawing is dropped (a colour, points, a picture, a name, a code)", () => {
    const got = clean({
      ...ok,
      colour: "#ef4444",
      pts: [1, 2, 3],
      picture: "data:image/png;base64,AAAA",
      name: "Sam",
      code: "ABC-DEF",
    });
    expect(got).toMatchObject(ok);
    for (const k of ["colour", "pts", "picture", "name", "code"]) expect(got).not.toHaveProperty(k);
  });

  it("boundary and attack: out-of-range or malformed values are dropped", () => {
    for (const [k, v] of [
      ["minutes", 481],
      ["minutes", -1],
      ["minutes", 1.5],
      ["actions", "10000-1"],
      ["actions", "1-2-3"],
      ["actions", "01-2"],
      ["actions", "a-b"],
      ["pictures", "1-10000"],
      ["paper", "red"],
      ["paper", "white-dots"],
      ["clears", 101],
      ["clears", -1],
    ] as const) {
      expect(clean({ ...ok, [k]: v }), `${k}=${String(v)}`).not.toHaveProperty(k);
    }
    for (const [k, v] of [
      ["minutes", 480],
      ["minutes", 0],
      ["actions", "9999-0"],
      ["clears", 100],
      ["paper", "white-lined"],
    ] as const) {
      expect(clean({ ...ok, [k]: v }), `${k}=${String(v)}`).toHaveProperty(k, v);
    }
  });

  it("Save's keepsake_saved takes format picture for Doodle", async () => {
    track("keepsake_saved", { activity: "draw", format: "picture" });
    await flush();
    expect(events("keepsake_saved")[0]).toMatchObject({ activity: "draw", format: "picture" });
  });
});
