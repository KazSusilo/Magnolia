import {
  COLOURS,
  DEFAULT_BOOTH,
  ROOM_ACTIVITIES,
  type BoothState,
  type Peer,
} from "@magnolia/shared";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerLinkOptions } from "@/features/call/peer";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { FakeSocket } from "@/test/fakeSocket";
import { FakeStream, asStream } from "@/test/fakeMedia";

/**
 * #73 Stacked goes live (part 3; tests written from docs/specs/68-stacked.md P15–P17 before the code). The words and
 * numbers are the spec's (and, for the picture, the mockup's: exp/cube-count-mockups, CubesLobby.tsx), never read
 * from the code.
 */
const push = vi.fn();
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/stacked",
  useSearchParams: () => search,
}));
vi.mock("@/features/rooms/Turnstile", () => ({
  Turnstile: ({ onToken }: { onToken: (t: string) => void }) => (
    <button type="button" onClick={() => onToken("tok")}>
      pass human check
    </button>
  ),
}));
const createRoom = vi.fn();
vi.mock("@/features/rooms/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/rooms/api")>()),
  createRoom: (...a: unknown[]) => createRoom(...a),
}));

import HomePage from "@/app/page";
import StackedPage from "@/app/stacked/page";
import { CreateBoothDialog } from "@/features/photobooth/CreateBoothDialog";
import { RoomView } from "@/features/photobooth/RoomView";
import { LOBBY_ACTIVITIES } from "@/features/activities/activities";
import { perRow } from "@/features/activities/ActivityGrid";
import { pageName } from "@/lib/analytics";

const ABOUT =
  "See a stack of cubes for a moment, then count them from memory, ignore the distractions, quickest and closest wins";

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

/** The picture's on-screen watcher: `onScreen` says what it reports. */
let watchers: Array<(on: boolean) => void> = [];
function watchScreen(onScreen: boolean) {
  watchers = [];
  class Watch {
    constructor(private cb: (e: Array<{ isIntersecting: boolean }>) => void) {
      watchers.push((on) => cb([{ isIntersecting: on }]));
    }
    observe() {
      this.cb([{ isIntersecting: onScreen }]);
    }
    disconnect() {}
    unobserve() {}
  }
  vi.stubGlobal("IntersectionObserver", Watch);
}

beforeEach(() => {
  FakeSocket.reset();
  push.mockReset();
  createRoom.mockReset();
  sessionStorage.clear();
  search = new URLSearchParams();
  motion(true);
  watchScreen(true);
  Object.defineProperty(HTMLMediaElement.prototype, "play", {
    value: () => Promise.resolve(),
    configurable: true,
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("#73 P15: on the home page", () => {
  it("the room lets you start it (live, no preview switch)", () => {
    expect(ROOM_ACTIVITIES.find((a) => a.id === "stacked")?.available).toBe(true);
  });

  it("fifth: Photobooth, Colour Match, Suit Yourself, Dialed In, Stacked, then Doodle sixth (live since #83)", () => {
    render(<HomePage />);
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    const order = ["Photobooth", "Colour Match", "Suit Yourself", "Dialed In", "Stacked", "Doodle"];
    expect(order.map((n) => items.findIndex((i) => within(i).queryByText(n)))).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
    expect(items).toHaveLength(6);
    // (#83: Doodle is live, so nothing is Coming soon.)
    expect(within(items[5]!).queryByText("Coming soon")).toBeNull();
    expect(within(items[5]!).getByRole("link", { name: /Doodle/ })).toBeTruthy();
    expect(within(items[4]!).queryByText("Coming soon")).toBeNull();
  });

  it("its card: “A counting game that piles on the pressure”, the cubes icon (lucide's Boxes), linking to its own page", () => {
    render(<HomePage />);
    const card = screen.getByRole("link", { name: /Stacked/ });
    expect(card.getAttribute("href")).toBe("/stacked");
    expect(card.textContent).toContain("A counting game that piles on the pressure");
    expect(card.querySelector("svg.lucide-boxes")).toBeTruthy();
  });

  it("pink, and Doodle turns blue, so the colours still alternate", () => {
    render(<HomePage />);
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    const tint = (i: number) =>
      items[i]!.querySelector("[class*='-tint']")!.className.match(/bg-(pink|blue)-tint/)![1];
    expect([0, 1, 2, 3, 4, 5].map(tint)).toEqual(["pink", "blue", "pink", "blue", "pink", "blue"]);
  });

  it("at most 4 tiles a row, split evenly: 6 is 3 and 3", () => {
    expect(perRow(6)).toBe(3);
    render(<HomePage />);
    expect(screen.getByRole("list").style.getPropertyValue("--across")).toBe("3");
  });
});

describe("#73 P17: in the lobby", () => {
  it("live in Versus, with the cubes icon, the how-it's-played line and “About 4 minutes”", () => {
    const a = LOBBY_ACTIVITIES.find((x) => x.id === "stacked")!;
    expect(a.name).toBe("Stacked");
    expect(a.available).toBe(true);
    expect(a.preview).toBe(false);
    expect(a.line).toBe(ABOUT);
    expect(a.time).toBe("About 4 minutes");
    // (Versus is the code's "play" group, #67.)
    expect(a.group).toBe("play");
    expect(a.icon.displayName ?? "").toMatch(/Boxes/);
    expect(LOBBY_ACTIVITIES.map((x) => x.id)).toEqual([
      "photobooth",
      "colour-match",
      "suit-yourself",
      "dialed-in",
      "stacked",
      "draw",
    ]);
  });

  it("the two lists agree: the website's and the room's, the same games in the same order, the same ones live", () => {
    const room = ROOM_ACTIVITIES.map((a) => a.id as string);
    const site = LOBBY_ACTIVITIES.map((a) => a.id);
    // (Both ways, in the same order: only Word Chain is the room's alone, waiting to come back, #62.)
    expect(site).toEqual(room.filter((id) => id !== "word-chain"));
    expect(LOBBY_ACTIVITIES.filter((a) => a.available).map((a) => a.id)).toEqual(
      ROOM_ACTIVITIES.filter((a) => a.available).map((a) => a.id),
    );
  });
});

describe("#73 P16: its own page", () => {
  it("“Stacked”, “Stack it up, count it down, sharpest eye takes the crown”, Create and Join, back to all activities", () => {
    render(<StackedPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Stacked" })).toBeTruthy();
    expect(
      screen.getByText("Stack it up, count it down, sharpest eye takes the crown"),
    ).toBeTruthy();
    const create = screen.getByRole("button", { name: /Create/ });
    expect(create.textContent).toContain("Get a code and share with your partner");
    // (Create's icon is the cubes, as the mockup's.)
    expect(create.querySelector("svg.lucide-boxes")).toBeTruthy();
    const join = screen.getByRole("button", { name: /Join/ });
    expect(join.textContent).toContain("Enter your code and be with your person");
    expect(screen.getByRole("link", { name: /All activities/ }).getAttribute("href")).toBe("/");
  });

  it("the stats call it its own page", () => {
    expect(pageName("/stacked")).toBe("stacked");
  });
});

// (Each test plays up to two loops a tenth of a second at a time.)
describe("#73 P16: the picture on a loop (the mockup's)", { timeout: 30_000 }, () => {
  const pic = () => screen.getByTestId("stacked-picture");
  const phase = () => pic().getAttribute("data-phase");
  const sum = (who: "you" | "partner") =>
    within(pic())
      .getAllByTestId("picture-sum")
      .find((g) => g.getAttribute("data-who") === who)!;
  /** Moves the clock to `seconds` into the loop (from the start), a tenth of a second at a time (the picture's
   * own tick) so the page keeps up as it would. */
  let clock = 0;
  async function at(seconds: number) {
    const to = Math.round(seconds * 1000);
    while (clock < to) {
      const ms = Math.min(100, to - clock);
      clock += ms;
      await act(async () => vi.advanceTimersByTime(ms));
    }
  }
  beforeEach(() => {
    clock = 0;
  });
  /** The clock, the frames and the stopwatch all faked together (the sums count up frame by frame). */
  const fakeClock = () =>
    vi.useFakeTimers({
      toFake: [
        "setTimeout",
        "clearTimeout",
        "setInterval",
        "clearInterval",
        "Date",
        "performance",
        "requestAnimationFrame",
        "cancelAnimationFrame",
      ],
    });
  /** The padlock (the picture is hidden from screen readers, so not by its role). */
  const lock = (el: HTMLElement) => el.querySelector("[aria-label='Locked in']");

  it("hidden from screen readers, one fixed-size box (28 rem)", () => {
    render(<StackedPage />);
    expect(pic().getAttribute("aria-hidden")).toBe("true");
    expect(pic().className).toContain("h-[28rem]");
  });

  it("15.6 s: clear 0.6 s, 3-2-1 at 0.7 s each, the pile 2.2 s, counting 3.8 s, the reveal 6.9 s, then again", async () => {
    fakeClock();
    render(<StackedPage />);
    await at(0.55);
    expect(phase()).toBe("clear");
    expect(within(pic()).queryByTestId("cube-pile")).toBeNull();
    expect(within(pic()).queryByTestId("picture-321")).toBeNull();
    await at(0.65);
    expect(phase()).toBe("ready");
    expect(within(pic()).getByTestId("picture-321").textContent).toBe("3");
    await at(1.25);
    expect(within(pic()).getByTestId("picture-321").textContent).toBe("3");
    await at(1.35);
    expect(within(pic()).getByTestId("picture-321").textContent).toBe("2");
    await at(2.05);
    expect(within(pic()).getByTestId("picture-321").textContent).toBe("1");
    await at(2.65);
    expect(phase()).toBe("ready");
    await at(2.75);
    expect(phase()).toBe("show");
    expect(within(pic()).getByTestId("cube-pile")).toBeTruthy();
    await at(4.85);
    expect(phase()).toBe("show");
    await at(4.95);
    expect(phase()).toBe("count");
    expect(within(pic()).queryByTestId("cube-pile")).toBeNull();
    expect(within(pic()).getByText("How many cubes?")).toBeTruthy();
    await at(8.65);
    expect(phase()).toBe("count");
    await at(8.75);
    expect(phase()).toBe("reveal");
    expect(within(pic()).getByTestId("cube-pile")).toBeTruthy();
    await at(15.55);
    expect(phase()).toBe("reveal");
    await at(15.65);
    expect(phase()).toBe("clear");
    expect(pic().getAttribute("data-loop")).toBe("1");
  });

  it("counting: each number counts up, the padlock shows on whoever has locked in (you first), no names", async () => {
    fakeClock();
    render(<StackedPage />);
    await at(7.5);
    expect(phase()).toBe("count");
    expect(lock(sum("you"))).toBeTruthy();
    expect(lock(sum("partner"))).toBeNull();
    await at(8.0);
    expect(lock(sum("partner"))).toBeTruthy();
    // (Counting up: your partner's number is under its last.)
    expect(Number(within(sum("partner")).getByTestId("count-number").textContent)).toBeGreaterThan(
      0,
    );
    expect(pic().textContent).not.toMatch(/You|Partner/);
  });

  it("the two compact sum cards outlined in each colour (you blue, your partner pink)", async () => {
    fakeClock();
    render(<StackedPage />);
    await at(6);
    // (Magnolia's Blue and Pink, the cameras' colours.)
    const colour = (id: string) => COLOURS.find((c) => c.id === id)!.colour;
    expect(sum("you").style.boxShadow).toContain(`0 0 0 2.5px ${colour("blue")}`);
    expect(sum("partner").style.boxShadow).toContain(`0 0 0 2.5px ${colour("pink")}`);
  });

  it("even loops: you perfect, your partner one short; you glow", async () => {
    fakeClock();
    render(<StackedPage />);
    await at(14);
    const count = within(pic()).getByTestId("picture-count").textContent;
    expect(within(sum("you")).getByTestId("off").textContent).toBe("Perfect");
    expect(within(sum("partner")).getByTestId("off").textContent).toBe("−1");
    expect(within(sum("you")).getByTestId("count-number").textContent).toBe(count);
    expect(within(sum("partner")).getByTestId("count-number").textContent).toBe(
      String(Number(count) - 1),
    );
    // (The mockup's: you 2.4 s, your partner 2.8 s + 5 s × 1 = 5 s, 7.8 s.)
    expect(within(sum("you")).getByTestId("total").textContent).toBe("2.4 s");
    expect(within(sum("partner")).getByTestId("equals").textContent).toBe("= 5 s");
    expect(within(sum("partner")).getByTestId("total").textContent).toBe("7.8 s");
    expect(within(sum("you")).queryByTestId("glow")).toBeTruthy();
    expect(within(sum("partner")).queryByTestId("glow")).toBeNull();
  });

  it("odd loops: you two over, your partner perfect; your partner glows", async () => {
    fakeClock();
    render(<StackedPage />);
    await at(15.6 + 14);
    expect(pic().getAttribute("data-loop")).toBe("1");
    const count = within(pic()).getByTestId("picture-count").textContent;
    expect(within(sum("you")).getByTestId("off").textContent).toBe("+2");
    expect(within(sum("partner")).getByTestId("off").textContent).toBe("Perfect");
    expect(within(sum("you")).getByTestId("count-number").textContent).toBe(
      String(Number(count) + 2),
    );
    expect(within(sum("you")).getByTestId("equals").textContent).toBe("= 10 s");
    expect(within(sum("partner")).queryByTestId("glow")).toBeTruthy();
    expect(within(sum("you")).queryByTestId("glow")).toBeNull();
  });

  it("silent: it never makes a sound", async () => {
    const made = vi.fn();
    vi.stubGlobal("AudioContext", made);
    vi.stubGlobal("webkitAudioContext", made);
    fakeClock();
    render(<StackedPage />);
    await at(31.2);
    expect(made).not.toHaveBeenCalled();
  });

  it("with less motion: a still reveal, nothing moving", async () => {
    motion(false);
    fakeClock();
    render(<StackedPage />);
    await at(0.1);
    expect(phase()).toBe("reveal");
    // (A whole reveal: the totals added up.)
    expect(within(sum("partner")).getByTestId("total").textContent).toBe("7.8 s");
    // (Nothing eases open or pops in as it lands on the reveal either: the fidelity review.)
    expect(pic().querySelector("[class*='transition-']")).toBeNull();
    const pops = [...pic().querySelectorAll<HTMLElement>(".cc-pop, .cc-glow-in")];
    expect(pops.length).toBeGreaterThan(0);
    for (const el of pops) expect(el.style.animationDelay).toMatch(/^-/);
    const before = pic().innerHTML;
    await at(20);
    expect(pic().innerHTML).toBe(before);
  });

  it("a hidden tab stops drawing too; shown again it carries on (review)", async () => {
    fakeClock();
    render(<StackedPage />);
    await at(1);
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    const before = pic().innerHTML;
    await at(6);
    expect(pic().innerHTML).toBe(before);
    hidden.mockReturnValue("visible");
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    await at(9);
    expect(phase()).not.toBe("ready");
  });

  it("off screen it stops drawing; back on screen it carries on", async () => {
    fakeClock();
    render(<StackedPage />);
    await at(1);
    act(() => watchers.forEach((w) => w(false)));
    const before = pic().innerHTML;
    await at(6);
    expect(pic().innerHTML).toBe(before);
    expect(phase()).toBe("ready");
    act(() => watchers.forEach((w) => w(true)));
    await at(9);
    expect(phase()).not.toBe("ready");
  });
});

describe("#73 P16: a room made from its page starts on Stacked", () => {
  it("its page's Create: the room it makes is remembered as Stacked's", async () => {
    search = new URLSearchParams("action=create");
    createRoom.mockResolvedValue({ ok: true, code: "ABCDEF", seatKey: "k".repeat(43) });
    render(<StackedPage />);
    fireEvent.change(screen.getByLabelText(/your name/i), { target: { value: "Alex" } });
    fireEvent.click(screen.getByRole("button", { name: "pass human check" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /^create$/i })));
    expect(sessionStorage.getItem("magnolia:start:ABCDEF")).toBe("stacked");
  });

  it("its page's Join opens the join pop-up", () => {
    search = new URLSearchParams("action=join");
    render(<StackedPage />);
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("Create from Stacked's page: remembered for that room", async () => {
    createRoom.mockResolvedValue({ ok: true, code: "ABCDEF", seatKey: "k".repeat(43) });
    render(<CreateBoothDialog open onClose={() => {}} activity="stacked" />);
    fireEvent.change(screen.getByLabelText(/your name/i), { target: { value: "Alex" } });
    fireEvent.click(screen.getByRole("button", { name: "pass human check" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /^create$/i })));
    expect(sessionStorage.getItem("magnolia:start:ABCDEF")).toBe("stacked");
  });

  it("arriving in the lobby: your pick goes to Stacked, once", async () => {
    sessionStorage.setItem("magnolia:start:ABCDEF", "stacked");
    const deps = (): Partial<ConnectionDeps> => ({
      check: vi.fn(async () => ({ ok: true }) as CheckResult),
      takeJoinPass: () => false,
      createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
    });
    const callDeps = {
      openCamera: async () => ({
        ok: true as const,
        stream: asStream(new FakeStream()),
        hasMic: true,
      }),
      createLink: (opts: PeerLinkOptions) => ({
        session: opts.session,
        setLocalStream: () => {},
        handle: async () => {},
        close: () => {},
      }),
    };
    const host: Peer = { role: "host", name: "Alex" };
    render(<RoomView code="ABCDEF" connectionDeps={deps()} callDeps={callDeps} />);
    await act(async () => {});
    const ws = FakeSocket.latest();
    act(() => {
      ws.serverOpen();
      ws.serverSend({
        type: "welcome",
        you: host,
        peers: [],
        maxParticipants: 2,
        booth: { ...DEFAULT_BOOTH, colours: { host: "pink", guest: "blue" } } as BoothState,
      });
    });
    expect(ws.messages.filter((m) => m.type === "set-activity")).toEqual([
      { type: "set-activity", activity: "stacked" },
    ]);
    expect(sessionStorage.getItem("magnolia:start:ABCDEF")).toBeNull();
  });
});
