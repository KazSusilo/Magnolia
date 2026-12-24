import { DEFAULT_BOOTH, newColourMatch, type BoothState, type Peer } from "@magnolia/shared";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerLinkOptions } from "@/features/call/peer";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { FakeSocket } from "@/test/fakeSocket";
import { FakeStream, asStream } from "@/test/fakeMedia";

/** #58 Colour Match goes live (tests written from docs/specs/55-colour-match.md P10–P16 before the code). */
const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/colour-match",
  useSearchParams: () => new URLSearchParams(),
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
import ColourMatchPage from "@/app/colour-match/page";
import { CreateBoothDialog } from "@/features/photobooth/CreateBoothDialog";
import { RoomView } from "@/features/photobooth/RoomView";
import { ActivityPicker } from "@/features/lobby/ActivityPicker";
import { LOBBY_ACTIVITIES } from "@/features/activities/activities";
import { ROOM_ACTIVITIES } from "@magnolia/shared";

beforeEach(() => {
  FakeSocket.reset();
  push.mockReset();
  createRoom.mockReset();
  sessionStorage.clear();
  Object.defineProperty(HTMLMediaElement.prototype, "play", {
    value: () => Promise.resolve(),
    configurable: true,
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("#58 P10, P11: live on the home page and in the lobby", () => {
  it("the room lets you start it", () => {
    expect(ROOM_ACTIVITIES.find((a) => a.id === "colour-match")?.available).toBe(true);
  });

  it("second, next to the Photobooth: the live ones together, then Coming soon", () => {
    render(<HomePage />);
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    // (Changed by #62: Suit Yourself third, live, in Word Chain's place; by #66: Dialed In fourth; by #73: Stacked fifth.)
    const order = ["Photobooth", "Colour Match", "Suit Yourself", "Dialed In", "Stacked", "Doodle"];
    expect(order.map((n) => items.findIndex((i) => within(i).queryByText(n)))).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
  });

  it("its card: “A memory game in every shade and form”, linking to its own page", () => {
    render(<HomePage />);
    const card = screen.getByRole("link", { name: /Colour Match/ });
    expect(card.getAttribute("href")).toBe("/colour-match");
    expect(card.textContent).toContain("A memory game in every shade and form");
  });

  it("the lobby's line and time; no full stops", () => {
    const a = LOBBY_ACTIVITIES.find((x) => x.id === "colour-match")!;
    expect(a.available).toBe(true);
    expect(a.line).toBe(
      "See a colour for a moment, then mix it from memory, closest gets the point",
    );
    expect(a.time).toBe("About 3 minutes");
  });
});

describe("#58 P12: its own page", () => {
  it("“Colour Match”, the owner's tagline, Create and Join", () => {
    render(<ColourMatchPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Colour Match" })).toBeTruthy();
    expect(
      screen.getByText("Remember the hue, mix it anew, see who's closer of you two"),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /Create/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Join/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /All activities/ }).getAttribute("href")).toBe("/");
  });

  it("the picture of a round: three squares (yours, the colour, your partner's) and the three bars, hidden from screen readers", () => {
    render(<ColourMatchPage />);
    const pic = screen.getByTestId("round-picture");
    expect(pic.getAttribute("aria-hidden")).toBe("true");
    expect(within(pic).getAllByTestId("picture-square")).toHaveLength(3);
    expect(within(pic).getAllByTestId("picture-bar")).toHaveLength(3);
    // No names, no words: only the countdown's number, "?" and the hex codes and scores at the reveal.
    expect(pic.textContent).not.toMatch(/Alex|Sam|Remember|colour/i);
  });

  it("review: a page whose frames carry another clock's time doesn't crash (it ran out of stack)", () => {
    let frames = 0;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      // (A frame timestamp from a different clock, far ahead: as under the browser tests' fake clock.)
      if (frames++ < 3) setTimeout(() => cb(9_000_000_000_000), 0);
      return frames;
    });
    vi.useFakeTimers();
    expect(() => {
      render(<ColourMatchPage />);
      act(() => vi.advanceTimersByTime(50));
    }).not.toThrow();
    expect(screen.getByTestId("round-picture")).toBeTruthy();
  });

  it("review: even a clock days ahead works out its round without building up", () => {
    vi.spyOn(performance, "now")
      .mockReturnValueOnce(0)
      .mockReturnValue(3 * 24 * 3600 * 1000);
    let fired = false;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      if (!fired) {
        fired = true;
        setTimeout(() => cb(0), 0);
      }
      return 1;
    });
    vi.useFakeTimers();
    expect(() => {
      render(<ColourMatchPage />);
      act(() => vi.advanceTimersByTime(50));
    }).not.toThrow();
  });

  it("your partner's square shows “?” until the reveal", () => {
    render(<ColourMatchPage />);
    const squares = within(screen.getByTestId("round-picture")).getAllByTestId("picture-square");
    expect(squares[2]!.textContent).toContain("?");
    expect(squares[1]!.textContent).not.toContain("?");
  });
});

describe("#58 review: the round picture", () => {
  it("M1: with less motion, it's still a whole round (the squares show), not three empty bars", () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
    } as unknown as MediaQueryList);
    render(<ColourMatchPage />);
    const row = screen.getAllByTestId("picture-square")[0]!.parentElement!.parentElement!;
    expect(row.style.opacity).not.toBe("0");
    // (Frozen at the reveal: every colour shown, with its hex code.)
    expect(screen.getByTestId("round-picture").textContent).toMatch(/#[0-9A-F]{6}/);
  });

  it("L6: off screen, it stops drawing", () => {
    let report: (e: Array<{ isIntersecting: boolean }>) => void = () => {};
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(cb: typeof report) {
          report = cb;
        }
        observe() {}
        disconnect() {}
      },
    );
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 1);
    render(<ColourMatchPage />);
    act(() => report([{ isIntersecting: false }]));
    raf.mockClear();
    act(() => report([{ isIntersecting: false }]));
    expect(raf).not.toHaveBeenCalled();
    act(() => report([{ isIntersecting: true }]));
    expect(raf).toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("#58 P13: a room made from an activity's page starts on that activity", () => {
  const create = async (activity?: string) => {
    createRoom.mockResolvedValue({ ok: true, code: "ABCDEF", seatKey: "k".repeat(43) });
    render(<CreateBoothDialog open onClose={() => {}} {...(activity ? { activity } : {})} />);
    fireEvent.change(screen.getByLabelText(/your name/i), { target: { value: "Alex" } });
    fireEvent.click(screen.getByRole("button", { name: "pass human check" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /^create$/i })));
  };

  it("Create from Colour Match's page: remembered for that room", async () => {
    await create("colour-match");
    expect(sessionStorage.getItem("magnolia:start:ABCDEF")).toBe("colour-match");
    expect(push).toHaveBeenCalledWith("/room/ABCDEF");
  });

  it("M2: a browser that blocks storage still opens the room (just on the lobby's default)", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    await create("colour-match");
    expect(push).toHaveBeenCalledWith("/room/ABCDEF");
  });

  it("from the Photobooth's page: nothing to change (the lobby starts on the Photobooth)", async () => {
    await create();
    expect(sessionStorage.getItem("magnolia:start:ABCDEF")).toBeNull();
  });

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
  async function arrive(b: BoothState) {
    render(<RoomView code="ABCDEF" connectionDeps={deps()} callDeps={callDeps} />);
    await act(async () => {});
    const ws = FakeSocket.latest();
    act(() => {
      ws.serverOpen();
      ws.serverSend({ type: "welcome", you: host, peers: [], maxParticipants: 2, booth: b });
    });
    return ws;
  }
  const lobby = { ...DEFAULT_BOOTH, colours: { host: "pink", guest: "blue" } } as BoothState;
  const picks = (ws: FakeSocket) => ws.messages.filter((m) => m.type === "set-activity");

  it("arriving: your pick goes to it, once", async () => {
    sessionStorage.setItem("magnolia:start:ABCDEF", "colour-match");
    const ws = await arrive(lobby);
    expect(picks(ws)).toEqual([{ type: "set-activity", activity: "colour-match" }]);
    expect(sessionStorage.getItem("magnolia:start:ABCDEF")).toBeNull();
  });

  it("already on it, or not in the lobby: nothing sent", async () => {
    sessionStorage.setItem("magnolia:start:ABCDEF", "photobooth");
    const ws = await arrive(lobby);
    expect(picks(ws)).toEqual([]);
    document.body.innerHTML = "";
    sessionStorage.setItem("magnolia:start:ABCDEF", "colour-match");
    const ws2 = await arrive({ ...lobby, step: "layout" });
    expect(picks(ws2)).toEqual([]);
  });

  it("attack: only an activity the lobby knows, and only a live one", async () => {
    sessionStorage.setItem("magnolia:start:ABCDEF", "not-a-game");
    const ws = await arrive(lobby);
    expect(picks(ws)).toEqual([]);
    document.body.innerHTML = "";
    // (#83: Doodle is live; Word Chain is the room's one still Coming soon.)
    sessionStorage.setItem("magnolia:start:ABCDEF", "word-chain");
    const ws2 = await arrive(lobby);
    expect(picks(ws2)).toEqual([]);
  });

  it("#58 P14: Leave goes home", async () => {
    await arrive(lobby);
    fireEvent.click(screen.getByRole("button", { name: "Leave room" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Leave room" })).getByRole("button", {
        name: "Leave",
      }),
    );
    expect(push).toHaveBeenCalledWith("/");
  });
});

describe("#58 P15: Random (changed by #67 P2: on the tabs' row)", () => {
  const props = (p: Partial<React.ComponentProps<typeof ActivityPicker>> = {}) =>
    ({
      activities: LOBBY_ACTIVITIES,
      mine: "colour-match",
      theirs: "colour-match",
      myColour: "#e8579c",
      partnerColour: "#2f62d6",
      partnerName: "Sam",
      onPick: vi.fn(),
      ready: { me: false, partner: false },
      onReady: vi.fn(),
      roll: null,
      onRandom: vi.fn(),
      ...p,
    }) as React.ComponentProps<typeof ActivityPicker>;

  it("with two live activities it shows (changed by #67 P2: on the tabs' row, no longer in the panel)", () => {
    render(<ActivityPicker {...props()} />);
    expect(screen.getByRole("tablist").parentElement).toContainElement(
      screen.getByRole("button", { name: "Random" }),
    );
    expect(
      within(screen.getByTestId("pick-panel")).queryByRole("button", { name: "Random" }),
    ).toBeNull();
  });

  it("while it rolls, the panel keeps the pick from before; once it lands, the new one", () => {
    vi.useFakeTimers();
    const r = render(<ActivityPicker {...props()} />);
    const title = () => within(screen.getByTestId("pick-panel")).getByRole("heading").textContent;
    expect(title()).toContain("Colour Match");
    r.rerender(
      <ActivityPicker
        {...props({
          mine: "photobooth",
          theirs: "photobooth",
          roll: { activity: "photobooth", at: Date.now() },
        })}
      />,
    );
    expect(title()).toContain("Colour Match");
    act(() => vi.advanceTimersByTime(1500));
    expect(title()).toContain("Colour Match");
    act(() => vi.advanceTimersByTime(1100));
    expect(title()).toContain("Photobooth");
  });

  it("L1: while it rolls, the label is from before too (not “You both picked” when you hadn't)", () => {
    vi.useFakeTimers();
    const r = render(<ActivityPicker {...props({ mine: "photobooth", theirs: "colour-match" })} />);
    const label = () => within(screen.getByTestId("pick-panel")).getByText(/picked/).textContent;
    expect(label()).toBe("You picked");
    r.rerender(
      <ActivityPicker
        {...props({
          mine: "colour-match",
          theirs: "colour-match",
          roll: { activity: "colour-match", at: Date.now() },
        })}
      />,
    );
    expect(label()).toBe("You picked");
    act(() => vi.advanceTimersByTime(2600));
    expect(label()).toBe("You both picked");
  });

  it("an old roll (back in the lobby later): the pick at once", () => {
    render(
      <ActivityPicker
        {...props({
          mine: "photobooth",
          theirs: "photobooth",
          roll: { activity: "photobooth", at: Date.now() - 60_000 },
        })}
      />,
    );
    expect(within(screen.getByTestId("pick-panel")).getByRole("heading").textContent).toContain(
      "Photobooth",
    );
  });
});

describe("#58 P15: the roll's gold in dark mode too", () => {
  it("mixed straight (oklab), not round the colour wheel through pink (oklch)", async () => {
    const css = (await import("node:fs")).readFileSync("src/app/globals.css", "utf8");
    const roll = css.slice(css.indexOf(".roll-on {"), css.indexOf("}", css.indexOf(".roll-on {")));
    expect(roll).toContain("color-mix(in oklab, var(--primary)");
    expect(roll).not.toContain("in oklch");
  });
});

describe("#58 P16: “You” in sentences; P11: no full stops on the settings screen", () => {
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
  const C = { h: 210, s: 50, b: 80 };
  const booth = (m: Partial<ReturnType<typeof newColourMatch>>): BoothState => ({
    ...DEFAULT_BOOTH,
    colours: { host: "pink", guest: "blue" },
    names: { host: "Alex", guest: "Sam" },
    activity: "colour-match",
    picks: { host: "colour-match", guest: "colour-match" },
    step: "colour-match",
    colourMatch: { ...newColourMatch({ see: 5, answer: null, bestOf: 3 }), ...m }, // (#59 P11: the default is best of 5 now; these tests are best of 3)
  });
  const won = (point: "host" | "guest") => ({
    target: C,
    guesses: { host: C, guest: C },
    scores: { host: point === "host" ? 90 : 40, guest: point === "guest" ? 90 : 40 },
    point,
  });
  async function show(b: BoothState) {
    vi.useFakeTimers();
    render(<RoomView code="ABCDEF" connectionDeps={deps()} callDeps={callDeps} />);
    await act(async () => {});
    const ws = FakeSocket.latest();
    act(() => {
      ws.serverOpen();
      ws.serverSend({
        type: "welcome",
        you: { role: "host", name: "Alex" },
        peers: [{ role: "guest", name: "Sam" }],
        maxParticipants: 2,
        booth: b,
      });
    });
  }

  it("your point: “You get the point”; theirs: “Sam gets the point”", async () => {
    await show(booth({ screen: "reveal", rounds: [won("host")] }));
    expect(screen.getByText("You get the point")).toBeTruthy();
    document.body.innerHTML = "";
    FakeSocket.reset();
    await show(booth({ screen: "reveal", rounds: [won("guest")] }));
    expect(screen.getByText("Sam gets the point")).toBeTruthy();
  });

  it("as the guest: “You get the point”, “You win!”", async () => {
    vi.useFakeTimers();
    render(<RoomView code="ABCDEF" connectionDeps={deps()} callDeps={callDeps} />);
    await act(async () => {});
    const ws = FakeSocket.latest();
    act(() => {
      ws.serverOpen();
      ws.serverSend({
        type: "welcome",
        you: { role: "guest", name: "Sam" },
        peers: [{ role: "host", name: "Alex" }],
        maxParticipants: 2,
        booth: booth({ screen: "end", rounds: [won("guest"), won("guest")] }),
      });
    });
    expect(screen.getByText("You get the point")).toBeTruthy();
    act(() => vi.advanceTimersByTime(3100));
    expect(screen.getByRole("heading", { name: "You win!" })).toBeTruthy();
  });

  it("L3: a partner with no name is “Your partner”", async () => {
    vi.useFakeTimers();
    render(<RoomView code="ABCDEF" connectionDeps={deps()} callDeps={callDeps} />);
    await act(async () => {});
    const ws = FakeSocket.latest();
    const b = booth({ screen: "reveal", rounds: [won("guest")] });
    act(() => {
      ws.serverOpen();
      ws.serverSend({
        type: "welcome",
        you: { role: "host", name: "Alex" },
        peers: [{ role: "guest", name: "" }],
        maxParticipants: 2,
        booth: { ...b, names: { host: "Alex", guest: "" } },
      });
    });
    expect(screen.getByText("Your partner gets the point")).toBeTruthy();
  });

  it("“You win the match!”, then “You win!”", async () => {
    await show(booth({ screen: "end", rounds: [won("host"), won("host")] }));
    expect(screen.getByText("You win the match!")).toBeTruthy();
    act(() => vi.advanceTimersByTime(3100));
    expect(screen.getByRole("heading", { name: "You win!" })).toBeTruthy();
  });

  it("the settings screen's line has no full stops", async () => {
    await show(booth({}));
    expect(
      screen.getByText(
        "See a colour for a moment, then mix it from memory, closest gets the point",
      ),
    ).toBeTruthy();
  });
});

describe("#58 P17: the tests' browsers stay quiet (config)", () => {
  it("Chrome mutes; Firefox's sound processing (which woke the real mic) is off, and it plays nothing aloud", async () => {
    const cfg = (await import("node:fs")).readFileSync("playwright.config.ts", "utf8");
    expect(cfg).toContain('"--mute-audio"');
    for (const pref of [
      '"media.getusermedia.audio.processing.aec.enabled": false',
      '"media.getusermedia.audio.processing.noise.enabled": false',
      '"media.getusermedia.aec_enabled": false',
      '"media.volume_scale": "0.0"',
    ])
      expect(cfg).toContain(pref);
  });
});
