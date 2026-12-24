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
// #30 P13–P15: the activities are a radio group named by the (screen-reader-only) heading.
const activities = () => screen.getByRole("radiogroup", { name: "What shall we do?" });
const card = (name: RegExp) => within(activities()).getByRole("radio", { name });
const topBar = () => screen.getByRole("banner");
// (#32 P43: the chip is two buttons, the code and the link icon.)
const chip = () => within(topBar()).getByRole("button", { name: "Room ABC-DEF: copy the code" });
const linkIcon = () => within(topBar()).getByRole("button", { name: "Copy the invite link" });

describe("#20 P1, P2: the lobby", () => {
  it("P1: alone, you're in the lobby: 'What shall we do?' (changed by #30 P13: for screen readers only), the activities, no steps bar", async () => {
    await renderRoom(lobby(), { alone: true });
    expect(screen.getByRole("heading", { name: "What shall we do?" })).toHaveClass("sr-only");
    expect(activities()).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: /steps/i })).not.toBeInTheDocument();
  });

  it("P1: together, you're in the lobby too (not on Layout)", async () => {
    await renderRoom(lobby());
    expect(screen.getByRole("heading", { name: "What shall we do?" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Choose layout" })).not.toBeInTheDocument();
  });

  it("P2: the home page's 6, in order; the Photobooth chosen (changed by #30 P22: Coming soon shown, but not pickable; by #32 P2: Doodle, Word Chain, Colour Match; by #83: none Coming soon, Doodle pickable)", async () => {
    const ws = await renderRoom(lobby());
    const names = within(activities())
      .getAllByRole("radio")
      .map((b) => b.getAttribute("aria-label"));
    // (Changed by #58: Colour Match live, second; by #62: Suit Yourself live, third, in Word Chain's place; by #66:
    // Dialed In live, fourth; by #73: Stacked live, fifth; by #83: Doodle live, sixth.)
    expect(names).toEqual([
      "Photobooth, Sam's pick", // (you both start on it)
      "Colour Match",
      "Suit Yourself",
      "Dialed In",
      "Stacked",
      "Doodle",
    ]);
    expect(card(/^Photobooth/)).toHaveAttribute("aria-checked", "true");
    // (#83: Doodle is live: picked, it asks the room. A Coming soon one is still shown and not pickable: #30 P22's
    // own test, revamp30.test.tsx, with its own list.)
    expect(card(/^Doodle/)).not.toHaveAttribute("aria-disabled", "true");
    fireEvent.click(card(/^Doodle/));
    expect(sent(ws, "set-activity")).toEqual([{ type: "set-activity", activity: "draw" }]);
  });

  it("P2: clicking the Photobooth when it's already chosen sends nothing", async () => {
    const ws = await renderRoom(lobby());
    fireEvent.click(card(/^Photobooth/));
    expect(sent(ws, "set-activity")).toEqual([]);
  });

  it("P2: under the cameras (changed by #30 P14: the list in its well, not a sideways row)", async () => {
    await renderRoom(lobby());
    // The cameras come before the activities on the page.
    const cameras = screen.getByRole("region", { name: "Booth" });
    expect(
      cameras.compareDocumentPosition(activities()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: "More activities" })).not.toBeInTheDocument();
  });

  it("P2: your partner's choice shows (the room's answer) (changed by #30 P15: each of you has your own pick) (changed by #32 P12: Ready stays; 'Sam is looking at …', its name the shortcut) (changed by #62: Suit Yourself, as Word Chain left the lobby)", async () => {
    const ws = await renderRoom(lobby());
    server(ws, {
      type: "booth",
      booth: lobby({ picks: { host: "photobooth", guest: "suit-yourself" } }),
      by: "guest",
    });
    // Yours is still yours; theirs is named on theirs, and the panel offers to go to it.
    expect(card(/^Photobooth/)).toHaveAttribute("aria-checked", "true");
    expect(card(/^Suit Yourself, Sam's pick/)).toHaveAttribute("aria-checked", "false");
    expect(screen.getByTestId("pick-panel")).toHaveTextContent("You picked");
    expect(screen.getByRole("button", { name: "Ready" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Go to/ })).not.toBeInTheDocument();
    expect(screen.getByTestId("pick-panel")).toHaveTextContent("Sam is looking at Suit Yourself");
    fireEvent.click(screen.getByRole("button", { name: "Suit Yourself" }));
    expect(sent(ws, "set-activity")).toEqual([{ type: "set-activity", activity: "suit-yourself" }]);
    server(ws, {
      type: "booth",
      booth: lobby({ picks: { host: "suit-yourself", guest: "suit-yourself" } }),
      by: "host",
    });
    expect(screen.getByTestId("pick-panel")).toHaveTextContent("You both picked");
  });
});

describe("#20 P3: ready up together", () => {
  it("Ready asks the room for the activity you saw; then 'Waiting for Sam'; Not ready takes it back (changed by #32 W: no '…')", async () => {
    const ws = await renderRoom(lobby());
    fireEvent.click(screen.getByRole("button", { name: "Ready" }));
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: true, activity: "photobooth" });
    server(ws, {
      type: "booth",
      booth: lobby({ ready: { host: true, guest: false } }),
      by: "host",
    });
    expect(screen.getByRole("status", { name: "Ready" })).toHaveTextContent(/^Waiting for Sam$/);
    fireEvent.click(screen.getByRole("button", { name: "Not ready" }));
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: false, activity: "photobooth" });
  });

  it("your partner ready first: 'Sam selected Photobooth' (changed by #32 P11)", async () => {
    const ws = await renderRoom(lobby());
    server(ws, {
      type: "booth",
      booth: lobby({ ready: { host: false, guest: true } }),
      by: "guest",
    });
    expect(screen.getByRole("status", { name: "Ready" })).toHaveTextContent(
      /^Sam selected Photobooth$/,
    );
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

  it("alone: no Ready, just the line about sending the room code (changed by #30, #32 P41)", async () => {
    await renderRoom(lobby(), { alone: true });
    expect(screen.queryByRole("button", { name: "Ready" })).not.toBeInTheDocument();
    expect(screen.getByText("Send your partner the room code to start")).toBeInTheDocument();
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
  it("P5: in the lobby: ← Leave room on the left; Room and the code on the right (changed by #30 P7: one copy button, no Copy link)", async () => {
    await renderRoom(lobby(), { alone: true });
    const bar = topBar();
    expect(within(bar).getByRole("button", { name: "Leave room" })).toBeInTheDocument();
    expect(bar).toHaveTextContent("Room");
    expect(chip()).toHaveTextContent("ABC-DEF");
    expect(within(bar).queryByRole("button", { name: "Copy link" })).not.toBeInTheDocument();
    expect(within(bar).queryByRole("button", { name: /^Copy code/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/\bbooth\b/i)).not.toBeInTheDocument();
  });

  it("P5: the same top bar together in the lobby (changed by #30 P7)", async () => {
    await renderRoom(lobby());
    const bar = topBar();
    expect(within(bar).getByRole("button", { name: "Leave room" })).toBeInTheDocument();
    expect(chip()).toBeInTheDocument();
    expect(within(bar).queryByRole("button", { name: "Copy link" })).not.toBeInTheDocument();
  });

  it("P5: in an activity: the steps in the middle, the same code button on the right (no Copy link) (changed by #30 P7)", async () => {
    await renderRoom(lobby({ step: "layout" }));
    const bar = topBar();
    expect(bar).toHaveTextContent("Room");
    expect(bar).not.toHaveTextContent("Booth");
    expect(within(bar).getByRole("button", { name: "Leave room" })).toBeInTheDocument();
    expect(chip()).toHaveTextContent("ABC-DEF");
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

  it("P6 (changed by #30 P7, #32 P43): in an activity, the link icon copies the room's link; ✓ Link copied for 1.6 s (read aloud as Invite link copied)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await renderRoom(lobby({ step: "layout" }));
    expect(chip()).toHaveTextContent("ABC-DEF");
    await act(async () => {
      fireEvent.click(linkIcon());
    });
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/room/ABCDEF`);
    expect(within(topBar()).getByTestId("copied-tick")).toBeInTheDocument();
    expect(topBar()).toHaveTextContent("Link copied");
    expect(within(topBar()).getByText("Invite link copied")).toHaveClass("sr-only"); // (said to screen readers)
    act(() => vi.advanceTimersByTime(1_599));
    expect(within(topBar()).getByTestId("copied-tick")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(within(topBar()).queryByTestId("copied-tick")).not.toBeInTheDocument();
    expect(chip()).toHaveTextContent("ABC-DEF");
    expect(within(topBar()).queryByText("Invite link copied")).not.toBeInTheDocument();
  });

  it("#32 P43: the code itself copies just the code; ✓ Code copied", async () => {
    await renderRoom(lobby({ step: "layout" }));
    await act(async () => {
      fireEvent.click(chip());
    });
    expect(writeText).toHaveBeenCalledWith("ABC-DEF");
    expect(topBar()).toHaveTextContent("Code copied");
    expect(within(topBar()).getByText("Room code copied")).toHaveClass("sr-only");
  });

  it("P5 (changed by #30 P7, #32 P43): in the lobby, alone, the same link icon copies the room's link", async () => {
    await renderRoom(lobby(), { alone: true });
    await act(async () => {
      fireEvent.click(linkIcon());
    });
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/room/ABCDEF`);
    expect(topBar()).toHaveTextContent("Link copied");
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
  it("in the lobby (alone too): 🎙 📷 on your own video, in that order (changed by #30 P10: no 🖌, the colour is in your tag menu); none on your partner's", async () => {
    await renderRoom(lobby(), { alone: true, camera: true });
    const mine = within(screen.getByTestId("self-tile")).getByTestId("tile-buttons");
    const names = within(mine)
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual(["Unmute", "Turn camera off"]);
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
  it("asks 'Leave room' with the room's line; Stay keeps you in; Leave tells the room (changed by #32 P34: the wording)", async () => {
    const ws = await renderRoom(lobby());
    fireEvent.click(screen.getByRole("button", { name: "Leave room" }));
    const dialog = screen.getByRole("dialog", { name: "Leave room" });
    expect(dialog).toHaveTextContent(
      "Are you sure you want to leave this room? You can come back with the code while the room is open.",
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Stay" }));
    expect(sent(ws, "leave")).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Leave room" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Leave room" })).getByRole("button", {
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

  it("in the lobby, a partner leaving is just 'Waiting…' again (you're back to inviting) (changed by #30: the new words; #32 P41)", async () => {
    const ws = await renderRoom(lobby());
    server(ws, { type: "peer-left", role: "guest" });
    expect(screen.getByTestId("partner-tile")).toHaveTextContent(
      /^Waiting for your partner…Waiting…$/,
    );
    expect(screen.getByText("Send your partner the room code to start")).toBeInTheDocument();
  });
});
