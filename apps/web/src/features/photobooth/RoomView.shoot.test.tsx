import { DEFAULT_BOOTH, type BoothState, type Peer } from "@magnolia/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { FakeSocket, type ServerMessageWithoutClock } from "@/test/fakeSocket";
import { FakeStream, asStream } from "@/test/fakeMedia";
import type { PeerLinkOptions } from "@/features/call/peer";
import { RoomView } from "./RoomView";

/**
 * #17: the Shoot step on screen (tests written from docs/specs/17-shoot.md before the code). The clock is
 * faked, so "10 s later" is exact; the camera is a pretend one, and "taking a photo" is a pretend capture.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/features/rooms/Turnstile", () => ({ Turnstile: () => null }));

const host: Peer = { role: "host", name: "Alex" };
const guest: Peer = { role: "guest", name: "Sam" };
let captures: Array<{ aspect: number }>;
/** What you saw of your partner, taken at the same moments (their half's preview until #18). */
let partnerCaptures: Array<{ aspect: number }>;
const urls = new WeakMap<Blob, string>();
let reducedMotion: boolean;
/** The pretend cameras opened (the last is the one in use). */
let cameras: FakeStream[];

beforeEach(() => {
  shootLinks = [];
  FakeSocket.reset();
  captures = [];
  partnerCaptures = [];
  saved = new Map();
  revoked = [];
  reducedMotion = false;
  cameras = [];
  vi.useFakeTimers({ now: 1_000_000 });
  // (jsdom has no video playback)
  Object.defineProperty(HTMLMediaElement.prototype, "play", {
    value: () => Promise.resolve(),
    configurable: true,
  });
  window.matchMedia = ((query: string) => ({
    matches: query.includes("reduce") && reducedMotion,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  vi.useRealTimers();
});

const deps = (): Partial<ConnectionDeps> => ({
  check: vi.fn(async () => ({ ok: true }) as CheckResult),
  takeJoinPass: () => false,
  createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
});
const shootDeps = {
  capture: async (aspect: number, who: "you" | "partner") => {
    const list = who === "you" ? captures : partnerCaptures;
    list.push({ aspect });
    const photo = new Blob([who], { type: "image/jpeg" });
    urls.set(photo, `blob:${who}-${list.length}`);
    return photo;
  },
  toUrl: (photo: Blob) => urls.get(photo)!,
  revoke: (url: string) => void revoked.push(url),
  decode: async () => ({ width: 960, height: 1080 }),
  // This browser's photo storage (IndexedDB in real life; jsdom has none): kept across renders, like a reload.
  store: {
    load: async (code: string) =>
      [...(saved.get(code) ?? new Map()).entries()].map(([index, p]) => ({ index, ...p })),
    save: async (code: string, index: number, part: StoredPart) => {
      const booth = saved.get(code) ?? new Map<number, StoredPhoto>();
      booth.set(index, { ...booth.get(index), ...part } as StoredPhoto);
      saved.set(code, booth);
    },
    remove: async (code: string, index: number) => void saved.get(code)?.delete(index),
    clear: async (code: string) => void saved.delete(code),
  },
};
type StoredPhoto = { left: "host" | "guest"; you?: Blob; partner?: Blob };
type StoredPart = Partial<StoredPhoto> & { left: "host" | "guest" };
/** What this browser has saved, per booth code (survives a "reload": a new render). */
let saved: Map<string, Map<number, StoredPhoto>>;
/** Photo images released from memory. */
let revoked: string[];

/** Automatic, a photo every 10 s, unless a test says otherwise (a new booth starts on 1 by 1, 3 s: tested). */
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

/** The video connections made (to connect one: `videoConnects`). */
let shootLinks: PeerLinkOptions[] = [];
/** #48 P7: Sam joins the call and the video (with its photo channel) connects, so Ready can be pressed. */
function videoConnects(ws: FakeSocket) {
  act(() =>
    ws.serverSend({
      type: "signal",
      from: "guest",
      signal: { kind: "media", session: "samsession1", camera: true, mic: false },
    }),
  );
  act(() => {
    shootLinks.at(-1)!.onState("connected");
    shootLinks.at(-1)!.onChannel?.({} as RTCDataChannel);
  });
}

/** In the room with your partner, on the Shoot step (Get ready unless said otherwise), camera on. */
async function renderShoot(b: BoothState = booth(), you: Peer = host) {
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
          shootLinks.push(opts);
          return {
            session: opts.session,
            setLocalStream: () => {},
            handle: async () => {},
            close: () => {},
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
    ws.serverSend({
      type: "welcome",
      you,
      peers: [you.role === "host" ? guest : host],
      maxParticipants: 2,
      booth: b,
    });
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Turn on camera" }));
  });
  return ws;
}
const server = (ws: FakeSocket, msg: ServerMessageWithoutClock) => act(() => ws.serverSend(msg));
const later = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const slots = () => within(screen.getByRole("list", { name: "Photos" })).getAllByRole("listitem");
/** `b` comes after `a` on the page. */
const follows = (a: Element, b: Element) =>
  !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("#17 P1: the steps bar", () => {
  it("Layout → Shoot → Pick → Style → Done", async () => {
    await renderShoot();
    expect(screen.getByRole("list", { name: "Photobooth steps" })).toHaveTextContent(
      /Layout.*Shoot.*Pick.*Style.*Done/,
    );
  });
});

describe("#17 Get ready", () => {
  it("P5: the title, the settings and I'm ready, the numbered photo slots (6 for a 4-cut) (changed by #30 P25: the title above the cameras, one controls row under them, the photos in their own column)", async () => {
    await renderShoot();
    const title = screen.getByRole("heading", { name: "Get ready" });
    const step = screen.getByTestId("get-ready-cameras");
    expect(step).toContainElement(title);
    // The title above the cameras.
    const frame = screen.getByTestId("photo-frame");
    expect(follows(title, frame)).toBe(true);
    // One controls row under the cameras: the settings and Ready.
    const controls = screen.getByTestId("shoot-controls");
    expect(follows(frame, controls)).toBe(true);
    expect(controls).toContainElement(screen.getByRole("button", { name: "1 by 1" }));
    expect(controls).toContainElement(screen.getByRole("button", { name: "Ready" }));
    expect(slots().map((s) => s.textContent)).toEqual(["1", "2", "3", "4", "5", "6"]);
    // The slots in their own column: not in the controls row, not over the cameras.
    const photos = screen.getByRole("list", { name: "Photos" });
    expect(controls).not.toContainElement(photos);
    expect(frame).not.toContainElement(photos);
    expect(screen.getByTestId("get-ready-photos")).toContainElement(photos);
    expect(step).toContainElement(photos);
    // No side panel any more.
    expect(screen.queryByRole("region", { name: "Steps" })).not.toBeInTheDocument();
  });

  it("P5, P9: the title's line, with no Back (changed by #30 P25: the title row above the cameras, no panel) (changed by #32 P18: no Back)", async () => {
    await renderShoot();
    expect(screen.queryByRole("button", { name: /back/i })).not.toBeInTheDocument();
    const titleRow = screen.getByTestId("panel-title-row");
    expect(titleRow).toContainElement(screen.getByRole("heading", { name: "Get ready" }));
    expect(follows(titleRow, screen.getByTestId("photo-frame"))).toBe(true);
  });

  it("P5, P18: Ready (pressed: Not ready) and Swap sides are the same height", async () => {
    const ws = await renderShoot();
    expect(screen.getByRole("button", { name: "Swap sides" })).toHaveClass("h-11");
    expect(screen.getByRole("button", { name: "Ready" })).toHaveClass("h-11");
    server(ws, {
      type: "booth",
      booth: booth({ ready: { host: true, guest: false } }),
      by: "host",
    });
    expect(screen.getByRole("button", { name: "Not ready" })).toHaveClass("h-11");
  });

  it("P9: no step in the steps bar is clickable on Get ready, not even Layout (changed by #32 P18)", async () => {
    const ws = await renderShoot();
    const bar = screen.getByRole("list", { name: "Photobooth steps" });
    expect(within(bar).queryAllByRole("button")).toEqual([]); // (not Layout, Shoot, Pick, Style or Done)
    expect(within(bar).queryAllByRole("link")).toEqual([]);
    expect(ws.messages.filter((m) => m.type === "step-back")).toEqual([]);
  });

  it("P9: once a photo is taken, Layout in the steps bar isn't clickable", async () => {
    await renderShoot(booth({}, { screen: "shooting", photos: ["host"] }));
    const bar = screen.getByRole("list", { name: "Photobooth steps" });
    expect(within(bar).queryAllByRole("button")).toEqual([]);
  });

  it("P5: a short panel: no strip/card preview on Get ready (just the settings and I'm ready)", async () => {
    const ws = await renderShoot();
    expect(screen.queryByTestId("card-preview")).not.toBeInTheDocument();
    server(ws, { type: "booth", booth: booth({ layout: "grid" }), by: "guest" });
    expect(screen.queryByTestId("card-preview")).not.toBeInTheDocument();
  });

  it("P7: a Polaroid has 3 photos (1 + 2 extras); a Grid 6", async () => {
    const ws = await renderShoot(booth({ layout: "polaroid" }));
    expect(slots()).toHaveLength(3);
    server(ws, { type: "booth", booth: booth({ layout: "grid" }), by: "guest" });
    expect(slots()).toHaveLength(6);
  });

  it("P6: a new booth starts on 1 by 1 with 3s; the timer cycles 3 → 5 → 10 in either mode; 1 by 1 switches (changed by #32 P19: the 1 by 1 line)", async () => {
    const ws = await renderShoot(booth({}, { ...DEFAULT_BOOTH.shoot }));
    expect(screen.getByRole("button", { name: "1 by 1" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("6 photos, taken when you're ready, 3s countdown")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Timer: 3 seconds" }));
    expect(ws.messages.at(-1)).toEqual({
      type: "set-shoot",
      timer: 5,
      oneByOne: true,
    });
    server(ws, { type: "booth", booth: booth({}, { oneByOne: true, timer: 5 }), by: "host" });
    fireEvent.click(screen.getByRole("button", { name: "Timer: 5 seconds" }));
    expect(ws.messages.at(-1)).toMatchObject({ type: "set-shoot", timer: 10 });
    server(ws, { type: "booth", booth: booth({}, { oneByOne: true, timer: 10 }), by: "host" });
    fireEvent.click(screen.getByRole("button", { name: "Timer: 10 seconds" }));
    expect(ws.messages.at(-1)).toMatchObject({ type: "set-shoot", timer: 3 });
    // 1 by 1 off: automatic, with the same timer.
    fireEvent.click(screen.getByRole("button", { name: "1 by 1" }));
    expect(ws.messages.at(-1)).toEqual({
      type: "set-shoot",
      timer: 10,
      oneByOne: false,
    });
    server(ws, { type: "booth", booth: booth({}, { oneByOne: false, timer: 10 }), by: "host" });
    expect(screen.getByRole("button", { name: "1 by 1" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("6 photos, one every 10 seconds")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Timer: 10 seconds" }));
    expect(ws.messages.at(-1)).toEqual({
      type: "set-shoot",
      timer: 3,
      oneByOne: false,
    });
  });

  it("P3: Halves only: there's no Halves or Full choice, on any layout", async () => {
    const ws = await renderShoot(); // a 4-cut strip
    expect(screen.queryByRole("radiogroup", { name: "Photo" })).not.toBeInTheDocument();
    server(ws, { type: "booth", booth: booth({ layout: "grid" }), by: "guest" });
    expect(screen.queryByRole("radiogroup", { name: "Photo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Full" })).not.toBeInTheDocument();
  });

  it("P4: the videos are shown in the photo's shape (one camera's shape, 16:9), joined in the middle", async () => {
    const ws = await renderShoot();
    const frame = screen.getByTestId("photo-frame");
    expect(frame).toHaveAttribute("data-aspect", String(16 / 9)); // (jsdom rewrites style.aspectRatio)
    expect(screen.getByTestId("self-video")).toHaveClass("object-cover"); // (cut to your half)
    server(ws, { type: "booth", booth: booth({ layout: "polaroid" }), by: "guest" });
    // The Polaroid too: a 16:9 photo, like the others.
    expect(screen.getByTestId("photo-frame")).toHaveAttribute("data-aspect", String(16 / 9));
  });

  it("P8: I'm ready names the layout and settings you saw; then 'Waiting for Sam' (changed by #32 W: no '…')", async () => {
    const ws = await renderShoot(booth({ layout: "grid" }));
    videoConnects(ws); // (#48 P7: Ready waits for the video)
    fireEvent.click(screen.getByRole("button", { name: "Ready" }));
    expect(ws.messages.at(-1)).toEqual({
      type: "set-ready",
      ready: true,
      layout: "grid",
      shoot: { timer: 10, oneByOne: false },
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), // (the host's date: #19 P9)
    });
    server(ws, {
      type: "booth",
      booth: booth({ layout: "grid", ready: { host: true, guest: false } }),
      by: "host",
    });
    expect(screen.getByRole("status", { name: "Ready" })).toHaveTextContent("Waiting for Sam");
  });

  it("P8: I'm ready needs your camera on", async () => {
    await renderShoot();
    await act(async () => {
      fireEvent.click(screen.getByTestId("camera-toggle")); // off
    });
    expect(screen.getByRole("button", { name: "Ready" })).toBeDisabled();
    expect(screen.getByText("Turn on your camera to take photos")).toBeInTheDocument();
  });

  it("P5: the settings fit one row (timer, 1 by 1); Swap sides is under the cameras (changed by #30 P25: one controls row: the settings, Ready in the middle, Swap sides)", async () => {
    await renderShoot(booth({ layout: "grid" }));
    const row = screen.getByTestId("settings-row");
    expect(row).toContainElement(screen.getByRole("button", { name: /^Timer/ }));
    expect(row).toContainElement(screen.getByRole("button", { name: "1 by 1" }));
    expect(row).toHaveClass("flex-nowrap");
    const controls = screen.getByTestId("shoot-controls");
    const swap = screen.getByRole("button", { name: "Swap sides" });
    const ready = screen.getByRole("button", { name: "Ready" });
    expect(controls).toContainElement(row);
    expect(controls).toContainElement(swap);
    // In that order: the settings, Ready, Swap sides; under the cameras.
    expect(follows(row, ready)).toBe(true);
    expect(follows(ready, swap)).toBe(true);
    expect(follows(screen.getByTestId("photo-frame"), controls)).toBe(true);
  });

  it("P5, P7: the photos are all in one row, centred (6 for a 4-cut, 4 for a 2-cut) (changed by #30 P25: a column beside the cameras from 1024 px; one row below that)", async () => {
    const ws = await renderShoot();
    const list = () => screen.getByRole("list", { name: "Photos" });
    expect(list()).toHaveClass("flex-nowrap");
    expect(list()).toHaveClass("justify-center");
    expect(list()).toHaveClass("lg:grid"); // (the column from 1024 px; its geometry is checked in e2e)
    expect(slots()).toHaveLength(6);
    server(ws, { type: "booth", booth: booth({ layout: "2-cut" }), by: "guest" });
    expect(slots()).toHaveLength(4);
    expect(list()).toHaveClass("flex-nowrap");
  });

  it("P9, P18: Swap sides is on Get ready; Back isn't (changed by #32 P18)", async () => {
    const ws = await renderShoot();
    fireEvent.click(screen.getByRole("button", { name: "Swap sides" }));
    expect(screen.queryByRole("button", { name: /back/i })).not.toBeInTheDocument();
    expect(ws.messages.at(-1)).toEqual({ type: "swap-sides" });
  });
});

describe("#17 the shoot (Timed)", () => {
  const running = (startedAt = Date.now(), s: Partial<BoothState["shoot"]> = {}) =>
    booth({}, { screen: "shooting", run: { startedAt, count: 6, sides: [] }, ...s });

  it("P10: the cameras centred (no side panel, no card preview); Swap sides and Stop under them; no settings, no Back", async () => {
    await renderShoot(running());
    expect(screen.getByTestId("shoot-stage")).toContainElement(screen.getByTestId("photo-frame"));
    expect(screen.queryByTestId("card-preview")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Steps" })).not.toBeInTheDocument();
    const controls = screen.getByRole("group", { name: "Shoot controls" });
    expect(within(controls).getByRole("button", { name: "Swap sides" })).toBeInTheDocument();
    expect(within(controls).getByRole("button", { name: "Stop" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "1 by 1" })).not.toBeInTheDocument(); // (settings locked)
    expect(screen.queryByRole("button", { name: "Back" })).not.toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Photos" })).toHaveClass("flex-nowrap");
  });

  it("P11, P14: the bar, then 3, 2, 1 for the last 3 s, then the photo, the flash and '2/6' (changed by #32 P20: '1/6'; P23: no 'Next photo in 7' line, the bar shows it)", async () => {
    await renderShoot(running());
    expect(screen.getByRole("heading", { name: "Photo 1 of 6" })).toHaveTextContent("1/6");
    await later(3_000);
    expect(screen.queryByText(/Next photo in/)).not.toBeInTheDocument();
    expect(screen.getByTestId("countdown-bar")).toBeInTheDocument();
    expect(screen.queryByTestId("countdown")).not.toBeInTheDocument();
    await later(4_000); // 7 s
    expect(screen.getByTestId("countdown")).toHaveTextContent(/^3$/);
    expect(screen.getByRole("status", { name: "Shoot" })).toHaveTextContent("Photo 1 of 6 in 3");
    expect(screen.getByRole("button", { name: "Swap sides" })).toBeEnabled(); // (at 3: still allowed)
    await later(1_000);
    expect(screen.getByTestId("countdown")).toHaveTextContent(/^2$/);
    await later(1_000);
    expect(screen.getByTestId("countdown")).toHaveTextContent(/^1$/);
    // P18: from the "1", Swap sides is greyed out (the room would refuse it in the last second).
    expect(screen.getByRole("button", { name: "Swap sides" })).toBeDisabled();
    expect(captures).toEqual([]);
    await later(1_000); // 10 s: taken
    expect(captures).toEqual([{ aspect: 16 / 9 }]);
    expect(screen.getByTestId("flash")).toHaveAttribute("data-motion", "full");
    expect(screen.getByRole("status", { name: "Shoot" })).toHaveTextContent("Photo taken");
    expect(screen.getByRole("heading", { name: "Photo 2 of 6" })).toHaveTextContent("2/6");
  });

  it("P13: on the room's clock: a run that started 7 s ago (by the room) shows the 3 at once", async () => {
    // The room is 2 s ahead of this browser; the run started 7 s ago by the room's clock (5 s by this one's).
    const ws = await renderShoot();
    server(ws, {
      type: "booth",
      booth: running(Date.now() + 2_000 - 7_000),
      by: "guest",
      at: Date.now() + 2_000,
    });
    expect(screen.getByTestId("countdown")).toHaveTextContent(/^3$/);
  });

  it("P13: a frozen tab catches up: photos whose moment passed while it slept aren't taken late (changed by #32 P20: '3/6')", async () => {
    await renderShoot(running());
    vi.setSystemTime(Date.now() + 25_000); // the tab slept through photos 1 and 2…
    await later(1_000); // …and its timer finally runs (late), at 26 s
    expect(captures).toHaveLength(0);
    expect(screen.getByRole("heading", { name: "Photo 3 of 6" })).toHaveTextContent("3/6");
  });

  it("P14: with reduced motion, a brief border instead of a white flash", async () => {
    reducedMotion = true;
    await renderShoot(running());
    await later(10_000);
    expect(screen.getByTestId("flash")).toHaveAttribute("data-motion", "reduced");
  });

  it("P15, P16: the slot fills with your half, on your side, and a preview of your partner's from what you saw", async () => {
    await renderShoot(running());
    await later(10_000);
    const first = slots()[0]!;
    const halves = within(first).getAllByTestId(/half$/);
    expect(halves.map((h) => h.dataset.testid)).toEqual(["your-half", "partner-half"]); // host on the left
    expect(within(first).getByRole("img", { name: "Photo 1, your half" })).toHaveAttribute(
      "src",
      "blob:you-1",
    );
    // Taken at the same moment, cropped the same way, from their video on your screen.
    expect(partnerCaptures).toEqual([{ aspect: 16 / 9 }]);
    expect(
      within(first).getByRole("img", { name: "Photo 1, Sam's half (preview)" }),
    ).toHaveAttribute("src", "blob:partner-1");
    expect(first).not.toHaveTextContent("Arrives with a later update");
  });

  it("P16: click a photo to see it big; again to close it (changed by #30 P41: on the cameras' right, the photos on their left; smaller than the cameras: at most 18rem wide) (changed by #32 P24: at most 24rem)", async () => {
    await renderShoot(running());
    await later(10_000);
    expect(screen.queryByTestId("photo-big")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "See photo 1 bigger" }));
    const big = screen.getByTestId("photo-big");
    expect(within(big).getByRole("img", { name: "Photo 1, your half" })).toHaveAttribute(
      "src",
      "blob:you-1",
    );
    // The photos, then the cameras, then the big one (left to right; the real positions are measured in e2e).
    const follows = (a: Element, b: Element) =>
      !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const frame = screen.getByTestId("photo-frame");
    expect(follows(screen.getByTestId("shoot-photos"), frame)).toBe(true);
    expect(follows(frame, screen.getByTestId("shoot-big"))).toBe(true);
    expect(screen.getByTestId("shoot-big")).toContainElement(big);
    expect(frame).not.toContainElement(big);
    expect(big.style.width).toBe("min(100%, 24rem)");
    fireEvent.click(screen.getByRole("button", { name: "See photo 1 bigger" }));
    expect(screen.queryByTestId("photo-big")).not.toBeInTheDocument();
    // Empty slots aren't buttons.
    expect(screen.queryByRole("button", { name: "See photo 2 bigger" })).not.toBeInTheDocument();
  });

  it("P23: your photos are saved in this browser: leave (or reload) and come back, and they're still there", async () => {
    await renderShoot(running());
    await later(10_000);
    await later(1_000);
    expect(saved.get("ABCDEF")?.get(0)).toMatchObject({ left: "host" });
    cleanup(); // you leave the booth (the page goes)
    FakeSocket.reset();
    // Back in: the room says photo 1 counts; this browser still has it (yours and the preview of theirs).
    await renderShoot(booth({}, { screen: "shooting", photos: ["host"] }));
    await act(async () => {});
    const first = slots()[0]!;
    expect(within(first).getByRole("img", { name: "Photo 1, your half" })).toHaveAttribute(
      "src",
      "blob:you-1",
    );
    expect(
      within(first).getByRole("img", { name: "Photo 1, Sam's half (preview)" }),
    ).toHaveAttribute("src", "blob:partner-1");
  });

  it("P23: only the photos the room counts come back; starting over (an empty Get ready) clears them", async () => {
    await renderShoot(running());
    await later(10_000);
    cleanup();
    FakeSocket.reset();
    // The room didn't count it (it stopped 0.5 s after): not shown, and forgotten.
    await renderShoot(
      booth({}, { screen: "shooting", photos: [], stopped: { by: "guest", reason: "stop" } }),
    );
    await act(async () => {});
    expect(within(slots()[0]!).queryAllByRole("img")).toHaveLength(0);
    cleanup();
    FakeSocket.reset();
    await renderShoot(booth());
    await act(async () => {});
    expect(saved.get("ABCDEF")?.size ?? 0).toBe(0);
  });

  it("P23 (review): reaching Pick keeps your photos (Pick needs them), here and across a reload", async () => {
    await renderShoot(running());
    await later(11_000);
    const ws = FakeSocket.latest();
    server(ws, {
      type: "booth",
      booth: booth({ step: "pick" }, { screen: "done", photos: ["host"] }),
      by: "host",
    });
    await act(async () => {});
    expect(saved.get("ABCDEF")?.get(0)).toMatchObject({ left: "host" });
    cleanup();
    FakeSocket.reset();
    await renderShoot(booth({ step: "pick" }, { screen: "done", photos: ["host"] }));
    await act(async () => {});
    expect(saved.get("ABCDEF")?.get(0)).toMatchObject({ left: "host" });
  });

  it("P23 (review): a Wi-Fi blip (reconnecting) doesn't stop your browser taking photos", async () => {
    const ws = await renderShoot(running());
    act(() => ws.serverClose(1006)); // dropped: Reconnecting…
    expect(screen.getByText("Reconnecting…")).toBeInTheDocument();
    await later(10_000);
    expect(captures).toHaveLength(1);
  });

  it("P23 (review): photo images are released from memory when the room didn't count them", async () => {
    const ws = await renderShoot(running());
    await later(10_500);
    server(ws, {
      type: "booth",
      booth: booth(
        {},
        { screen: "shooting", photos: [], stopped: { by: "guest", reason: "stop" } },
      ),
      by: "guest",
    });
    expect(revoked.sort()).toEqual(["blob:partner-1", "blob:you-1"]);
  });

  it("P16: swapped: your half is on the right in the photos taken after the swap", async () => {
    const ws = await renderShoot(running());
    server(ws, { type: "booth", booth: { ...running(), left: "guest" }, by: "guest" });
    await later(10_000);
    const halves = within(slots()[0]!).getAllByTestId(/half$/);
    expect(halves.map((h) => h.dataset.testid)).toEqual(["partner-half", "your-half"]);
  });

  it("P19: Stop asks the room; then Continue (both) carries on", async () => {
    const ws = await renderShoot(running());
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(ws.messages.at(-1)).toEqual({ type: "stop-shoot", reason: "stop" });
    server(ws, {
      type: "booth",
      booth: booth({}, { screen: "shooting", stopped: { by: "host", reason: "stop" } }),
      by: "host",
    });
    expect(screen.getByText("You stopped the shoot")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(ws.messages.at(-1)).toMatchObject({ type: "set-ready", ready: true });
  });

  it("P20: 'Sam left, so the shoot stopped' (shown and announced)", async () => {
    const ws = await renderShoot(running());
    server(ws, {
      type: "booth",
      booth: booth({}, { screen: "shooting", stopped: { by: "guest", reason: "left" } }),
      by: "guest",
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Sam left, so the shoot stopped");
  });

  it("P20: …and once Sam has actually gone (their tile empty), it still says Sam, not 'Your partner'", async () => {
    const ws = await renderShoot(running());
    server(ws, { type: "peer-left", role: "guest" });
    server(ws, {
      type: "booth",
      booth: booth({}, { screen: "shooting", stopped: { by: "guest", reason: "left" } }),
      by: "guest",
    });
    expect(screen.getByText("Sam left, so the shoot stopped")).toBeInTheDocument();
  });

  it("P20: your camera can't be turned off mid-shoot (changed by #42 P2: its button is hidden; one that dies still stops it)", async () => {
    const ws = await renderShoot(running());
    expect(screen.queryByTestId("camera-toggle")).not.toBeInTheDocument();
    await act(async () => {
      cameras.at(-1)!.getVideoTracks()[0]!.endByItself();
    });
    expect(ws.messages.filter((m) => m.type === "stop-shoot")).toEqual([
      { type: "stop-shoot", reason: "camera-off" },
    ]);
  });

  it("P21: a photo the room doesn't count (the stop came too soon after it) is dropped from your slots", async () => {
    const ws = await renderShoot(running());
    await later(10_500);
    expect(within(slots()[0]!).queryAllByRole("img")).toHaveLength(2); // (yours and the preview of theirs)
    server(ws, {
      type: "booth",
      booth: booth(
        {},
        { screen: "shooting", photos: [], stopped: { by: "guest", reason: "stop" } },
      ),
      by: "guest",
    });
    expect(within(slots()[0]!).queryAllByRole("img")).toHaveLength(0);
  });
});

describe("#17 P12: 1 by 1", () => {
  it("Snap (both), then 3, 2, 1, with Stop in its place; Snap is back straight after the photo (changed by #32 P20: 'Snap')", async () => {
    const ws = await renderShoot(booth({}, { oneByOne: true, timer: 3, screen: "shooting" }));
    fireEvent.click(screen.getByRole("button", { name: "Snap" }));
    expect(ws.messages.at(-1)).toMatchObject({ type: "set-ready", ready: true, layout: "4-cut" });
    server(ws, {
      type: "booth",
      booth: booth(
        {},
        {
          oneByOne: true,
          timer: 3,
          screen: "shooting",
          run: { startedAt: Date.now(), count: 1, sides: [] },
        },
      ),
      by: "guest",
    });
    // The button never leaves: during the countdown it's Stop (pressing it: the next test, #32 P46).
    expect(screen.queryByRole("button", { name: "Snap" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop" })).toBeEnabled();
    await later(2_000);
    expect(screen.getByTestId("countdown")).toHaveTextContent(/^1$/); // 3, 2, 1
    expect(captures).toHaveLength(0);
    await later(1_000);
    expect(captures).toHaveLength(1);
    // In the second after the photo (until it counts): Snap, greyed out; never Stop (that would drop it).
    expect(screen.queryByRole("button", { name: "Stop" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Snap" })).toBeDisabled();
    // Once it counts (no message from the room needed): Snap again.
    await later(1_000);
    expect(screen.getByRole("button", { name: "Snap" })).toBeEnabled();
  });

  it("Stop during the countdown (before its photo): sent at once; your countdown freezes straight away (changed by #32 P46)", async () => {
    const ws = await renderShoot(booth({}, { oneByOne: true, timer: 3, screen: "shooting" }));
    fireEvent.click(screen.getByRole("button", { name: "Snap" }));
    server(ws, {
      type: "booth",
      booth: booth(
        {},
        {
          oneByOne: true,
          timer: 3,
          screen: "shooting",
          run: { startedAt: Date.now(), count: 1, sides: [] },
        },
      ),
      by: "guest",
    });
    expect(screen.getByTestId("countdown-bar")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(ws.messages.at(-1)).toEqual({ type: "stop-shoot", reason: "stop" });
    expect(screen.queryByTestId("countdown-bar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("countdown")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Stop" })).toBeDisabled(); // (once is enough)
  });
});

describe("#17 P17: after the last photo", () => {
  it("straight to Pick once the last photo is in (1 s after it): no 'all taken' stop, no retakes", async () => {
    // A Polaroid (3 photos), 2 taken; the last is due at 10 s.
    await renderShoot(
      booth(
        { layout: "polaroid" },
        {
          screen: "shooting",
          photos: ["host", "host"],
          run: { startedAt: Date.now(), count: 1, sides: [] },
        },
      ),
    );
    await later(10_000);
    expect(screen.queryByRole("heading", { name: "Pick your photos" })).not.toBeInTheDocument();
    await later(1_000); // the last photo counts: on to Pick, on this screen, before the room says so
    expect(screen.getByRole("heading", { name: /Pick your photos/ })).toBeInTheDocument();
    expect(screen.queryByText(/retak/i)).not.toBeInTheDocument();
  });
});

describe("#27 P1: 1080p only on the Shoot step", () => {
  const cameraSize = () => {
    const s = cameras.at(-1)!.getVideoTracks()[0]!.getSettings();
    return `${s.width}x${s.height}`;
  };

  it("turned on on the Shoot step (Get ready): 1080p", async () => {
    await renderShoot();
    await later(0);
    expect(cameraSize()).toBe("1920x1080");
  });

  it("turned on on Layout: 720p; then both leave Layout for the Shoot step: 1080p", async () => {
    const ws = await renderShoot(booth({ step: "layout" }));
    await later(0);
    expect(cameraSize()).toBe("1280x720");
    server(ws, { type: "booth", booth: booth(), by: "guest" });
    await later(0);
    expect(cameraSize()).toBe("1920x1080");
  });

  it("Stop mid-shoot keeps 1080p (still the Shoot step)", async () => {
    const ws = await renderShoot();
    server(ws, {
      type: "booth",
      booth: booth(
        {},
        { screen: "shooting", photos: ["host"], stopped: { by: "guest", reason: "stop" } },
      ),
      by: "guest",
    });
    await later(0);
    expect(cameraSize()).toBe("1920x1080");
  });

  it("on to Pick: back to 720p", async () => {
    const ws = await renderShoot();
    await later(0);
    server(ws, {
      type: "booth",
      booth: booth(
        { step: "pick", pick: [null, null, null, null] },
        { screen: "done", photos: ["host", "host", "host", "host", "host", "host"] },
      ),
      by: "guest",
    });
    await later(0);
    expect(cameraSize()).toBe("1280x720");
  });

  it("(found by the e2e) the last photo taken: on to Pick on your screen, back to 720p (before the room says so)", async () => {
    // The last of the 6 photos, 10 s from now; the room's next message would come later.
    await renderShoot(
      booth(
        {},
        {
          screen: "shooting",
          photos: ["host", "host", "host", "host", "host"],
          run: { startedAt: Date.now(), count: 1, sides: [] },
        },
      ),
    );
    await later(0);
    expect(cameraSize()).toBe("1920x1080");
    await later(11_000); // (the photo, and its 1 s)
    expect(screen.getByRole("heading", { name: "Pick your photos" })).toBeInTheDocument();
    expect(cameraSize()).toBe("1280x720");
  });

  it("in the lobby: 720p", async () => {
    await renderShoot(booth({ step: "lobby" }));
    await later(0);
    expect(cameraSize()).toBe("1280x720");
  });

  it("after the shoot, on Style and on Done: 720p", async () => {
    const ws = await renderShoot();
    await later(0);
    const done = {
      screen: "done" as const,
      photos: ["host", "host", "host", "host", "host", "host"] as const,
    };
    for (const step of ["style", "done"] as const) {
      server(ws, {
        type: "booth",
        booth: booth({ step, pick: [0, 1, 2, 3] }, { ...done, photos: [...done.photos] }),
        by: "guest",
      });
      await later(0);
      expect(cameraSize()).toBe("1280x720");
    }
  });

  it("Back to Layout: back to 720p", async () => {
    const ws = await renderShoot();
    await later(0);
    server(ws, { type: "booth", booth: booth({ step: "layout" }), by: "guest" });
    await later(0);
    expect(cameraSize()).toBe("1280x720");
  });
});

describe("#34 instant stop", () => {
  const timed = () =>
    booth(
      {},
      { timer: 3, screen: "shooting", run: { startedAt: Date.now(), count: 4, sides: [] } },
    );
  const stopped = (photos: Array<"host" | "guest">) =>
    booth({}, { timer: 3, screen: "shooting", photos, stopped: { by: "guest", reason: "stop" } });

  it("P5: Stop 0.2 s after a photo is sent at once (no waiting for it to be 1 s old)", async () => {
    const ws = await renderShoot(timed());
    await later(3_200);
    expect(captures).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(ws.messages.at(-1)).toEqual({ type: "stop-shoot", reason: "stop" });
  });

  it("P6: the room keeps a photo this browser hadn't taken yet (its clock a little behind): taken the moment the stop arrives", async () => {
    const ws = await renderShoot(timed());
    await later(2_900);
    expect(captures).toHaveLength(0);
    server(ws, { type: "booth", booth: stopped(["host"]), by: "guest" });
    await later(0);
    expect(captures).toHaveLength(1);
    expect(within(slots()[0]!).getByRole("button")).toBeInTheDocument();
  });

  it("P6: a photo this browser took that the room didn't keep (its clock a little ahead) is thrown away", async () => {
    const ws = await renderShoot(timed());
    await later(3_100);
    expect(captures).toHaveLength(1);
    server(ws, { type: "booth", booth: stopped([]), by: "guest" });
    await later(0);
    expect(within(slots()[0]!).queryByRole("button")).not.toBeInTheDocument();
  });

  it("P6: a stop before the first photo's moment takes nothing", async () => {
    const ws = await renderShoot(timed());
    await later(1_000);
    server(ws, { type: "booth", booth: stopped([]), by: "guest" });
    await later(5_000);
    expect(captures).toHaveLength(0);
  });
});
