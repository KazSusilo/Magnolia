import { DEFAULT_BOOTH, type BoothState, type Peer } from "@magnolia/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { getBooth, resetAnalytics, startAnalytics } from "@/lib/analytics";
import type { RoomState } from "./connection";
import { noteArrivedByCode, resetRoomStats, RoomStats } from "./roomStats";

/** #52 P4, P5: the date's events, from the room's welcome and its state (tests first). */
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

function inRoom(you: Peer, booth: Partial<BoothState> = {}): RoomState {
  return {
    phase: "in-room",
    you,
    peers: [],
    reconnecting: false,
    notice: null,
    booth: { ...DEFAULT_BOOTH, ...booth },
    colourWish: null,
    boothChangedBy: null,
    boothChange: null,
    clockOffset: 0,
  };
}
const stats = () => new RoomStats(() => now);
const welcome = (you: Peer, extra: Record<string, unknown> = {}) => ({
  you,
  boothId: BOOTH,
  openedAt: 1_000,
  at: 1_000 + 20_000,
  seatKey: "k".repeat(43),
  ...extra,
});

describe("#52 P5: the welcome's booth ID is what links the date's events", () => {
  it("set from the welcome; cleared when the stats end", async () => {
    const s = stats();
    s.welcome(welcome(host));
    expect(getBooth()).toBe(BOOTH);
    s.end();
    expect(getBooth()).toBeNull();
  });
});

describe("#52 P4: partner_joined (sent by the one who joined)", () => {
  it.each([
    [29_000, "under 30 s"],
    [30_000, "under 2 min"],
    [119_000, "under 2 min"],
    [599_000, "under 10 min"],
    [600_000, "longer"],
  ])("after %i ms: %s; by the link unless the code was typed", async (ms, wait) => {
    stats().welcome(welcome(guest, { at: 1_000 + ms }));
    await flush();
    expect(events("partner_joined")).toEqual([
      { booth: BOOTH, wait, arrived_by: "link", lang: "en" },
    ]);
  });

  it("typed the code (Join a booth): arrived_by code (just for this arrival)", async () => {
    noteArrivedByCode();
    stats().welcome(welcome(guest));
    stats().welcome(welcome(guest, { boothId: "aaaaaaaaaaaaaaaa" }));
    await flush();
    expect(events("partner_joined").map((p) => p.arrived_by)).toEqual(["code", "link"]);
  });

  it("not for the host, nor for a guest coming back to their seat (no new key), nor twice", async () => {
    stats().welcome(welcome(host));
    stats().welcome(welcome(guest, { seatKey: undefined }));
    const s = stats();
    s.welcome(welcome(guest));
    s.welcome(welcome(guest));
    await flush();
    expect(events("partner_joined")).toHaveLength(1);
  });
});

describe("#52 P4: hours_apart (sent by the one who joined, once a booth; changed by the review: was the host's)", () => {
  it("from both time zones: 8 hours apart; once", async () => {
    const s = stats();
    s.welcome(welcome(guest));
    const a = inRoom(guest, { times: { host: 60, guest: null } });
    const b = inRoom(guest, { times: { host: 60, guest: -420 } });
    s.update(a, b);
    s.update(b, inRoom(guest, { times: { host: 60, guest: -400 } }));
    await flush();
    expect(events("hours_apart")).toEqual([{ booth: BOOTH, hours: 8, lang: "en" }]);
  });

  it("the short way round the clock (+13 and -11 are 0 hours apart, not 24); never above 14", async () => {
    const s = stats();
    s.welcome(welcome(guest));
    s.update(inRoom(guest), inRoom(guest, { times: { host: 13 * 60, guest: -11 * 60 } }));
    await flush();
    expect(events("hours_apart")[0]!.hours).toBe(0);
  });

  it("+10 and -10 are 4 hours apart the short way (not 20; mutation testing)", async () => {
    const s = stats();
    s.welcome(welcome(guest));
    s.update(inRoom(guest), inRoom(guest, { times: { host: 10 * 60, guest: -10 * 60 } }));
    await flush();
    expect(events("hours_apart")[0]!.hours).toBe(4);
  });

  it("not from the host's browser (one per booth)", async () => {
    const s = stats();
    s.welcome(welcome(host));
    s.update(inRoom(host), inRoom(host, { times: { host: 0, guest: 120 } }));
    await flush();
    expect(events("hours_apart")).toEqual([]);
  });
});

describe("#52 P4: the activity's events", () => {
  it("started (lobby → Layout), finished at Done with its seconds, and photobooth_done with the choices", async () => {
    const s = stats();
    s.welcome(welcome(host));
    const lobby = inRoom(host, { step: "lobby" });
    const layout = inRoom(host, { step: "layout" });
    s.update(lobby, layout);
    now += 95_400;
    const choices = {
      layout: "polaroid",
      frame: "gradient",
      shoot: { ...DEFAULT_BOOTH.shoot, timer: 5, oneByOne: false },
    } as const;
    const style = inRoom(host, { step: "style", ...choices });
    s.update(layout, style);
    s.update(style, inRoom(host, { step: "done", ...choices }));
    await flush();
    expect(events("activity_started")).toEqual([
      { booth: BOOTH, activity: "photobooth", lang: "en" },
    ]);
    expect(events("activity_finished")).toEqual([
      { booth: BOOTH, activity: "photobooth", seconds: 95, lang: "en" },
    ]);
    expect(events("photobooth_done")).toEqual([
      {
        booth: BOOTH,
        layout: "polaroid",
        frame: "gradient",
        timer: 5,
        one_by_one: false,
        retakes: 0,
        lang: "en",
      },
    ]);
  });

  it("retakes: each time the shoot was stopped and started again", async () => {
    const s = stats();
    s.welcome(welcome(host));
    const shooting = inRoom(host, { step: "shoot" });
    const stopped = inRoom(host, {
      step: "shoot",
      shoot: { ...DEFAULT_BOOTH.shoot, stopped: { by: "host", reason: "stop" } },
    });
    s.update(inRoom(host, { step: "lobby" }), shooting);
    s.update(shooting, stopped);
    s.update(stopped, shooting);
    s.update(shooting, stopped);
    s.update(stopped, stopped);
    s.update(stopped, inRoom(host, { step: "done" }));
    await flush();
    expect(events("photobooth_done")[0]!.retakes).toBe(2);
  });

  it("back to the lobby mid-activity: activity_left with the step you were on", async () => {
    const s = stats();
    s.welcome(welcome(host));
    s.update(inRoom(host, { step: "lobby" }), inRoom(host, { step: "layout" }));
    s.update(inRoom(host, { step: "layout" }), inRoom(host, { step: "pick" }));
    s.update(inRoom(host, { step: "pick" }), inRoom(host, { step: "lobby" }));
    await flush();
    expect(events("activity_left")).toEqual([
      { booth: BOOTH, activity: "photobooth", step: "pick", lang: "en" },
    ]);
  });

  it("from Done to the lobby is not leaving (it was finished)", async () => {
    const s = stats();
    s.welcome(welcome(host));
    s.update(inRoom(host, { step: "done" }), inRoom(host, { step: "lobby" }));
    await flush();
    expect(events("activity_left")).toEqual([]);
  });

  it("Again (Done → Layout): played_again, and a new round starts", async () => {
    const s = stats();
    s.welcome(welcome(host));
    s.update(inRoom(host, { step: "done" }), inRoom(host, { step: "layout" }));
    await flush();
    expect(events("played_again")).toEqual([{ booth: BOOTH, activity: "photobooth", lang: "en" }]);
    expect(events("activity_started")).toHaveLength(1);
  });
});

describe("#52 P4: date_ended and leaving mid-activity", () => {
  it("leaving: how long the date was (minutes since you first got in); once", async () => {
    const s = stats();
    s.welcome(welcome(host));
    now += 42 * 60_000 + 20_000;
    s.end();
    s.end();
    await flush();
    expect(events("date_ended")).toEqual([{ booth: BOOTH, minutes: 42, lang: "en" }]);
  });

  it("leaving on the Shoot step also says activity_left (shoot)", async () => {
    const s = stats();
    s.welcome(welcome(host));
    s.update(inRoom(host, { step: "lobby" }), inRoom(host, { step: "shoot" }));
    s.end();
    await flush();
    expect(events("activity_left")).toEqual([
      { booth: BOOTH, activity: "photobooth", step: "shoot", lang: "en" },
    ]);
  });

  it("never got in: no date_ended", async () => {
    stats().end();
    await flush();
    expect(events("date_ended")).toEqual([]);
  });
});

describe("#52 P4: problem_shown", () => {
  it.each([
    [
      { phase: "ended", reason: "failed", failure: { ok: false, problem: "room-full" } },
      "room-full",
    ],
    [
      { phase: "ended", reason: "failed", failure: { ok: false, problem: "room-busy" } },
      "room-busy",
    ],
    [{ phase: "ended", reason: "seat-taken" }, "seat-taken"],
    [{ phase: "ended", reason: "unreachable" }, "unreachable"],
    [{ phase: "challenge" }, "challenge-required"],
  ] as const)("%o → %s", async (next, problem) => {
    stats().update({ phase: "checking" }, next as unknown as RoomState);
    await flush();
    expect(events("problem_shown")).toEqual([{ problem, lang: "en" }]);
  });

  it("leaving yourself isn't a problem", async () => {
    stats().update({ phase: "connecting" }, { phase: "ended", reason: "left" });
    await flush();
    expect(events("problem_shown")).toEqual([]);
  });
});
