import { DEFAULT_BOOTH, ROOM_ACTIVITIES } from "@magnolia/shared";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOBBY_ACTIVITIES } from "@/features/activities/activities";
import { ActivityPicker, type PickerActivity } from "@/features/lobby/ActivityPicker";
import { RoomConnection } from "@/features/rooms/connection";
import { FakeSocket, manualTimers } from "@/test/fakeSocket";

/**
 * #67 the lobby: Versus and Co-op, Random in the open tab (tests written from docs/specs/67-lobby-versus-coop.md
 * P1, P2, P4, P5 before the code). The real activities where the promise is about today's lobby.
 */
const BLUE = "#2f62d6";
const PINK = "#e8579c";
type Props = React.ComponentProps<typeof ActivityPicker>;
type Roll = { activity: string; at: number; tab: string };

function picker(p: Partial<Props> & { roll?: Roll | null } = {}) {
  const props = {
    activities: LOBBY_ACTIVITIES as PickerActivity[],
    mine: "photobooth",
    theirs: "photobooth",
    myColour: BLUE,
    partnerColour: PINK,
    partnerName: "Sam",
    onPick: vi.fn(),
    ready: { me: false, partner: false },
    onReady: vi.fn(),
    roll: null,
    onRandom: vi.fn(),
    ...p,
  } as Props;
  const r = render(<ActivityPicker {...props} />);
  return {
    ...props,
    rerender: (q: Partial<Props> & { roll?: Roll | null }) =>
      r.rerender(<ActivityPicker {...props} {...(q as Partial<Props>)} />),
  };
}
const tabNames = () =>
  within(screen.getByRole("tablist"))
    .getAllByRole("tab")
    .map((t) => t.textContent);
const openTab = () =>
  within(screen.getByRole("tablist"))
    .getAllByRole("tab")
    .find((t) => t.getAttribute("aria-selected") === "true")?.textContent;
const pills = () =>
  within(screen.getByTestId("pick-list"))
    .getAllByRole("radio")
    .map((r) => r.getAttribute("aria-label")!.split(",")[0]);
const random = () => screen.getByRole("button", { name: "Random" });
/** The colours of the dots on a tab. */
const dots = (name: RegExp) =>
  Array.from(screen.getByRole("tab", { name }).querySelectorAll<HTMLElement>("span[style]")).map(
    (s) => s.style.background,
  );
const rgb = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
};

const act6 = (): PickerActivity[] => [
  ...(LOBBY_ACTIVITIES as PickerActivity[]),
  {
    id: "word-chain",
    name: "Word Chain",
    line: "Words.",
    time: "About 5 minutes",
    available: true,
    group: "play",
  },
];

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("P1: the tabs, always shown", () => {
  it("today's 5 activities: All · Versus · Co-op, in that order, All open when you arrive", () => {
    picker();
    expect(tabNames().map((t) => t!.trim())).toEqual(["All", "Versus", "Co-op"]);
    expect(openTab()).toBe("All");
  });

  it("6 activities: the same three tabs (no '7 or more' rule any more)", () => {
    picker({ activities: act6() });
    expect(tabNames()).toEqual(["All", "Versus", "Co-op"]);
  });

  it("Versus holds Colour Match, Suit Yourself, Dialed In, Stacked (#72); Co-op holds Photobooth, Doodle", () => {
    picker();
    fireEvent.click(screen.getByRole("tab", { name: /Versus/ }));
    expect(pills()).toEqual(["Colour Match", "Suit Yourself", "Dialed In", "Stacked"]);
    fireEvent.click(screen.getByRole("tab", { name: /Co-op/ }));
    expect(pills()).toEqual(["Photobooth", "Doodle"]);
    fireEvent.click(screen.getByRole("tab", { name: /All/ }));
    expect(pills()).toEqual([
      "Photobooth",
      "Colour Match",
      "Suit Yourself",
      "Dialed In",
      "Stacked",
      "Doodle",
    ]);
  });

  it("a tab with nothing in it is never shown (Spend time); a group of only Coming soon ones is", () => {
    picker({
      activities: [
        {
          id: "colour-match",
          name: "Colour Match",
          line: "",
          time: "",
          available: true,
          group: "play",
        },
        { id: "dialed-in", name: "Dialed In", line: "", time: "", available: true, group: "play" },
        { id: "draw", name: "Doodle", line: "", time: "", available: false, group: "make" },
      ],
      mine: "colour-match",
      theirs: "colour-match",
    });
    expect(tabNames()).toEqual(["All", "Versus", "Co-op"]);
    expect(screen.queryByRole("tab", { name: /Spend time/ })).not.toBeInTheDocument();
  });

  it("boundary: a group with none: its tab goes (Co-op gone when there's nothing to make)", () => {
    picker({
      activities: (LOBBY_ACTIVITIES as PickerActivity[]).filter((a) => a.group === "play"),
      mine: "colour-match",
      theirs: "colour-match",
    });
    expect(tabNames()).toEqual(["All", "Versus"]);
  });

  it("the dots: your colour on the tab holding your pick, your partner's on theirs", () => {
    picker({ mine: "dialed-in", theirs: "photobooth" });
    expect(dots(/Versus/)).toEqual([rgb(BLUE)]);
    expect(dots(/Co-op/)).toEqual([rgb(PINK)]);
    document.body.innerHTML = "";
    picker({ mine: "dialed-in", theirs: "colour-match" });
    expect(dots(/Versus/)).toEqual([rgb(BLUE), rgb(PINK)]);
    expect(dots(/Co-op/)).toEqual([]);
  });
});

describe("P2: the tabs' row, Random at its end", () => {
  it("Random is on the tabs' row (after the tabs), not in the panel", () => {
    picker();
    const row = screen.getByRole("tablist").parentElement!;
    expect(row).toContainElement(random());
    expect(within(screen.getByTestId("pick-panel")).queryByRole("button", { name: "Random" })).toBe(
      null,
    );
    // (Tabs on the left, Random at the right end.)
    expect(row.lastElementChild).toBe(random());
  });

  it("boundary: fewer than 2 available overall: no Random, the tabs still there", () => {
    picker({
      activities: (LOBBY_ACTIVITIES as PickerActivity[]).map((a) => ({
        ...a,
        available: a.id === "photobooth",
      })),
    });
    expect(screen.queryByRole("button", { name: "Random" })).not.toBeInTheDocument();
    expect(tabNames()).toEqual(["All", "Versus", "Co-op"]);
  });
});

describe("P4: Random picks from the open tab and stays in it", () => {
  it("pressing it says the open tab: All, Versus (play), Co-op (make)", () => {
    const p = picker();
    fireEvent.click(random());
    expect(p.onRandom).toHaveBeenLastCalledWith("all");
    fireEvent.click(screen.getByRole("tab", { name: /Versus/ }));
    fireEvent.click(random());
    expect(p.onRandom).toHaveBeenLastCalledWith("play");
    fireEvent.click(screen.getByRole("tab", { name: /Co-op/ }));
    fireEvent.click(random());
    expect(p.onRandom).toHaveBeenLastCalledWith("make");
  });

  it("pressed in Versus: the roll plays through Versus's own pills only, and you're still in Versus once it lands", () => {
    vi.useFakeTimers();
    const p = picker();
    fireEvent.click(screen.getByRole("tab", { name: /Versus/ }));
    const at = Date.now();
    p.rerender({
      roll: { activity: "dialed-in", at, tab: "play" },
      mine: "dialed-in",
      theirs: "dialed-in",
    });
    const litNames = new Set<string>();
    // (Every moment of the roll, one of the tab's own pills is lit: it never runs through ones you can't see.)
    for (let t = 0; t < 2380; t += 10) {
      act(() => vi.advanceTimersByTime(10));
      const lit = screen.getAllByRole("radio").filter((r) => r.classList.contains("roll-on"));
      expect(lit, `at ${t + 10} ms`).toHaveLength(1);
      litNames.add(lit[0]!.getAttribute("aria-label")!.split(",")[0]!);
      expect(openTab()).toMatch(/Versus/);
    }
    expect([...litNames].sort()).toEqual(["Colour Match", "Dialed In", "Stacked", "Suit Yourself"]);
    act(() => vi.advanceTimersByTime(200));
    expect(screen.getByRole("status", { name: "Random" })).toHaveTextContent(
      "Random picked Dialed In for you both",
    );
    expect(openTab()).toMatch(/Versus/);
    expect(pills()).toEqual(["Colour Match", "Suit Yourself", "Dialed In", "Stacked"]);
  });

  it("your partner on another tab: their screen goes to your tab for the roll (not All), and stays", () => {
    vi.useFakeTimers();
    const p = picker();
    // (Their screen is on All; you pressed Random in Co-op.)
    const at = Date.now();
    p.rerender({ roll: { activity: "photobooth", at, tab: "make" } });
    act(() => vi.advanceTimersByTime(100));
    expect(openTab()).toMatch(/Co-op/);
    expect(pills()).toEqual(["Photobooth", "Doodle"]);
    act(() => vi.advanceTimersByTime(2600));
    expect(openTab()).toMatch(/Co-op/);
  });

  it("your partner in Versus when you press it in Co-op: their screen goes to Co-op for the roll, and stays", () => {
    vi.useFakeTimers();
    const p = picker();
    fireEvent.click(screen.getByRole("tab", { name: /Versus/ }));
    expect(openTab()).toMatch(/Versus/);
    p.rerender({ roll: { activity: "photobooth", at: Date.now(), tab: "make" } });
    act(() => vi.advanceTimersByTime(100));
    expect(openTab()).toMatch(/Co-op/);
    expect(pills()).toEqual(["Photobooth", "Doodle"]);
    act(() => vi.advanceTimersByTime(2600));
    expect(openTab()).toMatch(/Co-op/);
  });

  it("mid-roll, the tabs' dots stay on the picks from before: nothing gives the landing away early (mockup)", () => {
    vi.useFakeTimers();
    const p = picker({ mine: "photobooth", theirs: "photobooth" });
    expect(dots(/Co-op/)).toEqual([rgb(BLUE), rgb(PINK)]);
    // (The room has already set both picks to where it lands.)
    p.rerender({
      roll: { activity: "dialed-in", at: Date.now(), tab: "all" },
      mine: "dialed-in",
      theirs: "dialed-in",
    });
    act(() => vi.advanceTimersByTime(1200));
    expect(dots(/Co-op/)).toEqual([rgb(BLUE), rgb(PINK)]);
    expect(dots(/Versus/)).toEqual([]);
    act(() => vi.advanceTimersByTime(1500));
    expect(dots(/Versus/)).toEqual([rgb(BLUE), rgb(PINK)]);
    expect(dots(/Co-op/)).toEqual([]);
  });

  it("a roll from All, seen from Versus: the screen goes to All", () => {
    vi.useFakeTimers();
    const p = picker();
    fireEvent.click(screen.getByRole("tab", { name: /Versus/ }));
    p.rerender({ roll: { activity: "photobooth", at: Date.now(), tab: "all" } });
    act(() => vi.advanceTimersByTime(100));
    expect(openTab()).toBe("All");
  });

  it("an old roll (already over, back in the lobby later) doesn't move you", () => {
    picker({ roll: { activity: "photobooth", at: Date.now() - 60_000, tab: "make" } });
    expect(openTab()).toBe("All");
  });

  it("a tab with none available: Random is shown but can't be pressed there", () => {
    const p = picker({
      activities: [
        {
          id: "colour-match",
          name: "Colour Match",
          line: "",
          time: "",
          available: true,
          group: "play",
        },
        { id: "dialed-in", name: "Dialed In", line: "", time: "", available: true, group: "play" },
        { id: "draw", name: "Doodle", line: "", time: "", available: false, group: "make" },
      ],
      mine: "colour-match",
      theirs: "colour-match",
    });
    fireEvent.click(screen.getByRole("tab", { name: /Co-op/ }));
    expect(random()).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(random());
    expect(p.onRandom).not.toHaveBeenCalled();
    // (Back in Versus, it works.)
    fireEvent.click(screen.getByRole("tab", { name: /Versus/ }));
    expect(random()).not.toHaveAttribute("aria-disabled");
    fireEvent.click(random());
    expect(p.onRandom).toHaveBeenCalledWith("play");
  });
});

describe("P4: the room hears which tab", () => {
  let timers: ReturnType<typeof manualTimers>;
  beforeEach(() => {
    FakeSocket.reset();
    timers = manualTimers();
  });

  it("Random sends the open tab with the roll", async () => {
    const conn = new RoomConnection("ABCDEF", {
      check: vi.fn(async () => ({ ok: true }) as const),
      takeJoinPass: () => false,
      createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
      getName: () => "Alex",
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
      random: () => 0.5,
      isOnline: () => true,
      watchNetwork: () => () => {},
    });
    conn.start();
    await new Promise((r) => setTimeout(r, 0));
    const ws = FakeSocket.latest();
    ws.serverOpen();
    ws.serverSend({
      type: "welcome",
      you: { role: "host", name: "Alex" },
      peers: [],
      maxParticipants: 2,
      booth: DEFAULT_BOOTH,
      at: 0,
    });
    (conn.roll as (tab: string) => void)("make");
    expect(ws.messages.at(-1)).toEqual({ type: "roll", tab: "make" });
    (conn.roll as (tab: string) => void)("play");
    expect(ws.messages.at(-1)).toEqual({ type: "roll", tab: "play" });
  });
});

describe("P5: the two lists agree", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });
  /** The website's list as the lobby has it, with the preview switch at `preview`. */
  async function siteList(preview: string) {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_PREVIEW_ACTIVITIES", preview);
    return (await import("@/features/activities/activities")).LOBBY_ACTIVITIES;
  }
  const roomList = (roomOnly: string[]) =>
    ROOM_ACTIVITIES.filter((a) => !roomOnly.includes(a.id)).map((a) => [
      a.id,
      (a as { group?: string }).group,
    ]);

  it("the website's and the room's lists: the same games, in the same order, in the same groups", async () => {
    // (Word Chain is the room's only, not on the website yet: Coming back later. Stacked (#68) was on the website
    // only behind the preview switch until its part 3 put it there for everyone, #72.)
    const site = (await siteList("")).map((a) => [a.id, a.group]);
    expect(site).toEqual(roomList(["word-chain"]));
    const previewed = (await siteList("stacked")).map((a) => [a.id, a.group]);
    expect(previewed).toEqual(roomList(["word-chain"]));
  });

  it("#72 (#68 P17): Stacked is in the room's list, in Versus (play) right after Dialed In, live; on the website without the switch", async () => {
    const stacked = ROOM_ACTIVITIES.find((a) => a.id === "stacked");
    expect(stacked).toMatchObject({ available: true, group: "play" });
    expect(ROOM_ACTIVITIES.map((a) => a.id).indexOf("stacked")).toBe(
      ROOM_ACTIVITIES.map((a) => a.id).indexOf("dialed-in") + 1,
    );
    expect((await siteList("")).find((a) => a.id === "stacked")).toMatchObject({
      available: true,
      preview: false,
      group: "play",
    });
  });
});
