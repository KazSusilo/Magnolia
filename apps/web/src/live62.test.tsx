import { DEFAULT_BOOTH, ROOM_ACTIVITIES, type BoothState, type Peer } from "@magnolia/shared";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerLinkOptions } from "@/features/call/peer";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { FakeSocket } from "@/test/fakeSocket";
import { FakeStream, asStream } from "@/test/fakeMedia";

/**
 * #62 Suit Yourself goes live (tests written from docs/specs/59-suit-yourself.md P17–P19 before the code). The words
 * are the spec's, never read from the code.
 */
const push = vi.fn();
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/suit-yourself",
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
import SuitYourselfPage from "@/app/suit-yourself/page";
import { CreateBoothDialog } from "@/features/photobooth/CreateBoothDialog";
import { RoomView } from "@/features/photobooth/RoomView";
import { LOBBY_ACTIVITIES } from "@/features/activities/activities";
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

beforeEach(() => {
  FakeSocket.reset();
  push.mockReset();
  createRoom.mockReset();
  sessionStorage.clear();
  search = new URLSearchParams();
  motion(true);
  Object.defineProperty(HTMLMediaElement.prototype, "play", {
    value: () => Promise.resolve(),
    configurable: true,
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("#62 P17: on the home page", () => {
  it("the room lets you start it", () => {
    expect(ROOM_ACTIVITIES.find((a) => a.id === "suit-yourself")?.available).toBe(true);
  });

  it("third, in Word Chain's place: Photobooth, Colour Match, Suit Yourself (then Dialed In, #66, and Stacked, #70), then Doodle (Word Chain gone)", () => {
    render(<HomePage />);
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    const order = ["Photobooth", "Colour Match", "Suit Yourself", "Dialed In", "Stacked", "Doodle"];
    expect(order.map((n) => items.findIndex((i) => within(i).queryByText(n)))).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
    expect(items).toHaveLength(6);
    expect(screen.queryByText("Word Chain")).toBeNull();
  });

  it("its card: “A card game of hunches, hearts, and high hopes” (the Oxford comma), linking to its own page", () => {
    render(<HomePage />);
    const card = screen.getByRole("link", { name: /Suit Yourself/ });
    expect(card.getAttribute("href")).toBe("/suit-yourself");
    expect(card.textContent).toContain("A card game of hunches, hearts, and high hopes");
  });
});

describe("#62 P19: in the lobby", () => {
  it("live, with its line and “About 5 minutes”; Word Chain no longer listed", () => {
    const a = LOBBY_ACTIVITIES.find((x) => x.id === "suit-yourself")!;
    expect(a.available).toBe(true);
    expect(a.preview).toBe(false);
    expect(a.line).toBe(
      "Call the next card four times in a row, its colour, higher or lower than the first, in between or outside the first two, then its suit",
    );
    expect(a.time).toBe("About 5 minutes");
    expect(LOBBY_ACTIVITIES.map((x) => x.id)).toEqual([
      "photobooth",
      "colour-match",
      "suit-yourself",
      // (#66: Dialed In, fourth; #70: Stacked, fifth.)
      "dialed-in",
      "stacked",
      "draw",
    ]);
  });
});

describe("#62 P18: its own page", () => {
  it("“Suit Yourself”, the tagline, Create and Join, back to all activities", () => {
    render(<SuitYourselfPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Suit Yourself" })).toBeTruthy();
    expect(
      screen.getByText("Read the cards, trust your gut, four in a row before the cut"),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /Create/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Join/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /All activities/ }).getAttribute("href")).toBe("/");
  });

  it("the picture: four places, hidden from screen readers; turns on a loop, you blue and your partner pink", async () => {
    vi.useFakeTimers();
    render(<SuitYourselfPage />);
    const pic = screen.getByTestId("streak-picture");
    expect(pic.getAttribute("aria-hidden")).toBe("true");
    expect(within(pic).getAllByTestId("streak-place")).toHaveLength(4);
    const turn = () => within(pic).getByTestId("streak-turn").getAttribute("data-who");
    expect(turn()).toBe("you");
    // (Your first turn: 3 picks, the third a miss; then your partner's.)
    for (let i = 0; i < 40 && turn() === "you"; i++)
      await act(async () => vi.advanceTimersByTime(300));
    expect(turn()).toBe("partner");
  });

  it("a miss is marked ✗, a right call ✓, each after its card is shown", async () => {
    vi.useFakeTimers();
    render(<SuitYourselfPage />);
    const pic = screen.getByTestId("streak-picture");
    let seenRight = false;
    let seenMiss = false;
    for (let i = 0; i < 40; i++) {
      await act(async () => vi.advanceTimersByTime(200));
      if (pic.textContent!.includes("✓")) seenRight = true;
      if (pic.textContent!.includes("✗")) seenMiss = true;
    }
    expect([seenRight, seenMiss]).toEqual([true, true]);
  });

  it("with less motion: a still picture of the win (four cards, the gold ring), nothing moving", async () => {
    motion(false);
    vi.useFakeTimers();
    render(<SuitYourselfPage />);
    const pic = screen.getByTestId("streak-picture");
    const faces = () =>
      within(pic)
        .getAllByRole("img", { hidden: true })
        .map((x) => x.getAttribute("aria-label"));
    const before = faces();
    expect(before.filter((l) => l !== "A card, face down")).toHaveLength(4);
    expect(pic.querySelector('[data-win="true"]')).toBeTruthy();
    await act(async () => vi.advanceTimersByTime(5000));
    expect(faces()).toEqual(before);
  });

  it("the stats call it its own page", () => {
    expect(pageName("/suit-yourself")).toBe("suit-yourself");
  });
});

describe("#62 P18: a room made from its page starts on Suit Yourself", () => {
  it("its page's Create: the room it makes is remembered as Suit Yourself's", async () => {
    search = new URLSearchParams("action=create");
    createRoom.mockResolvedValue({ ok: true, code: "ABCDEF", seatKey: "k".repeat(43) });
    render(<SuitYourselfPage />);
    fireEvent.change(screen.getByLabelText(/your name/i), { target: { value: "Alex" } });
    fireEvent.click(screen.getByRole("button", { name: "pass human check" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /^create$/i })));
    expect(sessionStorage.getItem("magnolia:start:ABCDEF")).toBe("suit-yourself");
  });

  it("Create from Suit Yourself's page: remembered for that room", async () => {
    createRoom.mockResolvedValue({ ok: true, code: "ABCDEF", seatKey: "k".repeat(43) });
    render(<CreateBoothDialog open onClose={() => {}} activity="suit-yourself" />);
    fireEvent.change(screen.getByLabelText(/your name/i), { target: { value: "Alex" } });
    fireEvent.click(screen.getByRole("button", { name: "pass human check" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /^create$/i })));
    expect(sessionStorage.getItem("magnolia:start:ABCDEF")).toBe("suit-yourself");
  });

  it("arriving in the lobby: your pick goes to Suit Yourself, once", async () => {
    sessionStorage.setItem("magnolia:start:ABCDEF", "suit-yourself");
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
      { type: "set-activity", activity: "suit-yourself" },
    ]);
  });
});
