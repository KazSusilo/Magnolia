import { DEFAULT_BOOTH, ROOM_ACTIVITIES, type BoothState, type Peer } from "@magnolia/shared";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerLinkOptions } from "@/features/call/peer";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { FakeSocket } from "@/test/fakeSocket";
import { FakeStream, asStream } from "@/test/fakeMedia";

/**
 * #66 Dialed In goes live (part 3; tests written from docs/specs/63-dialed-in.md P17–P19 before the code). The words
 * and numbers are the spec's, never read from the code.
 */
const push = vi.fn();
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/dialed-in",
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
import DialedInPage from "@/app/dialed-in/page";
import { CreateBoothDialog } from "@/features/photobooth/CreateBoothDialog";
import { RoomView } from "@/features/photobooth/RoomView";
import { LOBBY_ACTIVITIES } from "@/features/activities/activities";
import { perRow } from "@/features/activities/ActivityGrid";
import { pageName } from "@/lib/analytics";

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

describe("#66 P17: on the home page", () => {
  it("the room lets you start it", () => {
    expect(ROOM_ACTIVITIES.find((a) => a.id === "dialed-in")?.available).toBe(true);
  });

  it("fourth: Photobooth, Colour Match, Suit Yourself, Dialed In, then Stacked (#73), then Doodle (live since #83)", () => {
    render(<HomePage />);
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    // (#73: Stacked fifth, Doodle sixth.)
    const order = ["Photobooth", "Colour Match", "Suit Yourself", "Dialed In", "Stacked", "Doodle"];
    expect(order.map((n) => items.findIndex((i) => within(i).queryByText(n)))).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
    expect(items).toHaveLength(6);
    // (#83: Doodle is live, so nothing is Coming soon.)
    expect(within(items[5]!).queryByText("Coming soon")).toBeNull();
    expect(within(items[5]!).getByRole("link", { name: /Doodle/ })).toBeTruthy();
  });

  it("its card: “A listening game with all the twists and tunes”, the sound bars, linking to its own page", () => {
    render(<HomePage />);
    const card = screen.getByRole("link", { name: /Dialed In/ });
    expect(card.getAttribute("href")).toBe("/dialed-in");
    expect(card.textContent).toContain("A listening game with all the twists and tunes");
    expect(card.querySelector("svg.lucide-audio-lines")).toBeTruthy();
  });

  it("blue, and Doodle turns pink, so the colours still alternate", () => {
    render(<HomePage />);
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    const tint = (i: number) =>
      items[i]!.querySelector("[class*='-tint']")!.className.match(/bg-(pink|blue)-tint/)![1];
    expect([0, 1, 2, 3, 4].map(tint)).toEqual(["pink", "blue", "pink", "blue", "pink"]);
  });

  it("at most 4 a row, split evenly: 5 is 3 and 2 (and 4 is 4, 6 is 3 and 3, 7 is 4 and 3, 9 is 3, 3, 3)", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(perRow)).toEqual([1, 2, 3, 4, 3, 3, 4, 4, 3]);
    render(<HomePage />);
    const list = screen.getByRole("list");
    expect(list.style.getPropertyValue("--across")).toBe("3");
  });
});

describe("#66 P19: in the lobby", () => {
  it("live, with its line, the sound bars and “About 3 minutes”", () => {
    const a = LOBBY_ACTIVITIES.find((x) => x.id === "dialed-in")!;
    expect(a.available).toBe(true);
    expect(a.preview).toBe(false);
    expect(a.line).toBe(
      "Hear a note for a moment, then adjust the dial to match the tone, closest gets the point",
    );
    expect(a.time).toBe("About 3 minutes");
    expect(a.icon.displayName ?? "").toMatch(/AudioLines/);
    expect(LOBBY_ACTIVITIES.map((x) => x.id)).toEqual([
      "photobooth",
      "colour-match",
      "suit-yourself",
      "dialed-in",
      // (#73: Stacked fifth.)
      "stacked",
      "draw",
    ]);
  });

  it("the two lists agree: the website's and the room's, the same games in the same order, the same ones live", () => {
    const room = ROOM_ACTIVITIES.map((a) => a.id as string);
    const site = LOBBY_ACTIVITIES.map((a) => a.id);
    // (Both ways, in the same order: only Word Chain is the room's alone, waiting to come back, #62; Stacked was too
    // until its part 3 put it on the website, #73.)
    expect(site).toEqual(room.filter((id) => id !== "word-chain"));
    expect(LOBBY_ACTIVITIES.filter((a) => a.available).map((a) => a.id)).toEqual(
      ROOM_ACTIVITIES.filter((a) => a.available).map((a) => a.id),
    );
  });
});

describe("#66 P18: its own page", () => {
  it("“Dialed In”, the tagline, Create and Join, back to all activities", () => {
    render(<DialedInPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Dialed In" })).toBeTruthy();
    expect(screen.getByText("Catch the tone, dial it in, closest ear takes the win")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Create/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Join/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /All activities/ }).getAttribute("href")).toBe("/");
  });

  it("the stats call it its own page", () => {
    expect(pageName("/dialed-in")).toBe("dialed-in");
  });
});

describe("#66 P18: the picture (A2)", () => {
  const pic = () => screen.getByTestId("dialed-picture");
  const phase = () => pic().getAttribute("data-phase");
  const round = () => pic().getAttribute("data-round");
  async function at(seconds: number) {
    await act(async () => vi.advanceTimersByTime(seconds * 1000));
  }

  it("hidden from screen readers", () => {
    render(<DialedInPage />);
    expect(pic().getAttribute("aria-hidden")).toBe("true");
  });

  it("two rounds in about 28 s: the note (3 s), your dial (to 7.5 s), the reveal (to 14 s), then round 2, then again", async () => {
    vi.useFakeTimers();
    render(<DialedInPage />);
    await at(0.1);
    expect([round(), phase()]).toEqual(["1", "listen"]);
    await at(3.4);
    expect([round(), phase()]).toEqual(["1", "match"]);
    await at(4.5);
    expect([round(), phase()]).toEqual(["1", "reveal"]);
    await at(6.5);
    expect([round(), phase()]).toEqual(["2", "listen"]);
    await at(14);
    expect([round(), phase()]).toEqual(["1", "listen"]);
  });

  it("the 3-2-1 on the line under the box while the note plays (blurred bars)", async () => {
    vi.useFakeTimers();
    render(<DialedInPage />);
    await at(0.5);
    const line = within(pic()).getByTestId("picture-line");
    expect(line.textContent).toBe("3");
    await at(1);
    expect(line.textContent).toBe("2");
    expect(pic().querySelector(".blur-\\[8px\\], [class*='blur-[8px]']")).toBeTruthy();
  });

  it("the reveal: the note's Hz on a yellow pill, the strip's “You” and “Partner”; you closer in round 1 (+1), your partner in round 2", async () => {
    vi.useFakeTimers();
    render(<DialedInPage />);
    await at(10);
    const line = within(pic()).getByTestId("picture-line");
    expect(line.querySelector(".bg-primary")?.textContent).toMatch(/^\d+ Hz$/);
    const guess = (who: string) =>
      within(pic())
        .getAllByTestId("picture-guess")
        .find((g) => g.getAttribute("data-who") === who)!;
    // (Scored as the game scores, the spec's P4: round 1's note 545 Hz, you 604 Hz, your partner 345 Hz.)
    expect(line.textContent).toBe("545 Hz");
    expect(guess("you").textContent).toBe("You604 Hz66.3+1");
    expect(guess("partner").textContent).toBe("Partner345 Hz16.1");
    await at(14);
    // (Round 2: the note 304 Hz, you 481 Hz, your partner 324 Hz.)
    expect(line.textContent).toBe("304 Hz");
    expect(guess("you").textContent).toBe("You481 Hz16.0");
    expect(guess("partner").textContent).toBe("Partner324 Hz77.5+1");
  });

  it("your dial: the knob turns with your arrow as you tune, no glide lagging behind (the owner, trying part 3)", async () => {
    vi.useFakeTimers();
    render(<DialedInPage />);
    await at(4);
    const grip = within(pic()).getByTestId("dial-grip");
    expect(phase()).toBe("match");
    expect(grip.style.transition).toBe("none");
    const before = grip.style.transform;
    await at(1);
    expect(grip.style.transform).not.toBe(before);
  });

  it("silent: it never makes a sound", async () => {
    const made = vi.fn();
    vi.stubGlobal("AudioContext", made);
    vi.stubGlobal("webkitAudioContext", made);
    vi.useFakeTimers();
    render(<DialedInPage />);
    await at(28);
    expect(made).not.toHaveBeenCalled();
  });

  it("with less motion: a still reveal, nothing moving", async () => {
    motion(false);
    vi.useFakeTimers();
    render(<DialedInPage />);
    await at(0.1);
    expect(phase()).toBe("reveal");
    // (A whole reveal: the scores counted up and the +1 shown.)
    const partner = within(pic())
      .getAllByTestId("picture-guess")
      .find((g) => g.getAttribute("data-who") === "partner")!;
    expect(partner.textContent).toBe("Partner324 Hz77.5+1");
    const before = pic().innerHTML;
    await at(10);
    expect(pic().innerHTML).toBe(before);
  });

  it("off screen it stops drawing; back on screen it carries on", async () => {
    vi.useFakeTimers();
    render(<DialedInPage />);
    await at(0.1);
    act(() => watchers.forEach((w) => w(false)));
    const before = [round(), phase()];
    await at(5);
    expect([round(), phase()]).toEqual(before);
    act(() => watchers.forEach((w) => w(true)));
    await at(5);
    expect([round(), phase()]).not.toEqual(before);
  });
});

describe("#66 P18: a room made from its page starts on Dialed In", () => {
  it("its page's Create: the room it makes is remembered as Dialed In's", async () => {
    search = new URLSearchParams("action=create");
    createRoom.mockResolvedValue({ ok: true, code: "ABCDEF", seatKey: "k".repeat(43) });
    render(<DialedInPage />);
    fireEvent.change(screen.getByLabelText(/your name/i), { target: { value: "Alex" } });
    fireEvent.click(screen.getByRole("button", { name: "pass human check" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /^create$/i })));
    expect(sessionStorage.getItem("magnolia:start:ABCDEF")).toBe("dialed-in");
  });

  it("its page's Join opens the join pop-up", () => {
    search = new URLSearchParams("action=join");
    render(<DialedInPage />);
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("Create from Dialed In's page: remembered for that room", async () => {
    createRoom.mockResolvedValue({ ok: true, code: "ABCDEF", seatKey: "k".repeat(43) });
    render(<CreateBoothDialog open onClose={() => {}} activity="dialed-in" />);
    fireEvent.change(screen.getByLabelText(/your name/i), { target: { value: "Alex" } });
    fireEvent.click(screen.getByRole("button", { name: "pass human check" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /^create$/i })));
    expect(sessionStorage.getItem("magnolia:start:ABCDEF")).toBe("dialed-in");
  });

  it("arriving in the lobby: your pick goes to Dialed In, once", async () => {
    sessionStorage.setItem("magnolia:start:ABCDEF", "dialed-in");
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
      { type: "set-activity", activity: "dialed-in" },
    ]);
  });
});
