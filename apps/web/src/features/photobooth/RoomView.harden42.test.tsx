import { DEFAULT_BOOTH, type BoothState, type Peer } from "@magnolia/shared";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { FakeSocket, type ServerMessageWithoutClock } from "@/test/fakeSocket";
import { FakeStream, asStream } from "@/test/fakeMedia";
import type { PeerLinkOptions } from "@/features/call/peer";
import { RoomView } from "./RoomView";

/** #42: what couples could hit, on screen (tests written from docs/specs/42-couple-hardening.md before the code). */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/features/rooms/Turnstile", () => ({ Turnstile: () => null }));

const host: Peer = { role: "host", name: "Alex" };
const guest: Peer = { role: "guest", name: "Sam" };
let cameras: FakeStream[];
let links: PeerLinkOptions[];
let linkClosed: number;
let streamsSent: unknown[];

beforeEach(() => {
  FakeSocket.reset();
  cameras = [];
  links = [];
  linkClosed = 0;
  streamsSent = [];
  vi.useFakeTimers({ now: 1_000_000 });
  Object.defineProperty(HTMLMediaElement.prototype, "play", {
    value: () => Promise.resolve(),
    configurable: true,
  });
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  vi.useRealTimers();
});

const check = vi.fn(async (): Promise<CheckResult> => ({ ok: true }));
const deps = (): Partial<ConnectionDeps> => ({
  check,
  takeJoinPass: () => false,
  createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
});
const shootDeps = {
  capture: async (_aspect: number, who: "you" | "partner") =>
    new Blob([who], { type: "image/jpeg" }),
  toUrl: () => "blob:x",
  revoke: () => {},
  decode: async () => ({ width: 960, height: 1080 }),
  store: {
    load: async () => [],
    save: async () => {},
    remove: async () => {},
    clear: async () => {},
  },
};
const shoot = (over: Partial<BoothState["shoot"]> = {}): BoothState["shoot"] => ({
  ...DEFAULT_BOOTH.shoot,
  timer: 10,
  oneByOne: false,
  ...over,
});
const booth = (
  over: Partial<BoothState> = {},
  s: Partial<BoothState["shoot"]> = {},
): BoothState => ({
  ...DEFAULT_BOOTH,
  step: "shoot",
  ...over,
  shoot: shoot(s),
});
/** A shoot running: 6 photos, one every 10 s, from `startedAt`. */
const running = (startedAt = Date.now()) =>
  booth({}, { screen: "shooting", run: { startedAt, count: 6, sides: [] } });

async function renderRoom(b: BoothState = booth(), you: Peer = host) {
  render(
    <RoomView
      code="ABCDEF"
      connectionDeps={deps()}
      callDeps={{
        openCamera: async () => {
          const camera = new FakeStream();
          cameras.push(camera);
          return { ok: true, stream: asStream(camera), hasMic: true };
        },
        createLink: (opts: PeerLinkOptions) => {
          links.push(opts);
          return {
            session: opts.session,
            setLocalStream: (s: unknown) => void streamsSent.push(s),
            handle: async () => {},
            close: () => void linkClosed++,
          };
        },
      }}
      shootDeps={shootDeps}
    />,
  );
  await act(async () => {});
  const ws = FakeSocket.latest();
  act(() => {
    ws.serverOpen();
    ws.serverSend({ type: "welcome", you, peers: [guest], maxParticipants: 2, booth: b });
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Turn on camera" }));
  });
  return ws;
}
const server = (ws: FakeSocket, msg: ServerMessageWithoutClock) => act(() => ws.serverSend(msg));
const later = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const sent = (ws: FakeSocket, type: string) => ws.messages.filter((m) => m.type === type);
const cameraOff = () =>
  act(async () => {
    fireEvent.click(screen.getByTestId("camera-toggle"));
  });
/** The browser says the camera stopped by itself (a phone call, unplugged, permission taken away). */
const cameraDies = () =>
  act(async () => {
    cameras.at(-1)!.getVideoTracks()[0]!.endByItself();
  });

describe("#42 P1: a shoot never runs without your camera", () => {
  it("Ready on Get ready, then camera off: your Ready is taken back", async () => {
    const ws = await renderRoom(booth({ ready: { host: true, guest: false } }));
    await cameraOff();
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: false });
  });

  it("1 by 1 between photos: Take photo pressed, then camera off: taken back too", async () => {
    const ws = await renderRoom(
      booth({ ready: { host: true, guest: false } }, { screen: "shooting", oneByOne: true }),
    );
    await cameraOff();
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: false });
  });

  it("not Ready: camera off sends no Ready message", async () => {
    const ws = await renderRoom(booth());
    await cameraOff();
    expect(sent(ws, "set-ready")).toEqual([]);
  });

  it("…and your partner's Ready isn't touched (only yours is taken back)", async () => {
    const ws = await renderRoom(booth({ ready: { host: false, guest: true } }));
    await cameraOff();
    expect(sent(ws, "set-ready")).toEqual([]);
  });
});

describe("#42 P2: your camera stays on during the shoot", () => {
  it("during the countdown your camera button is gone; your mic button stays", async () => {
    await renderRoom(running());
    expect(screen.queryByTestId("camera-toggle")).not.toBeInTheDocument();
    expect(screen.getByTestId("mic-toggle")).toBeInTheDocument();
  });

  it("after Stop it's back", async () => {
    const ws = await renderRoom(running());
    server(ws, {
      type: "booth",
      booth: booth({}, { screen: "shooting", stopped: { by: "host", reason: "stop" } }),
      by: "host",
    });
    expect(screen.getByTestId("camera-toggle")).toBeInTheDocument();
  });

  it("after the last photo it's back (the room hasn't said so yet: the run is over on screen)", async () => {
    await renderRoom(running());
    await later(6 * 10_000 + 1_500);
    expect(screen.getByTestId("camera-toggle")).toBeInTheDocument();
  });

  it("on Get ready (before the countdown) it's there", async () => {
    await renderRoom(booth());
    expect(screen.getByTestId("camera-toggle")).toBeInTheDocument();
  });
});

describe("#42 P4: a camera that dies is noticed", () => {
  it("the camera stops by itself: it's off, and your camera button opens it again (review: the call stays)", async () => {
    const ws = await renderRoom(booth());
    server(ws, {
      type: "signal",
      from: "guest",
      signal: { kind: "media", session: "samsession1", camera: true, mic: false },
    });
    await cameraDies();
    const button = screen.getByTestId("camera-toggle");
    expect(button).toHaveAttribute("aria-pressed", "false");
    // The video connection (and the photos going over it) stays up.
    expect(linkClosed).toBe(0);
    await act(async () => {
      fireEvent.click(button);
    });
    expect(cameras).toHaveLength(2); // a fresh camera…
    expect(streamsSent.at(-1)).toBe(cameras[1]); // …sent on the same call
    expect(screen.getByTestId("camera-toggle")).toHaveAttribute("aria-pressed", "true");
  });

  it("…mid-shoot: the shoot stops (as turning the camera off did)", async () => {
    const ws = await renderRoom(running());
    await cameraDies();
    expect(sent(ws, "stop-shoot")).toEqual([{ type: "stop-shoot", reason: "camera-off" }]);
  });

  it("…and your partner's browser is told your camera is off", async () => {
    const ws = await renderRoom(booth());
    await cameraDies();
    const media = ws.messages.filter(
      (m) => m.type === "signal" && (m as { signal: { kind: string } }).signal.kind === "media",
    ) as Array<{ signal: { camera: boolean } }>;
    expect(media.at(-1)?.signal.camera).toBe(false);
  });
});

describe("#42 P1/P2 review: a shoot that starts anyway with your camera off stops", () => {
  it("your camera off as Sam's Ready lands (the room started the shoot): one Stop, and your camera button is there", async () => {
    const ws = await renderRoom(booth({ ready: { host: true, guest: false } }));
    await cameraOff();
    server(ws, { type: "booth", booth: running(), by: "guest" });
    expect(sent(ws, "stop-shoot")).toEqual([{ type: "stop-shoot", reason: "camera-off" }]);
    expect(screen.getByTestId("camera-toggle")).toBeInTheDocument();
  });
});

describe("#42 P6: Stop is sent once per shoot", () => {
  it("the video link fails mid-shoot: one Stop, not one per screen update (the second review's bug)", async () => {
    const ws = await renderRoom(running());
    server(ws, {
      type: "signal",
      from: "guest",
      signal: { kind: "media", session: "samsession1", camera: true, mic: false },
    });
    await act(async () => links.at(-1)!.onState("failed"));
    for (let i = 0; i < 5; i++) {
      server(ws, { type: "peer-updated", peer: { role: "guest", name: `Sam${i}` } });
      await later(50);
    }
    expect(sent(ws, "stop-shoot")).toEqual([{ type: "stop-shoot", reason: "connection" }]);
  });

  it("the camera dies mid-shoot: one Stop, even as the room's updates keep coming", async () => {
    const startedAt = Date.now();
    const ws = await renderRoom(running(startedAt));
    await cameraDies();
    for (let i = 0; i < 3; i++) {
      server(ws, { type: "booth", booth: running(startedAt), by: "guest" });
      await later(100);
    }
    expect(sent(ws, "stop-shoot")).toHaveLength(1);
  });

  it("the camera dies and then the video link fails, in the same shoot: still one Stop", async () => {
    const ws = await renderRoom(running());
    server(ws, {
      type: "signal",
      from: "guest",
      signal: { kind: "media", session: "samsession1", camera: true, mic: false },
    });
    await cameraDies();
    await act(async () => links.at(-1)!.onState("failed"));
    expect(sent(ws, "stop-shoot")).toHaveLength(1);
  });

  it("after the last photo, a dying camera sends no Stop (the shoot is over)", async () => {
    const ws = await renderRoom(running());
    await later(6 * 10_000 + 1_500);
    await cameraDies();
    expect(sent(ws, "stop-shoot")).toEqual([]);
  });
});

describe("#42 P14: the brake's screen doesn't offer something that won't work", () => {
  it("'Magnolia is very busy today': Enter a code, but no Create a new room", async () => {
    check.mockResolvedValueOnce({ ok: false, problem: "busy-today", retryAfterSeconds: 3600 });
    render(<RoomView code="ABCDEF" connectionDeps={deps()} />);
    await act(async () => {});
    expect(screen.getByText(/Magnolia is very busy today/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Create a new room" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create a new room" })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Enter a code" }) ??
        screen.queryByRole("button", { name: "Enter a code" }),
    ).toBeInTheDocument();
  });

  it("…other failures still offer Create a new room", async () => {
    check.mockResolvedValueOnce({ ok: false, problem: "room-not-found" });
    render(<RoomView code="ABCDEF" connectionDeps={deps()} />);
    await act(async () => {});
    expect(
      screen.queryByRole("link", { name: "Create a new room" }) ??
        screen.queryByRole("button", { name: "Create a new room" }),
    ).toBeInTheDocument();
  });
});

describe("#42 P3: phones have mic and camera controls everywhere (option A: on your tile)", () => {
  // (jsdom has no screen sizes: the classes say what a phone shows. The browser test checks a real phone screen.)
  const buttons = () =>
    screen.getByTestId("self-tile").querySelector('[data-testid="tile-buttons"]')!;

  it.each([
    ["Layout", () => booth({ step: "layout" })],
    ["Get ready", () => booth()],
    ["the shoot", () => running()],
  ])("on %s your buttons show on phones too (top right of your tile)", async (_where, b) => {
    await renderRoom(b());
    expect(buttons()).not.toHaveClass("hidden");
    expect(buttons()).toHaveClass("max-sm:top-2");
  });

  it("in the lobby they stay in your tag's menu on phones (as now)", async () => {
    await renderRoom(booth({ step: "lobby" }));
    expect(buttons()).toHaveClass("hidden");
  });
});

describe("#48 P7: Ready waits for the video", () => {
  const partnerCamera = (ws: FakeSocket) =>
    server(ws, {
      type: "signal",
      from: "guest",
      signal: { kind: "media", session: "samsession1", camera: true, mic: false },
    });
  const ready = () => screen.getByRole("button", { name: "Ready" });
  const waiting = () => screen.queryByText("Waiting for the video to connect…");

  it("your camera on, the video still connecting: Ready greyed, and it says why", async () => {
    const ws = await renderRoom(booth());
    partnerCamera(ws);
    act(() => links.at(-1)!.onState("connecting"));
    expect(ready()).toBeDisabled();
    expect(waiting()).toBeInTheDocument();
  });

  it("pressable the moment the video (and its photo channel) connects", async () => {
    const ws = await renderRoom(booth());
    partnerCamera(ws);
    act(() => {
      links.at(-1)!.onState("connected");
      links.at(-1)!.onChannel?.({} as RTCDataChannel);
    });
    expect(ready()).toBeEnabled();
    expect(waiting()).not.toBeInTheDocument();
  });

  it("connected but the photo channel not open yet: still waiting", async () => {
    const ws = await renderRoom(booth());
    partnerCamera(ws);
    act(() => links.at(-1)!.onState("connected"));
    expect(ready()).toBeDisabled();
  });

  it("greyed again if the video drops", async () => {
    const ws = await renderRoom(booth());
    partnerCamera(ws);
    act(() => {
      links.at(-1)!.onState("connected");
      links.at(-1)!.onChannel?.({} as RTCDataChannel);
    });
    act(() => links.at(-1)!.onState("connecting"));
    expect(ready()).toBeDisabled();
    expect(waiting()).toBeInTheDocument();
  });

  it("your camera off says that instead (as before)", async () => {
    await renderRoom(booth());
    await cameraOff();
    expect(screen.getByText("Turn on your camera to take photos")).toBeInTheDocument();
    expect(waiting()).not.toBeInTheDocument();
  });
});
