import { CLOSE_CODES, type Peer, type ServerMessage } from "@magnolia/shared";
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
    ws.serverSend({ type: "welcome", you, peers, maxParticipants: 2 });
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
