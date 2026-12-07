import { DEFAULT_BOOTH, type BoothState, type Peer } from "@magnolia/shared";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerLinkOptions } from "@/features/call/peer";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { FakeSocket, type ServerMessageWithoutClock } from "@/test/fakeSocket";
import { FakeStream, asStream } from "@/test/fakeMedia";
import { RoomView } from "./RoomView";

/**
 * #20 the lobby and the top bar (tests written from docs/specs/20-lobby.md before the code). The camera and the
 * video link are pretend ones.
 */
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));
vi.mock("@/features/rooms/Turnstile", () => ({ Turnstile: () => null }));

const host: Peer = { role: "host", name: "Alex" };
const guest: Peer = { role: "guest", name: "Sam" };
let writeText: ReturnType<typeof vi.fn>;

beforeEach(() => {
  FakeSocket.reset();
  push.mockReset();
  writeText = vi.fn().mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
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

const lobby = (over: Partial<BoothState> = {}): BoothState => ({
  ...DEFAULT_BOOTH,
  colours: { host: "pink", guest: "blue" },
  ...over,
});

async function renderRoom(
  b: BoothState = lobby(),
  { me = host, alone = false, camera = false } = {},
) {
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
  if (camera) {
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Turn on camera" }));
    });
  }
  return ws;
}
const server = (ws: FakeSocket, msg: ServerMessageWithoutClock) => act(() => ws.serverSend(msg));
const sent = (ws: FakeSocket, type: string) => ws.messages.filter((m) => m.type === type);
const activities = () => screen.getByRole("list", { name: "Activities" });
const card = (name: RegExp) => within(activities()).getByRole("button", { name });
const topBar = () => screen.getByRole("banner");

describe("#20 P1, P2: the lobby", () => {
  it("P1: alone, you're in the lobby: 'What shall we do?', the activities, no steps bar", async () => {
    await renderRoom(lobby(), { alone: true });
    expect(screen.getByRole("heading", { name: "What shall we do?" })).toBeInTheDocument();
    expect(activities()).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: /steps/i })).not.toBeInTheDocument();
  });

  it("P1: together, you're in the lobby too (not on Layout)", async () => {
    await renderRoom(lobby());
    expect(screen.getByRole("heading", { name: "What shall we do?" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Choose layout" })).not.toBeInTheDocument();
  });

  it("P2: the home page's 4, in order; the Photobooth chosen, the rest 'Coming soon' and not clickable", async () => {
    const ws = await renderRoom(lobby());
    const names = within(activities())
      .getAllByRole("button")
      .map((b) => b.textContent);
    expect(names).toHaveLength(4);
    expect(names[0]).toMatch(/Photobooth/);
    expect(names[1]).toMatch(/Draw Together.*Coming soon/);
    expect(names[2]).toMatch(/Questions.*Coming soon/);
    expect(names[3]).toMatch(/Mini-games.*Coming soon/);
    expect(card(/Photobooth/)).toHaveAttribute("aria-pressed", "true");
    for (const soon of [/Draw Together/, /Questions/, /Mini-games/]) {
      // (Not clickable, but reachable with Tab: review.)
      expect(card(soon)).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(card(soon));
    }
    expect(sent(ws, "set-activity")).toEqual([]);
  });

  it("P2: clicking the Photobooth when it's already chosen sends nothing", async () => {
    const ws = await renderRoom(lobby());
    fireEvent.click(card(/Photobooth/));
    expect(sent(ws, "set-activity")).toEqual([]);
  });

  it("P2: one row under the cameras, scrolling sideways (‹ › only once there are more than fit)", async () => {
    await renderRoom(lobby());
    expect(activities()).toHaveStyle({ overflowX: "auto" });
    // At this size all 4 fit (jsdom: nothing overflows): no scroll buttons.
    expect(screen.queryByRole("button", { name: "More activities" })).not.toBeInTheDocument();
    // The cameras come before the cards on the page.
    const cameras = screen.getByRole("region", { name: "Booth" });
    expect(
      cameras.compareDocumentPosition(activities()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("P2: when the row overflows, › and ‹ scroll it", async () => {
    const sizes = vi
      .spyOn(HTMLElement.prototype, "scrollWidth", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.getAttribute("aria-label") === "Activities" ? 1200 : 0;
      });
    const width = vi
      .spyOn(HTMLElement.prototype, "clientWidth", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.getAttribute("aria-label") === "Activities" ? 600 : 0;
      });
    const scrollBy = vi.fn();
    HTMLElement.prototype.scrollBy = scrollBy as never;
    await renderRoom(lobby());
    await act(async () => window.dispatchEvent(new Event("resize")));
    fireEvent.click(screen.getByRole("button", { name: "More activities" }));
    expect(scrollBy).toHaveBeenCalledWith(expect.objectContaining({ left: expect.any(Number) }));
    expect((scrollBy.mock.calls[0]![0] as { left: number }).left).toBeGreaterThan(0);
    sizes.mockRestore();
    width.mockRestore();
  });

  it("P2: your partner's choice shows (the room's answer)", async () => {
    const ws = await renderRoom(lobby());
    server(ws, { type: "booth", booth: lobby({ activity: "photobooth" }), by: "guest" });
    expect(card(/Photobooth/)).toHaveAttribute("aria-pressed", "true");
  });
});

describe("#20 P3: ready up together", () => {
  it("Ready asks the room for the activity you saw; then 'Waiting for Sam…'; Not ready takes it back", async () => {
    const ws = await renderRoom(lobby());
    fireEvent.click(screen.getByRole("button", { name: "Ready" }));
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: true, activity: "photobooth" });
    server(ws, {
      type: "booth",
      booth: lobby({ ready: { host: true, guest: false } }),
      by: "host",
    });
    expect(screen.getByRole("status", { name: "Ready" })).toHaveTextContent("Waiting for Sam…");
    fireEvent.click(screen.getByRole("button", { name: "Not ready" }));
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: false, activity: "photobooth" });
  });

  it("your partner ready first: 'Sam is ready'", async () => {
    const ws = await renderRoom(lobby());
    server(ws, {
      type: "booth",
      booth: lobby({ ready: { host: false, guest: true } }),
      by: "guest",
    });
    expect(screen.getByRole("status", { name: "Ready" })).toHaveTextContent("Sam is ready");
  });

  it("both ready: the room moves you to the Photobooth's Layout (the steps bar appears)", async () => {
    const ws = await renderRoom(lobby());
    server(ws, { type: "booth", booth: lobby({ step: "layout" }), by: "guest" });
    expect(screen.getByRole("heading", { name: "Choose layout" })).toBeInTheDocument();
    // (review: told to screen readers as moving on, not "Sam went back")
    expect(screen.getByRole("status", { name: "Booth changes" })).toHaveTextContent(
      "You're both ready!",
    );
    expect(screen.queryByRole("heading", { name: "What shall we do?" })).not.toBeInTheDocument();
  });

  it("alone: no Ready, just the line about sending the code or link", async () => {
    await renderRoom(lobby(), { alone: true });
    expect(screen.queryByRole("button", { name: "Ready" })).not.toBeInTheDocument();
    expect(
      screen.getByText("Send your partner the code or the link (top right) to start."),
    ).toBeInTheDocument();
  });
});

describe("#20 P4: the cameras in the lobby", () => {
  it("the same cameras alone and together (nothing jumps when your partner joins)", async () => {
    const ws = await renderRoom(lobby(), { alone: true });
    // (Their size comes from the lobby's camera box: review.)
    const box = () => screen.getByTestId("lobby-cameras");
    const before = [
      box().getAttribute("style"),
      screen.getByRole("region", { name: "Booth" }).className,
    ];
    expect(before[0]).toMatch(/max-width/);
    server(ws, { type: "peer-joined", peer: guest });
    expect([
      box().getAttribute("style"),
      screen.getByRole("region", { name: "Booth" }).className,
    ]).toEqual(before);
  });
});

describe("#20 P5, P6: the top bar", () => {
  it("P5: in the lobby: ← Leave room on the left; Room, the code and Copy link on the right", async () => {
    await renderRoom(lobby(), { alone: true });
    const bar = topBar();
    expect(within(bar).getByRole("button", { name: "Leave room" })).toBeInTheDocument();
    expect(bar).toHaveTextContent("Room");
    expect(within(bar).getByRole("button", { name: "Copy code ABC-DEF" })).toBeInTheDocument();
    expect(within(bar).getByRole("button", { name: "Copy link" })).toBeInTheDocument();
    expect(screen.queryByText(/\bbooth\b/i)).not.toBeInTheDocument();
  });

  it("P5: the same top bar together in the lobby", async () => {
    await renderRoom(lobby());
    const bar = topBar();
    expect(within(bar).getByRole("button", { name: "Leave room" })).toBeInTheDocument();
    expect(within(bar).getByRole("button", { name: "Copy code ABC-DEF" })).toBeInTheDocument();
    expect(within(bar).getByRole("button", { name: "Copy link" })).toBeInTheDocument();
  });

  it("P5: in an activity: the steps in the middle, just the code on the right (no Copy link)", async () => {
    await renderRoom(lobby({ step: "layout" }));
    const bar = topBar();
    expect(bar).toHaveTextContent("Room");
    expect(bar).not.toHaveTextContent("Booth");
    expect(within(bar).getByRole("button", { name: "Leave room" })).toBeInTheDocument();
    expect(within(bar).getByRole("button", { name: "Copy code ABC-DEF" })).toBeInTheDocument();
    expect(within(bar).queryByRole("button", { name: "Copy link" })).not.toBeInTheDocument();
  });

  it("P6: there's no separate Copy code button anywhere (lobby, alone or together, or an activity)", async () => {
    for (const [b, alone] of [
      [lobby(), true],
      [lobby(), false],
      [lobby({ step: "layout" }), false],
    ] as const) {
      await renderRoom(b, { alone });
      expect(screen.queryByRole("button", { name: "Copy code" })).not.toBeInTheDocument();
      document.body.innerHTML = "";
      FakeSocket.reset();
    }
  });

  it("P6: clicking the code copies it (with the dash); its icon turns into a ✓ for 2 s, no Copied! text (read aloud as Copied)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await renderRoom(lobby({ step: "layout" }));
    const code = screen.getByRole("button", { name: "Copy code ABC-DEF" });
    expect(code).toHaveTextContent("ABC-DEF");
    await act(async () => {
      fireEvent.click(code);
    });
    expect(writeText).toHaveBeenCalledWith("ABC-DEF");
    expect(within(code).getByTestId("copied-tick")).toBeInTheDocument();
    expect(within(topBar()).queryByText("Copied!")).not.toBeInTheDocument(); // (nothing to read on screen)
    expect(within(topBar()).getByText("Copied")).toHaveClass("sr-only"); // (said to screen readers)
    expect(code).toHaveAccessibleName("Copy code ABC-DEF"); // (the button doesn't change)
    act(() => vi.advanceTimersByTime(1_900));
    expect(within(code).getByTestId("copied-tick")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(200));
    expect(within(code).queryByTestId("copied-tick")).not.toBeInTheDocument();
    expect(within(topBar()).queryByText("Copied")).not.toBeInTheDocument();
  });

  it("P5: Copy link copies the room's link; the same ✓ in place of its icon, no Copied! text", async () => {
    await renderRoom(lobby(), { alone: true });
    const button = screen.getByRole("button", { name: "Copy link" });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/photobooth/ABCDEF`);
    expect(within(button).getByTestId("copied-tick")).toBeInTheDocument();
    expect(button).toHaveTextContent(/^Copy link$/);
    expect(screen.queryByText("Copied!")).not.toBeInTheDocument();
  });

  it("P5: no Share button, even on a phone with a share sheet", async () => {
    Object.defineProperty(navigator, "share", { value: vi.fn(), configurable: true });
    try {
      await renderRoom(lobby(), { alone: true });
      expect(screen.queryByRole("button", { name: "Share" })).not.toBeInTheDocument();
    } finally {
      delete (navigator as { share?: unknown }).share;
    }
  });
});

describe("#20 P7: your controls on your video", () => {
  it("in the lobby (alone too): 🖌 🎙 📷 on your own video, in that order; none on your partner's", async () => {
    await renderRoom(lobby(), { alone: true, camera: true });
    const mine = within(screen.getByTestId("self-tile")).getByTestId("tile-buttons");
    const names = within(mine)
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual(["Change your colour", "Unmute", "Turn camera off"]);
    expect(within(screen.getByTestId("partner-tile")).queryByTestId("tile-buttons")).toBeNull();
  });

  it("in an activity: just 🎙 📷 (no 🖌)", async () => {
    await renderRoom(lobby({ step: "layout" }), { camera: true });
    const mine = within(screen.getByTestId("self-tile")).getByTestId("tile-buttons");
    expect(
      within(mine)
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label")),
    ).toEqual(["Unmute", "Turn camera off"]);
  });
});

describe("#20 P8: Leave room", () => {
  it("asks 'Leave the room?' with the room's line; Stay keeps you in; Leave tells the room", async () => {
    const ws = await renderRoom(lobby());
    fireEvent.click(screen.getByRole("button", { name: "Leave room" }));
    const dialog = screen.getByRole("dialog", { name: "Leave the room?" });
    expect(dialog).toHaveTextContent(
      "You can come back with the code while the room is open; your photos stay in this browser.",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Stay" }));
    expect(sent(ws, "leave")).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Leave room" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Leave the room?" })).getByRole("button", {
        name: "Leave",
      }),
    );
    expect(sent(ws, "leave")).toHaveLength(1);
  });
});

describe("#20 P9: your partner drops out mid-activity", () => {
  const picking = lobby({
    step: "pick",
    layout: "2-cut",
    pick: [null, null],
    shoot: { ...DEFAULT_BOOTH.shoot, screen: "done", photos: ["host", "host", "host", "host"] },
  });

  for (const [name, b, heading] of [
    ["Layout", lobby({ step: "layout" }), "Choose layout"],
    ["Pick", picking, "Pick your photos"],
    ["Style", { ...picking, step: "style", pick: [0, 1] } as BoothState, "Style your card"],
  ] as const) {
    it(`on ${name}: you stay on the same screen; their camera says "Sam left. They can rejoin with the code."`, async () => {
      const ws = await renderRoom(b);
      server(ws, { type: "peer-left", role: "guest" });
      expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
      expect(screen.getByTestId("partner-tile")).toHaveTextContent(
        "Sam left. They can rejoin with the code.",
      );
      expect(screen.queryByRole("heading", { name: "What shall we do?" })).not.toBeInTheDocument();
    });
  }

  it("when they come back, the screen carries on (their name again)", async () => {
    const ws = await renderRoom(lobby({ step: "layout" }));
    server(ws, { type: "peer-left", role: "guest" });
    server(ws, { type: "peer-joined", peer: guest });
    expect(screen.getByTestId("partner-tile")).not.toHaveTextContent("left");
    expect(screen.getByRole("heading", { name: "Choose layout" })).toBeInTheDocument();
  });

  it("in the lobby, a partner leaving is just 'Waiting…' again (you're back to inviting)", async () => {
    const ws = await renderRoom(lobby());
    server(ws, { type: "peer-left", role: "guest" });
    expect(screen.getByTestId("partner-tile")).toHaveTextContent(/^Waiting…$/);
    expect(
      screen.getByText("Send your partner the code or the link (top right) to start."),
    ).toBeInTheDocument();
  });
});
