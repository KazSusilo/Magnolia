import { DEFAULT_BOOTH, type BoothState, type Peer } from "@magnolia/shared";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerLinkOptions } from "@/features/call/peer";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { FakeDataChannel } from "@/test/fakeDataChannel";
import { FakeSocket } from "@/test/fakeSocket";
import { FakeStream, asStream } from "@/test/fakeMedia";
import { RoomView } from "./RoomView";

/**
 * #20 P18–P20 the cursors, on the room page (tests written from docs/specs/20-lobby.md before the code). Your
 * partner's end of the direct connection is played by hand.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/features/rooms/Turnstile", () => ({ Turnstile: () => null }));

const host: Peer = { role: "host", name: "Alex" };
const guest: Peer = { role: "guest", name: "Sam" };
let links: PeerLinkOptions[];

beforeEach(() => {
  FakeSocket.reset();
  links = [];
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
  createLink: (opts: PeerLinkOptions) => {
    links.push(opts);
    return {
      session: opts.session,
      setLocalStream: () => {},
      handle: async () => {},
      close: () => {},
    };
  },
};
const booth = (over: Partial<BoothState> = {}): BoothState => ({
  ...DEFAULT_BOOTH,
  colours: { host: "violet", guest: "teal" },
  ...over,
});

/** In the room with Sam, both cameras on, the direct connection's cursor channel open. */
async function connected(b = booth()) {
  render(<RoomView code="ABCDEF" connectionDeps={deps()} callDeps={callDeps} />);
  await act(async () => {});
  const ws = FakeSocket.latest();
  act(() => {
    ws.serverOpen();
    ws.serverSend({ type: "welcome", you: host, peers: [guest], maxParticipants: 2, booth: b });
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Turn on camera" }));
  });
  act(() =>
    ws.serverSend({
      type: "signal",
      from: "guest",
      signal: { kind: "media", session: "samsession1", camera: true, mic: false },
    }),
  );
  const channel = new FakeDataChannel();
  await act(async () => links.at(-1)!.onCursorChannel?.(channel as unknown as RTCDataChannel));
  return { ws, channel };
}
const page = () => screen.getByTestId("room-page");
const partnerCursor = () => screen.queryByTestId("partner-cursor");

describe("#20 P18: your own cursor, in your colour", () => {
  it("over the room page your pointer is an arrow in your colour (Violet)", async () => {
    await connected();
    expect(decodeURIComponent(page().style.cursor)).toContain("#a78bfa");
  });

  it("it follows your colour when you change it", async () => {
    const { ws } = await connected();
    act(() =>
      ws.serverSend({
        type: "booth",
        booth: booth({ colours: { host: "red", guest: "teal" } }),
        by: "host",
      }),
    );
    expect(decodeURIComponent(page().style.cursor)).toContain("#ef4444");
  });
});

describe("#20 P19, P20: your partner's cursor", () => {
  it("a position from Sam shows an arrow in Sam's colour (the room's, Teal), with no name", async () => {
    const { channel } = await connected();
    act(() => channel.receive(JSON.stringify({ t: "move", x: 0.25, y: 0.5 })));
    const arrow = partnerCursor()!;
    expect(arrow).toBeInTheDocument();
    expect(arrow.innerHTML).toContain("#14b8a6");
    expect(arrow).not.toHaveTextContent("Sam");
    expect(arrow).toHaveStyle({ left: "25%", top: "50%" });
    expect(arrow).toHaveAttribute("aria-hidden", "true");
  });

  it("attack: a colour in the message is never used (only the room's colour for Sam)", async () => {
    const { channel } = await connected();
    act(() => channel.receive(JSON.stringify({ t: "move", x: 0.5, y: 0.5, colour: "#ff0000" })));
    expect(partnerCursor()).toBeNull();
    act(() => channel.receive(JSON.stringify({ t: "move", x: 0.5, y: 0.5 })));
    expect(partnerCursor()!.innerHTML).not.toContain("#ff0000");
  });

  it("it fades 3 s after Sam stops moving", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const { channel } = await connected();
    act(() => channel.receive(JSON.stringify({ t: "move", x: 0.5, y: 0.5 })));
    act(() => vi.advanceTimersByTime(3_000));
    expect(partnerCursor()).toBeNull();
  });

  it("your moves (a mouse) are sent to Sam as shares of the page", async () => {
    const { channel } = await connected();
    vi.spyOn(page(), "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width: 1000,
      height: 500,
      right: 1000,
      bottom: 500,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    fireEvent.pointerMove(page(), { clientX: 250, clientY: 250, pointerType: "mouse" });
    expect(channel.texts.at(-1)).toEqual({ t: "move", x: 0.25, y: 0.5 });
    fireEvent.pointerLeave(page(), { pointerType: "mouse" });
    expect(channel.texts.at(-1)).toEqual({ t: "out" });
  });

  it("a touch sends nothing", async () => {
    const { channel } = await connected();
    fireEvent.pointerMove(page(), { clientX: 10, clientY: 10, pointerType: "touch" });
    expect(channel.texts).toEqual([]);
  });

  it("Sam leaving the room hides it", async () => {
    const { ws, channel } = await connected();
    act(() => channel.receive(JSON.stringify({ t: "move", x: 0.5, y: 0.5 })));
    act(() => ws.serverSend({ type: "peer-left", role: "guest" }));
    expect(partnerCursor()).toBeNull();
  });

  it("the cursor channel is never the photo channel (photos and cursors don't mix)", async () => {
    await connected();
    expect(links.at(-1)!.onCursorChannel).toBeTypeOf("function");
    expect(links.at(-1)!.onCursorChannel).not.toBe(links.at(-1)!.onChannel);
  });
});
