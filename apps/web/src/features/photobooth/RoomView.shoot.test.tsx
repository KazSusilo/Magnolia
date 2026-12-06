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
/** What you saw of your partner, taken at the same moments (their half's preview until #18). */
let partnerCaptures: Array<{ aspect: number; crop: string }>;
const urls = new WeakMap<Blob, string>();
let reducedMotion: boolean;

beforeEach(() => {
  FakeSocket.reset();
  captures = [];
  partnerCaptures = [];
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
  capture: async (aspect: number, crop: "halves" | "full", who: "you" | "partner") => {
    const list = who === "you" ? captures : partnerCaptures;
    list.push({ aspect, crop });
    const photo = new Blob([who], { type: "image/jpeg" });
    urls.set(photo, `blob:${who}-${list.length}`);
    return photo;
  },
  toUrl: (photo: Blob) => urls.get(photo)!,
};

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
    expect(panel).toContainElement(screen.getByRole("button", { name: "1 by 1" }));
    expect(panel).toContainElement(screen.getByRole("button", { name: "I'm ready" }));
    expect(slots().map((s) => s.textContent)).toEqual(["1", "2", "3", "4", "5", "6"]);
    // The slots sit under the cameras (not under the panel, which ends level with the cameras).
    const photos = screen.getByRole("list", { name: "Photos" });
    expect(panel).not.toContainElement(photos);
    expect(screen.getByTestId("get-ready-photos")).toContainElement(photos);
    // …in the cameras' column, so the panel's height can never push them down.
    expect(screen.getByTestId("get-ready-cameras")).toContainElement(photos);
  });

  it("P5, P9: Back is at the top left of the cameras (not in the panel), before the videos", async () => {
    await renderShoot();
    const back = screen.getByRole("button", { name: "Back" });
    expect(screen.getByRole("region", { name: "Steps" })).not.toContainElement(back);
    expect(screen.getByTestId("get-ready-cameras")).toContainElement(back);
    expect(
      back.compareDocumentPosition(screen.getByTestId("photo-frame")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("P9: Layout in the steps bar goes back (before any photo); later steps are never clickable", async () => {
    const ws = await renderShoot();
    const bar = screen.getByRole("list", { name: "Photobooth steps" });
    const layout = within(bar).getByRole("button", { name: /Layout/ });
    fireEvent.click(layout);
    expect(ws.messages.at(-1)).toEqual({ type: "step-back" });
    expect(within(bar).getAllByRole("button")).toEqual([layout]); // (not Shoot, Pick, Style or Done)
  });

  it("P9: once a photo is taken, Layout in the steps bar isn't clickable", async () => {
    await renderShoot(booth({}, { screen: "shooting", photos: ["host"] }));
    const bar = screen.getByRole("list", { name: "Photobooth steps" });
    expect(within(bar).queryAllByRole("button")).toEqual([]);
  });

  it("P5: a true-to-scale preview of your strip or card: a 4-cut strip has 4 photo slots; a Grid is a sideways card", async () => {
    const ws = await renderShoot();
    const preview = screen.getByTestId("card-preview");
    expect(screen.getByRole("region", { name: "Steps" })).toContainElement(preview);
    expect(preview).toHaveAttribute("data-format", "strip");
    expect(within(preview).getAllByTestId("preview-slot")).toHaveLength(4);
    server(ws, { type: "booth", booth: booth({ layout: "grid" }), by: "guest" });
    const grid = screen.getByTestId("card-preview");
    expect(grid).toHaveAttribute("data-format", "card");
    expect(grid).toHaveAttribute("data-orientation", "sideways");
    expect(within(grid).getAllByTestId("preview-slot")).toHaveLength(4);
  });

  it("P7: a Polaroid has 3 slots (1 + 2 extras)", async () => {
    await renderShoot(booth({ layout: "polaroid" }));
    expect(slots()).toHaveLength(3);
  });

  it("P6: a new booth starts on 1 by 1 with 3s; the timer cycles 3 → 5 → 10 in either mode; 1 by 1 switches", async () => {
    const ws = await renderShoot(booth({}, { ...DEFAULT_BOOTH.shoot }));
    expect(screen.getByRole("button", { name: "1 by 1" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("6 photos, each when you both press Take photo")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Timer: 3 seconds" }));
    expect(ws.messages.at(-1)).toEqual({
      type: "set-shoot",
      timer: 5,
      oneByOne: true,
      crop: "halves",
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
      crop: "halves",
    });
    server(ws, { type: "booth", booth: booth({}, { oneByOne: false, timer: 10 }), by: "host" });
    expect(screen.getByRole("button", { name: "1 by 1" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("6 photos, one every 10 seconds")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Timer: 10 seconds" }));
    expect(ws.messages.at(-1)).toEqual({
      type: "set-shoot",
      timer: 3,
      oneByOne: false,
      crop: "halves",
    });
  });

  it("P3: on a strip there's no Halves or Full choice (always Halves)", async () => {
    await renderShoot(); // a 4-cut strip
    expect(screen.queryByRole("radiogroup", { name: "Photo" })).not.toBeInTheDocument();
  });

  it("P6: on a card, Halves or Full is a choice of two", async () => {
    const ws = await renderShoot(booth({ layout: "grid" }));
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
    // The same size, each with a drawing (Halves: one frame split; Full: two whole frames), so neither looks bigger.
    const [halves, full] = within(photo).getAllByRole("radio");
    expect(within(halves!).getByTestId("crop-drawing")).toHaveAttribute("data-kind", "halves");
    expect(within(full!).getByTestId("crop-drawing")).toHaveAttribute("data-kind", "full");
    expect(halves).toHaveAttribute("data-size", "equal");
    expect(full).toHaveAttribute("data-size", "equal");
  });

  it("P4: the videos are shown in the photo's shape (one camera's shape, 16:9), joined (Halves) or whole (Full, on the Grid)", async () => {
    const ws = await renderShoot();
    const frame = screen.getByTestId("photo-frame");
    expect(frame).toHaveAttribute("data-aspect", String(16 / 9)); // (jsdom rewrites style.aspectRatio)
    expect(frame).toHaveAttribute("data-crop", "halves");
    server(ws, {
      type: "booth",
      booth: booth({ layout: "grid" }, { crop: "full" }),
      by: "guest",
    });
    expect(screen.getByTestId("photo-frame")).toHaveAttribute("data-aspect", String(16 / 9));
    expect(screen.getByTestId("photo-frame")).toHaveAttribute("data-crop", "full");
    expect(screen.getByTestId("self-video")).toHaveClass("object-contain"); // whole camera, nothing cut
    // …and its border fits the camera's own picture (16:9 until the camera says otherwise), not a half.
    expect(screen.getByTestId("self-tile")).toHaveAttribute("data-aspect", String(16 / 9));
  });

  it("P8: I'm ready names the layout and settings you saw; then 'Waiting for Sam…'", async () => {
    const ws = await renderShoot(booth({ layout: "grid" }, { crop: "full" }));
    fireEvent.click(screen.getByRole("button", { name: "I'm ready" }));
    expect(ws.messages.at(-1)).toEqual({
      type: "set-ready",
      ready: true,
      layout: "grid",
      shoot: { timer: 10, oneByOne: false, crop: "full" },
    });
    server(ws, {
      type: "booth",
      booth: booth({ layout: "grid", ready: { host: true, guest: false } }, { crop: "full" }),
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

  it("P5: the settings fit one row (timer, 1 by 1, Halves, Full); Swap sides is under the cameras", async () => {
    await renderShoot(booth({ layout: "grid" }));
    const row = screen.getByTestId("settings-row");
    for (const el of [
      screen.getByRole("button", { name: /^Timer/ }),
      screen.getByRole("button", { name: "1 by 1" }),
      screen.getByRole("radio", { name: "Halves" }),
      screen.getByRole("radio", { name: "Full" }),
    ]) {
      expect(row).toContainElement(el);
    }
    expect(row).toHaveClass("flex-nowrap");
    const swap = screen.getByRole("button", { name: "Swap sides" });
    expect(screen.getByRole("region", { name: "Steps" })).not.toContainElement(swap);
    expect(screen.getByTestId("get-ready-cameras")).toContainElement(swap);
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
    // The strip/card preview is to the right of the cameras, level with them.
    const stage = screen.getByTestId("shoot-stage");
    expect(stage).toContainElement(screen.getByTestId("photo-frame"));
    expect(stage).toContainElement(screen.getByTestId("card-preview"));
    expect(
      screen
        .getByTestId("photo-frame")
        .compareDocumentPosition(screen.getByTestId("card-preview")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Steps" })).not.toBeInTheDocument();
    const controls = screen.getByRole("group", { name: "Shoot controls" });
    expect(within(controls).getByRole("button", { name: "Swap sides" })).toBeInTheDocument();
    expect(within(controls).getByRole("button", { name: "Stop" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "1 by 1" })).not.toBeInTheDocument(); // (settings locked)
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
    expect(captures).toEqual([{ aspect: 16 / 9, crop: "halves" }]);
    // …and the strip preview's first photo shows it.
    expect(within(screen.getByTestId("card-preview")).getAllByRole("img")).toHaveLength(2); // both halves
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
    expect(partnerCaptures).toEqual([{ aspect: 16 / 9, crop: "halves" }]);
    expect(
      within(first).getByRole("img", { name: "Photo 1, Sam's half (preview)" }),
    ).toHaveAttribute("src", "blob:partner-1");
    expect(first).not.toHaveTextContent("Arrives with a later update");
  });

  it("P7: the photo slots are centred (a 2-cut's 4 don't leave a gap on one side)", async () => {
    await renderShoot(booth({ layout: "2-cut" }));
    expect(slots()).toHaveLength(4);
    expect(screen.getByRole("list", { name: "Photos" })).toHaveClass("justify-center");
  });

  it("P16: the strip/card preview shows Halves (one frame split) or Full (two whole frames)", async () => {
    const ws = await renderShoot(booth({ layout: "grid" }));
    const frames = () =>
      within(
        within(screen.getByTestId("card-preview")).getAllByTestId("preview-slot")[0]!,
      ).queryAllByTestId("preview-frame").length;
    expect(frames()).toBe(1);
    server(ws, { type: "booth", booth: booth({ layout: "grid" }, { crop: "full" }), by: "host" });
    expect(frames()).toBe(2);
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
  it("Take photo (both), then 3, 2, 1; then waiting for Take photo again", async () => {
    const ws = await renderShoot(booth({}, { oneByOne: true, timer: 3, screen: "shooting" }));
    fireEvent.click(screen.getByRole("button", { name: "Take photo" }));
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
    expect(screen.queryByRole("button", { name: "Take photo" })).not.toBeInTheDocument();
    await later(2_000);
    expect(screen.getByTestId("countdown")).toHaveTextContent(/^1$/); // 3, 2, 1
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
