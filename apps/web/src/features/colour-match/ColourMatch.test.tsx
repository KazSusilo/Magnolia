import {
  DEFAULT_BOOTH,
  newColourMatch,
  type BoothState,
  type ColourMatchState,
  type ColourSettings,
  type Hsb,
  type Peer,
} from "@magnolia/shared";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerLinkOptions } from "@/features/call/peer";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { FakeSocket } from "@/test/fakeSocket";
import { FakeStream, asStream } from "@/test/fakeMedia";
import { RoomView } from "@/features/photobooth/RoomView";

/**
 * #57 Colour Match part 2: the screens (tests written from docs/specs/55-colour-match.md before the code). The room
 * is a pretend server; the clock is faked.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/features/rooms/Turnstile", () => ({ Turnstile: () => null }));

const NOW = 1_000_000;
const host: Peer = { role: "host", name: "Alex" };
const guest: Peer = { role: "guest", name: "Sam" };

/** The device's "less motion" setting (P8b): on by default here, so these tests read the content at once. */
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
  motion(false);
  vi.useFakeTimers({ now: NOW });
  Object.defineProperty(HTMLMediaElement.prototype, "play", {
    value: () => Promise.resolve(),
    configurable: true,
  });
});
afterEach(() => {
  vi.useRealTimers();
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

const DEFAULTS: ColourSettings = { see: 5, answer: null, bestOf: 3 };
const TARGET: Hsb = { h: 210, s: 50, b: 80 }; // #6699CC
const NEAR: Hsb = { h: 214, s: 55, b: 76 };
const FAR: Hsb = { h: 30, s: 90, b: 40 };

const booth = (m: Partial<ColourMatchState> = {}, over: Partial<BoothState> = {}): BoothState => ({
  ...DEFAULT_BOOTH,
  colours: { host: "pink", guest: "blue" },
  names: { host: "Alex", guest: "Sam" },
  activity: "colour-match",
  picks: { host: "colour-match", guest: "colour-match" },
  step: "colour-match",
  colourMatch: { ...newColourMatch({ see: 5, answer: null, bestOf: 3 }), ...m }, // (#59 P11: the default is best of 5 now; these tests are best of 3)
  ...over,
});
const playing = (s: ColourSettings = DEFAULTS, extra: Partial<ColourMatchState> = {}) =>
  booth({
    settings: s,
    picks: { host: s, guest: s },
    screen: "round",
    round: {
      startedAt: NOW,
      pausedAt: null,
      target: TARGET,
      locked: { host: false, guest: false },
      guesses: { host: null, guest: null },
    },
    ...extra,
  });
type Played = ColourMatchState["rounds"][number];
const played = (
  point: Played["point"],
  g = { host: NEAR, guest: FAR } as Played["guesses"],
): Played => ({
  target: TARGET,
  guesses: g,
  scores: {
    host: point === "guest" ? 40.2 : point === "none" ? 0 : 82.6,
    guest: point === "host" ? 40.2 : point === "none" ? 0 : point === "both" ? 82.6 : 91,
  },
  point,
});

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
const group = (name: string) => screen.getByRole("group", { name });
const hexes = () => document.body.textContent!.match(/#[0-9A-F]{6}/g) ?? [];

describe("#57 P1: the settings, agreed together", () => {
  it("three settings, with the choices the spec lists", async () => {
    await renderRoom(booth());
    expect(screen.getByRole("heading", { name: "Colour Match" })).toBeTruthy();
    for (const name of ["1s", "3s", "5s"])
      expect(within(group("See the colour for")).getByRole("button", { name })).toBeTruthy();
    for (const name of ["10s", "20s", "30s", "No limit"])
      expect(within(group("Time to answer")).getByRole("button", { name })).toBeTruthy();
    for (const name of ["Best of 3", "Best of 5", "Best of 7"])
      expect(within(group("Match")).getByRole("button", { name })).toBeTruthy();
  });

  it("your pick is pressed; both dots on a choice you agree on, and its gold ring", async () => {
    await renderRoom(booth({ picks: { host: DEFAULTS, guest: { ...DEFAULTS, see: 3 } } }));
    const five = within(group("See the colour for")).getByRole("button", { name: "5s" });
    const three = within(group("See the colour for")).getByRole("button", { name: "3s" });
    expect(five.getAttribute("aria-pressed")).toBe("true");
    expect(five.dataset.mine).toBe("true");
    expect(three.dataset.theirs).toBe("true");
    expect(five.dataset.agreed).toBeUndefined();
    const best3 = within(group("Match")).getByRole("button", { name: "Best of 3" });
    expect(best3.dataset.agreed).toBe("true");
  });

  it("picking sends your own settings", async () => {
    const ws = await renderRoom(booth());
    fireEvent.click(within(group("Time to answer")).getByRole("button", { name: "20s" }));
    expect(sent(ws, "set-colour-settings").at(-1)).toEqual({
      type: "set-colour-settings",
      see: 5,
      answer: 20,
      bestOf: 3,
    });
  });

  it("where you differ: “Sam wants 3s”, and tapping it picks it", async () => {
    const ws = await renderRoom(
      booth({ picks: { host: DEFAULTS, guest: { see: 3, answer: 20, bestOf: 3 } } }),
    );
    expect(screen.getByRole("button", { name: "Sam wants 3s" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sam wants 20s" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Sam wants best of/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sam wants 3s" }));
    expect(sent(ws, "set-colour-settings").at(-1)).toMatchObject({ see: 3, answer: null });
  });

  it("“Sam wants no limit” for no limit", async () => {
    await renderRoom(booth({ picks: { host: { ...DEFAULTS, answer: 10 }, guest: DEFAULTS } }));
    expect(screen.getByRole("button", { name: "Sam wants no limit" })).toBeTruthy();
  });

  it("Ready can't be pressed until you agree: “Pick the same settings to start”", async () => {
    await renderRoom(booth({ picks: { host: DEFAULTS, guest: { ...DEFAULTS, bestOf: 5 } } }));
    expect((screen.getByRole("button", { name: "Ready" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText("Pick the same settings to start")).toBeTruthy();
  });

  it("agreed: Ready sends the settings you saw; then “Not ready” and “Waiting for Sam”", async () => {
    const ws = await renderRoom(booth());
    expect(screen.queryByText("Pick the same settings to start")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Ready" }));
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: true, colourMatch: DEFAULTS });
    update(ws, booth({}, { ready: { host: true, guest: false } }));
    expect(screen.getByRole("button", { name: "Not ready" })).toBeTruthy();
    expect(screen.getByText(/Waiting for Sam/)).toBeTruthy();
  });
});

describe("#57 P2: see it", () => {
  it("the colour, big, “Remember this colour”, and the seconds counting down on the room's clock", async () => {
    await renderRoom(playing());
    expect(screen.getByText("Remember this colour")).toBeTruthy();
    const swatch = screen.getByRole("img", { name: "The colour" });
    expect(swatch.style.background).toBe("rgb(102, 153, 204)");
    expect(screen.getByTestId("countdown").textContent).toBe("5");
    tick(2100);
    expect(screen.getByTestId("countdown").textContent).toBe("3");
  });

  it("no hex codes while the colour shows (nothing to memorise)", async () => {
    await renderRoom(playing());
    expect(hexes()).toEqual([]);
  });
});

describe("#57 P3: match it", () => {
  async function matching(s: ColourSettings = DEFAULTS) {
    const ws = await renderRoom(playing(s));
    tick(s.see * 1000 + 50);
    return ws;
  }
  const bar = (name: string) => screen.getByRole("slider", { name }) as HTMLInputElement;

  it("after the colour's time: three bars (named for screen readers), your swatch and Lock in", async () => {
    await matching();
    expect(screen.queryByText("Remember this colour")).toBeNull();
    for (const name of ["Hue", "Saturation", "Brightness"]) expect(bar(name)).toBeTruthy();
    expect(screen.getByRole("img", { name: "Your colour" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Lock in" })).toBeTruthy();
    expect(screen.getByText("Sam is matching…")).toBeTruthy();
  });

  it("hue 0-359; saturation and brightness 0-100", async () => {
    await matching();
    expect([bar("Hue").min, bar("Hue").max]).toEqual(["0", "359"]);
    expect([bar("Saturation").min, bar("Saturation").max]).toEqual(["0", "100"]);
    expect([bar("Brightness").min, bar("Brightness").max]).toEqual(["0", "100"]);
  });

  it("no hex codes while you pick", async () => {
    await matching();
    fireEvent.change(bar("Hue"), { target: { value: "120" } });
    expect(hexes()).toEqual([]);
  });

  it("Lock in sends what the bars show", async () => {
    const ws = await matching();
    fireEvent.change(bar("Hue"), { target: { value: "120" } });
    fireEvent.change(bar("Saturation"), { target: { value: "40" } });
    fireEvent.change(bar("Brightness"), { target: { value: "90" } });
    fireEvent.click(screen.getByRole("button", { name: "Lock in" }));
    tick(600);
    expect(sent(ws, "colour-lock")).toEqual([
      { type: "colour-lock", round: 0, guess: { h: 120, s: 40, b: 90 } },
    ]);
  });

  it("Lock in without moving the bars still counts as an answer", async () => {
    const ws = await matching();
    fireEvent.click(screen.getByRole("button", { name: "Lock in" }));
    tick(600);
    const g = sent(ws, "colour-lock")[0]!.guess as Hsb;
    expect(g).not.toBeNull();
    expect(Number.isInteger(g.h) && Number.isInteger(g.s) && Number.isInteger(g.b)).toBe(true);
  });

  it("the bars start where the mockup's do: saturation and brightness 35-95", async () => {
    for (let i = 0; i < 6; i++) {
      document.body.innerHTML = "";
      FakeSocket.reset();
      await matching();
      for (const name of ["Saturation", "Brightness"]) {
        const v = Number(bar(name).value);
        expect(v).toBeGreaterThanOrEqual(35);
        expect(v).toBeLessThanOrEqual(95);
      }
    }
  });

  it("the bars start somewhere random each round", async () => {
    const starts = new Set<string>();
    for (let i = 0; i < 4; i++) {
      document.body.innerHTML = "";
      FakeSocket.reset();
      await matching();
      starts.add([bar("Hue").value, bar("Saturation").value, bar("Brightness").value].join());
    }
    expect(starts.size).toBeGreaterThan(1);
  });

  it("once locked in: “Locked in”, the bars can't change", async () => {
    const ws = await matching();
    fireEvent.click(screen.getByRole("button", { name: "Lock in" }));
    tick(600);
    const b = playing();
    update(ws, {
      ...b,
      colourMatch: {
        ...b.colourMatch!,
        round: {
          ...b.colourMatch!.round!,
          locked: { host: true, guest: false },
          guesses: { host: NEAR, guest: null },
        },
      },
    });
    expect(screen.getByText(/Locked in/)).toBeTruthy();
    expect(bar("Hue").disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Lock in" })).toBeNull();
  });

  it("your partner: “Sam locked in” (never their guess)", async () => {
    const ws = await matching();
    const b = playing();
    update(ws, {
      ...b,
      colourMatch: {
        ...b.colourMatch!,
        round: { ...b.colourMatch!.round!, locked: { host: false, guest: true } },
      },
    });
    expect(screen.getByText("Sam locked in")).toBeTruthy();
  });

  it("time's up: what the bars show is locked in for you", async () => {
    const s: ColourSettings = { see: 1, answer: 10, bestOf: 3 };
    const ws = await matching(s);
    fireEvent.change(bar("Hue"), { target: { value: "77" } });
    tick(9000);
    expect(sent(ws, "colour-lock")).toEqual([]);
    tick(1100);
    expect(sent(ws, "colour-lock")).toHaveLength(1);
    expect((sent(ws, "colour-lock")[0]!.guess as Hsb).h).toBe(77);
  });

  it("time's up and the bars were never moved: no answer", async () => {
    const s: ColourSettings = { see: 1, answer: 10, bestOf: 3 };
    const ws = await matching(s);
    tick(10_100);
    expect(sent(ws, "colour-lock")).toEqual([{ type: "colour-lock", round: 0, guess: null }]);
  });

  it("with a time limit the seconds count down; with no limit there's no countdown", async () => {
    await matching({ see: 1, answer: 20, bestOf: 3 });
    expect(screen.getByTestId("countdown").textContent).toBe("20");
    document.body.innerHTML = "";
    FakeSocket.reset();
    await matching();
    expect(screen.queryByTestId("countdown")).toBeNull();
  });
});

describe("#57 P4, P4b: the reveal", () => {
  const reveal = (point: Played["point"] = "guest", more: Partial<ColourMatchState> = {}) =>
    booth({ screen: "reveal", rounds: [played(point)], ...more });

  it("your guess under you, Sam's under Sam, the colour in the middle; both scores; +1 by the winner's", async () => {
    await renderRoom(reveal("guest"));
    expect(screen.getByRole("img", { name: "Alex's guess" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Sam's guess" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "The colour" })).toBeTruthy();
    expect(screen.getByTestId("score-host").textContent).toContain("40.2");
    expect(screen.getByTestId("score-guest").textContent).toContain("91.0");
    expect(screen.getByTestId("score-guest").textContent).toContain("+1");
    expect(screen.getByTestId("score-host").textContent).not.toContain("+1");
    expect(screen.getByText("Sam gets the point")).toBeTruthy();
  });

  it("each swatch's hex code on it (capitals)", async () => {
    await renderRoom(reveal("guest"));
    expect(hexes().sort()).toEqual(["#6699CC", "#5785C2", "#66380A"].sort());
  });

  it("a tie: a point each", async () => {
    await renderRoom(reveal("both"));
    expect(screen.getByText("A tie: a point each")).toBeTruthy();
    expect(screen.getByTestId("score-host").textContent).toContain("+1");
    expect(screen.getByTestId("score-guest").textContent).toContain("+1");
  });

  it("no answer: says so, and nobody gets the point", async () => {
    await renderRoom(
      booth({ screen: "reveal", rounds: [played("none", { host: null, guest: null })] }),
    );
    expect(screen.getAllByText("No answer")).toHaveLength(2);
    expect(screen.getByText("Nobody gets the point")).toBeTruthy();
  });

  it("Next round: the same Ready, for this round", async () => {
    const ws = await renderRoom(reveal("guest"));
    fireEvent.click(screen.getByRole("button", { name: "Next round" }));
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: true, round: 0 });
  });
});

describe("#57 P5: the deciding round", () => {
  it("its reveal stays 3 s (no Next round), then who won", async () => {
    const ws = await renderRoom(reveal2());
    void ws;
    expect(screen.getByText("You get the point")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Next round" })).toBeNull();
    tick(2900);
    expect(screen.queryByRole("heading", { name: "You win!" })).toBeNull();
    tick(200);
    expect(screen.getByRole("heading", { name: "You win!" })).toBeTruthy();
  });
  function reveal2() {
    return booth({ screen: "end", rounds: [played("host"), played("host")] });
  }
});

describe("#57 P6: who won", () => {
  // (Coming back to a finished match: straight to who won.)
  const ended = (points: Array<Played["point"]>, bestOf: 3 | 5 | 7 = 7) =>
    booth({
      screen: "end",
      settings: { ...DEFAULTS, bestOf },
      picks: { host: { ...DEFAULTS, bestOf }, guest: { ...DEFAULTS, bestOf } },
      rounds: points.map((p) => played(p)),
    });
  async function atEnd(points: Array<Played["point"]>, bestOf: 3 | 5 | 7 = 7) {
    const ws = await renderRoom(ended(points, bestOf));
    tick(3100);
    return ws;
  }

  it("“You win!” (changed by #58 P16: you are “You”), the totals", async () => {
    await atEnd(["host", "guest", "host"], 3);
    expect(screen.getByRole("heading", { name: "You win!" })).toBeTruthy();
    expect(screen.getByTestId("totals").textContent).toBe("Alex 2 – 1 Sam");
  });

  it("“Draw” (the owner)", async () => {
    await atEnd(["both", "both"], 3);
    expect(screen.getByRole("heading", { name: "Draw" })).toBeTruthy();
  });

  it.each([
    [2, [2]],
    [3, [2, 1]],
    [4, [2, 2]],
    [5, [3, 2]],
    [6, [3, 3]],
    [7, [4, 3]],
  ])("%i rounds: chips in rows of %j", async (n, rows) => {
    const points = Array.from(
      { length: n },
      (_, i) => (i % 2 ? "guest" : "host") as Played["point"],
    );
    await atEnd(points);
    const recap = screen.getByRole("list", { name: "Round by round" });
    const shown = within(recap)
      .getAllByTestId("chip-row")
      .map((r) => within(r).getAllByTestId("chip").length);
    expect(shown).toEqual(rows);
  });

  it("every chip the same shape (corners in proportion)", async () => {
    await atEnd(["host", "guest", "host", "guest", "host", "guest", "host"]);
    for (const c of screen.getAllByTestId("chip-swatch"))
      expect(c.style.borderRadius).toBe("12.5% / 16.7%");
  });

  it("Lobby and Again (as on the photobooth's Done)", async () => {
    const ws = await atEnd(["host", "host"], 3);
    fireEvent.click(screen.getByRole("button", { name: "Again" }));
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: true, again: true });
    fireEvent.click(screen.getByRole("button", { name: "Lobby" }));
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: true, lobby: true });
  });

  it("“How was your date?” at the very bottom", async () => {
    await atEnd(["host", "host"], 3);
    expect(screen.getByText("How was your date?")).toBeTruthy();
  });
});

describe("#57 P7: your partner leaves", () => {
  it("“Waiting for Sam to come back”, and nothing counts down", async () => {
    const b = playing({ see: 5, answer: 10, bestOf: 3 });
    const ws = await renderRoom(b);
    act(() => ws.serverSend({ type: "peer-left", role: "guest" }));
    update(ws, {
      ...b,
      colourMatch: { ...b.colourMatch!, round: { ...b.colourMatch!.round!, pausedAt: NOW + 1000 } },
    });
    expect(screen.getByText("Waiting for Sam to come back")).toBeTruthy();
    const before = screen.getByTestId("countdown").textContent;
    tick(5000);
    // (The screen redraws, e.g. on any update from the room: still the same.)
    act(() => ws.serverSend({ type: "peer-updated", peer: host }));
    update(ws, {
      ...b,
      colourMatch: { ...b.colourMatch!, round: { ...b.colourMatch!.round!, pausedAt: NOW + 1000 } },
    });
    expect(screen.getByTestId("countdown").textContent).toBe(before);
  });
});

describe("#57 P8: the layout", () => {
  it("the glass bar: a pill per round (the current one marked), a played one with its winner, the score", async () => {
    await renderRoom(
      booth({
        screen: "round",
        settings: { ...DEFAULTS, bestOf: 5 },
        rounds: [played("guest")],
        round: playing().colourMatch!.round,
      }),
    );
    const bar = within(screen.getByRole("banner"));
    const pills = within(bar.getByRole("list", { name: "Rounds" })).getAllByRole("listitem");
    expect(pills).toHaveLength(5);
    expect(pills[1]!.getAttribute("aria-current")).toBe("step");
    expect(pills[0]!.getAttribute("aria-label")).toBe("Round 1: Sam");
    expect(bar.getByTestId("score").textContent).toBe("Alex 0 – 1 Sam");
  });

  it("you on the left, your partner on the right, on every step", async () => {
    await renderRoom(booth({}, { left: "guest" }));
    const cams = screen.getAllByTestId(/^cm-camera-/).map((c) => c.dataset.testid);
    expect(cams).toEqual(["cm-camera-you", "cm-camera-partner"]);
  });

  it("no photobooth steps bar in Colour Match", async () => {
    await renderRoom(booth());
    expect(within(screen.getByRole("banner")).queryByText("Layout")).toBeNull();
  });
});

describe("#57 review (independent review, part 2)", () => {
  const slider = (name: string) => screen.getByRole("slider", { name }) as HTMLInputElement;

  it("H1: a lock-in the room never confirms: Lock in comes back (2 s), so you can't get stuck", async () => {
    const ws = await renderRoom(playing());
    tick(5050);
    fireEvent.click(screen.getByRole("button", { name: "Lock in" }));
    expect(screen.queryByRole("button", { name: "Lock in" })).toBeNull();
    tick(2100);
    expect(screen.getByRole("button", { name: "Lock in" })).toBeTruthy();
    expect(slider("Hue").disabled).toBe(false);
    expect(sent(ws, "colour-lock")).toHaveLength(1);
  });

  it("H1: with the connection down, Lock in sends nothing and stays", async () => {
    const ws = await renderRoom(playing());
    tick(5050);
    act(() => ws.close(1006));
    fireEvent.click(screen.getByRole("button", { name: "Lock in" }));
    expect(screen.getByRole("button", { name: "Lock in" })).toBeTruthy();
  });

  it("M1: Again, and the next match ends after as many rounds: its deciding reveal still stays 3 s", async () => {
    const end = (t: Hsb) =>
      booth({
        screen: "end",
        rounds: [
          { ...played("host"), target: t },
          { ...played("host"), target: t },
        ],
      });
    const ws = await renderRoom(end(TARGET));
    tick(3100);
    expect(screen.getByRole("heading", { name: "You win!" })).toBeTruthy();
    update(ws, booth());
    expect(screen.getByRole("heading", { name: "Colour Match" })).toBeTruthy();
    update(ws, end(FAR));
    tick(2900);
    expect(screen.queryByRole("heading", { name: "You win!" })).toBeNull();
    tick(200);
    expect(screen.getByRole("heading", { name: "You win!" })).toBeTruthy();
  });

  it("M2: your partner comes back mid-match: the colour never flashes back", async () => {
    const b = playing({ see: 1, answer: null, bestOf: 3 });
    const ws = await renderRoom(b);
    tick(2000);
    expect(screen.queryByText("Remember this colour")).toBeNull();
    act(() => ws.serverSend({ type: "peer-left", role: "guest" }));
    const r = b.colourMatch!.round!;
    update(ws, { ...b, colourMatch: { ...b.colourMatch!, round: { ...r, pausedAt: NOW + 2000 } } });
    tick(60_000);
    act(() => ws.serverSend({ type: "peer-joined", peer: guest }));
    update(ws, {
      ...b,
      colourMatch: { ...b.colourMatch!, round: { ...r, startedAt: NOW + 60_000, pausedAt: null } },
    });
    expect(screen.queryByText("Remember this colour")).toBeNull();
    expect(screen.getByRole("button", { name: "Lock in" })).toBeTruthy();
  });

  it("L1: time's up locks in exactly once", async () => {
    const ws = await renderRoom(playing({ see: 1, answer: 10, bestOf: 3 }));
    tick(11_100);
    tick(5000);
    expect(sent(ws, "colour-lock")).toHaveLength(1);
  });

  it("while your partner is away, time's up doesn't lock in (nothing counts down)", async () => {
    const b = playing({ see: 1, answer: 10, bestOf: 3 });
    const ws = await renderRoom(b);
    tick(3000);
    act(() => ws.serverSend({ type: "peer-left", role: "guest" }));
    tick(20_000);
    expect(sent(ws, "colour-lock")).toEqual([]);
  });

  it("L3: on the settings screen with your partner away: “Waiting for Sam to come back”", async () => {
    await renderRoom(booth(), { alone: true });
    expect(screen.getByText("Waiting for Sam to come back")).toBeTruthy();
  });

  it("as the guest: you're still on the left, the score and recap from your side", async () => {
    await renderRoom(booth({ screen: "end", rounds: [played("guest"), played("guest")] }), {
      me: guest,
    });
    tick(3100);
    expect(screen.getByRole("heading", { name: "You win!" })).toBeTruthy();
    expect(screen.getByTestId("totals").textContent).toBe("Sam 2 – 0 Alex");
    expect(within(screen.getByRole("banner")).getByTestId("score").textContent).toBe(
      "Sam 2 – 0 Alex",
    );
    const cams = screen.getAllByTestId(/^cm-camera-/).map((c) => c.dataset.testid);
    expect(cams).toEqual(["cm-camera-you", "cm-camera-partner"]);
    // (Your guess on the chip's left half: Sam's here is FAR.)
    const chip = screen.getAllByTestId("chip-swatch")[0]!;
    expect(chip.style.background).toMatch(/^linear-gradient\(to right, rgb\(102, 56, 10\)/);
  });
});

describe("#57 P5: the deciding round's reveal", () => {
  it("“You win the match!” where Next round would be (changed by #58 P16)", async () => {
    await renderRoom(booth({ screen: "end", rounds: [played("host"), played("host")] }));
    expect(screen.getByText("You win the match!")).toBeTruthy();
  });
  it("“It's a draw!”", async () => {
    await renderRoom(booth({ screen: "end", rounds: [played("both"), played("both")] }));
    expect(screen.getByText("It's a draw!")).toBeTruthy();
  });
});

describe("#57 P8b: the mockup's animations", () => {
  beforeEach(() => motion(true));
  const bar = () => screen.getByTestId("countdown-bar");

  it("the yellow bar drains smoothly: one animation for the whole time, not a step a tick", async () => {
    await renderRoom(playing());
    expect(bar().className).toContain("countdown-drain");
    expect(bar().style.animationDuration).toBe("5s");
    expect(bar().style.animationPlayState).toBe("running");
    const before = bar();
    tick(1500);
    // (The same element, untouched: the browser draws it smoothly.)
    expect(bar()).toBe(before);
    expect(bar().style.animationDuration).toBe("5s");
  });

  it("coming back mid-colour, the bar starts where the room's clock is", async () => {
    vi.setSystemTime(NOW + 2000);
    await renderRoom(playing());
    expect(bar().style.animationDelay).toBe("-2s");
  });

  it("while it stands still (P7), so does the bar", async () => {
    const b = playing();
    await renderRoom(
      {
        ...b,
        colourMatch: {
          ...b.colourMatch!,
          round: { ...b.colourMatch!.round!, pausedAt: NOW + 1000 },
        },
      },
      { alone: true },
    );
    expect(bar().style.animationPlayState).toBe("paused");
    expect(bar().style.animationDelay).toBe("-1s");
  });

  it("the colour fades in with a tiny grow", async () => {
    await renderRoom(playing());
    expect(screen.getByRole("img", { name: "The colour" }).parentElement!.className).toContain(
      "cm-appear",
    );
  });

  it("Lock in: a little press (the swatch dips, “Locked in ✓”), then it's sent", async () => {
    const ws = await renderRoom(playing());
    tick(5050);
    fireEvent.click(screen.getByRole("button", { name: "Lock in" }));
    expect(screen.getByRole("img", { name: "Your colour" }).className).toContain("cm-stamp");
    expect(screen.getByText(/Locked in ✓/)).toBeTruthy();
    expect(sent(ws, "colour-lock")).toEqual([]);
    tick(460);
    expect(sent(ws, "colour-lock")).toHaveLength(1);
  });

  it("time's up plays the same press, then sends within the room's 1 s grace", async () => {
    const ws = await renderRoom(playing({ see: 1, answer: 10, bestOf: 3 }));
    tick(1050);
    fireEvent.change(screen.getByRole("slider", { name: "Hue" }), { target: { value: "50" } });
    tick(10_000);
    expect(screen.getByRole("img", { name: "Your colour" }).className).toContain("cm-stamp");
    expect(sent(ws, "colour-lock")).toEqual([]);
    tick(500);
    expect(sent(ws, "colour-lock")).toHaveLength(1);
  });

  it("the colour's seconds reach 0 as it fades out to the bars (never the answer time)", async () => {
    // (A browser with screen transitions, holding the fade: the outgoing screen is what fades out.)
    let held: (() => void) | null = null;
    Object.defineProperty(document, "startViewTransition", {
      configurable: true,
      value: (cb: () => void) => {
        held = cb;
      },
    });
    try {
      await renderRoom(playing({ see: 1, answer: 20, bestOf: 3 }));
      tick(1050);
      expect(screen.getByText("Remember this colour")).toBeTruthy();
      expect(screen.getByTestId("countdown").textContent).toBe("0");
      act(() => held!());
      expect(screen.getByRole("button", { name: "Lock in" })).toBeTruthy();
    } finally {
      delete (document as { startViewTransition?: unknown }).startViewTransition;
    }
  });

  it("the scores count up from 0; +1 pops in after the count", async () => {
    await renderRoom(booth({ screen: "reveal", rounds: [played("guest")] }));
    expect(screen.getByTestId("score-guest").textContent).toContain("0.0");
    tick(350);
    const mid = parseFloat(screen.getByTestId("score-guest").textContent!);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(91);
    tick(400);
    expect(screen.getByTestId("score-guest").textContent).toContain("91.0");
    const plus = within(screen.getByTestId("score-guest")).getByText("+1");
    expect(plus.className).toContain("cm-pop");
    expect(plus.style.animationDelay).toBe("700ms");
  });

  it("the glass bar's score pulses when a point lands", async () => {
    const ws = await renderRoom(playing());
    const score = () => within(screen.getByRole("banner")).getByTestId("score");
    const first = score();
    update(ws, booth({ screen: "reveal", rounds: [played("guest")] }));
    expect(score()).not.toBe(first);
    expect(score().className).toContain("cm-pulse");
  });

  it("the recap's chips rise in one by one", async () => {
    await renderRoom(
      booth({ screen: "end", rounds: [played("host"), played("guest"), played("host")] }),
    );
    tick(3100);
    const chips = screen.getAllByTestId("chip");
    expect(chips.map((c) => c.className.includes("cm-rise"))).toEqual([true, true, true]);
    expect(chips.map((c) => c.style.animationDelay)).toEqual(["0ms", "110ms", "220ms"]);
  });

  it("less motion: no count, no press, the final numbers at once", async () => {
    motion(false);
    const ws = await renderRoom(playing());
    tick(5050);
    fireEvent.click(screen.getByRole("button", { name: "Lock in" }));
    expect(sent(ws, "colour-lock")).toHaveLength(1);
    update(ws, booth({ screen: "reveal", rounds: [played("guest")] }));
    expect(screen.getByTestId("score-guest").textContent).toContain("91.0");
  });
});

describe("#57: the owner, trying part 2 again", () => {
  /** A score's colour as shown in light mode and in dark mode. */
  const shade = (el: HTMLElement) => ({
    light: el.style.getPropertyValue("--cm-score-light"),
    dark: el.style.getPropertyValue("--cm-score-dark"),
    cls: el.className,
  });

  it("score numbers are each person's camera colour (Pink, Blue: readable on white)", async () => {
    await renderRoom(booth({ screen: "reveal", rounds: [played("guest")] }));
    expect(shade(screen.getByTestId("score-host"))).toMatchObject({
      light: "#e8579c",
      dark: "#e8579c",
    });
    expect(shade(screen.getByTestId("score-guest"))).toMatchObject({
      light: "#2f62d6",
      dark: "#2f62d6",
    });
    expect(screen.getByTestId("score-host").className).toContain("cm-score");
  });

  it("too pale to read on white (Violet): its darker shade in light mode, the camera colour in dark mode", async () => {
    await renderRoom(
      booth(
        { screen: "reveal", rounds: [played("guest")] },
        { colours: { host: "violet", guest: "blue" } },
      ),
    );
    expect(shade(screen.getByTestId("score-host"))).toMatchObject({
      light: "#6d28d9",
      dark: "#a78bfa",
    });
  });

  it("the same for the scoreboard up top and the who-won totals", async () => {
    await renderRoom(booth({ screen: "end", rounds: [played("host"), played("host")] }));
    tick(3100);
    for (const el of [
      ...within(screen.getByRole("banner")).getByTestId("score").querySelectorAll("span"),
      ...screen.getByTestId("totals").querySelectorAll("span"),
    ] as HTMLElement[])
      expect(["#e8579c", "#2f62d6"]).toContain(shade(el).light);
  });

  it("a partner with no name is “Partner” in the scoreboard", async () => {
    const b = booth(
      { screen: "reveal", rounds: [played("guest")] },
      { names: { host: "Alex", guest: null } },
    );
    render(<RoomView code="ABCDEF" connectionDeps={deps()} callDeps={callDeps} />);
    await act(async () => {});
    const ws = FakeSocket.latest();
    act(() => {
      ws.serverOpen();
      ws.serverSend({
        type: "welcome",
        you: host,
        peers: [{ role: "guest", name: "" }],
        maxParticipants: 2,
        booth: b,
      });
    });
    expect(within(screen.getByRole("banner")).getByTestId("score").textContent).toBe(
      "Alex 0 – 1 Partner",
    );
  });
});
