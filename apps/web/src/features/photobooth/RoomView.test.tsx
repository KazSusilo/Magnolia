import { CLOSE_CODES, DEFAULT_BOOTH, type BoothState, type Peer } from "@magnolia/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { FakeSocket, manualTimers, type ServerMessageWithoutClock } from "@/test/fakeSocket";
import { DISPLAY_NAME_KEY } from "./displayName";
import { RoomView } from "./RoomView";

const push = vi.fn();
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace }) }));
vi.mock("@/features/rooms/Turnstile", () => ({
  Turnstile: (props: { onToken: (t: string) => void }) => (
    <button type="button" onClick={() => props.onToken("tok")}>
      pass human check
    </button>
  ),
}));

let check: ReturnType<typeof vi.fn<(code: string, token?: string) => Promise<CheckResult>>>;
const deps = (): Partial<ConnectionDeps> => ({
  check,
  takeJoinPass: () => false,
  createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
});

beforeEach(() => {
  FakeSocket.reset();
  push.mockReset();
  replace.mockReset();
  check = vi.fn(async () => ({ ok: true }) as const);
});

const host: Peer = { role: "host", name: "Alex" };
const guest: Peer = { role: "guest", name: "Sam" };

/** Renders the room and plays the server letting you in (in the lobby, unless `booth` says otherwise). */
async function renderInRoom(
  you: Peer = host,
  peers: Peer[] = [],
  booth: BoothState = DEFAULT_BOOTH,
) {
  render(<RoomView code="ABCDEF" connectionDeps={deps()} />);
  await act(async () => {});
  const ws = FakeSocket.latest();
  act(() => {
    ws.serverOpen();
    ws.serverSend({ type: "welcome", you, peers, maxParticipants: 2, booth });
  });
  return ws;
}

const server = (ws: FakeSocket, msg: ServerMessageWithoutClock) => act(() => ws.serverSend(msg));

describe("RoomView: in the room", () => {
  it("shows the code (in the top bar since #20 P5) and that you're waiting (changed by #30: 'Waiting for your partner…' on the empty tile)", async () => {
    await renderInRoom();
    expect(screen.getByRole("banner")).toContainElement(screen.getByTestId("room-code"));
    expect(screen.getByTestId("room-code")).toHaveTextContent("ABC-DEF");
    expect(screen.getByTestId("room-status")).toHaveTextContent(/waiting for your partner/i);
    // P1: told to screen readers only; on screen, your partner's empty tile says it on its name tag.
    expect(screen.getByTestId("room-status")).toHaveClass("sr-only");
    expect(screen.getByTestId("partner-tile")).toHaveTextContent(
      /^Waiting for your partner…Waiting…$/,
    );
  });

  it("shows your partner when they arrive and when they leave (changed by #30: 'Waiting for your partner…' on the empty tile)", async () => {
    const ws = await renderInRoom();
    server(ws, { type: "peer-joined", peer: guest });
    expect(screen.getByTestId("room-status")).toHaveTextContent("Sam is here!");
    expect(screen.getByTestId("room-status")).toHaveClass("sr-only");
    expect(screen.getByTestId("partner-tile")).toHaveTextContent("Sam");
    expect(screen.getByTestId("partner-tile")).not.toHaveTextContent("Waiting");
    server(ws, { type: "peer-left", role: "guest" });
    expect(screen.getByTestId("room-status")).toHaveTextContent(/waiting/i);
    expect(screen.getByTestId("partner-tile")).toHaveTextContent(
      /^Waiting for your partner…Waiting…$/,
    );
  });

  it("a partner without a name is just 'your partner'", async () => {
    await renderInRoom(host, [{ role: "guest", name: "" }]);
    expect(screen.getByTestId("room-status")).toHaveTextContent("Your partner is here!");
  });

  it("copies the link (changed by #30 P7: the room code is the copy button; #32 P43: its link icon)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    await renderInRoom();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy the invite link" }));
    });
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/room/ABCDEF`);
    const bar = screen.getByRole("banner");
    expect(bar).toHaveTextContent("Link copied");
    expect(within(bar).getByTestId("copied-tick")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Copy link" })).not.toBeInTheDocument();
  });

  describe("#15 P1–P5: your name, on your name tag (changed by #30 P9, P10: the tag opens your tag menu)", () => {
    const yourTag = () => screen.getByRole("button", { name: /edit your name/i });
    const box = () => screen.getByRole("textbox", { name: "Your name" });
    const sentNames = (ws: FakeSocket) =>
      ws.messages.filter((m) => m.type === "set-name").map((m) => (m as { name: string }).name);

    it("P1 (changed by #30 P9): your own tag is a button (alone and together); your partner's isn't; the old line is gone (changed by #32 P8: just your name)", async () => {
      const ws = await renderInRoom();
      // (Looked up each time: the screen is rebuilt when your partner arrives.)
      const tile = () => document.querySelector('section[aria-label="Booth"] [data-role="host"]')!;
      expect(tile()).toContainElement(yourTag());
      expect(yourTag()).toHaveTextContent(/^Alex/);
      server(ws, { type: "peer-joined", peer: guest });
      expect(tile()).toContainElement(yourTag());
      const partnerTile = screen.getByTestId("partner-tile");
      expect(partnerTile.querySelector("button")).toBeNull();
      expect(screen.queryByText(/sees you as/i)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^(edit|add) name$/i })).not.toBeInTheDocument();
    });

    it("P1: with no name, your tag says just 'You'", async () => {
      await renderInRoom({ role: "host", name: "" });
      expect(yourTag()).toHaveTextContent(/^You$/);
    });

    // #15 P5 is not changed by #30: the tag's name starts with the words you see, so voice control ("click You
    // Alex") works (WCAG 2.5.3, label in name).
    it("P5: your tag's accessible name starts with what it shows ('Alex (you)…'; 'You…' with no name) (changed by #32 P8)", async () => {
      await renderInRoom();
      expect(yourTag()).toHaveAccessibleName(/^Alex \(you\)/);
      cleanup();
      FakeSocket.reset();
      await renderInRoom({ role: "host", name: "" });
      expect(yourTag()).toHaveAccessibleName(/^You\b/);
    });

    it("P2, P3 (changed by #30 P10; the tag's text by #32 P8): your tag opens a 'Your name' box with your name selected; it saves as you type, tells the room (cleaned), remembers it; Esc closes it, focus back on your tag", async () => {
      const ws = await renderInRoom(host, [guest]);
      fireEvent.click(yourTag());
      const input = box() as HTMLInputElement;
      expect(input).toHaveValue("Alex");
      expect(input).toHaveFocus();
      expect([input.selectionStart, input.selectionEnd]).toEqual([0, 4]); // typing replaces it
      fireEvent.change(input, { target: { value: " Lex " } });
      expect(sentNames(ws)).toEqual(["Lex"]);
      expect(localStorage.getItem(DISPLAY_NAME_KEY)).toBe("Lex");
      expect(yourTag()).toHaveTextContent(/^Lex/);
      await act(async () => fireEvent.keyDown(box(), { key: "Escape" }));
      expect(screen.queryByRole("textbox", { name: "Your name" })).not.toBeInTheDocument();
      expect(yourTag()).toHaveFocus();
      expect(yourTag()).toHaveTextContent(/^Lex/); // (Esc closes; it doesn't undo)
    });

    it("P2: the box holds at most 24 characters: a 30-character paste is cut to 24, and that's what's sent", async () => {
      const ws = await renderInRoom();
      fireEvent.click(yourTag());
      fireEvent.change(box(), { target: { value: "x".repeat(30) } });
      expect(box()).toHaveValue("x".repeat(24));
      expect(sentNames(ws)).toEqual(["x".repeat(24)]);
    });

    it("P2: an emoji counts as one character (24 emoji fit, not 12)", async () => {
      const ws = await renderInRoom();
      fireEvent.click(yourTag());
      fireEvent.change(box(), { target: { value: "😀".repeat(30) } });
      expect(box()).toHaveValue("😀".repeat(24));
      expect(sentNames(ws)).toEqual(["😀".repeat(24)]);
    });

    it("P2 (#20 P4: the lobby doesn't change when your partner arrives): what you're typing isn't lost (changed by #30 P10: already saved; #32 P8: the tag's text)", async () => {
      const ws = await renderInRoom();
      fireEvent.click(yourTag());
      fireEvent.change(box(), { target: { value: "Lex" } });
      server(ws, { type: "peer-joined", peer: guest });
      expect(box()).toHaveValue("Lex");
      expect(sentNames(ws)).toEqual(["Lex"]);
      expect(yourTag()).toHaveTextContent(/^Lex/);
    });

    it("P2: your partner swapping sides while you type keeps what you typed (changed by #30 P10: already saved; #32 P8: the tag's text)", async () => {
      const ws = await renderInRoom(host, [guest]);
      fireEvent.click(yourTag());
      fireEvent.change(box(), { target: { value: "Lex" } });
      server(ws, { type: "booth", booth: { ...DEFAULT_BOOTH, left: "guest" }, by: "guest" });
      expect(sentNames(ws)).toEqual(["Lex"]);
      expect(yourTag()).toHaveTextContent(/^Lex/);
    });

    it("P2: exactly 24 characters is kept whole", async () => {
      const ws = await renderInRoom();
      fireEvent.click(yourTag());
      fireEvent.change(box(), { target: { value: "y".repeat(24) } });
      expect(box()).toHaveValue("y".repeat(24));
      expect(sentNames(ws)).toEqual(["y".repeat(24)]);
    });

    it("P2: an empty name (or only spaces) is allowed: your tag says 'You'", async () => {
      const ws = await renderInRoom();
      fireEvent.click(yourTag());
      fireEvent.change(box(), { target: { value: "   " } });
      expect(sentNames(ws)).toEqual([""]);
      expect(yourTag()).toHaveTextContent(/^You$/);
    });

    it("P4 (changed by #30 P10: saved as you type; #32 P8: the tag's text): a change that cleans to the same name sends nothing", async () => {
      const ws = await renderInRoom();
      fireEvent.click(yourTag());
      fireEvent.change(box(), { target: { value: " Alex " } });
      expect(sentNames(ws)).toEqual([]);
      expect(yourTag()).toHaveTextContent(/^Alex/);
    });
  });

  it("P6: there's no Refresh room, for the host or the guest, alone or together", async () => {
    const ws = await renderInRoom();
    expect(screen.queryByRole("button", { name: /refresh/i })).not.toBeInTheDocument();
    server(ws, { type: "peer-joined", peer: guest });
    expect(screen.queryByRole("button", { name: /refresh/i })).not.toBeInTheDocument();
    cleanup();
    await renderInRoom(guest, [host]);
    expect(screen.queryByRole("button", { name: /refresh/i })).not.toBeInTheDocument();
  });

  it("shows Reconnecting… after a drop, without leaving the room", async () => {
    const ws = await renderInRoom(host, [guest]);
    act(() => ws.serverClose(1006));
    expect(screen.getByText("Reconnecting…")).toBeInTheDocument();
    expect(screen.getByTestId("room-status")).toHaveTextContent("Sam is here!");
  });

  it("#17 P25 (#20 P8: Leave room): asks first; Stay keeps you in (nothing sent); Leave tells the room and goes to the Photobooth page (changed by #32 P34: titled 'Leave room')", async () => {
    const ws = await renderInRoom(host, [guest]);
    fireEvent.click(screen.getByRole("button", { name: "Leave room" }));
    const ask = screen.getByRole("dialog", { name: "Leave room" });
    expect(within(ask).getByRole("button", { name: "Stay" })).toHaveFocus();
    fireEvent.click(within(ask).getByRole("button", { name: "Stay" }));
    expect(ws.messages.filter((m) => m.type === "leave")).toEqual([]);
    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog", { name: "Leave room" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Leave room" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Leave room" })).getByRole("button", {
        name: "Leave",
      }),
    );
    expect(ws.messages.at(-1)).toEqual({ type: "leave" });
    // (Changed by #58 P14: home, which shows every activity.)
    expect(push).toHaveBeenCalledWith("/");
  });
});

describe("RoomView: before and after", () => {
  it("shows a loading state while opening", () => {
    render(<RoomView code="ABCDEF" connectionDeps={deps()} />);
    expect(screen.getByRole("status")).toHaveTextContent("Opening the room…");
  });

  it("a booth that doesn't exist says so, with ways forward", async () => {
    check.mockResolvedValue({ ok: false, problem: "room-not-found" });
    render(<RoomView code="ABCDEF" connectionDeps={deps()} />);
    await act(async () => {});
    expect(screen.getByRole("heading", { name: "No room here" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Enter a code" })).toHaveAttribute(
      "href",
      "/photobooth?action=join",
    );
    expect(screen.getByRole("link", { name: "Create a new room" })).toBeInTheDocument();
  });

  for (const [problem, heading] of [["room-ended", "This room has ended"]] as const) {
    it(`an old link (${problem}) gets "${heading}"`, async () => {
      check.mockResolvedValue({ ok: false, problem });
      render(<RoomView code="ABCDEF" connectionDeps={deps()} />);
      await act(async () => {});
      expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
    });
  }

  it("a full booth offers Try again", async () => {
    check.mockResolvedValueOnce({ ok: false, problem: "room-full" });
    render(<RoomView code="ABCDEF" connectionDeps={deps()} />);
    await act(async () => {});
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This room is already full. Just switched devices? Wait a minute, then try again.",
    );
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("a busy network asks for the human check on the room page too", async () => {
    check.mockResolvedValueOnce({ ok: false, problem: "challenge-required" });
    render(<RoomView code="ABCDEF" connectionDeps={deps()} />);
    await act(async () => {});
    expect(screen.getByRole("heading", { name: "One quick check" })).toBeInTheDocument();
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "pass human check" })),
    );
    expect(check).toHaveBeenLastCalledWith("ABCDEF", "tok");
  });

  const endings: Array<[number, string]> = [
    [CLOSE_CODES.sessionEnded, "This room has ended"],
    [CLOSE_CODES.replaced, "Open somewhere else"],
    [CLOSE_CODES.roomFull, "Your seat was taken"],
    [CLOSE_CODES.tooManyMessages, "Too much activity"],
  ];
  for (const [code, heading] of endings) {
    it(`closed by the server (${code}) → "${heading}"`, async () => {
      const ws = await renderInRoom();
      act(() => ws.serverClose(code));
      expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
    });
  }

  it("#40 P1: closed because the room has been very busy → says when to come back, with Try again", async () => {
    const ws = await renderInRoom();
    act(() => ws.serverClose(CLOSE_CODES.roomBusy, "Room busy 1200"));
    expect(
      screen.getByRole("heading", { name: "This room has been very busy" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Please come back in 20 minutes.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("'Use it here instead' takes the booth back from the other tab", async () => {
    const ws = await renderInRoom();
    act(() => ws.serverClose(CLOSE_CODES.replaced));
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Use it here instead" })),
    );
    expect(FakeSocket.all).toHaveLength(2);
  });
});

describe("RoomView: the booth screen and the Layout step (tests written before the feature)", () => {
  // (On the Photobooth's Layout step: a new room starts in the lobby since #20.)
  const booth = (over: Partial<BoothState> = {}): BoothState => ({
    ...DEFAULT_BOOTH,
    step: "layout",
    ...over,
  });
  const order = () =>
    [...document.querySelectorAll<HTMLElement>('section[aria-label="Booth"] [data-role]')].map(
      (t) => t.dataset.role,
    );

  it("#20 (was: the big code): alone in the lobby: the code in the top bar, no steps yet, no Swap sides", async () => {
    await renderInRoom();
    expect(screen.getByRole("banner")).toContainElement(screen.getByTestId("room-code"));
    expect(screen.queryByRole("list", { name: "Photobooth steps" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Swap sides" })).not.toBeInTheDocument(); // nobody to swap with
  });

  it("P2: on Layout together: Leave and the code chip in one top row, the steps bar above everything (changed by #30 P24: like the lobby, the videos on top, the list on the left and the panel on the right under them)", async () => {
    await renderInRoom(host, [guest], booth());
    const top = screen.getByRole("banner");
    expect(top).toContainElement(screen.getByRole("button", { name: "Leave room" }));
    expect(top).toContainElement(screen.getByTestId("booth-chip"));
    expect(screen.getByTestId("booth-chip")).toHaveTextContent("ABC-DEF");
    const stepsBar = screen.getByRole("list", { name: "Photobooth steps" });
    expect(stepsBar).toHaveTextContent(/Layout.*Shoot.*Pick.*Style.*Done/); // (#17: Frame → Style)
    expect(screen.getByText("Layout").closest("li")).toHaveAttribute("aria-current", "step");
    // Above everything: in neither the videos, the list nor the panel.
    const cameras = screen.getByTestId("layout-cameras");
    const list = screen.getByTestId("layout-list");
    const panel = screen.getByTestId("layout-panel");
    for (const part of [cameras, list, panel]) expect(part).not.toContainElement(stepsBar);
    expect(cameras).toContainElement(screen.getByRole("region", { name: "Booth" }));
    // The videos first, then the list, then the panel (left to right on a wide screen).
    const follows = (a: Element, b: Element) =>
      !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(cameras, list)).toBe(true);
    expect(follows(list, panel)).toBe(true);
    expect(list).toContainElement(screen.getByRole("radiogroup", { name: "Layout" }));
    expect(panel).toContainElement(screen.getByTestId("layout-preview"));
    expect(panel).toContainElement(screen.getByRole("button", { name: "Select" }));
    // No side panel next to the videos any more.
    expect(screen.queryByRole("region", { name: "Steps" })).not.toBeInTheDocument();
  });

  it("four layouts to choose from (#17), in order, the 4-cut chosen to start; each says just its name (changed by #30 P33: Classic, Grid, 2 cut, Polaroid; the numbers are in the panel)", async () => {
    await renderInRoom(host, [guest], booth());
    const options = [
      ...screen.getByRole("radiogroup", { name: "Layout" }).querySelectorAll('[role="radio"]'),
    ];
    expect(options.map((o) => o.textContent)).toEqual(["Classic", "Grid", "2 cut", "Polaroid"]);
    expect(screen.getByRole("radio", { name: "Classic" })).toHaveAttribute("aria-checked", "true");
  });

  it("choosing one asks the room; the room's answer is what shows (changed by #30 P33: it's your own pick; the card's layout waits until you both agree) (changed by #32 P16: Select stays while you differ)", async () => {
    const ws = await renderInRoom(host, [guest], booth());
    fireEvent.click(screen.getByRole("radio", { name: "Grid" }));
    expect(ws.messages.at(-1)).toEqual({ type: "set-layout", layout: "grid" });
    expect(screen.getByRole("radio", { name: "Classic" })).toHaveAttribute("aria-checked", "true");
    // The room's answer: your pick is the Grid; Sam's is still the 4 cut, so the card's layout is too.
    server(ws, {
      type: "booth",
      booth: booth({ layouts: { host: "grid", guest: "4-cut" } }),
      by: "host",
    });
    expect(screen.getByRole("radio", { name: "Grid" })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("radio", { name: "Classic, Sam's pick" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    // You differ: Select stays, with "Sam is looking at Classic" (Classic a shortcut to it), no Go to button.
    expect(screen.getByRole("button", { name: "Select" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /Go to/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Sam is looking at/)).toHaveTextContent("Sam is looking at Classic");
    expect(screen.getByRole("button", { name: "Classic" })).toBeInTheDocument(); // (the shortcut)
  });

  it("P5: when your partner changes it, you see the change; who made it is told to screen readers only (changed by #30 P33: Sam's pick shows as Sam's; the card's layout changes when Sam picks the same as you)", async () => {
    const ws = await renderInRoom(
      host,
      [guest],
      booth({ layouts: { host: "polaroid", guest: "4-cut" } }),
    );
    expect(screen.getByRole("radio", { name: "Classic, Sam's pick" })).toBeInTheDocument();
    server(ws, {
      type: "booth",
      booth: booth({ layout: "polaroid", layouts: { host: "polaroid", guest: "polaroid" } }),
      by: "guest",
    });
    // Sam came to yours: one Polaroid, no "Sam's pick" left, and Select.
    expect(screen.getByRole("radio", { name: "Polaroid" })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("radio", { name: /Sam's pick/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Select" })).toBeInTheDocument();
    const said = screen.getByRole("status", { name: "Booth changes" });
    expect(said).toHaveTextContent("Sam chose the Polaroid");
    expect(said).toHaveClass("sr-only"); // read aloud, not written on screen
  });

  it("P8: Swap sides appears only on the Shoot step, under the cameras (#17; it was in the panel) (changed by #30 P25: in the controls row under the cameras); it asks the room and the tiles follow", async () => {
    const ws = await renderInRoom(host, [guest], booth());
    expect(screen.queryByRole("button", { name: "Swap sides" })).not.toBeInTheDocument(); // not on Layout
    server(ws, { type: "booth", booth: booth({ step: "shoot" }), by: "guest" });
    expect(order()).toEqual(["host", "guest"]);
    const swap = screen.getByRole("button", { name: "Swap sides" });
    expect(screen.getByTestId("shoot-controls")).toContainElement(swap);
    expect(screen.getByTestId("get-ready-photos")).not.toContainElement(swap);
    fireEvent.click(swap);
    expect(ws.messages.at(-1)).toEqual({ type: "swap-sides" });
    server(ws, { type: "booth", booth: booth({ step: "shoot", left: "guest" }), by: "host" });
    expect(order()).toEqual(["guest", "host"]);
    expect(screen.getByRole("status", { name: "Booth changes" })).toHaveTextContent(
      "You swapped sides",
    );
  });

  it("a guest sees the same order as the host (the room's), not 'me first'", async () => {
    await renderInRoom(guest, [host], booth());
    expect(order()).toEqual(["host", "guest"]);
  });

  it("Ready: you press it, the room confirms, and you wait for your partner (changed by #32 W: 'Waiting for Sam')", async () => {
    const ws = await renderInRoom(host, [guest], booth());
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    // It says which layout you saw (so it can't land on one your partner just switched to).
    expect(ws.messages.at(-1)).toEqual({
      type: "set-ready",
      ready: true,
      layout: "4-cut",
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), // (the host's date: #19 P9)
    });
    server(ws, {
      type: "booth",
      booth: booth({ ready: { host: true, guest: false } }),
      by: "host",
    });
    expect(screen.getByRole("status", { name: "Ready" })).toHaveTextContent("Waiting for Sam"); // announced (#32 W: no "…")
    // Pressed again: not ready any more.
    fireEvent.click(screen.getByRole("button", { name: "Deselect" }));
    expect(ws.messages.at(-1)).toEqual({
      type: "set-ready",
      ready: false,
      layout: "4-cut",
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
  });

  it("your partner is ready first: it says so (changed by #32 P15: 'Sam selected Classic')", async () => {
    const ws = await renderInRoom(host, [guest], booth());
    server(ws, {
      type: "booth",
      booth: booth({ ready: { host: false, guest: true } }),
      by: "guest",
    });
    expect(screen.getByRole("status", { name: "Ready" })).toHaveTextContent("Sam selected Classic"); // announced
  });

  it("both ready: the Shoot step (Get ready, #17) (changed by #30 P25: the title over the cameras), with no Back (changed by #32 P18)", async () => {
    const ws = await renderInRoom(host, [guest], booth());
    server(ws, { type: "booth", booth: booth({ step: "shoot" }), by: "guest" });
    expect(screen.getByText("Shoot").closest("li")).toHaveAttribute("aria-current", "step");
    expect(screen.queryByRole("radiogroup", { name: "Layout" })).not.toBeInTheDocument();
    expect(screen.getByTestId("get-ready-cameras")).toContainElement(
      screen.getByRole("heading", { name: "Get ready" }),
    );
    expect(screen.queryByRole("button", { name: /back/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /back/i })).not.toBeInTheDocument();
    expect(ws.messages.filter((m) => m.type === "step-back")).toEqual([]);
  });

  it("moving to a new step: it's announced, and the keyboard focus goes to the new step's heading", async () => {
    const ws = await renderInRoom(host, [guest], booth());
    screen.getByRole("button", { name: "Select" }).focus();
    server(ws, { type: "booth", booth: booth({ step: "shoot" }), by: "guest" });
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Get ready" }));
    server(ws, { type: "booth", booth: booth({ step: "layout" }), by: "guest" });
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Choose layout" }));
    expect(screen.getByRole("status", { name: "Booth changes" })).toHaveTextContent(
      "Sam went back",
    );
  });

  it("the page always has a main heading, alone or together", async () => {
    const ws = await renderInRoom();
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    server(ws, { type: "peer-joined", peer: guest });
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it("the layouts work like a standard radio group with the keyboard: one Tab stop, arrows move between them", async () => {
    const ws = await renderInRoom(host, [guest], booth());
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1, -1]);
    radios[0]!.focus();
    fireEvent.keyDown(radios[0]!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(radios[1]);
    fireEvent.keyDown(radios[0]!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(radios[3]); // wraps around
    expect(ws.messages.filter((m) => m.type === "set-layout")).toEqual([]);
  });

  it("joining a booth where things were already changed shows that order and step", async () => {
    render(<RoomView code="ABCDEF" connectionDeps={deps()} />);
    await act(async () => {});
    const ws = FakeSocket.latest();
    act(() => {
      ws.serverOpen();
      ws.serverSend({
        type: "welcome",
        you: guest,
        peers: [host],
        maxParticipants: 2,
        booth: booth({ layout: "2-cut", left: "guest", step: "shoot" }),
      });
    });
    expect(screen.getByText("Shoot").closest("li")).toHaveAttribute("aria-current", "step");
    expect(order()).toEqual(["guest", "host"]);
  });
});

describe("#12 P5 / #06 P5 (security): names are shown as text, never as HTML", () => {
  // The spec's `<img src=x onerror=alert(1)>` is 28 characters: past the 24-character limit, so the room would never
  // send it. The same attack cut to fit (21 characters):
  const evil = "<img src=x onerror=1>";

  it("#12 P5 / #06 P5: a partner named <img src=x onerror=1> shows that literal text on their tag, and no img appears", async () => {
    await renderInRoom(host, [{ role: "guest", name: evil }]);
    expect(screen.getByTestId("partner-tile")).toHaveTextContent(evil);
    expect(screen.getByTestId("room-status")).toHaveTextContent(`${evil} is here!`);
    expect(document.querySelector("img")).toBeNull();
  });

  it("#12 P5 / #06 P5: typing <img src=x onerror=alert(1)> as your own name: it's cut to 24 characters and shown as text, no img (changed by #30 P10: typed in the tag menu; #32 P8: just the name)", async () => {
    await renderInRoom();
    fireEvent.click(screen.getByRole("button", { name: /edit your name/i }));
    const box = screen.getByRole("textbox", { name: "Your name" });
    fireEvent.change(box, { target: { value: "<img src=x onerror=alert(1)>" } });
    expect(box).toHaveValue("<img src=x onerror=alert");
    expect(screen.getByRole("button", { name: /edit your name/i })).toHaveTextContent(
      "<img src=x onerror=alert",
    );
    expect(document.querySelector("img")).toBeNull();
  });

  it("#12 P5 / #06 P5: your own name <img src=x onerror=1> shows as text on your tag, alone and together, and no img appears (changed by #30 P9: the tag's new name; #32 P8: just the name)", async () => {
    const ws = await renderInRoom({ role: "host", name: evil });
    expect(screen.getByRole("button", { name: /edit your name/i })).toHaveTextContent(evil);
    expect(document.querySelector("img")).toBeNull();
    server(ws, { type: "peer-joined", peer: { role: "guest", name: evil } }); // the together layout too
    expect(screen.getByRole("button", { name: /edit your name/i })).toHaveTextContent(evil);
    expect(screen.getByTestId("partner-tile")).toHaveTextContent(evil);
    expect(document.querySelector("img")).toBeNull();
  });
});

describe("#12 P15: the Lost connection screen", () => {
  it("#12 P15: after every reconnect attempt fails, 'Lost connection' shows, and Try again reconnects", async () => {
    const timers = manualTimers();
    render(
      <RoomView
        code="ABCDEF"
        connectionDeps={{
          ...deps(),
          setTimer: timers.setTimer,
          clearTimer: timers.clearTimer,
          random: () => 0.5,
          isOnline: () => true,
          watchNetwork: () => () => {},
        }}
      />,
    );
    await act(async () => {});
    let ws = FakeSocket.latest();
    const letIn = () =>
      act(() => {
        ws.serverOpen();
        ws.serverSend({
          type: "welcome",
          you: host,
          peers: [guest],
          maxParticipants: 2,
          booth: DEFAULT_BOOTH,
        });
      });
    letIn();
    // The 8 documented retries (0.5, 1, 2, 4, 8, 10, 10, 10 s), each failing.
    for (const ms of [500, 1000, 2000, 4000, 8000, 10_000, 10_000, 10_000]) {
      act(() => ws.serverClose(1006));
      expect(screen.getByText("Reconnecting…")).toBeInTheDocument();
      await act(async () => timers.run(ms));
      ws = FakeSocket.latest();
    }
    act(() => ws.serverClose(1006)); // the last one fails too
    expect(screen.getByRole("heading", { name: "Lost connection" })).toBeInTheDocument();
    const before = FakeSocket.all.length;

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Try again" })));
    expect(FakeSocket.all.length).toBe(before + 1); // a new connection
    expect(screen.queryByRole("heading", { name: "Lost connection" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Opening the room…"); // shows progress
    ws = FakeSocket.latest();
    letIn();
    expect(screen.getByTestId("room-status")).toHaveTextContent("Sam is here!"); // back in the booth
  });
});

describe("#06 P9: Copy code and Share while you wait alone", () => {
  it("#06 P9 (#20 P6: the code itself copies; changed by #30 P7: it copies the room link; #32 P43: the link icon does): clicking it copies the link; 'Link copied' for 1.6 s, then goes back", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    await renderInRoom();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const chip = screen.getByRole("banner");
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Copy the invite link" }));
      });
      expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/room/ABCDEF`);
      expect(chip).toHaveTextContent("Link copied");
      expect(within(screen.getByRole("banner")).getByText("Invite link copied")).toHaveClass(
        "sr-only",
      );
      act(() => vi.advanceTimersByTime(1599));
      expect(chip).toHaveTextContent("Link copied");
      act(() => vi.advanceTimersByTime(1));
      expect(chip).not.toHaveTextContent("Link copied");
      expect(screen.getByTestId("room-code")).toHaveTextContent("ABC-DEF");
      expect(screen.queryByRole("button", { name: /^Copy code/ })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("#20 P5 (it was #06 P9's Share): no Share button, even on a device with a share sheet", async () => {
    Object.defineProperty(navigator, "share", { value: vi.fn(), configurable: true });
    try {
      await renderInRoom();
      expect(screen.queryByRole("button", { name: "Share" })).not.toBeInTheDocument();
    } finally {
      delete (navigator as { share?: unknown }).share;
    }
  });

  it("#06 P9: without a share sheet (most laptops), there's no Share button", async () => {
    expect("share" in navigator).toBe(false);
    await renderInRoom();
    expect(screen.queryByRole("button", { name: "Share" })).not.toBeInTheDocument();
  });
});
