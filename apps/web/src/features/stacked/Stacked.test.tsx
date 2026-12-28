import { readFileSync } from "node:fs";
import {
  DEFAULT_BOOTH,
  newStacked,
  type BoothState,
  type Peer,
  type StackedPile,
  type StackedState,
} from "@magnolia/shared";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { Boxes } from "lucide-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerLinkOptions } from "@/features/call/peer";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { FakeSocket } from "@/test/fakeSocket";
import { FakeStream, asStream } from "@/test/fakeMedia";
import { RoomView } from "@/features/photobooth/RoomView";

/**
 * #71 Stacked part 2: the screens (tests written from docs/specs/68-stacked.md, P10-P14, and the screens' side of
 * P1 and P5-P9, before the code). The room is a pretend server and the clock is faked. The numbers and words are the
 * spec's (and the mockup's), never read from the code's own constants.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/features/rooms/Turnstile", () => ({ Turnstile: () => null }));
/** #85 P15: whether this pretend build follows a test room's round count (a real build never does). */
const build = vi.hoisted(() => ({ follows: false }));
vi.mock("@/features/rooms/gameClock", async (actual) => {
  const real = await actual<typeof import("@/features/rooms/gameClock")>();
  return {
    ...real,
    shownStackedRounds: (g: StackedState) => real.shownStackedRounds(g, build.follows),
  };
});

const NOW = 1_000_000;
const host: Peer = { role: "host", name: "Alex" };
const guest: Peer = { role: "guest", name: "Sam" };

function motion(on: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (q: string) => ({
      matches: q.includes("reduce") ? !on : false,
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    }),
  });
}

beforeEach(() => {
  FakeSocket.reset();
  localStorage.clear();
  motion(true);
  vi.useFakeTimers({ now: NOW });
  Object.defineProperty(HTMLMediaElement.prototype, "play", {
    value: () => Promise.resolve(),
    configurable: true,
  });
});
afterEach(() => {
  vi.useRealTimers();
  build.follows = false;
});

const deps = (): Partial<ConnectionDeps> => ({
  check: vi.fn(async () => ({ ok: true }) as CheckResult),
  takeJoinPass: () => false,
  createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
});
const callDeps = {
  openCamera: async () => ({ ok: true as const, stream: asStream(new FakeStream()), hasMic: true }),
  createLink: (opts: PeerLinkOptions) => ({
    session: opts.session,
    setLocalStream: () => {},
    handle: async () => {},
    close: () => {},
  }),
};

/** A 3 × 3 pile of 10 cubes (one hidden under the 2s), at the floor's middle. */
const PILE: StackedPile = {
  heights: [
    [1, 2, 1],
    [1, 1, 0],
    [2, 1, 1],
  ],
  at: [1, 1],
  balls: [],
};
const CUBES = 10;
/** A 4 × 4 pile of 14 with two balls (one on a stack's top, one on the floor). */
const BALLS: StackedPile = {
  heights: [
    [1, 1, 2, 1],
    [1, 2, 1, 0],
    [1, 1, 1, 1],
    [0, 1, 0, 0],
  ],
  at: [0, 1],
  balls: [
    { x: 2, y: 0, z: 2 },
    { x: 3, y: 3, z: 0 },
  ],
};

const booth = (m: Partial<StackedState> = {}, over: Partial<BoothState> = {}): BoothState => ({
  ...DEFAULT_BOOTH,
  colours: { host: "pink", guest: "blue" },
  names: { host: "Alex", guest: "Sam" },
  activity: "stacked",
  picks: { host: "stacked", guest: "stacked" },
  step: "stacked",
  stacked: { ...newStacked(), ...m },
  ...over,
});
type Played = StackedState["rounds"][number];
type Round = NonNullable<StackedState["round"]>;
/** A played round: Alex 10 in 3.4 s (perfect), Sam 12 in 2.6 s (+2: 12.6 s). */
const played = (o: Partial<Played> = {}): Played => ({
  from: "live",
  pile: PILE,
  count: CUBES,
  counts: { host: 10, guest: 12 },
  ms: { host: 3400, guest: 2600 },
  auto: { host: false, guest: false },
  totals: { host: 3400, guest: 12600 },
  won: "host",
  ...o,
});
/** Round `index` (0 = the first) of Normal, its 3-2-1 starting now. */
const playing = (index = 0, round: Partial<Round> = {}, extra: Partial<StackedState> = {}) =>
  booth({
    screen: "round",
    rounds: Array.from({ length: index }, () => played()),
    round: {
      startedAt: NOW,
      pausedAt: null,
      from: "live",
      pile: PILE,
      locked: { host: false, guest: false },
      counts: { host: null, guest: null },
      ms: { host: null, guest: null },
      auto: { host: false, guest: false },
      ...round,
    },
    ...extra,
  });
const revealing = (rounds: Played[], extra: Partial<StackedState> = {}) =>
  booth({ screen: "reveal", round: null, rounds, ...extra });
/** Ten rounds: Alex perfect every time, 2 s each (20.0 s); Sam one off in round 7, 3 s each (35.0 s). */
const ten = (o: (k: number) => Partial<Played> = () => ({})) =>
  Array.from({ length: 10 }, (_, k) =>
    played({
      counts: { host: CUBES, guest: k === 6 ? CUBES - 1 : CUBES },
      ms: { host: 2000, guest: 3000 },
      totals: { host: 2000, guest: k === 6 ? 8000 : 3000 },
      won: "host",
      ...o(k),
    }),
  );

async function renderRoom(b: BoothState, { alone = false, me = host } = {}) {
  render(<RoomView code="ABCDEF" connectionDeps={deps()} callDeps={callDeps} />);
  await act(async () => {});
  const ws = FakeSocket.latest();
  act(() => {
    ws.serverOpen();
    ws.serverSend({
      type: "welcome",
      you: me,
      peers: alone ? [] : [me.role === "host" ? guest : host],
      maxParticipants: 2,
      booth: b,
    });
  });
  return ws;
}
const update = (ws: FakeSocket, b: BoothState) =>
  act(() => ws.serverSend({ type: "booth", booth: b, by: "guest" }));
const sent = (ws: FakeSocket, type: string) => ws.messages.filter((m) => m.type === type);
const tick = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const key = (k: string, o: KeyboardEventInit = {}) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: k, cancelable: true, ...o }));
  });
const text = () => document.body.textContent ?? "";
const middle = () => screen.getByTestId("cc-middle");
const count = () => Number(screen.getByTestId("count").textContent);
/** Through the 3-2-1 (3 s) and Normal round 1's pile (3 s in place): counting. */
const toCounting = () => tick(3000 + 3000);
/** Playing the 10th round (Normal round 10 flies for 2.6 s) to its end: both lock in, the room says who won. */
async function toLastReveal() {
  const ws = await renderRoom(playing(9));
  tick(3000 + 2600);
  update(ws, booth({ screen: "end", rounds: ten() }));
  // "Both locked in!" for 0.8 s, then the last round's reveal.
  tick(800);
  return ws;
}

// --- P10: the layout ---

describe("#71 P10: the layout", () => {
  it("the mockup's three columns at 1280 and up (you · the game · your partner), the game first on a narrow screen", async () => {
    await renderRoom(booth());
    const main = screen.getByTestId("stacked");
    expect(main.className).toContain("lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)]");
    const [you, game, partner] = Array.from(main.children) as HTMLElement[];
    expect(you!.className).toContain("order-2");
    expect(you!.className).toContain("lg:order-1");
    expect(game!.className).toContain("order-1");
    expect(game!.className).toContain("lg:order-2");
    expect(partner!.className).toContain("order-3");
    expect(within(you!).getByTestId("cc-camera-you")).toBeTruthy();
    expect(within(partner!).getByTestId("cc-camera-partner")).toBeTruthy();
  });

  it("the real call tiles: their real name tag (Sam), never “Partner”", async () => {
    await renderRoom(playing());
    const theirs = screen.getByTestId("cc-camera-partner");
    expect(within(theirs).getByTestId("partner-tile")).toBeTruthy();
    expect(theirs.textContent).toContain("Sam");
    expect(text()).not.toMatch(/Partner/);
  });

  it("the glass bar: “Stacked” at the settings; then 10 round pills, the current dark", async () => {
    const ws = await renderRoom(booth());
    const bar = () => document.querySelector("header")!;
    expect(within(bar()).getByText("Stacked")).toBeTruthy();
    update(ws, playing(2));
    const pills = within(bar()).getByRole("list", { name: "Rounds" }).querySelectorAll("li");
    expect(pills).toHaveLength(10);
    expect(pills[2]!.getAttribute("aria-current")).toBe("step");
    expect(pills[2]!.className).toContain("bg-foreground");
    expect(pills[3]!.className).toContain("bg-secondary");
    expect(pills[3]!.getAttribute("aria-current")).toBeNull();
  });

  it("a played pill fades, with a dot in the quicker's colour; a tie: both dots", async () => {
    await renderRoom(
      playing(
        3,
        {},
        {
          rounds: [played({ won: "host" }), played({ won: "guest" }), played({ won: "both" })],
        },
      ),
    );
    const pills = within(document.querySelector("header")!)
      .getByRole("list", { name: "Rounds" })
      .querySelectorAll("li");
    const dots = (li: Element) =>
      Array.from(li.querySelectorAll("span.rounded-full")).map(
        (d) => (d as HTMLElement).style.background,
      );
    // Alex (you) is pink, Sam blue.
    expect(dots(pills[0]!)).toEqual(["rgb(232, 87, 156)"]);
    expect(dots(pills[1]!)).toEqual(["rgb(47, 98, 214)"]);
    expect(dots(pills[2]!)).toEqual(["rgb(232, 87, 156)", "rgb(47, 98, 214)"]);
    expect(pills[0]!.querySelector("span")!.className).toContain("opacity-60");
    expect(pills[0]!.getAttribute("aria-label")).toBe("Round 1: You");
    expect(pills[1]!.getAttribute("aria-label")).toBe("Round 2: Sam");
    expect(dots(pills[3]!)).toEqual([]);
  });

  it("the “🔒 Locked in” chip on the camera's bottom edge, half over it, once that person is locked in", async () => {
    const ws = await renderRoom(playing());
    toCounting();
    expect(screen.queryByTestId("locked-chip")).toBeNull();
    update(ws, playing(0, { locked: { host: false, guest: true } }));
    const theirs = screen.getByTestId("cc-camera-partner");
    const chip = within(theirs).getByTestId("locked-chip");
    expect(chip.className).toContain("bottom-0");
    expect(chip.className).toContain("translate-y-1/2");
    expect(chip.className).toContain("left-1/2");
    expect(chip.textContent).toBe("Locked in");
    expect(within(chip).getByRole("img", { name: "Locked in" })).toBeTruthy();
    expect(within(screen.getByTestId("cc-camera-you")).queryByTestId("locked-chip")).toBeNull();
  });

  it("the reveal's sum card under each camera (none while counting; no chip at the reveal)", async () => {
    await renderRoom(revealing([played()]));
    const main = screen.getByTestId("stacked");
    const [you, , partner] = Array.from(main.children) as HTMLElement[];
    expect(within(you!).getByTestId("tally").textContent).toContain("You");
    expect(within(partner!).getByTestId("tally").textContent).toContain("Sam");
    expect(screen.queryByTestId("locked-chip")).toBeNull();
  });
});

// --- P11: the pictures ---

describe("#71 P11: the pictures", () => {
  it("the cubes: every cube drawn (the hidden ones are under others), lilac stone, outlined; the dotted 5 × 5 floor", async () => {
    await renderRoom(revealing([played()]));
    const pile = within(screen.getByTestId("cc-window")).getByTestId("cube-pile");
    const cubes = pile.querySelectorAll("[data-cube]");
    expect(cubes).toHaveLength(CUBES);
    const faces = Array.from(cubes[0]!.querySelectorAll("polygon")).map((p) =>
      p.getAttribute("fill"),
    );
    expect(faces).toEqual(["var(--cc-top)", "var(--cc-r)", "var(--cc-l)"]);
    expect(cubes[0]!.querySelector("polygon")!.getAttribute("stroke")).toBe("var(--cc-line)");
    const floor = within(pile as unknown as HTMLElement).getByTestId("floor");
    expect(floor.getAttribute("stroke-dasharray")).toBe("0.001 0.14");
    // 6 lines each way: a 5 × 5 floor.
    expect(floor.querySelectorAll("line")).toHaveLength(12);
    expect(screen.getByTestId("stacked").className).toContain("cc-lilac");
    expect(screen.getByTestId("cc-window").className).toContain("cc-win-lilac");
  });

  it("the lilac stone in both modes and the lilac window (the mockup's colours)", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toMatch(
      /\.cc-lilac \{\s*--cc-top: #e9e6f6;\s*--cc-l: #c4bfdc;\s*--cc-r: #a29cc0;\s*--cc-line: #4a4370;/,
    );
    expect(css).toMatch(
      /\.dark \.cc-lilac \{\s*--cc-top: #dcd9ea;\s*--cc-l: #ada8c4;\s*--cc-r: #8b86a6;\s*--cc-line: #2a2545;/,
    );
    expect(css).toMatch(
      /\.cc-win-lilac \{\s*background: color-mix\(in oklch, var\(--edge\) 32%, var\(--card\)\);/,
    );
    expect(css).toMatch(
      /\.dark \.cc-win-lilac \{\s*background: color-mix\(in oklch, var\(--secondary\) 55%, var\(--card\)\);/,
    );
  });

  it("the balls: orange with a soft shadow, squashing and bouncing (0.72-0.98 s each, never in step); they never count", async () => {
    await renderRoom(revealing([played({ pile: BALLS, count: 14 })]));
    const pile = within(screen.getByTestId("cc-window")).getByTestId("cube-pile");
    expect(pile.querySelectorAll("[data-cube]")).toHaveLength(14);
    const balls = Array.from(pile.querySelectorAll("[data-ball]"));
    expect(balls).toHaveLength(2);
    const timing = balls.map((b) => {
      const g = b.querySelector("g")!;
      expect(g.getAttribute("class")).toBe("cc-ball");
      expect(b.querySelector("ellipse")!.getAttribute("class")).toBe("cc-shade");
      const style = (g as unknown as HTMLElement).style;
      const d = parseInt(style.getPropertyValue("--d"));
      expect(d).toBeGreaterThanOrEqual(720);
      expect(d).toBeLessThanOrEqual(980);
      return `${d}/${style.getPropertyValue("--delay")}`;
    });
    expect(timing[0]).not.toBe(timing[1]);
    expect(balls[0]!.querySelector("circle")!.getAttribute("stroke")).toContain("#f97316");
  });

  it("in place: a quick fade in and out over its time (Normal round 1: 3 s)", async () => {
    await renderRoom(playing(0));
    tick(3000);
    const showing = screen.getByTestId("cc-showing");
    expect(showing.style.animationName).toBe("cc-flash");
    expect(showing.style.animationDuration).toBe("3000ms");
    expect(showing.style.animationTimingFunction).toBe("linear");
    expect(showing.style.animationFillMode).toBe("both");
    expect(within(showing).getByTestId("cube-pile")).toBeTruthy();
  });

  it("flying: a straight line from fully off the left to fully off the right (Normal round 2: 3.4 s)", async () => {
    await renderRoom(playing(1));
    tick(3000);
    const showing = screen.getByTestId("cc-showing");
    expect(showing.style.animationName).toBe("cc-fly-v");
    expect(showing.style.animationDuration).toBe("3400ms");
    expect(showing.style.animationTimingFunction).toBe("linear");
    expect(showing.style.width).toBe("62%");
    expect(showing.style.getPropertyValue("--cc-to")).toBe("161.3%");
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toMatch(
      /@keyframes cc-fly-v \{\s*from \{\s*transform: translateX\(-100%\);\s*\}\s*to \{\s*transform: translateX\(var\(--cc-to\)\);/,
    );
  });

  it("the pile's showing goes on from the room's clock (back mid-pile: 1 s into a 3 s look)", async () => {
    await renderRoom(playing(0, { startedAt: NOW - 4000 }));
    expect(screen.getByTestId("cc-showing").style.animationDelay).toBe("-1000ms");
  });

  it("Sam away mid-pile: it stops where it was (1 s into a 3 s look), and goes on from there", async () => {
    const ws = await renderRoom(playing(0, { startedAt: NOW - 3500 }));
    expect(screen.getByTestId("cc-showing").style.animationDelay).toBe("-500ms");
    tick(500);
    update(ws, playing(0, { startedAt: NOW - 3500, pausedAt: Date.now() }));
    const showing = screen.getByTestId("cc-showing");
    expect(showing.style.animationDelay).toBe("-1000ms");
    expect(showing.style.animationPlayState).toBe("paused");
    tick(5000);
    // Back: the room moves the start on by the 5 s away.
    update(ws, playing(0, { startedAt: NOW - 3500 + 5000 }));
    expect(screen.getByTestId("cc-showing").style.animationDelay).toBe("-1000ms");
    expect(screen.getByTestId("cc-showing").style.animationPlayState).toBe("running");
  });

  it("who won's tiles: still piles (no bouncing)", async () => {
    await renderRoom(booth({ screen: "end", rounds: ten(() => ({ pile: BALLS, count: 14 })) }));
    tick(6500 + 320);
    const tile = screen.getAllByTestId("round-tile")[0]!;
    expect(tile.querySelectorAll("[data-ball]")).toHaveLength(2);
    expect(tile.querySelector(".cc-ball")).toBeNull();
  });
});

// --- P12: the words ---

describe("#71 P12: the words, exactly the mockup's", () => {
  it("the settings: the name, the line, Difficulty and its three levels, How to play, the keys, the hint", async () => {
    await renderRoom(booth());
    expect(screen.getByRole("heading", { name: "Stacked" })).toBeTruthy();
    expect(
      screen.getByText(
        "See a stack of cubes for a moment, then count them from memory, ignore the distractions, quickest and closest wins",
      ),
    ).toBeTruthy();
    const levels = within(screen.getByRole("group", { name: "Difficulty" }));
    expect(levels.getByText("Difficulty")).toBeTruthy();
    expect(levels.getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Easy",
      "Normal",
      "Hard",
    ]);
    // Normal by default: its line.
    expect(screen.getByText("Careful not to blink")).toBeTruthy();
    expect(screen.getByText("How to play")).toBeTruthy();
    for (const w of ["Count down", "Count up", "Lock in"]) expect(screen.getByText(w)).toBeTruthy();
    for (const k of ["F", "J", "Space"])
      expect(screen.getByText(k, { selector: "kbd" })).toBeTruthy();
    expect(screen.getByText("Don't forget the cubes hiding underneath")).toBeTruthy();
    expect(text()).not.toMatch(/\d+ × \d+|up to \d+/);
  });

  it("each level's line: Easy “A nice warm-up”, Hard “Good luck, you'll need it”", async () => {
    const ws = await renderRoom(booth());
    const pick = { level: "easy" as const };
    update(ws, booth({ picks: { host: pick, guest: pick } }));
    expect(screen.getByText("A nice warm-up")).toBeTruthy();
    const hard = { level: "hard" as const };
    update(ws, booth({ picks: { host: hard, guest: hard } }));
    expect(screen.getByText("Good luck, you'll need it")).toBeTruthy();
  });

  it("differing: “Sam wants Hard” (tap it to pick it), both dots, Ready waits: “Pick the same difficulty to start”", async () => {
    const ws = await renderRoom(
      booth({ picks: { host: { level: "normal" }, guest: { level: "hard" } } }),
    );
    const wants = screen.getByRole("button", { name: "Sam wants Hard" });
    expect(screen.queryByText("Careful not to blink")).toBeNull();
    const ready = screen.getByRole("button", { name: "Ready" }) as HTMLButtonElement;
    expect(ready.disabled).toBe(true);
    expect(screen.getByText("Pick the same difficulty to start")).toBeTruthy();
    const levels = within(screen.getByRole("group", { name: "Difficulty" }));
    expect(levels.getByRole("button", { name: "Normal" }).hasAttribute("data-mine")).toBe(true);
    expect(levels.getByRole("button", { name: "Hard" }).hasAttribute("data-theirs")).toBe(true);
    fireEvent.click(wants);
    expect(sent(ws, "set-stacked-settings").at(-1)).toMatchObject({ level: "hard" });
  });

  it("agreeing: Ready, then “Not ready” once pressed and “Waiting for Sam”; Sam's Ready: “Sam is ready”", async () => {
    const ws = await renderRoom(booth());
    fireEvent.click(screen.getByRole("button", { name: "Ready" }));
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({
      ready: true,
      stacked: { level: "normal" },
    });
    update(ws, booth({}, { ready: { host: true, guest: false } }));
    expect(screen.getByRole("button", { name: "Not ready" })).toBeTruthy();
    expect(screen.getByText("Waiting for Sam")).toBeTruthy();
    update(ws, booth({}, { ready: { host: false, guest: true } }));
    expect(screen.getByText("Sam is ready")).toBeTruthy();
  });

  it("the 3-2-1: “Round 3 of 10” on a chip, a big 3, 2, 1 (a second each), “Get ready to count”", async () => {
    await renderRoom(playing(2));
    expect(screen.getByText("Round 3 of 10")).toBeTruthy();
    expect(screen.getByText("Get ready to count")).toBeTruthy();
    expect(screen.getByTestId("get-ready").textContent).toBe("3");
    tick(1000);
    expect(screen.getByTestId("get-ready").textContent).toBe("2");
    tick(1000);
    expect(screen.getByTestId("get-ready").textContent).toBe("1");
    tick(999);
    expect(screen.getByTestId("get-ready").textContent).toBe("1");
    tick(1);
    expect(screen.queryByTestId("get-ready")).toBeNull();
    expect(screen.getByTestId("cc-showing")).toBeTruthy();
  });

  it("counting: “How many cubes?”, “Sam is counting…”; then “Sam locked in” (never Sam's number)", async () => {
    const ws = await renderRoom(playing());
    toCounting();
    expect(within(screen.getByTestId("cc-window")).getByText("How many cubes?")).toBeTruthy();
    expect(screen.getByText("Sam is counting…")).toBeTruthy();
    update(ws, playing(0, { locked: { host: false, guest: true } }));
    expect(screen.getByText("Sam locked in")).toBeTruthy();
    expect(count()).toBe(0);
  });

  it("you locked in: “Locked in” on the button, “Waiting for Sam…” in the window; both: “Both locked in!”", async () => {
    const ws = await renderRoom(playing());
    toCounting();
    fireEvent.click(screen.getByRole("button", { name: /^Lock in/ }));
    expect(screen.getByRole("button", { name: /^Locked in/ })).toBeTruthy();
    expect(within(screen.getByTestId("cc-window")).getByText("Waiting for Sam…")).toBeTruthy();
    update(
      ws,
      playing(0, {
        locked: { host: true, guest: false },
        counts: { host: 0, guest: null },
        ms: { host: 5, guest: null },
      }),
    );
    update(ws, revealing([played()]));
    expect(within(screen.getByTestId("cc-window")).getByText("Both locked in!")).toBeTruthy();
  });

  it("the reveal: “10 cubes” over the pile; “Perfect”, “+2”, “−1”; “Next” with the Space key; “Not yet” once pressed", async () => {
    const ws = await renderRoom(revealing([played()]));
    expect(screen.getByTestId("cubes").textContent).toBe("10");
    expect(screen.getByText("cubes")).toBeTruthy();
    const [mine, theirs] = screen.getAllByTestId("tally");
    expect(within(mine!).getByTestId("off").textContent).toBe("Perfect");
    expect(within(theirs!).getByTestId("off").textContent).toBe("+2");
    const next = screen.getByRole("button", { name: /^Next/ });
    expect(within(next).getByText("Space", { selector: "kbd" })).toBeTruthy();
    update(ws, revealing([played({ counts: { host: 9, guest: 10 } })]));
    expect(within(screen.getAllByTestId("tally")[0]!).getByTestId("off").textContent).toBe("−1");
    update(ws, revealing([played()], {}));
    act(() =>
      ws.serverSend({
        type: "booth",
        booth: { ...revealing([played()]), ready: { host: true, guest: false } },
        by: "host",
      }),
    );
    expect(screen.getByRole("button", { name: "Not yet" })).toBeTruthy();
  });

  it("the sum: the time to one decimal, “+ 5 s”, “× 2”, “= 10 s”, the total", async () => {
    await renderRoom(revealing([played()]));
    tick(4000);
    const theirs = screen.getAllByTestId("tally")[1]!;
    expect(within(theirs).getByTestId("time").textContent).toBe("2.6 s");
    expect(within(theirs).getByTestId("penalty").textContent).toBe("5 s");
    expect(within(theirs).getByTestId("times").textContent).toBe("× 2");
    expect(within(theirs).getByTestId("equals").textContent).toBe("= 10 s");
    expect(within(theirs).getByTestId("total").textContent).toBe("12.6 s");
    const mine = screen.getAllByTestId("tally")[0]!;
    expect(within(mine).queryByTestId("penalty")).toBeNull();
    expect(within(mine).getByTestId("total").textContent).toBe("3.4 s");
  });

  it("a time as shown, to one decimal: 12,350 ms is “12.4 s”", async () => {
    await renderRoom(
      revealing([
        played({
          ms: { host: 12_350, guest: 12_345 },
          counts: { host: 10, guest: 10 },
          totals: { host: 12_350, guest: 12_345 },
        }),
      ]),
    );
    tick(4000);
    const [mine, theirs] = screen.getAllByTestId("tally");
    expect(within(mine!).getByTestId("time").textContent).toBe("12.4 s");
    expect(within(theirs!).getByTestId("time").textContent).toBe("12.3 s");
  });

  it("the last round: “That was the last round” where Next would be", async () => {
    await toLastReveal();
    expect(screen.getByText("That was the last round")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Next/ })).toBeNull();
  });

  it("who won: “You win!”, the two totals, a tile per round “7/10” with the cube icon, Lobby, Again", async () => {
    await renderRoom(booth({ screen: "end", rounds: ten() }));
    tick(6500 + 320);
    expect(screen.getByRole("heading", { name: "You win!" })).toBeTruthy();
    expect(screen.getByTestId("total-you").textContent).toContain("20.0 s");
    expect(screen.getByTestId("total-partner").textContent).toContain("35.0 s");
    expect(screen.getByTestId("total-partner").textContent).toContain("Sam");
    const tiles = screen.getAllByTestId("round-tile");
    expect(tiles).toHaveLength(10);
    expect(tiles[6]!.textContent).toContain("7/10");
    expect(within(tiles[6]!).getByLabelText("cubes")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Lobby" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Again" })).toBeTruthy();
    expect(screen.getByText("How was your date?")).toBeTruthy();
  });

  it("who won: “Sam wins!” and “Draw”", async () => {
    const ws = await renderRoom(
      booth({
        screen: "end",
        rounds: ten(() => ({ totals: { host: 9000, guest: 3000 }, won: "guest" })),
      }),
    );
    tick(6500 + 320);
    expect(screen.getByRole("heading", { name: "Sam wins!" })).toBeTruthy();
    update(
      ws,
      booth({
        screen: "end",
        rounds: ten(() => ({ totals: { host: 3000, guest: 3000 }, won: "both" })),
      }),
    );
    tick(6500 + 320);
    expect(screen.getByRole("heading", { name: "Draw" })).toBeTruthy();
  });

  it("who won's tile: each person's number, how far off, the time and its penalty", async () => {
    await renderRoom(booth({ screen: "end", rounds: ten() }));
    tick(6500 + 320);
    const tile = screen.getAllByTestId("round-tile")[6]!;
    const [mine, theirs] = within(tile).getAllByTestId("cell");
    expect(mine!.textContent).toContain("10");
    expect(mine!.textContent).toContain("2.0 s");
    expect(theirs!.textContent).toContain("9−1");
    expect(theirs!.textContent).toContain("3.0 s");
    expect(theirs!.textContent).toContain("+5 s");
  });

  it("who won: as Dialed In, what Sam chose (“Sam wants to go back to the lobby”, “Sam is ready to go again”), “Waiting for Sam”, the clash in pink", async () => {
    const ws = await renderRoom(booth({ screen: "end", rounds: ten() }));
    tick(6500 + 320);
    update(
      ws,
      booth(
        { screen: "end", rounds: ten() },
        { ready: { host: false, guest: true }, choice: "lobby" },
      ),
    );
    expect(screen.getByText("Sam wants to go back to the lobby")).toBeTruthy();
    update(
      ws,
      booth(
        { screen: "end", rounds: ten() },
        { ready: { host: false, guest: true }, choice: "again" },
      ),
    );
    expect(screen.getByText("Sam is ready to go again")).toBeTruthy();
    update(
      ws,
      booth(
        { screen: "end", rounds: ten() },
        { ready: { host: true, guest: false }, choice: "again" },
      ),
    );
    expect(screen.getByText("Waiting for Sam")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Not yet" })).toBeTruthy();
    update(ws, booth({ screen: "end", rounds: ten() }, { clash: true }));
    expect(screen.getByText("You both need to pick the same one").className).toContain(
      "text-pink-ink",
    );
    fireEvent.click(screen.getByRole("button", { name: "Lobby" }));
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: true, lobby: true });
    fireEvent.click(screen.getByRole("button", { name: "Again" }));
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: true, again: true });
  });

  it("Sam away: “Waiting for Sam to come back”, at the settings and mid-round", async () => {
    const ws = await renderRoom(booth(), { alone: true });
    expect(screen.getByText("Waiting for Sam to come back")).toBeTruthy();
    // (Away: the round stands still where it is, here counting.)
    update(ws, playing(0, { startedAt: NOW - 7000 }));
    expect(screen.getByTestId("cc-status").textContent).toBe("Waiting for Sam to come back");
  });
});

// --- The screens' side of P5 and P7: counting, the keys, the clock ---

describe("#71 P5 on screen: counting", () => {
  it("your count starts at 0; − / + (F / J) step it; never under 0 nor over 99", async () => {
    await renderRoom(playing());
    toCounting();
    expect(count()).toBe(0);
    key("f");
    expect(count()).toBe(0);
    key("j");
    key("j");
    key("J");
    expect(count()).toBe(3);
    key("f");
    expect(count()).toBe(2);
    fireEvent.pointerDown(screen.getByRole("button", { name: "Count up" }));
    fireEvent.pointerUp(screen.getByRole("button", { name: "Count up" }));
    expect(count()).toBe(3);
    for (let k = 0; k < 120; k++) key("j");
    expect(count()).toBe(99);
  });

  it("holding a button: one step, then after 0.38 s every 0.085 s", async () => {
    await renderRoom(playing());
    toCounting();
    const up = screen.getByRole("button", { name: "Count up" });
    fireEvent.pointerDown(up);
    expect(count()).toBe(1);
    tick(379);
    expect(count()).toBe(1);
    tick(1);
    expect(count()).toBe(2);
    tick(84);
    expect(count()).toBe(2);
    tick(1);
    expect(count()).toBe(3);
    tick(85 * 4);
    expect(count()).toBe(7);
    fireEvent.pointerUp(up);
    tick(1000);
    expect(count()).toBe(7);
  });

  it("Lock in (Space) sends your count with your time, to the millisecond, from the pile being gone", async () => {
    const ws = await renderRoom(playing());
    toCounting();
    key("j");
    key("j");
    tick(2345);
    key(" ");
    expect(sent(ws, "stacked-lock")).toEqual([
      { type: "stacked-lock", round: 0, count: 2, ms: 2345 },
    ]);
    // You can't change it after.
    key("j");
    key(" ");
    expect(count()).toBe(2);
    expect(sent(ws, "stacked-lock")).toHaveLength(1);
  });

  it("cost: counting sends nothing to the room (holding + for 5 s, 60 key presses): only Lock in, once", async () => {
    const ws = await renderRoom(playing());
    toCounting();
    const before = ws.messages.length;
    const up = screen.getByRole("button", { name: "Count up" });
    fireEvent.pointerDown(up);
    tick(5000);
    fireEvent.pointerUp(up);
    for (let k = 0; k < 60; k++) key(k % 2 ? "j" : "f");
    expect(ws.messages.length).toBe(before);
    for (let k = 0; k < 5; k++) key(" ");
    fireEvent.click(screen.getByRole("button", { name: /^Locked in/ }));
    expect(ws.messages.slice(before).map((m) => m.type)).toEqual(["stacked-lock"]);
  });

  it("Lock in can't be pressed (nor counted) before the pile is gone", async () => {
    const ws = await renderRoom(playing());
    tick(3000 + 2999);
    key("j");
    key(" ");
    expect(sent(ws, "stacked-lock")).toHaveLength(0);
    tick(1);
    const lock = screen.getByRole("button", { name: /^Lock in/ }) as HTMLButtonElement;
    expect(lock.disabled).toBe(false);
    fireEvent.click(lock);
    expect(sent(ws, "stacked-lock")).toEqual([{ type: "stacked-lock", round: 0, count: 0, ms: 0 }]);
  });

  it("a flying pile is gone once it's out of the window (Normal round 2: 3.4 s)", async () => {
    await renderRoom(playing(1));
    tick(3000 + 3399);
    expect(screen.getByTestId("cc-showing")).toBeTruthy();
    tick(1);
    expect(screen.queryByTestId("cc-showing")).toBeNull();
    expect(within(screen.getByTestId("cc-window")).getByText("How many cubes?")).toBeTruthy();
  });

  it("after 60 s of counting, what you have is locked in for you, at 60 s", async () => {
    const ws = await renderRoom(playing());
    toCounting();
    key("j");
    tick(59_999);
    expect(sent(ws, "stacked-lock")).toHaveLength(0);
    tick(1);
    expect(sent(ws, "stacked-lock")).toEqual([
      { type: "stacked-lock", round: 0, count: 1, ms: 60_000 },
    ]);
  });

  it("the 60 s lock-in not sent (the connection down that moment): sent again each second until it is", async () => {
    const ws = await renderRoom(playing());
    toCounting();
    // (The connection drops just before the 60 s, and is back a moment later.)
    tick(59_900);
    ws.readyState = 0;
    tick(100);
    expect(sent(ws, "stacked-lock")).toHaveLength(0);
    ws.readyState = 1;
    tick(1000);
    expect(sent(ws, "stacked-lock")).toEqual([
      { type: "stacked-lock", round: 0, count: 0, ms: 60_000 },
    ]);
    // (Sent: no more.)
    tick(500);
    expect(sent(ws, "stacked-lock")).toHaveLength(1);
  });

  it("Sam away: no 60 s; you can still count and lock in, your time standing still from when they left", async () => {
    const ws = await renderRoom(playing(0, { startedAt: NOW - 7000, pausedAt: NOW - 500 }));
    // (Past the 60 s and its 1 s grace.)
    tick(61_500);
    expect(sent(ws, "stacked-lock")).toHaveLength(0);
    key("j");
    expect(count()).toBe(1);
    key(" ");
    // The pile was gone at NOW - 1000 (3 s + 3 s after the start); they left at NOW - 500.
    expect(sent(ws, "stacked-lock")).toEqual([
      { type: "stacked-lock", round: 0, count: 1, ms: 500 },
    ]);
  });

  it("Sam away 1.5 s into counting: your time stops at 1.5 s", async () => {
    const ws = await renderRoom(playing(0, { startedAt: NOW - 8000, pausedAt: NOW - 500 }));
    tick(10_000);
    key(" ");
    expect(sent(ws, "stacked-lock")).toEqual([
      { type: "stacked-lock", round: 0, count: 0, ms: 1500 },
    ]);
  });

  it("a locked-in count comes back from the room after a reload", async () => {
    await renderRoom(
      playing(0, {
        startedAt: NOW - 8000,
        locked: { host: true, guest: false },
        counts: { host: 7, guest: null },
        ms: { host: 1500, guest: null },
      }),
    );
    expect(count()).toBe(7);
    expect(screen.getByRole("button", { name: /^Locked in/ })).toBeTruthy();
  });
});

describe("#71 P7 on screen: Next, and Space", () => {
  it("Next sends your Ready for the round you saw", async () => {
    const ws = await renderRoom(revealing([played(), played()]));
    fireEvent.click(screen.getByRole("button", { name: /^Next/ }));
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: true, round: 1 });
  });

  it("Space presses Next (and takes it back), but not in the reveal's first 0.6 s, nor held down", async () => {
    const ws = await renderRoom(revealing([played()]));
    tick(599);
    key(" ");
    expect(sent(ws, "set-ready")).toHaveLength(0);
    tick(2);
    key(" ", { repeat: true });
    expect(sent(ws, "set-ready")).toHaveLength(0);
    key(" ");
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: true, round: 0 });
    act(() =>
      ws.serverSend({
        type: "booth",
        booth: { ...revealing([played()]), ready: { host: true, guest: false } },
        by: "host",
      }),
    );
    key(" ");
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: false, round: 0 });
  });

  it("never at the last round", async () => {
    const ws = await toLastReveal();
    tick(1000);
    key(" ");
    expect(sent(ws, "set-ready")).toHaveLength(0);
  });

  it("back on who won after a reload: who won at once (as your partner has it)", async () => {
    await renderRoom(booth({ screen: "end", rounds: ten() }));
    expect(screen.getByRole("heading", { name: "You win!" })).toBeTruthy();
  });

  it("the 10th round's reveal stays 6.5 s, then who won, by itself", async () => {
    await toLastReveal();
    expect(screen.getAllByTestId("tally")).toHaveLength(2);
    tick(6499);
    expect(screen.queryByRole("heading", { name: "You win!" })).toBeNull();
    expect(screen.getByText("That was the last round")).toBeTruthy();
    tick(1 + 320);
    expect(screen.getByRole("heading", { name: "You win!" })).toBeTruthy();
  });

  it("“Both locked in!” for 0.8 s, then the reveal", async () => {
    const ws = await renderRoom(playing());
    toCounting();
    update(ws, revealing([played()]));
    expect(screen.getByText("Both locked in!")).toBeTruthy();
    expect(screen.queryByTestId("tally")).toBeNull();
    tick(799);
    expect(screen.queryByTestId("tally")).toBeNull();
    tick(1);
    expect(screen.getAllByTestId("tally")).toHaveLength(2);
  });
});

describe("#73 (the owner): after Ready and Next, the 3 shows a whole second", () => {
  it("the room starts the first round 0.5 s after both Ready: the 3 slides in and stays until 1.5 s", async () => {
    const ws = await renderRoom(booth());
    update(ws, playing(0, { startedAt: NOW + 500 }));
    expect(screen.getByTestId("get-ready").textContent).toBe("3");
    tick(1499);
    expect(screen.getByTestId("get-ready").textContent).toBe("3");
    tick(1);
    expect(screen.getByTestId("get-ready").textContent).toBe("2");
  });

  it("the room starts the round 0.72 s after both Next: the reveal slides out (0.32 s), the 3 slides in and stays until 1.72 s", async () => {
    const ws = await renderRoom(revealing([played()]));
    update(ws, playing(1, { startedAt: NOW + 720 }, { rounds: [played()] }));
    expect(middle().className).toContain("cc-leave");
    tick(320);
    expect(middle().className).toContain("cc-enter");
    expect(screen.getByTestId("get-ready").textContent).toBe("3");
    // In by 0.74 s (0.32 + 0.42), then a whole second less a fiftieth.
    tick(1399);
    expect(screen.getByTestId("get-ready").textContent).toBe("3");
    tick(1);
    expect(screen.getByTestId("get-ready").textContent).toBe("2");
    tick(1000);
    expect(screen.getByTestId("get-ready").textContent).toBe("1");
    tick(1000);
    expect(screen.queryByTestId("get-ready")).toBeNull();
  });
});

describe("#71: a second game (Again)", () => {
  it("its rounds play out as the first's: “Both locked in!” for 0.8 s, the reveal slides away", async () => {
    const ws = await renderRoom(playing());
    toCounting();
    update(ws, revealing([played()]));
    tick(800);
    update(ws, playing(1, {}, { rounds: [played()] }));
    tick(320);
    // Again, after a whole game: back to the settings, then round 1 and 2 of the new game.
    update(ws, booth());
    update(ws, playing());
    toCounting();
    update(ws, revealing([played()]));
    expect(within(screen.getByTestId("cc-window")).getByText("Both locked in!")).toBeTruthy();
    tick(800);
    expect(screen.getAllByTestId("tally")).toHaveLength(2);
    update(ws, playing(1, {}, { rounds: [played()] }));
    expect(middle().className).toContain("cc-leave");
  });
});

describe("#71: the keys, only where they belong", () => {
  it("not with Ctrl or ⌘ (Ctrl+F finds in the page), nor in the Leave room pop-up", async () => {
    await renderRoom(playing());
    toCounting();
    key("j", { ctrlKey: true });
    key("j", { metaKey: true });
    expect(count()).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Leave room" }));
    const dialog = screen.getByRole("dialog", { name: "Leave room" });
    act(() => {
      within(dialog)
        .getByRole("button", { name: "Stay" })
        .dispatchEvent(new KeyboardEvent("keydown", { key: "j", bubbles: true, cancelable: true }));
    });
    expect(count()).toBe(0);
  });

  it("Space let go on the Next button you clicked doesn't press it a second time", async () => {
    await renderRoom(revealing([played()]));
    const next = screen.getByRole("button", { name: /^Next/ });
    const up = new KeyboardEvent("keyup", { key: " ", bubbles: true, cancelable: true });
    act(() => {
      next.dispatchEvent(up);
    });
    expect(up.defaultPrevented).toBe(true);
  });
});

// --- P13: the reveal's sum, the mockup's timings ---

describe("#71 P13: the reveal's sum, the mockup's timings", () => {
  const delay = (el: Element) => (el as HTMLElement).style.animationDelay;

  it("off: “+2” at 0.8 s, the time at 1.2 s, “+ 5 s” at 1.55 s, “× 2” at 1.95 s, “= 10 s” at 2.35 s, the total at 2.85 s", async () => {
    await renderRoom(revealing([played({ won: "guest" })]));
    const theirs = screen.getAllByTestId("tally")[1]!;
    expect(delay(within(theirs).getByTestId("off"))).toBe("800ms");
    expect(delay(within(theirs).getByTestId("time"))).toBe("1200ms");
    expect(delay(within(theirs).getByTestId("penalty"))).toBe("1550ms");
    expect(delay(within(theirs).getByTestId("times"))).toBe("1950ms");
    expect(delay(within(theirs).getByTestId("equals"))).toBe("2350ms");
    expect(delay(within(theirs).getByTestId("total"))).toBe("2850ms");
    // The quicker's glow at 3.65 s.
    expect(delay(within(theirs).getByTestId("glow"))).toBe("3650ms");
  });

  it("perfect: the total at 1.6 s, the glow at 1.9 s", async () => {
    await renderRoom(revealing([played()]));
    const mine = screen.getAllByTestId("tally")[0]!;
    expect(delay(within(mine).getByTestId("off"))).toBe("800ms");
    expect(delay(within(mine).getByTestId("time"))).toBe("1200ms");
    expect(delay(within(mine).getByTestId("total"))).toBe("1600ms");
    expect(delay(within(mine).getByTestId("glow"))).toBe("1900ms");
    expect(within(screen.getAllByTestId("tally")[1]!).queryByTestId("glow")).toBeNull();
  });

  it("the total counts up over 0.7 s", async () => {
    await renderRoom(revealing([played()]));
    const total = () =>
      Number(
        within(screen.getAllByTestId("tally")[1]!)
          .getByTestId("total")
          .textContent!.replace(" s", ""),
      );
    tick(2850);
    expect(total()).toBe(2.6);
    tick(350);
    expect(total()).toBeGreaterThan(2.6);
    expect(total()).toBeLessThan(12.6);
    tick(400);
    expect(total()).toBe(12.6);
  });

  it("a round tie: both glow", async () => {
    await renderRoom(
      revealing([
        played({
          counts: { host: 10, guest: 10 },
          ms: { host: 3000, guest: 3040 },
          totals: { host: 3000, guest: 3040 },
          won: "both",
        }),
      ]),
    );
    const [mine, theirs] = screen.getAllByTestId("tally");
    expect(within(mine!).getByTestId("glow")).toBeTruthy();
    expect(within(theirs!).getByTestId("glow")).toBeTruthy();
  });

  it("who won's tiles rise in one by one (0.07 s apart), all at one cube size", async () => {
    await renderRoom(
      booth({
        screen: "end",
        rounds: ten((k) => (k % 2 ? { pile: BALLS, count: 14 } : {})),
      }),
    );
    tick(6500 + 320);
    const tiles = screen.getAllByTestId("round-tile");
    expect(tiles.map((t) => t.style.animationDelay)).toEqual(
      Array.from({ length: 10 }, (_, k) => `${k * 70}ms`),
    );
    expect(tiles[3]!.className).toContain("cc-rise");
    const boxes = new Set(tiles.map((t) => t.querySelector("svg")!.getAttribute("viewBox")));
    expect(boxes.size).toBe(1);
  });

  it("the pile in the window keeps one cube size all game (the level's tallest stack), whatever the pile", async () => {
    const ws = await renderRoom(revealing([played()]));
    const box = () =>
      within(screen.getByTestId("cc-window")).getByTestId("cube-pile").getAttribute("viewBox");
    const first = box();
    update(ws, revealing([played(), played({ pile: BALLS, count: 14 })]));
    expect(box()).toBe(first);
  });
});

// --- P14: the animations ---

describe("#71 P14: the animations", () => {
  it("the 3-2-1's numbers pop", async () => {
    await renderRoom(playing());
    expect(screen.getByTestId("get-ready").className).toContain("cs-pop");
  });

  it("the count rolls in with a little bounce: up from below for +, down from above for −", async () => {
    await renderRoom(playing());
    toCounting();
    key("j");
    expect(screen.getByTestId("count-number").className).toContain("cc-bounce-up");
    key("f");
    expect(screen.getByTestId("count-number").className).toContain("cc-bounce-down");
  });

  it("the padlock closes as you lock in", async () => {
    await renderRoom(playing());
    toCounting();
    key(" ");
    const mark = within(screen.getByTestId("count")).getByRole("img", { name: "Locked in" });
    expect(within(mark).getByTestId("lock-open").getAttribute("class")).toContain("cc-open-go");
    expect(within(mark).getByTestId("lock-shut").getAttribute("class")).toContain("cc-shut");
    expect(within(screen.getByTestId("cc-camera-you")).getByTestId("locked-chip")).toBeTruthy();
  });

  it("screens slide in (0.42 s); the round slides out (0.32 s) between rounds", async () => {
    const ws = await renderRoom(revealing([played()]));
    expect(middle().className).toContain("cc-enter");
    update(ws, playing(1, {}, { rounds: [played()] }));
    expect(middle().className).toContain("cc-leave");
    expect(screen.getByTestId("cubes")).toBeTruthy();
    tick(319);
    expect(middle().className).toContain("cc-leave");
    tick(1);
    expect(middle().className).toContain("cc-enter");
    expect(screen.getByText("Round 2 of 10")).toBeTruthy();
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toMatch(/\.cc-enter \{\s*animation: cc-enter 420ms/);
    expect(css).toMatch(/\.cc-leave \{\s*animation: cc-leave 320ms/);
  });

  it("the glow fades in (0.4 s)", async () => {
    await renderRoom(revealing([played()]));
    expect(within(screen.getAllByTestId("tally")[0]!).getByTestId("glow").className).toContain(
      "cc-glow-in",
    );
    const css = readFileSync("src/app/globals.css", "utf8");
    expect(css).toMatch(/\.cc-glow-in \{\s*animation: cc-glow-in 400ms ease-out both;/);
  });

  it("less motion: the balls stand still, the count and screens don't move, the rest only fades", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    const reduced = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
    for (const c of [
      "cc-ball",
      "cc-shade",
      "cc-bounce-up",
      "cc-bounce-down",
      "cc-leave",
      "cc-enter",
    ])
      expect(reduced).toMatch(new RegExp(`\\.${c}[,\\s][\\s\\S]*?animation: none`));
    for (const c of ["cc-pop", "cc-rise", "cc-shut", "cc-glow-in"])
      expect(reduced).toMatch(new RegExp(`\\.${c}[,\\s][\\s\\S]*?animation-name: cc-fade`));
  });

  it("less motion: the total just shows (no counting up)", async () => {
    motion(false);
    await renderRoom(revealing([played()]));
    const theirs = screen.getAllByTestId("tally")[1]!;
    expect(within(theirs).getByTestId("total").textContent).toBe("12.6 s");
  });
});

// --- Behind the preview switch (as Dialed In's screens were, #65) ---

describe("#71: behind the preview switch", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });
  async function lobbyList(preview: string) {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_PREVIEW_ACTIVITIES", preview);
    return (await import("@/features/activities/activities")).LOBBY_ACTIVITIES;
  }

  it("switched on: Stacked in the lobby, fifth (after Dialed In), the cubes icon, choosable", async () => {
    const list = await lobbyList("stacked");
    expect(list.map((a) => a.id).slice(0, 6)).toEqual([
      "photobooth",
      "colour-match",
      "suit-yourself",
      "dialed-in",
      "stacked",
      "draw",
    ]);
    const s = list.find((a) => a.id === "stacked")!;
    expect(s).toMatchObject({ name: "Stacked", available: true, group: "play" });
    expect(s.icon).toBe(Boxes);
  });

  it("switched off: in the lobby all the same, since it went live (#73; it wasn't, until then)", async () => {
    expect((await lobbyList("")).find((a) => a.id === "stacked")).toMatchObject({
      available: true,
      preview: false,
    });
  });

  it("the two lists agree: the website's lobby and the room's, the same games in the same order", async () => {
    const { ROOM_ACTIVITIES, rollableActivities } = await import("@magnolia/shared");
    const web = await lobbyList("stacked");
    const room = ROOM_ACTIVITIES.map((a) => a.id) as readonly string[];
    const order = web.map((a) => room.indexOf(a.id));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(web.filter((a) => a.available).map((a) => a.id)).toEqual(
      rollableActivities(["stacked"]),
    );
  });
});

// --- #85 P15: the browser tests' 2-round game ---

describe("#85 P15: a test room's 2-round game", () => {
  it("the tests' build shows the room's count: Round 1 of 2, two rounds on the strip, and round 2 is the last", async () => {
    build.follows = true;
    const ws = await renderRoom(playing(0, {}, { length: 2 }));
    expect(screen.getByText("Round 1 of 2")).toBeTruthy();
    expect(
      within(screen.getByRole("list", { name: "Rounds" })).getAllByRole("listitem"),
    ).toHaveLength(2);
    update(ws, revealing([played()], { length: 2 }));
    expect(screen.queryByText("That was the last round")).toBeNull();
    update(ws, revealing([played(), played()], { length: 2 }));
    expect(screen.getByText("That was the last round")).toBeTruthy();
  });

  it("the tests' build: who won after the 2 rounds, with a tile for each", async () => {
    build.follows = true;
    const two = [
      played({ totals: { host: 2000, guest: 3000 } }),
      played({ totals: { host: 2000, guest: 3000 } }),
    ];
    await renderRoom(booth({ screen: "end", rounds: two, length: 2 }));
    expect(screen.getByRole("heading", { name: "You win!" })).toBeTruthy();
    expect(screen.getAllByTestId("round-tile")).toHaveLength(2);
  });

  it("a real build: round 2's reveal is not the last, whatever the room says", async () => {
    await renderRoom(revealing([played(), played()], { length: 2 }));
    expect(screen.queryByText("That was the last round")).toBeNull();
  });

  it("a real build shows 10 whatever the room says", async () => {
    await renderRoom(playing(0, {}, { length: 2 }));
    expect(screen.getByText("Round 1 of 10")).toBeTruthy();
    expect(
      within(screen.getByRole("list", { name: "Rounds" })).getAllByRole("listitem"),
    ).toHaveLength(10);
  });
});
