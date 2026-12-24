import { DEFAULT_BOOTH, WHITE_PAPER, type BoothState, type Peer } from "@magnolia/shared";
import { act, render, screen, within } from "@testing-library/react";
import { Brush } from "lucide-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerLinkOptions } from "@/features/call/peer";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { RoomView } from "@/features/photobooth/RoomView";
import { FakeSocket } from "@/test/fakeSocket";
import { FakeStream, asStream } from "@/test/fakeMedia";
import type { CreateDoodle } from "./DoodleStep";
import type { DoodleSyncLike, DoodleView, PageEngineLike } from "./types";

/**
 * #80 part 1: Doodle's screen in the room (P1, P2): the step `draw` shows it, with the glass bar's "Doodle" pill,
 * the real camera tiles, and the sync and engine made for this room, seat and page (the plug-in point the real
 * ones go into). And the lobby's Doodle, pickable behind the preview switch.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/features/rooms/Turnstile", () => ({ Turnstile: () => null }));

const host: Peer = { role: "host", name: "Alex" };
const guest: Peer = { role: "guest", name: "Sam" };

// (jsdom lays nothing out: the room's main area is 1216 × 674, as at 1280 × 800.)
const realRect = Element.prototype.getBoundingClientRect;
beforeEach(() => {
  FakeSocket.reset();
  localStorage.clear();
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const [w, h] = this.matches("[data-testid='doodle']") ? [1216, 674] : [0, 0];
    return { left: 0, top: 0, width: w, height: h, right: w, bottom: h, x: 0, y: 0 } as DOMRect;
  };
});
afterEach(() => {
  Element.prototype.getBoundingClientRect = realRect;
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

const drawing = (page = 41, over: Partial<BoothState> = {}): BoothState => ({
  ...DEFAULT_BOOTH,
  colours: { host: "pink", guest: "blue" },
  names: { host: "Alex", guest: "Sam" },
  activity: "draw",
  picks: { host: "draw", guest: "draw" },
  step: "draw",
  doodle: { page, screen: "draw" },
  ...over,
});

function parts() {
  const view: DoodleView = {
    page: 41,
    paper: WHITE_PAPER,
    base: null,
    baseKey: 0,
    entries: [],
    flattenUpTo: 0,
    live: [],
    pointer: null,
    status: "connecting",
    cutOff: false,
    waitingFull: false,
    pixelsFull: false,
    canUndo: false,
    canRedo: false,
    requests: {
      clear: { mine: false, theirs: false },
      paper: { mine: null, theirs: null },
      ready: true,
    },
    agreed: null,
  };
  const sync: DoodleSyncLike = {
    getView: () => view,
    subscribe: () => () => {},
    startStroke: vi.fn(),
    addPoint: vi.fn(),
    endStroke: vi.fn(),
    dropStroke: vi.fn(),
    pointer: vi.fn(),
    undo: vi.fn((): number | null => null),
    undoNext: vi.fn((): number | null => null),
    redo: vi.fn(),
    pixels: vi.fn(() => "ok" as const),
    badPixels: vi.fn(),
    retry: vi.fn(),
    drawWithThem: vi.fn(),
    setPagePicture: vi.fn(),
    flattened: vi.fn(),
    request: vi.fn(() => "ok" as const),
    agree: vi.fn(),
    notNow: vi.fn(),
    cancel: vi.fn(),
    stats: vi.fn(() => ({
      actions: { host: 0, guest: 0 },
      pictures: { host: 0, guest: 0 },
      clears: 0,
      paper: WHITE_PAPER,
    })),
    destroy: vi.fn(),
  };
  const engine: PageEngineLike = {
    update: async () => {},
    drawTo: () => {},
    drawingPng: async () => new Blob(),
    savePng: async () => new Blob(),
    drawingPixels: () => new Uint8ClampedArray(1600 * 1200 * 4),
    seenColourAt: () => "#ffffff",
    liftPng: async () => new Uint8Array(0),
  };
  return { sync, engine };
}

async function renderRoom(b: BoothState, createDoodle: CreateDoodle, me: Peer = host) {
  render(
    <RoomView
      code="ABCDEF"
      connectionDeps={deps()}
      callDeps={callDeps}
      createDoodle={createDoodle}
    />,
  );
  await act(async () => {});
  const ws = FakeSocket.latest();
  act(() => {
    ws.serverOpen();
    ws.serverSend({
      type: "welcome",
      you: me,
      peers: [me.role === "host" ? guest : host],
      maxParticipants: 2,
      booth: b,
    });
  });
  return ws;
}
const update = (ws: FakeSocket, b: BoothState) =>
  act(() => ws.serverSend({ type: "booth", booth: b, by: "guest" }));

describe("P1, P2: the room's Doodle step", () => {
  it("the glass bar shows the Doodle pill (no steps bar), the screen and the page, with the real camera tiles", async () => {
    const made = parts();
    const create = vi.fn<CreateDoodle>(() => made);
    await renderRoom(drawing(), create);
    expect(await screen.findByLabelText("The page you both draw on")).toBeInTheDocument();
    const bar = screen.getByRole("banner");
    expect(bar).toHaveTextContent("Doodle");
    expect(screen.queryByRole("list", { name: "Photobooth steps" })).toBeNull();
    expect(within(bar).getByText("Doodle")).toHaveClass("rounded-full");
    expect(screen.getByRole("heading", { level: 1, name: "Doodle" })).toBeInTheDocument();
    // The real call tiles, in the left column (yours on top).
    const you = screen.getByTestId("doodle-camera-you");
    const partner = screen.getByTestId("doodle-camera-partner");
    expect(you.querySelector("figure, [data-testid], video")).not.toBeNull();
    expect(partner).toHaveTextContent("Sam");
  });

  it("the sync and engine are made for this room, your seat and the room's page number", async () => {
    const create = vi.fn<CreateDoodle>(() => parts());
    await renderRoom(drawing(41), create, guest);
    await screen.findByLabelText("The page you both draw on");
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]![0]).toMatchObject({ code: "ABCDEF", you: "guest", page: 41 });
  });

  it("a new page number makes a new sync (the old one destroyed); leaving the step destroys it", async () => {
    const first = parts();
    const second = parts();
    const create = vi.fn<CreateDoodle>().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const ws = await renderRoom(drawing(41), create);
    await screen.findByLabelText("The page you both draw on");
    update(ws, drawing(42));
    await act(async () => {});
    expect(first.sync.destroy).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1]![0]).toMatchObject({ page: 42 });
    update(ws, { ...drawing(42), step: "lobby", doodle: null });
    await act(async () => {});
    expect(second.sync.destroy).toHaveBeenCalledTimes(1);
    expect(screen.queryByLabelText("The page you both draw on")).toBeNull();
  });

  it("Doodle never asks for the camera or mic itself: nothing from the screen opens one", async () => {
    const openCamera = vi.fn(callDeps.openCamera);
    render(
      <RoomView
        code="ABCDEF"
        connectionDeps={deps()}
        callDeps={{ ...callDeps, openCamera }}
        createDoodle={() => parts()}
      />,
    );
    await act(async () => {});
    const ws = FakeSocket.latest();
    act(() => {
      ws.serverOpen();
      ws.serverSend({
        type: "welcome",
        you: host,
        peers: [guest],
        maxParticipants: 2,
        booth: drawing(),
      });
    });
    await screen.findByLabelText("The page you both draw on");
    expect(openCamera).not.toHaveBeenCalled();
  });
});

describe("P1: the lobby's Doodle, behind the preview switch (until #83: live since)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });
  async function lobbyList(preview: string) {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_PREVIEW_ACTIVITIES", preview);
    return (await import("@/features/activities/activities")).LOBBY_ACTIVITIES;
  }

  // (#83: Doodle is live, so the switch changes nothing: choosable either way, never shown as a preview.)
  it("switched on (draw): Doodle is choosable in the lobby, in Co-op, with the brush (live since #83: not a preview)", async () => {
    const d = (await lobbyList("draw")).find((a) => a.id === "draw")!;
    expect(d).toMatchObject({ name: "Doodle", available: true, preview: false, group: "make" });
    expect(d.icon).toBe(Brush);
  });

  it("switched off: choosable all the same (live since #83; it was Coming soon until part 3)", async () => {
    expect((await lobbyList("")).find((a) => a.id === "draw")).toMatchObject({
      available: true,
      preview: false,
    });
  });
});
