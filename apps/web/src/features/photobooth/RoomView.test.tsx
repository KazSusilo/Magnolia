import { CLOSE_CODES, DEFAULT_BOOTH, type Peer, type ServerMessage } from "@magnolia/shared";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { FakeSocket } from "@/test/fakeSocket";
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

/** Renders the room and plays the server letting you in. */
async function renderInRoom(you: Peer = host, peers: Peer[] = []) {
  render(<RoomView code="ABCDEF" connectionDeps={deps()} />);
  await act(async () => {});
  const ws = FakeSocket.latest();
  act(() => {
    ws.serverOpen();
    ws.serverSend({ type: "welcome", you, peers, maxParticipants: 2, booth: DEFAULT_BOOTH });
  });
  return ws;
}

const server = (ws: FakeSocket, msg: ServerMessage) => act(() => ws.serverSend(msg));

describe("RoomView: in the room", () => {
  it("shows the code, the share link, and that you're waiting", async () => {
    await renderInRoom();
    expect(screen.getByTestId("room-code")).toHaveTextContent("ABC-DEF");
    expect(screen.getByText(`${window.location.origin}/photobooth/ABCDEF`)).toBeInTheDocument();
    expect(screen.getByTestId("room-status")).toHaveTextContent(/waiting for your partner/i);
  });

  it("shows your partner when they arrive and when they leave", async () => {
    const ws = await renderInRoom();
    server(ws, { type: "peer-joined", peer: guest });
    expect(screen.getByTestId("room-status")).toHaveTextContent("Sam is here!");
    expect(screen.getByTestId("partner-tile")).toHaveTextContent("Sam");
    server(ws, { type: "peer-left", role: "guest" });
    expect(screen.getByTestId("room-status")).toHaveTextContent(/waiting/i);
  });

  it("a partner without a name is just 'your partner'", async () => {
    await renderInRoom(host, [{ role: "guest", name: "" }]);
    expect(screen.getByTestId("room-status")).toHaveTextContent("Your partner is here!");
  });

  it("copies the link", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    await renderInRoom();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    });
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/photobooth/ABCDEF`);
    expect(screen.getByRole("button", { name: "Copied!" })).toBeInTheDocument();
  });

  it("changing your name saves it and tells the room", async () => {
    const ws = await renderInRoom();
    fireEvent.click(screen.getByRole("button", { name: /add name/i }));
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: " Lex " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(localStorage.getItem(DISPLAY_NAME_KEY)).toBe("Lex");
    expect(screen.getByText("You (Lex)")).toBeInTheDocument();
    expect(ws.messages.at(-1)).toEqual({ type: "set-name", name: "Lex" });
  });

  it("the host can Refresh room after confirming; the guest doesn't see the button", async () => {
    const ws = await renderInRoom(host, [guest]);
    fireEvent.click(screen.getByRole("button", { name: "Refresh room" }));
    expect(screen.getByText(/including Sam/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Refresh room" }).at(-1)!);
    expect(ws.messages.at(-1)).toEqual({ type: "refresh-room" });
  });

  it("cancelling the Refresh pop-up sends nothing", async () => {
    const ws = await renderInRoom();
    fireEvent.click(screen.getByRole("button", { name: "Refresh room" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(ws.messages.some((m) => m.type === "refresh-room")).toBe(false);
  });

  it("guests don't get Refresh room", async () => {
    await renderInRoom(guest, [host]);
    expect(screen.queryByRole("button", { name: "Refresh room" })).not.toBeInTheDocument();
  });

  it("after a refresh, moves to the new code", async () => {
    const ws = await renderInRoom();
    server(ws, { type: "room-moved", code: "GHJKLM", seatKey: "n".repeat(43) });
    expect(replace).toHaveBeenCalledWith("/photobooth/GHJKLM");
  });

  it("shows Reconnecting… after a drop, without leaving the room", async () => {
    const ws = await renderInRoom(host, [guest]);
    act(() => ws.serverClose(1006));
    expect(screen.getByText("Reconnecting…")).toBeInTheDocument();
    expect(screen.getByTestId("room-status")).toHaveTextContent("Sam is here!");
  });

  it("Leave booth tells the room and goes back to the lobby", async () => {
    const ws = await renderInRoom();
    fireEvent.click(screen.getByRole("button", { name: "Leave booth" }));
    expect(ws.messages.at(-1)).toEqual({ type: "leave" });
    expect(push).toHaveBeenCalledWith("/photobooth");
  });
});

describe("RoomView: before and after", () => {
  it("shows a loading state while opening", () => {
    render(<RoomView code="ABCDEF" connectionDeps={deps()} />);
    expect(screen.getByRole("status")).toHaveTextContent("Opening the booth…");
  });

  it("a booth that doesn't exist says so, with ways forward", async () => {
    check.mockResolvedValue({ ok: false, problem: "room-not-found" });
    render(<RoomView code="ABCDEF" connectionDeps={deps()} />);
    await act(async () => {});
    expect(screen.getByRole("heading", { name: "No booth here" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Enter a code" })).toHaveAttribute(
      "href",
      "/photobooth?action=join",
    );
    expect(screen.getByRole("link", { name: "Create a new booth" })).toBeInTheDocument();
  });

  for (const [problem, heading] of [
    ["room-refreshed", "This booth was refreshed"],
    ["room-ended", "This booth has ended"],
  ] as const) {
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
      "This booth is already full. Just switched devices? Wait a minute, then try again.",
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
    [CLOSE_CODES.removed, "The host refreshed this booth"],
    [CLOSE_CODES.sessionEnded, "This booth has ended"],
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

  it("'Use it here instead' takes the booth back from the other tab", async () => {
    const ws = await renderInRoom();
    act(() => ws.serverClose(CLOSE_CODES.replaced));
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Use it here instead" })),
    );
    expect(FakeSocket.all).toHaveLength(2);
  });
});

describe("RoomView: the Layout step (tests written before the feature)", () => {
  const order = () =>
    [...document.querySelectorAll<HTMLElement>('section[aria-label="Booth"] [data-role]')].map(
      (t) => t.dataset.role,
    );

  it("a steps bar: Layout now; Shoot, Pick, Frame and Done shown but not available yet", async () => {
    await renderInRoom();
    const steps = screen.getByRole("list", { name: "Photobooth steps" });
    expect(steps).toHaveTextContent(/Layout.*Shoot.*Pick.*Frame.*Done/);
    expect(screen.getByText("Layout").closest("li")).toHaveAttribute("aria-current", "step");
    for (const later of ["Shoot", "Pick", "Frame", "Done"]) {
      expect(screen.getByText(later).closest("li")).not.toHaveAttribute("aria-current");
    }
  });

  it("five layouts to choose from, the classic strip chosen to start", async () => {
    await renderInRoom();
    const group = screen.getByRole("radiogroup", { name: "Strip layout" });
    const options = [...group.querySelectorAll('[role="radio"]')].map((o) => o.textContent);
    expect(options).toEqual([
      expect.stringContaining("Classic strip"),
      expect.stringContaining("Grid"),
      expect.stringContaining("Short strip"),
      expect.stringContaining("2-cut"),
      expect.stringContaining("Single photo"),
    ]);
    expect(screen.getByRole("radio", { name: /Classic strip/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("choosing one asks the room (works before your partner arrives); the room's answer is what shows", async () => {
    const ws = await renderInRoom();
    fireEvent.click(screen.getByRole("radio", { name: /Grid/ }));
    expect(ws.messages.at(-1)).toEqual({ type: "set-layout", layout: "grid-2x2" });
    // Not shown as chosen until the room confirms (so both screens always agree).
    expect(screen.getByRole("radio", { name: /Classic strip/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    server(ws, { type: "booth", booth: { layout: "grid-2x2", left: "host" }, by: "host" });
    expect(screen.getByRole("radio", { name: /Grid/ })).toHaveAttribute("aria-checked", "true");
  });

  it("when your partner changes it, you see the change and who made it", async () => {
    const ws = await renderInRoom(host, [guest]);
    server(ws, { type: "booth", booth: { layout: "strip-2", left: "host" }, by: "guest" });
    expect(screen.getByRole("radio", { name: /2-cut/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("status", { name: "Booth changes" })).toHaveTextContent(
      "Sam chose the 2-cut",
    );
  });

  it("host on the left to start; Swap sides asks the room, and the tiles follow its answer", async () => {
    const ws = await renderInRoom(host, [guest]);
    expect(order()).toEqual(["host", "guest"]);
    fireEvent.click(screen.getByRole("button", { name: "Swap sides" }));
    expect(ws.messages.at(-1)).toEqual({ type: "swap-sides" });
    server(ws, { type: "booth", booth: { layout: "strip-4", left: "guest" }, by: "host" });
    expect(order()).toEqual(["guest", "host"]);
  });

  it("a guest sees the same order as the host (the room's), not 'me first'", async () => {
    const ws = await renderInRoom(guest, [host]);
    expect(order()).toEqual(["host", "guest"]);
    server(ws, { type: "booth", booth: { layout: "strip-4", left: "guest" }, by: "guest" });
    expect(order()).toEqual(["guest", "host"]);
    expect(screen.getByRole("status", { name: "Booth changes" })).toHaveTextContent(
      "You swapped sides",
    );
  });

  it("Swap sides waits for your partner (there's nobody to swap with yet)", async () => {
    const ws = await renderInRoom();
    expect(screen.getByRole("button", { name: "Swap sides" })).toBeDisabled();
    server(ws, { type: "peer-joined", peer: guest });
    expect(screen.getByRole("button", { name: "Swap sides" })).toBeEnabled();
  });

  it("the layouts work like a standard radio group with the keyboard: one Tab stop, arrows move between them", async () => {
    const ws = await renderInRoom();
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1, -1, -1]); // only the chosen one
    radios[0]!.focus();
    fireEvent.keyDown(radios[0]!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(radios[1]);
    fireEvent.keyDown(radios[1]!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(radios[0]);
    fireEvent.keyDown(radios[0]!, { key: "ArrowLeft" }); // wraps around
    expect(document.activeElement).toBe(radios[4]);
    // Moving doesn't choose (each choice is a change for both of you); Enter or Space does.
    expect(ws.messages.filter((m) => m.type === "set-layout")).toEqual([]);
    fireEvent.click(radios[4]!);
    expect(ws.messages.at(-1)).toEqual({ type: "set-layout", layout: "single" });
  });

  it("joining a booth where the layout was already changed shows that layout and order", async () => {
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
        booth: { layout: "single", left: "guest" },
      });
    });
    expect(screen.getByRole("radio", { name: /Single photo/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(order()).toEqual(["guest", "host"]);
  });
});
