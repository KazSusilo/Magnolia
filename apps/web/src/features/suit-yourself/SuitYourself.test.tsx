import { DEFAULT_BOOTH, type BoothState, type Peer, type SuitState } from "@magnolia/shared";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { StrictMode } from "react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerLinkOptions } from "@/features/call/peer";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { FakeSocket } from "@/test/fakeSocket";
import { FakeStream, asStream } from "@/test/fakeMedia";
import { RoomView } from "@/features/photobooth/RoomView";

/**
 * #61 Suit Yourself part 2: the screens (tests written from docs/specs/59-suit-yourself.md P12–P16, and P7–P9's
 * screens, before the code). The room is a pretend server; the clock is faked. The numbers are the spec's (30 s, 5 s
 * red, 0.3 s, the messages' words), never read from the code.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/features/rooms/Turnstile", () => ({ Turnstile: () => null }));

const NOW = 1_000_000;
const host: Peer = { role: "host", name: "Alex" };
const guest: Peer = { role: "guest", name: "Sam" };

/** The device's "less motion" setting (P15): on by default here, so the tests read each moment quickly. */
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

/** A game in progress, as a browser is told it (an empty deck, the number left). Alex (host) to pick. */
const game = (s: Partial<SuitState> = {}): SuitState => ({
  game: 1,
  deck: [],
  left: 44,
  usedTop: "9c",
  usedCount: 4,
  run: [],
  turn: "host",
  starter: "host",
  rebuttal: null,
  picks: 4,
  last: null,
  timer: { startsAt: NOW, pausedAt: null },
  timeouts: { host: 0, guest: 0 },
  paused: false,
  shuffles: 0,
  freePasses: 0,
  timeoutsTotal: 0,
  turns: 2,
  outcome: null,
  ...s,
});
const booth = (s: Partial<SuitState> = {}, over: Partial<BoothState> = {}): BoothState => ({
  ...DEFAULT_BOOTH,
  colours: { host: "blue", guest: "pink" },
  names: { host: "Alex", guest: "Sam" },
  activity: "suit-yourself",
  picks: { host: "suit-yourself", guest: "suit-yourself" },
  step: "suit-yourself",
  suitYourself: game(s),
  ...over,
});

/** After a pick: what the room sends (the card drawn, how it went, the state after it). */
const after = (
  before: Partial<SuitState>,
  last: NonNullable<SuitState["last"]>,
  next: Partial<SuitState>,
): Partial<SuitState> => ({
  ...before,
  picks: (before.picks ?? 4) + 1,
  left: (before.left ?? 44) - 1,
  last,
  timer: { startsAt: Date.now() + 3400, pausedAt: null },
  ...next,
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
// (Async: each step of a timeline waits for the one before.)
const tick = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const bar = () => screen.getByTestId("sy-bar");
const table = () => screen.getByRole("region", { name: "Suit Yourself" });
const choice = (name: string) => screen.getByRole("button", { name: new RegExp(`${name}$`) });
const cardsIn = (el: HTMLElement) =>
  within(el)
    .queryAllByRole("img")
    .map((i) => i.getAttribute("aria-label"));
const places = () => within(screen.getByRole("list", { name: "The run" })).getAllByRole("listitem");

describe("#61 P12: the layout", () => {
  it("the room's bar, three columns: your camera, the table, your partner's camera", async () => {
    await renderRoom(booth());
    expect(screen.getByRole("heading", { name: "Suit Yourself" })).toBeTruthy();
    const you = screen.getByTestId("sy-camera-you");
    const partner = screen.getByTestId("sy-camera-partner");
    const t = table();
    expect(you.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(t.compareDocumentPosition(partner) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("button", { name: "Leave room" })).toBeTruthy();
  });

  it("the deck with the number of cards left; the name; the values row between the deck and the used pile", async () => {
    await renderRoom(booth({ left: 37 }));
    const deck = screen.getByTestId("sy-deck");
    expect(deck.textContent).toContain("37");
    expect(within(table()).getByText("Suit Yourself")).toBeTruthy();
    const values = screen.getByLabelText("Card values, lowest to highest: 2 to Ace");
    expect(values.textContent).toBe("2345678910JQKA");
    const used = screen.getByTestId("sy-used");
    expect(deck.compareDocumentPosition(values) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(values.compareDocumentPosition(used) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("lowest → highest")).toBeTruthy();
  });

  it("the used pile shows only its top card", async () => {
    await renderRoom(booth({ usedTop: "Qh", usedCount: 6 }));
    expect(cardsIn(screen.getByTestId("sy-used"))).toEqual(["Queen of hearts"]);
  });

  it("an empty used pile: no card in it", async () => {
    await renderRoom(booth({ usedTop: null, usedCount: 0, left: 52 }));
    expect(cardsIn(screen.getByTestId("sy-used"))).toEqual([]);
  });

  it("four places, labelled with their symbols", async () => {
    await renderRoom(booth());
    const labels = places().map((li) => li.textContent?.replace(/\s/g, ""));
    expect(labels).toEqual(["♥♦|♣♠", "↑|↓", "→←|←→", "♥|♦|♣|♠"]);
  });

  it("the run's cards sit in their places", async () => {
    await renderRoom(booth({ run: ["4d", "Js"] }));
    expect(cardsIn(places()[0]!)).toEqual(["4 of diamonds"]);
    expect(cardsIn(places()[1]!)).toEqual(["Jack of spades"]);
    expect(cardsIn(places()[2]!)).toEqual([]);
  });

  it("the run's first two marked on the values row while they matter (higher or lower, in or out)", async () => {
    await renderRoom(booth({ run: ["4d", "Js"] }));
    const values = screen.getByLabelText("Card values, lowest to highest: 2 to Ace");
    const marked = [...values.children].filter((c) => c.getAttribute("data-marked") === "true");
    expect(marked.map((c) => c.textContent)).toEqual(["4", "J"]);
  });

  it.each([
    [[], "Red or black?", ["Red", "Black"]],
    [["4d"], "Higher or lower?", ["Higher", "Lower"]],
    [["4d", "Js"], "In between or outside?", ["In between", "Outside"]],
    [["4d", "Js", "8c"], "Which suit?", ["Hearts", "Diamonds", "Clubs", "Spades"]],
  ] as Array<[SuitState["run"], string, string[]]>)(
    "run %j: the question and its choices",
    async (run, question, choices) => {
      await renderRoom(booth({ run }));
      expect(screen.getByText(question)).toBeTruthy();
      for (const c of choices) expect(choice(c)).toBeTruthy();
    },
  );

  it("the 30 s timer on the room's clock: yellow, red for the last 5", async () => {
    await renderRoom(booth());
    const timer = () => screen.getByTestId("sy-timer");
    expect(timer().getAttribute("aria-label")).toBe("30 seconds left");
    expect(timer().dataset.low).toBe("false");
    await tick(24_000);
    expect(timer().getAttribute("aria-label")).toBe("6 seconds left");
    expect(timer().dataset.low).toBe("false");
    await tick(1_000);
    expect(timer().getAttribute("aria-label")).toBe("5 seconds left");
    expect(timer().dataset.low).toBe("true");
  });

  it("the timer starts only when the room's 30 s do (after what just happened is shown)", async () => {
    await renderRoom(booth({ timer: { startsAt: NOW + 2000, pausedAt: null } }));
    await tick(1500);
    expect(screen.getByTestId("sy-timer").getAttribute("aria-label")).toBe("30 seconds left");
  });

  it("partner away: the clock stands still", async () => {
    await renderRoom(booth({ timer: { startsAt: NOW - 10_000, pausedAt: NOW - 4_000 } }));
    const label = () => screen.getByTestId("sy-timer").getAttribute("aria-label");
    expect(label()).toBe("24 seconds left");
    await tick(5_000);
    expect(label()).toBe("24 seconds left");
  });
});

describe("#61 P13: whose turn", () => {
  it("your turn: the bar's pill in your colour, and four dots (passed filled, the current ringed)", async () => {
    await renderRoom(booth({ run: ["4d"] }));
    expect(within(bar()).getByText("Your turn")).toBeTruthy();
    const dots = within(bar()).getByLabelText("Trial 2 of 4");
    const kinds = [...dots.children].map((d) => d.getAttribute("data-dot"));
    expect(kinds).toEqual(["passed", "current", "next", "next"]);
  });

  it("your partner's turn: “Sam's turn”, “Sam is choosing…”, their choices dimmed and not yours to press", async () => {
    await renderRoom(booth({ turn: "guest" }));
    expect(within(bar()).getByText("Sam's turn")).toBeTruthy();
    expect(screen.getByText("Sam is choosing…")).toBeTruthy();
    expect((choice("Red") as HTMLButtonElement).disabled).toBe(true);
    expect((choice("Black") as HTMLButtonElement).disabled).toBe(true);
  });

  it("a rebuttal: the pill's Rebuttal tag", async () => {
    await renderRoom(booth({ turn: "guest", starter: "host", rebuttal: "guest" }));
    expect(within(bar()).getByText("Rebuttal")).toBeTruthy();
  });

  it("the camera of whoever's turn it is lifts, with the light round its ring; not the other's", async () => {
    await renderRoom(booth());
    expect(screen.getByTestId("sy-camera-you").dataset.turn).toBe("true");
    expect(screen.getByTestId("sy-camera-partner").dataset.turn).toBe("false");
    expect(screen.getByTestId("sy-camera-you").querySelector(".cs-sweep")).toBeTruthy();
    expect(screen.getByTestId("sy-camera-partner").querySelector(".cs-sweep")).toBeNull();
  });

  it("a miss hands over: the run sweeps away, then the banner “Sam's turn” and Sam's camera lifts", async () => {
    const ws = await renderRoom(booth({ run: ["4d"] }));
    fireEvent.click(choice("Higher"));
    update(
      ws,
      booth(
        after(
          { run: ["4d"] },
          { by: "host", trial: 1, guess: "higher", card: "3s", verdict: "wrong", timedOut: false },
          { run: [], turn: "guest", usedTop: "3s", usedCount: 6, turns: 3 },
        ),
      ),
    );
    await tick(400);
    expect(screen.getByText("Missed")).toBeTruthy();
    await tick(1400);
    expect(screen.getByText("Sam's turn", { selector: ".cs-banner" })).toBeTruthy();
    expect(screen.getByTestId("sy-camera-partner").dataset.turn).toBe("true");
    expect(within(bar()).getByText("Sam's turn")).toBeTruthy();
    expect(cardsIn(screen.getByTestId("sy-used"))).toEqual(["3 of spades"]);
    expect(cardsIn(places()[0]!)).toEqual([]);
  });

  it("the rebuttal's banner: “Your rebuttal”", async () => {
    const ws = await renderRoom(booth({ turn: "guest", run: ["4d", "Js", "8c"] }));
    update(
      ws,
      booth(
        after(
          { turn: "guest", run: ["4d", "Js", "8c"] },
          { by: "guest", trial: 3, guess: "hearts", card: "2h", verdict: "right", timedOut: false },
          {
            turn: "host",
            starter: "guest",
            rebuttal: "host",
            run: [],
            usedTop: "2h",
            usedCount: 8,
          },
        ),
      ),
    );
    // (Sam's pick: their gold ring 0.3 s first.)
    await tick(700);
    expect(screen.getByText("Right!")).toBeTruthy();
    await tick(1000);
    expect(screen.getByText("Your rebuttal", { selector: ".cs-banner" })).toBeTruthy();
  });

  it("your partner's pick shows as the gold ring (no words) before their card is dealt", async () => {
    const ws = await renderRoom(booth({ turn: "guest" }));
    update(
      ws,
      booth(
        after(
          { turn: "guest" },
          { by: "guest", trial: 0, guess: "black", card: "Kc", verdict: "right", timedOut: false },
          { turn: "guest", run: ["Kc"] },
        ),
      ),
    );
    expect(choice("Black").getAttribute("aria-pressed")).toBe("true");
    expect(choice("Red").getAttribute("aria-pressed")).toBe("false");
    // (0.3 s of the ring, then the deal: the card isn't in its place yet, not even face down.)
    expect(cardsIn(places()[0]!)).toEqual([]);
    await tick(150);
    expect(cardsIn(places()[0]!)).toEqual([]);
    expect(choice("Black").getAttribute("aria-pressed")).toBe("true");
    // (Their timer still shows under the ring, as in the mockup; gone once their card is dealt.)
    expect(screen.getByTestId("sy-timer")).toBeTruthy();
    await tick(300);
    expect(screen.queryByTestId("sy-timer")).toBeNull();
    await tick(1500);
    expect(cardsIn(places()[0]!)).toEqual(["King of clubs"]);
  });
});

describe("#61 picking (P2, P7 on screen)", () => {
  it("your pick is sent once, naming how many picks came before it", async () => {
    const ws = await renderRoom(booth({ picks: 9 }));
    fireEvent.click(choice("Red"));
    fireEvent.click(choice("Red"));
    fireEvent.click(choice("Black"));
    expect(sent(ws, "suit-pick")).toEqual([{ type: "suit-pick", seq: 9, guess: "red" }]);
    expect(choice("Red").getAttribute("aria-pressed")).toBe("true");
  });

  it("nothing is sent on your partner's turn", async () => {
    const ws = await renderRoom(booth({ turn: "guest" }));
    fireEvent.click(choice("Red"));
    expect(sent(ws, "suit-pick")).toEqual([]);
  });

  it("a pick the room didn't take (nothing changed) can be made again", async () => {
    const ws = await renderRoom(booth());
    fireEvent.click(choice("Red"));
    await tick(5000);
    fireEvent.click(choice("Black"));
    expect(sent(ws, "suit-pick").map((m) => m.guess)).toEqual(["red", "black"]);
  });

  it("paused (nobody there): “Paused”, and Continue (either of you) carries on", async () => {
    const ws = await renderRoom(booth({ paused: true, timer: null }));
    expect(screen.getByText("Paused")).toBeTruthy();
    expect(screen.queryByTestId("sy-timer")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(sent(ws, "suit-continue")).toEqual([{ type: "suit-continue" }]);
  });
});

describe("#61 P14: short messages only", () => {
  const pickAndSee = async (
    before: Partial<SuitState>,
    last: NonNullable<SuitState["last"]>,
    next: Partial<SuitState>,
    me: Peer = host,
  ) => {
    const ws = await renderRoom(booth(before), { me });
    update(ws, booth(after(before, last, next)));
    await tick(400);
  };

  it("right: “Right!”, with this trial's choices and your gold ring still showing; then the next trial", async () => {
    await pickAndSee(
      {},
      { by: "host", trial: 0, guess: "red", card: "5h", verdict: "right", timedOut: false },
      { run: ["5h"] },
    );
    expect(screen.getByText("Right!")).toBeTruthy();
    expect(choice("Red").getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: /Higher$/ })).toBeNull();
    await tick(900);
    expect(screen.getByText("Higher or lower?")).toBeTruthy();
    expect(choice("Higher").getAttribute("aria-pressed")).toBe("false");
  });

  it("your miss: “Missed”", async () => {
    await pickAndSee(
      {},
      { by: "host", trial: 0, guess: "red", card: "5s", verdict: "wrong", timedOut: false },
      { turn: "guest" },
    );
    expect(screen.getByText("Missed")).toBeTruthy();
  });

  it("your partner's miss: “Sam missed”", async () => {
    await pickAndSee(
      { turn: "guest" },
      { by: "guest", trial: 0, guess: "red", card: "5s", verdict: "wrong", timedOut: false },
      { turn: "host" },
    );
    // (Sam's pick: their gold ring 0.3 s first.)
    await tick(300);
    expect(screen.getByText("Sam missed")).toBeTruthy();
  });

  it("a free pass: “Go again”, the card goes to the used pile, the same trial again", async () => {
    await pickAndSee(
      { run: ["7h"] },
      { by: "host", trial: 1, guess: "higher", card: "7c", verdict: "free", timedOut: false },
      { run: ["7h"], usedTop: "7c", usedCount: 5 },
    );
    expect(screen.getByText("Go again")).toBeTruthy();
    await tick(3000);
    expect(cardsIn(screen.getByTestId("sy-used"))).toEqual(["7 of clubs"]);
    expect(screen.getByText("Higher or lower?")).toBeTruthy();
  });

  it("time ran out: “Time's up” (the room's random pick shown as the gold ring)", async () => {
    const ws = await renderRoom(booth());
    update(
      ws,
      booth(
        after(
          {},
          { by: "host", trial: 0, guess: "black", card: "5s", verdict: "right", timedOut: true },
          { run: ["5s"] },
        ),
      ),
    );
    expect(screen.getByText("Time's up")).toBeTruthy();
    expect(choice("Black").getAttribute("aria-pressed")).toBe("true");
  });

  it("a reshuffle at the hand-over: “Shuffling the deck”, then the deck is full again", async () => {
    await pickAndSee(
      { left: 9 },
      { by: "host", trial: 0, guess: "red", card: "5s", verdict: "wrong", timedOut: false },
      { turn: "guest", left: 52, usedTop: null, usedCount: 0, shuffles: 1 },
    );
    await tick(1300);
    expect(screen.getByText("Shuffling the deck")).toBeTruthy();
    await tick(4000);
    expect(screen.getByTestId("sy-deck").textContent).toContain("52");
  });

  it("with motion: the swept run's last card (the miss) is on top of the used pile as it goes to the reshuffle", async () => {
    motion(true);
    const ws = await renderRoom(booth({ run: ["Kc"], left: 9 }));
    fireEvent.click(choice("Higher"));
    update(
      ws,
      booth(
        after(
          { run: ["Kc"], left: 9 },
          { by: "host", trial: 1, guess: "higher", card: "5s", verdict: "wrong", timedOut: false },
          { turn: "guest", run: [], left: 52, usedTop: null, usedCount: 0, shuffles: 1 },
        ),
      ),
    );
    // (The deal 0.42 s, the turn 0.55 s, "Missed" 1.3 s, the sweep about 0.55 s: then the pile meets the deck.)
    await tick(3000);
    expect(screen.getByText("Shuffling the deck")).toBeTruthy();
    expect(cardsIn(screen.getByTestId("sy-used"))).toEqual(["5 of spades"]);
  });

  it("a new game: “A fresh deck”, then “Shuffling”, then the first turn's banner (the bar: “New game”)", async () => {
    const ws = await renderRoom(booth({}, { step: "lobby", suitYourself: null }));
    update(
      ws,
      booth({
        game: 1,
        picks: 0,
        left: 52,
        usedTop: null,
        usedCount: 0,
        turns: 1,
        timer: { startsAt: NOW + 5500, pausedAt: null },
      }),
    );
    expect(screen.getByText("A fresh deck")).toBeTruthy();
    expect(within(bar()).getByText("New game")).toBeTruthy();
    await tick(1500);
    expect(screen.getByText("Shuffling")).toBeTruthy();
    await tick(600);
    expect(screen.getByText("Your turn", { selector: ".cs-banner" })).toBeTruthy();
    expect(screen.getByText("Red or black?")).toBeTruthy();
    // (Your choices can be pressed from 1 s before the room's 30 s start: 5.5 s after the opening began.)
    expect((choice("Red") as HTMLButtonElement).disabled).toBe(true);
    await tick(2500);
    expect((choice("Red") as HTMLButtonElement).disabled).toBe(false);
  });

  it("no other words: the mockup's long line for four in a row isn't shown", async () => {
    await pickAndSee(
      { run: ["4d", "Js", "8c"] },
      { by: "host", trial: 3, guess: "hearts", card: "2h", verdict: "right", timedOut: false },
      { turn: "guest", rebuttal: "guest", run: [], usedTop: "2h", usedCount: 8 },
    );
    await tick(3000);
    expect(document.body.textContent).not.toMatch(/Four in a row|one run to tie/i);
  });
});

describe("#61 P9, P14: who won", () => {
  const over = (outcome: SuitState["outcome"], extra: Partial<BoothState> = {}) =>
    booth({ outcome, timer: null, run: ["Qh", "6c", "9d", "3s"] }, extra);

  it("“You win!” with the trophy, on one line, nothing under it; the bar says “You win”", async () => {
    await renderRoom(over("host"));
    const h = screen.getByRole("heading", { name: "You win!" });
    expect(h.querySelector("svg")).toBeTruthy();
    expect(within(bar()).getByText("You win")).toBeTruthy();
    expect(screen.queryByText(/one run|rebuttal/i)).toBeNull();
  });

  it("“Sam wins!”", async () => {
    await renderRoom(over("guest"));
    expect(screen.getByRole("heading", { name: "Sam wins!" })).toBeTruthy();
    expect(within(bar()).getByText("Sam wins")).toBeTruthy();
  });

  it("“Draw!”", async () => {
    await renderRoom(over("draw"));
    expect(screen.getByRole("heading", { name: "Draw!" })).toBeTruthy();
    expect(within(bar()).getByText("Draw")).toBeTruthy();
  });

  it("nobody's camera lifts once it's over", async () => {
    await renderRoom(over("host"));
    expect(screen.getByTestId("sy-camera-you").dataset.turn).toBe("false");
    expect(screen.getByTestId("sy-camera-partner").dataset.turn).toBe("false");
  });

  it("Lobby lilac, Again yellow; pressed, Again stays yellow and says “Not yet”", async () => {
    const ws = await renderRoom(over("host"));
    const lobby = screen.getByRole("button", { name: "Lobby" });
    const again = screen.getByRole("button", { name: "Again" });
    expect(lobby.dataset.look).toBe("lilac");
    expect(again.dataset.look).toBe("yellow");
    fireEvent.click(again);
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: true, again: true });
    update(ws, over("host", { ready: { host: true, guest: false }, choice: "again" }));
    const pressed = screen.getByRole("button", { name: "Not yet" });
    expect(pressed.dataset.look).toBe("yellow");
    expect(pressed.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Waiting for Sam")).toBeTruthy();
    fireEvent.click(pressed);
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: false, again: true });
  });

  it("Lobby pressed: “Not yet”, still lilac; it sends Lobby", async () => {
    const ws = await renderRoom(over("host"));
    fireEvent.click(screen.getByRole("button", { name: "Lobby" }));
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: true, lobby: true });
    update(ws, over("host", { ready: { host: true, guest: false }, choice: "lobby" }));
    expect(screen.getByRole("button", { name: "Not yet" }).dataset.look).toBe("lilac");
  });

  it("Sam pressed and you haven't: what Sam wants (“Sam is ready to go again” / “… back to the lobby”)", async () => {
    const ws = await renderRoom(
      over("host", { ready: { host: false, guest: true }, choice: "again" }),
    );
    expect(screen.getByText("Sam is ready to go again")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Again" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
    update(ws, over("host", { ready: { host: false, guest: true }, choice: "lobby" }));
    expect(screen.getByText("Sam wants to go back to the lobby")).toBeTruthy();
  });

  it("you pressed different ones: “You both need to pick the same one”, in the error colour", async () => {
    await renderRoom(
      over("host", { ready: { host: false, guest: false }, choice: null, clash: true }),
    );
    const line = screen.getByText("You both need to pick the same one");
    expect(line.className).toContain("text-pink-ink");
    expect(screen.queryByText(/Waiting for/)).toBeNull();
  });

  it("“How was your date?” at the bottom", async () => {
    await renderRoom(over("host"));
    expect(screen.getByText("How was your date?")).toBeTruthy();
  });
});

describe("#61 P15: the opening under React's strict mode (the dev server starts each screen twice)", () => {
  it("a fresh game arriving: the opening still plays through to the first turn", async () => {
    render(
      <StrictMode>
        <RoomView code="ABCDEF" connectionDeps={deps()} callDeps={callDeps} />
      </StrictMode>,
    );
    await act(async () => {});
    const ws = FakeSocket.latest();
    act(() => {
      ws.serverOpen();
      ws.serverSend({
        type: "welcome",
        you: host,
        peers: [guest],
        maxParticipants: 2,
        booth: booth({}, { step: "lobby", suitYourself: null }),
      });
    });
    update(
      ws,
      booth({
        picks: 0,
        left: 52,
        usedTop: null,
        usedCount: 0,
        timer: { startsAt: NOW + 5500, pausedAt: null },
      }),
    );
    await tick(2200);
    expect(screen.queryByText("A fresh deck")).toBeNull();
    expect(screen.getByText("Red or black?")).toBeTruthy();
    expect(within(bar()).getByText("Your turn")).toBeTruthy();
  });

  it("a reload part-way into the game: the table at once, not stuck", async () => {
    render(
      <StrictMode>
        <RoomView code="ABCDEF" connectionDeps={deps()} callDeps={callDeps} />
      </StrictMode>,
    );
    await act(async () => {});
    const ws = FakeSocket.latest();
    act(() => {
      ws.serverOpen();
      ws.serverSend({
        type: "welcome",
        you: host,
        peers: [guest],
        maxParticipants: 2,
        booth: booth({
          picks: 0,
          left: 52,
          usedTop: null,
          usedCount: 0,
          timer: { startsAt: NOW + 5500, pausedAt: null },
        }),
      });
    });
    await tick(2200);
    expect(screen.queryByText("A fresh deck")).toBeNull();
    expect(screen.getByText("Red or black?")).toBeTruthy();
  });
});

describe("#61 P8: back, or a reload", () => {
  it("the table as it is now, at once: the run, the used pile's top card, whose turn (no opening replayed)", async () => {
    await renderRoom(booth({ run: ["4d", "Js"], usedTop: "Qh", turn: "guest" }));
    expect(screen.queryByText("A fresh deck")).toBeNull();
    expect(cardsIn(places()[0]!)).toEqual(["4 of diamonds"]);
    expect(cardsIn(places()[1]!)).toEqual(["Jack of spades"]);
    expect(cardsIn(screen.getByTestId("sy-used"))).toEqual(["Queen of hearts"]);
    expect(within(bar()).getByText("Sam's turn")).toBeTruthy();
  });

  it("several picks at once (a slow connection): straight to the latest", async () => {
    const ws = await renderRoom(booth());
    update(
      ws,
      booth({
        picks: 7,
        run: ["Kc", "2d"],
        last: {
          by: "host",
          trial: 1,
          guess: "lower",
          card: "2d",
          verdict: "right",
          timedOut: false,
        },
      }),
    );
    expect(cardsIn(places()[0]!)).toEqual(["King of clubs"]);
    expect(cardsIn(places()[1]!)).toEqual(["2 of diamonds"]);
    expect(screen.getByText("In between or outside?")).toBeTruthy();
  });
});

describe("#61 P15: the animations (with motion)", () => {
  it("a pick's card is dealt face down from the deck, then turns over; never shown face up first", async () => {
    motion(true);
    const ws = await renderRoom(booth());
    fireEvent.click(choice("Red"));
    update(
      ws,
      booth(
        after(
          {},
          { by: "host", trial: 0, guess: "red", card: "5h", verdict: "right", timedOut: false },
          { run: ["5h"] },
        ),
      ),
    );
    await tick(50);
    expect(cardsIn(places()[0]!)).toEqual(["A card, face down"]);
    await tick(450);
    expect(cardsIn(places()[0]!)).toEqual(["5 of hearts"]);
  });

  it("the next person's question and choices fade in (cs-fade)", async () => {
    await renderRoom(booth());
    expect(screen.getByText("Red or black?").closest(".cs-fade")).toBeTruthy();
  });
});

describe("#61 P16: the cards", () => {
  it("classic faces: hearts and diamonds red, clubs and spades black", async () => {
    await renderRoom(booth({ run: ["Ah", "10d", "Kc"], usedTop: "2s" }));
    const face = (label: string) => screen.getByRole("img", { name: label });
    expect(face("Ace of hearts").dataset.red).toBe("true");
    expect(face("10 of diamonds").dataset.red).toBe("true");
    expect(face("King of clubs").dataset.red).toBe("false");
    expect(face("2 of spades").dataset.red).toBe("false");
  });

  it("the deck's back: off-white with the gold frame and the trumpet lily; its dark version for dark mode", async () => {
    await renderRoom(booth());
    const backs = screen.getByTestId("sy-deck").querySelectorAll("[data-back]");
    const kinds = new Set([...backs].map((b) => b.getAttribute("data-back")));
    expect(kinds).toEqual(new Set(["light", "dark"]));
    const light = screen.getByTestId("sy-deck").querySelector('[data-back="light"]') as HTMLElement;
    // (The mockup's off-white, #f4f2f9, kept as a colour in globals.css: no raw colours in components.)
    expect(light.style.background).toBe("var(--cs-back)");
    expect(readFileSync(join(__dirname, "../../app/globals.css"), "utf8")).toContain(
      "--cs-back: #f4f2f9;",
    );
    expect(light.querySelector('svg[data-mark="trumpet"]')).toBeTruthy();
  });
});
