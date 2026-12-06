import { DEFAULT_BOOTH, type BoothState, type Peer } from "@magnolia/shared";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { FakeSocket, type ServerMessageWithoutClock } from "@/test/fakeSocket";
import { FakeStream, asStream } from "@/test/fakeMedia";
import { RoomView } from "./RoomView";

/**
 * #17: the Shoot step on screen (tests written from docs/specs/17-shoot.md before the code). The clock is
 * faked, so "10 s later" is exact; the camera is a pretend one, and "taking a photo" is a pretend capture.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/features/rooms/Turnstile", () => ({ Turnstile: () => null }));

const host: Peer = { role: "host", name: "Alex" };
const guest: Peer = { role: "guest", name: "Sam" };
let captures: Array<{ aspect: number; crop: string }>;
let reducedMotion: boolean;

beforeEach(() => {
  FakeSocket.reset();
  captures = [];
  reducedMotion = false;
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
  capture: async (aspect: number, crop: "halves" | "full") => {
    captures.push({ aspect, crop });
    return new Blob(["jpeg"], { type: "image/jpeg" });
  },
  toUrl: () => `blob:photo-${captures.length}`,
};

const shoot = (over: Partial<BoothState["shoot"]> = {}): BoothState["shoot"] => ({
  ...DEFAULT_BOOTH.shoot,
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

/** In the room with your partner, on the Shoot step (Get ready unless said otherwise), camera on. */
async function renderShoot(b: BoothState = booth(), you: Peer = host) {
  render(
    <RoomView
      code="ABCDEF"
      connectionDeps={deps()}
      callDeps={{
        openCamera: async () => ({ ok: true, stream: asStream(new FakeStream()), hasMic: true }),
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

describe("#17 P1: the steps bar", () => {
  it("Layout → Shoot → Pick → Style → Done", async () => {
    await renderShoot();
    expect(screen.getByRole("list", { name: "Photobooth steps" })).toHaveTextContent(
      /Layout.*Shoot.*Pick.*Style.*Done/,
    );
  });
});

describe("#17 Get ready", () => {
  it("P5: the title, the settings and I'm ready on the right, the numbered photo slots (6 for a 4-cut)", async () => {
    await renderShoot();
    expect(screen.getByRole("heading", { name: "Get ready" })).toBeInTheDocument();
    const panel = screen.getByRole("region", { name: "Steps" });
    expect(panel).toContainElement(screen.getByRole("button", { name: /^Timer/ }));
    expect(panel).toContainElement(screen.getByRole("button", { name: "I'm ready" }));
    expect(slots().map((s) => s.textContent)).toEqual(["1", "2", "3", "4", "5", "6"]);
  });

  it("P7: a Polaroid has 3 slots (1 + 2 extras)", async () => {
    await renderShoot(booth({ layout: "polaroid" }));
    expect(slots()).toHaveLength(3);
  });

  it("P6: the timer says 10 s to start; a click asks the room for the next (3 s), and the room's answer shows", async () => {
    const ws = await renderShoot();
    const timer = screen.getByRole("button", { name: "Timer: 10 seconds" });
    expect(timer).toHaveAttribute("aria-pressed", "true"); // (selected to start)
    fireEvent.click(timer);
    expect(ws.messages.at(-1)).toEqual({
      type: "set-shoot",
      timer: 3,
      oneByOne: false,
      crop: "halves",
    });
    expect(screen.getByRole("button", { name: "Timer: 10 seconds" })).toBeInTheDocument(); // (not yet)
    server(ws, { type: "booth", booth: booth({}, { timer: 3 }), by: "host" });
    fireEvent.click(screen.getByRole("button", { name: "Timer: 3 seconds" }));
    expect(ws.messages.at(-1)).toMatchObject({ type: "set-shoot", timer: 5 });
  });

  it("P6: Timer or 1 by 1 is a choice: 1 by 1 selects it; then the Timer selects the timer again (without cycling)", async () => {
    const ws = await renderShoot();
    const oneByOne = screen.getByRole("button", { name: "1 by 1" });
    expect(oneByOne).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(oneByOne);
    expect(ws.messages.at(-1)).toEqual({
      type: "set-shoot",
      timer: 10,
      oneByOne: true,
      crop: "halves",
    });
    server(ws, { type: "booth", booth: booth({}, { oneByOne: true }), by: "host" });
    expect(screen.getByRole("button", { name: "1 by 1" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Timer: 10 seconds" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    const sent = ws.messages.length;
    fireEvent.click(screen.getByRole("button", { name: "1 by 1" })); // already selected: nothing
    expect(ws.messages).toHaveLength(sent);
    fireEvent.click(screen.getByRole("button", { name: "Timer: 10 seconds" }));
    expect(ws.messages.at(-1)).toEqual({
      type: "set-shoot",
      timer: 10,
      oneByOne: false,
      crop: "halves",
    });
  });

  it("P6: Halves or Full is a choice of two", async () => {
    const ws = await renderShoot();
    const photo = screen.getByRole("radiogroup", { name: "Photo" });
    expect(within(photo).getByRole("radio", { name: "Halves" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    fireEvent.click(within(photo).getByRole("radio", { name: "Full" }));
    expect(ws.messages.at(-1)).toEqual({
      type: "set-shoot",
      timer: 10,
      oneByOne: false,
      crop: "full",
    });
  });

  it("P4: the videos are shown in the photo's shape (3:2 for a 4-cut; 16:9 for a Polaroid), joined (Halves) or whole (Full)", async () => {
    const ws = await renderShoot();
    const frame = screen.getByTestId("photo-frame");
    expect(frame).toHaveAttribute("data-aspect", String(3 / 2)); // (jsdom rewrites style.aspectRatio)
    expect(frame).toHaveAttribute("data-crop", "halves");
    server(ws, {
      type: "booth",
      booth: booth({ layout: "polaroid" }, { crop: "full" }),
      by: "guest",
    });
    expect(screen.getByTestId("photo-frame")).toHaveAttribute("data-aspect", String(16 / 9));
    expect(screen.getByTestId("photo-frame")).toHaveAttribute("data-crop", "full");
    expect(screen.getByTestId("self-video")).toHaveClass("object-contain"); // whole camera, nothing cut
    // …and its border fits the camera's own picture (16:9 until the camera says otherwise), not a half.
    expect(screen.getByTestId("self-tile")).toHaveAttribute("data-aspect", String(16 / 9));
  });

  it("P8: I'm ready names the layout and settings you saw; then 'Waiting for Sam…'", async () => {
    const ws = await renderShoot(booth({}, { timer: 5 }));
    fireEvent.click(screen.getByRole("button", { name: "I'm ready" }));
    expect(ws.messages.at(-1)).toEqual({
      type: "set-ready",
      ready: true,
      layout: "4-cut",
      shoot: { timer: 5, oneByOne: false, crop: "halves" },
    });
    server(ws, {
      type: "booth",
      booth: booth({ ready: { host: true, guest: false } }, { timer: 5 }),
      by: "host",
    });
    expect(screen.getByRole("status", { name: "Ready" })).toHaveTextContent("Waiting for Sam…");
  });

  it("P8: I'm ready needs your camera on", async () => {
    await renderShoot();
    await act(async () => {
      fireEvent.click(screen.getByTestId("camera-toggle")); // off
    });
    expect(screen.getByRole("button", { name: "I'm ready" })).toBeDisabled();
    expect(screen.getByText("Turn on your camera to take photos")).toBeInTheDocument();
  });

  it("P9, P18: Swap sides and Back are on Get ready", async () => {
    const ws = await renderShoot();
    fireEvent.click(screen.getByRole("button", { name: "Swap sides" }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(ws.messages.slice(-2)).toEqual([{ type: "swap-sides" }, { type: "step-back" }]);
  });
});

describe("#17 the shoot (Timed)", () => {
  const running = (startedAt = Date.now(), s: Partial<BoothState["shoot"]> = {}) =>
    booth({}, { screen: "shooting", run: { startedAt, count: 6, sides: [] }, ...s });

  it("P10: the cameras centred (no side panel); Swap sides and Stop under them; no settings, no Back", async () => {
    await renderShoot(running());
    expect(screen.queryByRole("region", { name: "Steps" })).not.toBeInTheDocument();
    const controls = screen.getByRole("group", { name: "Shoot controls" });
    expect(within(controls).getByRole("button", { name: "Swap sides" })).toBeInTheDocument();
    expect(within(controls).getByRole("button", { name: "Stop" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Timer/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Back" })).not.toBeInTheDocument();
  });

  it("P11, P14: 'Next photo in 7', then 3, 2, 1 for the last 3 s, then the photo, the flash and 'Photo 1 of 6'", async () => {
    await renderShoot(running());
    expect(screen.getByRole("heading", { name: "Photo 1 of 6" })).toBeInTheDocument();
    await later(3_000);
    expect(screen.getByText("Next photo in 7")).toBeInTheDocument();
    expect(screen.queryByTestId("countdown")).not.toBeInTheDocument();
    await later(4_000); // 7 s
    expect(screen.getByTestId("countdown")).toHaveTextContent(/^3$/);
    expect(screen.getByRole("status", { name: "Shoot" })).toHaveTextContent("Photo 1 of 6 in 3");
    await later(1_000);
    expect(screen.getByTestId("countdown")).toHaveTextContent(/^2$/);
    await later(1_000);
    expect(screen.getByTestId("countdown")).toHaveTextContent(/^1$/);
    expect(captures).toEqual([]);
    await later(1_000); // 10 s: taken
    expect(captures).toEqual([{ aspect: 3 / 2, crop: "halves" }]);
    expect(screen.getByTestId("flash")).toHaveAttribute("data-motion", "full");
    expect(screen.getByRole("status", { name: "Shoot" })).toHaveTextContent("Photo taken");
    expect(screen.getByRole("heading", { name: "Photo 2 of 6" })).toBeInTheDocument();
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

  it("P13: a frozen tab catches up: photos whose moment passed while it slept aren't taken late", async () => {
    await renderShoot(running());
    vi.setSystemTime(Date.now() + 25_000); // the tab slept through photos 1 and 2…
    await later(1_000); // …and its timer finally runs (late), at 26 s
    expect(captures).toHaveLength(0);
    expect(screen.getByRole("heading", { name: "Photo 3 of 6" })).toBeInTheDocument();
  });

  it("P14: with reduced motion, a brief border instead of a white flash", async () => {
    reducedMotion = true;
    await renderShoot(running());
    await later(10_000);
    expect(screen.getByTestId("flash")).toHaveAttribute("data-motion", "reduced");
  });

  it("P15, P16: the slot fills with your half, on your side; your partner's half is marked for later", async () => {
    await renderShoot(running());
    await later(10_000);
    const first = slots()[0]!;
    const halves = within(first).getAllByTestId(/half$/);
    expect(halves.map((h) => h.dataset.testid)).toEqual(["your-half", "partner-half"]); // host on the left
    expect(within(first).getByRole("img", { name: "Photo 1, your half" })).toHaveAttribute(
      "src",
      "blob:photo-1",
    );
    expect(first).toHaveTextContent("Arrives with a later update");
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

  it("P20: turning your camera off mid-shoot stops it", async () => {
    const ws = await renderShoot(running());
    await act(async () => {
      fireEvent.click(screen.getByTestId("camera-toggle"));
    });
    // (Alongside the "camera off" message to your partner's browser.)
    expect(ws.messages.filter((m) => m.type === "stop-shoot")).toEqual([
      { type: "stop-shoot", reason: "camera-off" },
    ]);
  });

  it("P21: a photo the room doesn't count (the stop came too soon after it) is dropped from your slots", async () => {
    const ws = await renderShoot(running());
    await later(10_500);
    expect(within(slots()[0]!).queryByRole("img")).toBeInTheDocument();
    server(ws, {
      type: "booth",
      booth: booth(
        {},
        { screen: "shooting", photos: [], stopped: { by: "guest", reason: "stop" } },
      ),
      by: "guest",
    });
    expect(within(slots()[0]!).queryByRole("img")).not.toBeInTheDocument();
  });
});

describe("#17 P12: 1 by 1", () => {
  it("Take photo (both), then one timer; then waiting for Take photo again", async () => {
    const ws = await renderShoot(booth({}, { oneByOne: true, screen: "shooting" }));
    fireEvent.click(screen.getByRole("button", { name: "Take photo" }));
    expect(ws.messages.at(-1)).toMatchObject({ type: "set-ready", ready: true, layout: "4-cut" });
    server(ws, {
      type: "booth",
      booth: booth(
        {},
        { oneByOne: true, screen: "shooting", run: { startedAt: Date.now(), count: 1, sides: [] } },
      ),
      by: "guest",
    });
    expect(screen.queryByRole("button", { name: "Take photo" })).not.toBeInTheDocument();
    await later(2_000);
    expect(screen.getByTestId("countdown")).toHaveTextContent(/^1$/); // 3, 2, 1 (whatever the timer)
    expect(captures).toHaveLength(0);
    await later(1_000);
    expect(captures).toHaveLength(1);
  });
});

describe("#17 P17: after the last photo", () => {
  it("'All 6 photos taken'; reviewing comes next", async () => {
    await renderShoot(
      booth({}, { screen: "done", photos: ["host", "host", "host", "host", "host", "host"] }),
    );
    expect(screen.getByRole("heading", { name: "All 6 photos taken" })).toBeInTheDocument();
    expect(screen.getByText(/Reviewing and retaking them is coming next/)).toBeInTheDocument();
    expect(slots()).toHaveLength(6);
  });
});
