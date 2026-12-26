import { DEFAULT_BOOTH, type BoothState, type Peer } from "@magnolia/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerLinkOptions } from "@/features/call/peer";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { channelPair, fakeJpeg, type FakeDataChannel } from "@/test/fakeDataChannel";
import { FakeSocket, type ServerMessageWithoutClock } from "@/test/fakeSocket";
import { FakeStream, asStream } from "@/test/fakeMedia";
import { PhotoExchange } from "./photoExchange";
import { RoomView } from "./RoomView";

/**
 * #18: sending your photos to your partner, and Pick, on screen (tests written from docs/specs/18-pick.md before
 * the code). The clock is faked; the camera, the captures and the direct channel are pretend ones. Your partner's
 * browser is played by a real PhotoExchange on the other end of the channel.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/features/rooms/Turnstile", () => ({ Turnstile: () => null }));

const host: Peer = { role: "host", name: "Alex" };
const guest: Peer = { role: "guest", name: "Sam" };
const urls = new WeakMap<Blob, string>();
let received = 0;
type StoredPhoto = {
  left: "host" | "guest";
  you?: Blob;
  partner?: Blob;
  partnerFull?: boolean;
};
let saved: Map<string, Map<number, StoredPhoto>>;
/** The partner's browser: what it received from you. */
let partnerGot: Array<{ index: number; whose: string }>;
let partnerEx: PhotoExchange | null;
let links: PeerLinkOptions[];
/** Photo images released from memory. */
let revoked: string[];

beforeEach(() => {
  FakeSocket.reset();
  saved = new Map();
  partnerGot = [];
  partnerEx = null;
  links = [];
  received = 0;
  revoked = [];
  vi.useFakeTimers({ now: 1_000_000, toFake: ["setTimeout", "clearTimeout", "Date"] });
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
  partnerEx?.destroy();
  vi.useRealTimers();
});

const deps = (): Partial<ConnectionDeps> => ({
  check: vi.fn(async () => ({ ok: true }) as CheckResult),
  takeJoinPass: () => false,
  createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
});
let captured = 0;
const shootDeps = {
  capture: async (_aspect: number, who: "you" | "partner") => {
    const photo = fakeJpeg(1000 + captured++);
    urls.set(photo, `blob:${who}-${captured}`);
    return photo;
  },
  toUrl: (photo: Blob) => urls.get(photo) ?? `blob:received-${++received}`,
  revoke: (url: string) => void revoked.push(url),
  decode: async () => ({ width: 960, height: 1080 }),
  store: {
    load: async (code: string) =>
      [...(saved.get(code) ?? new Map()).entries()].map(([index, p]) => ({ index, ...p })),
    save: async (code: string, index: number, part: Partial<StoredPhoto>) => {
      const booth = saved.get(code) ?? new Map<number, StoredPhoto>();
      booth.set(index, { ...booth.get(index), ...part } as StoredPhoto);
      saved.set(code, booth);
    },
    remove: async (code: string, index: number) => void saved.get(code)?.delete(index),
    clear: async (code: string) => void saved.delete(code),
  },
};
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

/** 2 cut: 4 photos, 2 slots. */
const picking = (pick: Array<number | null> = [null, null], over: Partial<BoothState> = {}) =>
  ({
    ...DEFAULT_BOOTH,
    layout: "2-cut",
    step: "pick",
    pick,
    ...over,
    shoot: {
      ...DEFAULT_BOOTH.shoot,
      screen: "done",
      photos: ["host", "host", "host", "host"],
    },
  }) as BoothState;

/** This browser kept your 4 photos (and previews of Sam's) from the shoot. */
function keptFromTheShoot(fullFromSam: number[] = []) {
  const m = new Map<number, StoredPhoto>();
  for (let i = 0; i < 4; i++) {
    const you = fakeJpeg(2000 + i);
    const partner = fakeJpeg(3000 + i);
    urls.set(you, `blob:kept-you-${i + 1}`);
    urls.set(partner, `blob:kept-partner-${i + 1}`);
    m.set(i, { left: "host", you, partner, partnerFull: fullFromSam.includes(i) });
  }
  saved.set("ABCDEF", m);
}

async function renderRoom(b: BoothState) {
  render(
    <RoomView code="ABCDEF" connectionDeps={deps()} callDeps={callDeps} shootDeps={shootDeps} />,
  );
  await act(async () => {});
  const ws = FakeSocket.latest();
  act(() => {
    ws.serverOpen();
    ws.serverSend({ type: "welcome", you: host, peers: [guest], maxParticipants: 2, booth: b });
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Turn on camera" }));
  });
  return ws;
}

/**
 * Sam joins the call and the direct channel opens. `samHas`: the photos Sam's browser already holds (theirs and
 * the copies of yours); Sam sends their own halves for `samSends`.
 */
async function samConnects(
  ws: FakeSocket,
  counted: number,
  { samSends = [] as number[], samHasYours = [] as number[] } = {},
): Promise<FakeDataChannel> {
  act(() =>
    ws.serverSend({
      type: "signal",
      from: "guest",
      signal: { kind: "media", session: "samsession1", camera: true, mic: false },
    }),
  );
  const link = links.at(-1)!;
  const [mine, theirs] = channelPair();
  partnerEx = new PhotoExchange({
    decode: async () => ({ width: 960, height: 1080 }),
    onPhoto: (index, whose) => partnerGot.push({ index, whose }),
  });
  partnerEx.update({
    taken: counted,
    counting: counted,
    mine: new Map(samSends.map((i) => [i, fakeJpeg(5000 + i)])),
    theirs: new Map(samHasYours.map((i) => [i, fakeJpeg(6000 + i)])),
  });
  partnerEx.attach(theirs);
  await act(async () => link.onChannel?.(mine as unknown as RTCDataChannel));
  await flush();
  return mine;
}
const flush = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });
const server = (ws: FakeSocket, msg: ServerMessageWithoutClock) => act(() => ws.serverSend(msg));
const later = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const card = () => screen.getByRole("list", { name: "Your card" });
const tray = () => screen.getByRole("list", { name: "Your photos" });
const slotButton = (n: number) =>
  within(card()).getByRole("button", { name: new RegExp(`^Slot ${n}`) });
const photoButton = (n: number) =>
  within(tray()).getByRole("button", { name: new RegExp(`^Photo ${n}\\b`) });
const sent = (ws: FakeSocket, type: string) => ws.messages.filter((m) => m.type === type);

describe("#18 P1, P2: your photos go to your partner; theirs replace the previews", () => {
  it("P1: a photo you take is sent to Sam once it counts (1 s after it)", async () => {
    const ws = await renderRoom({
      ...DEFAULT_BOOTH,
      step: "shoot",
      shoot: {
        ...DEFAULT_BOOTH.shoot,
        timer: 10,
        oneByOne: false,
        screen: "shooting",
        run: { startedAt: Date.now(), count: 6, sides: [] },
      },
    });
    await samConnects(ws, 0);
    await later(10_000); // the photo
    await flush();
    expect(partnerGot).toEqual([]); // (not until it counts)
    partnerEx!.update({ taken: 1, counting: 1, mine: new Map(), theirs: new Map() });
    await later(1_000);
    await flush();
    expect(partnerGot).toEqual([{ index: 0, whose: "partner" }]);
  });

  it("P1: Sam's full photo replaces the preview of their half (and is saved, P2)", async () => {
    keptFromTheShoot();
    const ws = await renderRoom(picking());
    expect(
      within(tray()).getAllByRole("img", { name: "Photo 1, Sam's half (preview)" })[0],
    ).toBeInTheDocument();
    await samConnects(ws, 4, { samSends: [0] });
    expect(within(tray()).getAllByRole("img", { name: "Photo 1, Sam's half" })[0]).toHaveAttribute(
      "src",
      expect.stringMatching(/^blob:received-/),
    );
    expect(within(tray()).queryByRole("img", { name: "Photo 1, Sam's half (preview)" })).toBeNull();
    expect(saved.get("ABCDEF")?.get(0)).toMatchObject({ partnerFull: true });
  });

  it("P2: after a reload, Sam's full photos are still here (not needed again)", async () => {
    keptFromTheShoot([0, 1]);
    await renderRoom(picking());
    await act(async () => {});
    expect(within(tray()).getAllByRole("img", { name: "Photo 2, Sam's half" })[0]).toHaveAttribute(
      "src",
      "blob:kept-partner-2",
    );
    expect(
      within(tray()).getAllByRole("img", { name: "Photo 3, Sam's half (preview)" })[0],
    ).toBeInTheDocument();
  });

  it("P3: back on a cleared browser, Sam's browser sends your own halves back", async () => {
    // (nothing kept here)
    const ws = await renderRoom(picking());
    await samConnects(ws, 4, { samSends: [0, 1, 2, 3], samHasYours: [0, 1, 2, 3] });
    expect(within(tray()).getAllByRole("img", { name: "Photo 4, your half" })[0]).toHaveAttribute(
      "src",
      expect.stringMatching(/^blob:received-/),
    );
    expect(saved.get("ABCDEF")?.get(3)?.you).toBeDefined();
  });

  it("P3: a photo neither browser has any more says so, and can't be picked", async () => {
    const ws = await renderRoom(picking());
    await samConnects(ws, 4, { samSends: [0, 1, 2], samHasYours: [0, 1, 2] });
    const lost = photoButton(4);
    expect(lost).toBeDisabled();
    expect(lost).toHaveTextContent("This photo was lost");
  });
});

describe("#18 P5: the Pick screen", () => {
  it("'Pick your photos', the card's empty numbered slots, and all the photos; no Back", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(picking());
    expect(screen.getByRole("heading", { name: "Pick your photos" })).toBeInTheDocument();
    expect(within(card()).getAllByRole("listitem")).toHaveLength(2);
    expect(slotButton(1)).toHaveAccessibleName("Slot 1, empty");
    expect(slotButton(2)).toHaveAccessibleName("Slot 2, empty");
    expect(within(tray()).getAllByRole("listitem")).toHaveLength(4);
    // P9: no Back, and the steps bar's Shoot isn't clickable.
    expect(screen.queryByRole("button", { name: /Back/ })).not.toBeInTheDocument();
  });

  it("a photo whose half from Sam hasn't arrived yet has a 'Sending…' mark", async () => {
    keptFromTheShoot([0, 1, 2]);
    await renderRoom(picking());
    expect(photoButton(4)).toHaveTextContent("Sending…");
    expect(photoButton(1)).not.toHaveTextContent("Sending…");
  });
});

describe("#18 P6, P7: putting photos on the card", () => {
  it("click a photo: it goes in the earliest empty slot", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(picking());
    fireEvent.click(photoButton(3));
    expect(sent(ws, "set-pick")).toEqual([{ type: "set-pick", slot: 0, photo: 2, was: null }]);
    server(ws, { type: "booth", booth: picking([2, null]), by: "host" });
    fireEvent.click(photoButton(1));
    expect(sent(ws, "set-pick").at(-1)).toEqual({ type: "set-pick", slot: 1, photo: 0, was: null });
  });

  it("#84: two photos clicked before the room has answered the first: the second goes in the next empty slot (it was lost: both named slot 1)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(picking());
    fireEvent.click(photoButton(1));
    fireEvent.click(photoButton(2));
    expect(sent(ws, "set-pick")).toEqual([
      { type: "set-pick", slot: 0, photo: 0, was: null },
      { type: "set-pick", slot: 1, photo: 1, was: null },
    ]);
  });

  it("#84 (negative): the same photo clicked twice before the answer isn't put in a second slot", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(picking());
    fireEvent.click(photoButton(1));
    fireEvent.click(photoButton(1));
    expect(sent(ws, "set-pick")).toEqual([{ type: "set-pick", slot: 0, photo: 0, was: null }]);
  });

  it("#84: your partner took that slot first (the room's answer): your next photo goes in the earliest empty one again", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(picking());
    fireEvent.click(photoButton(1));
    server(ws, { type: "booth", booth: picking([3, null]), by: "guest" });
    fireEvent.click(photoButton(2));
    expect(sent(ws, "set-pick").at(-1)).toEqual({ type: "set-pick", slot: 1, photo: 1, was: null });
  });

  it("#84: once the room has answered, that slot is the card's again: taken off at once, it's the earliest empty one", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(picking());
    fireEvent.click(photoButton(1));
    server(ws, { type: "booth", booth: picking([0, null]), by: "host" });
    server(ws, { type: "booth", booth: picking([null, null]), by: "guest" }); // (Sam takes it off)
    fireEvent.click(photoButton(3));
    expect(sent(ws, "set-pick").at(-1)).toEqual({ type: "set-pick", slot: 0, photo: 2, was: null });
  });

  it("#84 (boundary): a move the room never answers is forgotten after 2 s: that slot is empty again", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(picking());
    fireEvent.click(photoButton(1));
    await act(async () => {
      vi.advanceTimersByTime(1_999);
    });
    fireEvent.click(photoButton(2));
    expect(sent(ws, "set-pick").at(-1)).toEqual({ type: "set-pick", slot: 1, photo: 1, was: null });
    await act(async () => {
      vi.advanceTimersByTime(2_001);
    });
    fireEvent.click(photoButton(3));
    expect(sent(ws, "set-pick").at(-1)).toEqual({ type: "set-pick", slot: 0, photo: 2, was: null });
  });

  it("the earliest empty slot, even before a filled one (slot 1 empty, slot 2 filled)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(picking([null, 3]));
    fireEvent.click(photoButton(1));
    expect(sent(ws, "set-pick")).toEqual([{ type: "set-pick", slot: 0, photo: 0, was: null }]);
  });

  it("a full card: click a photo (selected, nothing moves), then the slot it replaces", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(picking([0, 1]));
    fireEvent.click(photoButton(3));
    expect(sent(ws, "set-pick")).toEqual([]);
    expect(photoButton(3)).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(slotButton(2));
    expect(sent(ws, "set-pick")).toEqual([{ type: "set-pick", slot: 1, photo: 2, was: 1 }]);
  });

  it("the Polaroid (one slot): clicking a photo replaces what's there", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const b = picking([1], { layout: "polaroid" });
    b.shoot = { ...b.shoot, photos: ["host", "host", "host"] };
    const ws = await renderRoom(b);
    fireEvent.click(photoButton(3));
    expect(sent(ws, "set-pick")).toEqual([{ type: "set-pick", slot: 0, photo: 2, was: 1 }]);
  });

  it("an empty slot says what to do", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(picking([0, null]));
    expect(slotButton(2)).toHaveTextContent("Click or drag a photo here");
    expect(slotButton(1)).not.toHaveTextContent("Click or drag");
  });

  it("a photo already on the card: click it, then a slot, to move it there", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(picking([0, null]));
    fireEvent.click(photoButton(1));
    expect(sent(ws, "set-pick")).toEqual([]);
    fireEvent.click(slotButton(2));
    expect(sent(ws, "set-pick")).toEqual([{ type: "set-pick", slot: 1, photo: 0, was: null }]);
  });

  it("the steps bar is in the top bar, with Leave room and the room code (#20 P5)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(picking());
    const top = screen.getByRole("banner");
    expect(within(top).getByRole("list", { name: "Photobooth steps" })).toBeInTheDocument();
    expect(within(top).getByRole("button", { name: "Leave room" })).toBeInTheDocument();
    expect(within(top).getByTestId("booth-chip")).toBeInTheDocument();
  });

  it("#19 P12: the cameras are one size whatever the layout (changed by #30 P39: their column is the same for every layout; the sizes are measured in e2e)", async () => {
    const looks: string[] = [];
    for (const [layout, slots, photos] of [
      ["2-cut", 2, 4],
      ["4-cut", 4, 6],
      ["grid", 4, 6],
      ["polaroid", 1, 3],
    ] as const) {
      const b = picking(Array(slots).fill(null), { layout });
      b.shoot = { ...b.shoot, photos: Array(photos).fill("host") };
      await renderRoom(b);
      const cams = screen.getByRole("region", { name: "Booth" });
      expect(cams).toBe(screen.getByTestId("step-cameras"));
      // Nothing about the cameras or their column changes with the layout.
      looks.push(
        [
          screen.getByTestId("step-columns").className,
          screen.getByTestId("step-columns").style.cssText,
          cams.className,
          cams.style.cssText,
        ].join("|"),
      );
      cleanup();
      FakeSocket.reset();
    }
    expect(new Set(looks).size).toBe(1);
  });

  it("the cameras are in the photo's shape, as on the shoot screen (16:9) (changed by #30 P39: each camera, stacked)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(picking());
    // Each tile in the stack is 16:9 (measured in e2e); two of them, yours and Sam's.
    const cams = screen.getByRole("region", { name: "Booth" });
    expect(cams).toHaveClass("[&>*]:aspect-video");
    expect(cams.querySelectorAll(":scope > [data-role]")).toHaveLength(2);
  });

  it("the layout (changed by #30 P39): the cameras on the left, the card in the middle, on the right the heading, the photos (2 cut: 2 to a row) and Next", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(picking());
    const cams = screen.getByTestId("step-cameras");
    const side = screen.getByTestId("step-side");
    const follows = (a: Element, b: Element) =>
      !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(cams, card())).toBe(true);
    expect(follows(card(), side)).toBe(true);
    expect(cams).not.toContainElement(tray());
    expect(side).toContainElement(screen.getByRole("heading", { name: "Pick your photos" }));
    expect(side).toContainElement(tray());
    expect(tray()).toHaveClass("grid-cols-2");
  });

  it("#19 P12: Next (changed by #30 P39: in the right-hand column under the photos, on every layout, 4 cut too)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(picking());
    const after = (a: Element, b: Element) =>
      !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByTestId("step-side")).toContainElement(
      screen.getByRole("button", { name: "Next" }),
    );
    expect(after(tray(), screen.getByRole("button", { name: "Next" }))).toBe(true);
    cleanup();
    FakeSocket.reset();
    const strip = picking([null, null, null, null], { layout: "4-cut" });
    strip.shoot = { ...strip.shoot, photos: Array(6).fill("host") };
    await renderRoom(strip);
    expect(screen.getByTestId("step-side")).toContainElement(
      screen.getByRole("button", { name: "Next" }),
    );
    expect(screen.getByTestId("step-cameras")).not.toContainElement(
      screen.getByRole("button", { name: "Next" }),
    );
  });

  it("the photos per row: 2 for every layout (changed by #32 P47: bigger photos)", async () => {
    for (const [layout, cols, photos] of [
      ["4-cut", 2, 6],
      ["grid", 2, 6],
      ["polaroid", 2, 3],
    ] as const) {
      const b = picking(Array(layout === "polaroid" ? 1 : 4).fill(null), { layout });
      b.shoot = { ...b.shoot, photos: Array(photos).fill("host") };
      await renderRoom(b);
      expect(tray()).toHaveClass(`grid-cols-${cols}`);
      cleanup();
      FakeSocket.reset();
    }
  });

  it("#19 P13: the card has its band (its shape as on Style) but no Magnolia and no date yet", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(picking());
    const band = screen.getByTestId("card-band");
    expect(band).toBeEmptyDOMElement();
    expect(band.style.height).not.toBe("");
    expect(within(screen.getByTestId("pick-card")).queryByText("Magnolia")).toBeNull();
    expect(within(screen.getByTestId("pick-card")).queryByText(/1969|1970/)).toBeNull();
    // Plain white with a black outline (the look comes with Style).
    // Plain white paper (changed by #30: no ink outline; white in dark mode too, like a real card).
    expect(screen.getByTestId("pick-card")).toHaveClass("bg-white");
  });

  it("drag a photo into a slot", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(picking([2, null]));
    fireEvent.dragStart(photoButton(4));
    fireEvent.dragOver(slotButton(1));
    fireEvent.drop(slotButton(1));
    expect(sent(ws, "set-pick")).toEqual([{ type: "set-pick", slot: 0, photo: 3, was: 2 }]);
  });

  it("drag a photo from one slot to another (the room swaps them)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(picking([2, 0]));
    fireEvent.dragStart(slotButton(1));
    fireEvent.drop(slotButton(2));
    expect(sent(ws, "set-pick")).toEqual([{ type: "set-pick", slot: 1, photo: 2, was: 0 }]);
  });

  it("the × (or dragging it off the card onto the photos) takes a photo off", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(picking([2, 0]));
    fireEvent.click(within(card()).getByRole("button", { name: "Take photo 3 off the card" }));
    fireEvent.dragStart(slotButton(2));
    fireEvent.drop(tray());
    expect(sent(ws, "set-pick")).toEqual([
      { type: "set-pick", slot: 0, photo: null, was: 2 },
      { type: "set-pick", slot: 1, photo: null, was: 0 },
    ]);
  });

  it("the card shows the room's answer (Sam's move), with each photo's halves (changed by #32 P26: the list says which slot)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(picking());
    server(ws, { type: "booth", booth: picking([null, 1]), by: "guest" });
    expect(slotButton(2)).toHaveAccessibleName("Slot 2: photo 2");
    expect(
      within(slotButton(2)).getByRole("img", { name: "Photo 2, your half" }),
    ).toBeInTheDocument();
    expect(photoButton(2)).toHaveTextContent("2/2");
    expect(photoButton(2)).not.toHaveTextContent("On the card");
  });

  it("keyboard: Enter on a photo puts it on the card", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(picking());
    photoButton(2).focus();
    fireEvent.click(document.activeElement!); // (Enter on a button is a click)
    expect(sent(ws, "set-pick")).toEqual([{ type: "set-pick", slot: 0, photo: 1, was: null }]);
  });

  it("a photo that was lost can't be dragged", async () => {
    const ws = await renderRoom(picking());
    fireEvent.dragStart(photoButton(1)); // (nothing at all from Sam's browser or this one)
    fireEvent.drop(slotButton(1));
    expect(sent(ws, "set-pick")).toEqual([]);
  });
});

describe("#18 P8: Next, together", () => {
  it("greyed out until every slot is filled", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(picking([0, null]));
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
  });

  it("greyed out until the card's photos have arrived from Sam: 'Waiting for Sam's photo 3…'", async () => {
    keptFromTheShoot([0, 1]);
    const ws = await renderRoom(picking([0, 2]));
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    expect(screen.getByText("Waiting for Sam's photo 3…")).toBeInTheDocument();
    await samConnects(ws, 4, { samSends: [2] });
    expect(screen.getByRole("button", { name: "Next" })).toBeEnabled();
  });

  it("Next sends the card you saw; then 'Waiting for Sam' (changed by #32 W: no '…')", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(picking([3, 1]));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(sent(ws, "set-ready").at(-1)).toEqual({
      type: "set-ready",
      ready: true,
      layout: "2-cut",
      pick: [3, 1],
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), // (the host's date: #19 P9)
    });
    server(ws, {
      type: "booth",
      booth: { ...picking([3, 1]), ready: { host: true, guest: false } },
      by: "host",
    });
    expect(screen.getByText("Waiting for Sam")).toBeInTheDocument();
  });

  it("both pressed Next: on to Style (#19)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(picking([3, 1]));
    server(ws, { type: "booth", booth: picking([3, 1], { step: "style" }), by: "guest" });
    expect(screen.getByRole("heading", { name: "Style your card" })).toBeInTheDocument();
  });
});

describe("#18 P2 (privacy): your photos never go anywhere else", () => {
  it("nothing photo-shaped goes to the room: only moves and Nexts", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(picking());
    await samConnects(ws, 4, { samSends: [0, 1, 2, 3], samHasYours: [] });
    expect(partnerGot).toHaveLength(4);
    for (const m of ws.sent) expect(m.length).toBeLessThan(1000);
    cleanup();
  });
});

describe("#18 (review): images are released from memory", () => {
  it("the preview of Sam's half is released when their real one replaces it", async () => {
    keptFromTheShoot();
    const ws = await renderRoom(picking());
    await samConnects(ws, 4, { samSends: [0] });
    expect(revoked).toContain("blob:kept-partner-1");
    expect(revoked).not.toContain("blob:kept-you-1");
  });

  it("your own half is never replaced by one 'sent back' (yours is here)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(picking());
    await samConnects(ws, 4, { samHasYours: [0, 1, 2, 3] });
    expect(within(tray()).getAllByRole("img", { name: "Photo 1, your half" })[0]).toHaveAttribute(
      "src",
      "blob:kept-you-1",
    );
    expect(revoked).toEqual([]);
  });
});

describe("#25 P9: a new person in your partner's seat isn't sent this round's photos", () => {
  const marked = (newPerson: { host: boolean; guest: boolean }) =>
    picking([null, null], { newPerson } as Partial<BoothState>);

  it("the room says someone new took Sam's seat: when they connect, none of this round's photos are sent", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(picking());
    server(ws, { type: "booth", booth: marked({ host: false, guest: true }), by: "guest" });
    await samConnects(ws, 4, { samHasYours: [] });
    expect(partnerGot).toEqual([]);
  });

  it("after a reload too (the room's state says so): nothing is sent", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(marked({ host: false, guest: true }));
    await samConnects(ws, 4, { samHasYours: [] });
    expect(partnerGot).toEqual([]);
  });

  it("negative: Sam back with their own key (no new person): they still get them", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(marked({ host: false, guest: false }));
    await samConnects(ws, 4, { samHasYours: [] });
    expect(partnerGot.filter((p) => p.whose === "partner")).toHaveLength(4);
  });

  it("only your partner's seat counts: your own seat marked doesn't stop you sending to Sam", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(marked({ host: true, guest: false }));
    await samConnects(ws, 4, { samHasYours: [] });
    expect(partnerGot.filter((p) => p.whose === "partner")).toHaveLength(4);
  });
});

describe("#42 P7, P15: Pick says what each photo is; no block inside a button", () => {
  it("screen readers hear 'lost', 'still arriving' and 'in slot N'", async () => {
    const ws = await renderRoom(picking([2, null]));
    await samConnects(ws, 4, { samSends: [0, 1, 2], samHasYours: [0, 1, 2] });
    expect(photoButton(4)).toHaveAccessibleName("Photo 4, lost");
    expect(photoButton(3)).toHaveAccessibleName("Photo 3, in slot 1");
    expect(photoButton(1)).toHaveAccessibleName("Photo 1");
  });

  it("a photo whose half from Sam hasn't arrived: 'still arriving'", async () => {
    keptFromTheShoot([0, 1, 2]);
    await renderRoom(picking());
    expect(photoButton(4)).toHaveAccessibleName("Photo 4, still arriving");
  });

  it("no <div> inside a photo's button (a button may only hold inline content)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(picking());
    for (const n of [1, 2, 3, 4]) expect(photoButton(n).querySelector("div")).toBeNull();
  });
});

describe("#48 P7: Pick never gets stuck", () => {
  const samCamera = (ws: FakeSocket) =>
    act(() =>
      ws.serverSend({
        type: "signal",
        from: "guest",
        signal: { kind: "media", session: "samsession1", camera: true, mic: false },
      }),
    );

  it("the link drops while Sam's photos are on their way: they show as lost straight away", async () => {
    keptFromTheShoot([]);
    const ws = await renderRoom(picking());
    samCamera(ws);
    act(() => links.at(-1)!.onState("connected"));
    act(() => links.at(-1)!.onState("connecting")); // dropped
    expect(within(tray()).getAllByText("This photo was lost")).toHaveLength(4);
  });

  it("…the video never connects at all (it failed): lost too, so Next isn't waited on forever", async () => {
    keptFromTheShoot([]);
    const ws = await renderRoom(picking());
    samCamera(ws);
    act(() => links.at(-1)!.onState("failed"));
    expect(within(tray()).getAllByText("This photo was lost")).toHaveLength(4);
  });

  it("while it's still connecting after a reload (never connected yet here): not lost, they're coming", async () => {
    keptFromTheShoot([]);
    const ws = await renderRoom(picking());
    samCamera(ws);
    act(() => links.at(-1)!.onState("connecting"));
    expect(within(tray()).queryAllByText("This photo was lost")).toHaveLength(0);
  });

  it("the link comes back and the photos arrive: no longer lost", async () => {
    keptFromTheShoot([]);
    const ws = await renderRoom(picking());
    samCamera(ws);
    act(() => links.at(-1)!.onState("connected"));
    act(() => links.at(-1)!.onState("connecting"));
    act(() => links.at(-1)!.onState("connected"));
    await samConnects(ws, 4, { samSends: [0, 1, 2, 3], samHasYours: [0, 1, 2, 3] });
    expect(within(tray()).queryAllByText("This photo was lost")).toHaveLength(0);
  });
});
