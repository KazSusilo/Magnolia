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
import { resetRoomStats } from "@/features/rooms/roomStats";
import { resetAnalytics, startAnalytics } from "@/lib/analytics";
import type { DoodleSyncLike, DoodleView, PageEngineLike } from "./types";

/**
 * #83 (#80 P21, P24, P28): Doodle's Finish and last look joined to the room: the buttons send the room's Readys, the
 * room's Readys and screen show on the page and the last look, and the host's stats know where Doodle's counts are.
 * (The harness is DoodleRoom80.test.tsx's.)
 *
 * (Was: #80 part 1: Doodle's screen in the room (P1, P2): the step `draw` shows it, with the glass bar's "Doodle" pill,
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

// (jsdom has no picture addresses: a stand-in.)
beforeEach(() => {
  Object.assign(URL, { createObjectURL: vi.fn(() => "blob:look"), revokeObjectURL: vi.fn() });
});

const readies = (ws: FakeSocket) =>
  ws.messages.filter((m) => (m as { type?: string }).type === "set-ready");

describe("#83: Finish and the last look, joined to the room", () => {
  it("Finish sends the room's Ready for it; the room's Ready shows lilac \"Not yet\" and the waiting line", async () => {
    const ws = await renderRoom(drawing(), () => parts());
    const finish = await screen.findByRole("button", { name: "Finish" });
    expect(finish).toBeEnabled();
    act(() => finish.click());
    expect(readies(ws).at(-1)).toMatchObject({ type: "set-ready", ready: true, doodle: "finish" });
    update(ws, drawing(41, { ready: { host: true, guest: false } }));
    expect(screen.getByRole("button", { name: "Not yet" })).toBeInTheDocument();
    expect(screen.getByText(/Waiting for Sam to agree to finish/)).toBeInTheDocument();
  });

  it('your partner\'s Finish: "Sam wants to finish"; Not now sends ready false for it', async () => {
    const ws = await renderRoom(drawing(41, { ready: { host: false, guest: true } }), () =>
      parts(),
    );
    expect(await screen.findByText("Sam wants to finish")).toBeInTheDocument();
    act(() => screen.getByRole("button", { name: "Not now" }).click());
    expect(readies(ws).at(-1)).toMatchObject({ ready: false, doodle: "finish" });
  });

  it("the room's last look: Your Doodle, the same sync kept; Keep drawing and Lobby send its Readys; your partner's pick and the clash show", async () => {
    const made = parts();
    const create = vi.fn<CreateDoodle>(() => made);
    const ws = await renderRoom(drawing(), create);
    await screen.findByLabelText("The page you both draw on");
    update(ws, drawing(41, { doodle: { page: 41, screen: "done" } }));
    expect(await screen.findByRole("heading", { name: "Your Doodle" })).toBeInTheDocument();
    expect(create).toHaveBeenCalledTimes(1);
    expect(made.sync.destroy).not.toHaveBeenCalled();
    act(() => screen.getByRole("button", { name: "Keep drawing" }).click());
    expect(readies(ws).at(-1)).toMatchObject({ ready: true, doodle: "keep" });
    update(
      ws,
      drawing(41, {
        doodle: { page: 41, screen: "done" },
        ready: { host: false, guest: true },
        choice: "lobby",
      }),
    );
    expect(screen.getByText("Sam wants to go back to the lobby")).toBeInTheDocument();
    act(() => screen.getByRole("button", { name: "Not now" }).click());
    expect(readies(ws).at(-1)).toMatchObject({ ready: false, doodle: "lobby" });
    update(ws, drawing(41, { doodle: { page: 41, screen: "done" }, clash: true }));
    expect(screen.getByText("You both need to pick the same one")).toBeInTheDocument();
    // Keep drawing agreed: the page again, the same sync.
    update(ws, drawing(41));
    expect(await screen.findByLabelText("The page you both draw on")).toBeInTheDocument();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("the host's stats read Doodle's counts at the last look (doodle_done); the guest's don't send it", async () => {
    for (const me of [host, guest]) {
      resetAnalytics();
      resetRoomStats();
      const sent: string[] = [];
      startAnalytics({
        key: "phc_test",
        load: async () => ({ init: () => {}, capture: (e: string) => void sent.push(e) }),
      });
      const made = parts();
      const ws = await renderRoom(drawing(), () => made, me);
      await screen.findByLabelText("The page you both draw on");
      update(ws, drawing(41, { doodle: { page: 41, screen: "done" } }));
      await act(async () => {});
      await new Promise((r) => setTimeout(r, 0));
      if (me === host) {
        expect(made.sync.stats).toHaveBeenCalled();
        expect(sent).toContain("doodle_done");
      } else expect(sent).not.toContain("doodle_done");
      document.body.innerHTML = "";
    }
  });
});
