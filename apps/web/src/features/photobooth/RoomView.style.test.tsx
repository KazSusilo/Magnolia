import { DEFAULT_BOOTH, type BoothState, type Peer } from "@magnolia/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerLinkOptions } from "@/features/call/peer";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { channelPair, fakeJpeg, type FakeDataChannel } from "@/test/fakeDataChannel";
import { FakeSocket, type ServerMessageWithoutClock } from "@/test/fakeSocket";
import { FakeStream, asStream } from "@/test/fakeMedia";
import type { CardRequest } from "./cardImage";
import { PhotoExchange } from "./photoExchange";
import { resetAnalytics, setBooth, startAnalytics } from "@/lib/analytics";
import { resetDateFeedback } from "./DateFeedback";
import { RoomView } from "./RoomView";

/**
 * #19: Style and the Done screen (tests written from docs/specs/19-style.md before the code). The clock is faked;
 * the camera, the captures, the direct channel, drawing the card and saving the file are pretend ones. Your
 * partner's browser is played by a real PhotoExchange on the other end of the channel.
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
/** The cards drawn, and the files saved. */
let made: CardRequest[];
let savedFiles: Array<{ file: Blob; name: string }>;
let makeFails: boolean;

beforeEach(() => {
  FakeSocket.reset();
  saved = new Map();
  partnerGot = [];
  partnerEx = null;
  links = [];
  received = 0;
  revoked = [];
  made = [];
  savedFiles = [];
  makeFails = false;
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
  makeCard: async (card: CardRequest) => {
    made.push(card);
    return makeFails ? null : new Blob(["card"], { type: "image/jpeg" });
  },
  saveFile: (file: Blob, name: string) => void savedFiles.push({ file, name }),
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

async function renderRoom(b: BoothState, me: Peer = host, { alone = false } = {}) {
  render(
    <RoomView code="ABCDEF" connectionDeps={deps()} callDeps={callDeps} shootDeps={shootDeps} />,
  );
  await act(async () => {});
  const ws = FakeSocket.latest();
  act(() => {
    ws.serverOpen();
    ws.serverSend({
      type: "welcome",
      you: me,
      peers: alone ? [] : [me.role === "host" ? guest : host],
      maxParticipants: 2,
      booth: b,
    });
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
const card = () => screen.getByRole("list", { name: "Your card" });
const sent = (ws: FakeSocket, type: string) => ws.messages.filter((m) => m.type === type);

/**
 * 2 cut on Style: photos 4 and 1 on the card (photo 4 taken with Sam on the left), in `frame` (#30 P38: the card's
 * frame is the one you both picked, so each of your picks is `frame` too unless `frames` says otherwise).
 */
const styling = (over: Partial<BoothState> = {}) =>
  ({
    ...DEFAULT_BOOTH,
    layout: "2-cut",
    step: "style",
    pick: [3, 0],
    frame: "white",
    date: "2026-12-06",
    frames: { host: over.frame ?? "white", guest: over.frame ?? "white" },
    ...over,
    shoot: {
      ...DEFAULT_BOOTH.shoot,
      screen: "done",
      photos: ["host", "host", "host", "guest"],
    },
  }) as BoothState;
const finished = (over: Partial<BoothState> = {}) => styling({ step: "done", ...over });

// (#30 P38: the styles are radios in a radiogroup, in two tabs: Classic and Special since #32 P27.)
const frames = () => screen.getByRole("radiogroup", { name: "Styles" });
const showTab = (name: "Classic" | "Special") =>
  fireEvent.click(screen.getByRole("tab", { name: new RegExp(`^${name}`) }));
const frameButton = (name: string) => {
  if (name === "Gradient" && !within(frames()).queryByRole("radio", { name: /^Gradient/ }))
    showTab("Special");
  else if (name !== "Gradient" && within(frames()).queryByRole("radio", { name: /^Gradient/ }))
    showTab("Classic");
  return within(frames()).getByRole("radio", { name });
};
const styleCard = () => screen.getByTestId("style-card");
/**
 * Done's lines (#32 P30): each shown once on screen (hidden from screen readers) and read aloud from one status
 * area ("Ready"), so they're checked in both places.
 */
const doneSide = () => screen.getByTestId("done-actions");
const announced = () => within(doneSide()).getByRole("status", { name: "Ready" });
const shownLines = () =>
  Array.from(doneSide().querySelectorAll("p[aria-hidden]")).map((l) => l.textContent);
const expectLine = (text: string) => {
  expect(shownLines()).toContain(text);
  expect(announced()).toHaveTextContent(text);
};
const expectNoLine = (text: string) => {
  expect(shownLines()).not.toContain(text);
  expect(announced()).not.toHaveTextContent(text);
};
/** What this browser kept: photo `i`'s halves (as stored). */
const keptHalf = (i: number, who: "you" | "partner") => saved.get("ABCDEF")!.get(i)![who]!;

describe("#19 P1: the Style screen", () => {
  it("the styles: a small swatch each, in its colours (changed by #30 P38: not a card-shaped preview, so no corner is cut off on any layout) (changed by #32 P28: a rounded square, not round)", async () => {
    for (const [layout, pick] of [
      ["2-cut", [3, 0]],
      ["4-cut", [3, 0, 1, 2]],
      ["grid", [3, 0, 1, 2]],
      ["polaroid", [3]],
    ] as const) {
      keptFromTheShoot([0, 1, 2, 3]);
      await renderRoom(styling({ layout, pick: [...pick] }));
      const swatch = frameButton("Pink").querySelector<HTMLElement>("[data-swatch]")!;
      expect(swatch).toHaveStyle({ background: "#fbd3e1" });
      expect(swatch).not.toHaveClass("rounded-full");
      // No card shape to cut: nothing inside the swatch, whatever the layout.
      expect(swatch).toBeEmptyDOMElement();
      cleanup();
      FakeSocket.reset();
    }
  });

  it('"Style your card": the card with the photos you picked, in their slots; the 8 styles; Done (changed by #30 P38: in two tabs, Classic and Your colours) (changed by #32 P27, P29: Special; Select)', async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(styling());
    expect(screen.getByRole("heading", { name: "Style your card" })).toBeInTheDocument();
    const slots = within(card()).getAllByRole("listitem");
    expect(slots).toHaveLength(2);
    expect(within(slots[0]!).getByRole("img", { name: "Photo 4, your half" })).toBeInTheDocument();
    expect(within(slots[1]!).getByRole("img", { name: "Photo 1, your half" })).toBeInTheDocument();
    const tabs = within(screen.getByRole("tablist", { name: "Kinds of style" })).getAllByRole(
      "tab",
    );
    expect(tabs.map((t) => t.textContent)).toEqual(["Classic", "Special"]);
    // White (yours) is a classic, so that tab is open.
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    const names = () =>
      within(frames())
        .getAllByRole("radio")
        .map((b) => b.textContent);
    expect(names()).toEqual(["Black", "White", "Cream", "Pink", "Blue", "Mint", "Slate"]);
    showTab("Special");
    expect(names()).toEqual(["Gradient"]);
    expect(screen.getByRole("button", { name: "Select" })).toBeEnabled();
    expect(screen.getByRole("region", { name: "Booth" })).toBeInTheDocument();
  });

  it("the photos keep their sides (photo 4: Sam on the left)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(styling());
    const halves = within(within(card()).getAllByRole("listitem")[0]!).getAllByRole("img");
    expect(halves.map((h) => h.getAttribute("alt"))).toEqual([
      "Photo 4, Sam's half",
      "Photo 4, your half",
    ]);
  });

  it("Pick's controls are gone: nothing on the card can be moved", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(styling());
    expect(within(card()).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("list", { name: "Your photos" })).toBeNull();
  });
});

describe("#19 P2: the frames", () => {
  it("White (the default): a white frame, dark ink text", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(styling());
    expect(styleCard()).toHaveStyle({ background: "#ffffff", color: "#1f1b24" });
    // (changed by #30 P38: the styles are radios)
    expect(frameButton("White")).toHaveAttribute("aria-checked", "true");
  });

  it("Black: black, white text", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(styling({ frame: "black" }));
    expect(styleCard()).toHaveStyle({ background: "#1b1c1f", color: "#ffffff" });
  });

  it("Gradient: pink at the top to blue at the bottom, white text (changed by #36 P3: deeper blue)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(styling({ frame: "gradient" }));
    expect(styleCard().style.background).toMatch(
      /linear-gradient\((to bottom, )?(#e8579c|rgb\(232, 87, 156\)),? ?(0%)?, ?(#2f62d6|rgb\(47, 98, 214\))/,
    );
    expect(styleCard()).toHaveStyle({ color: "#ffffff" });
  });
});

describe("#19 P3: one shared choice", () => {
  it("clicking a frame asks the room; the room's answer is what shows, with who chose it (changed by #30 P38: it's your own pick; the card's frame changes when you both picked the same) (changed by #32 P14, P29: the card on screen shows your pick; Select stays)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(styling());
    fireEvent.click(frameButton("Black"));
    expect(sent(ws, "set-frame")).toEqual([{ type: "set-frame", frame: "black" }]);
    expect(frameButton("White")).toHaveAttribute("aria-checked", "true"); // (until the room says so)
    // The room: your pick is Black, Sam's still White: the card's frame stays White, but you see yours (#32 P14).
    server(ws, {
      type: "booth",
      booth: styling({ frame: "white", frames: { host: "black", guest: "white" } }),
      by: "host",
    });
    expect(frameButton("Black")).toHaveAttribute("aria-checked", "true");
    expect(frameButton("White, Sam's pick")).toHaveAttribute("aria-checked", "false");
    expect(styleCard()).toHaveStyle({ background: "#1b1c1f" });
    expect(screen.getByRole("button", { name: "Select" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Go to/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Sam is looking at/)).toHaveTextContent("Sam is looking at White");
    // Sam comes to yours: the card is Black, and who made it so is said.
    server(ws, {
      type: "booth",
      booth: styling({ frame: "black", frames: { host: "black", guest: "black" } }),
      by: "guest",
    });
    expect(styleCard()).toHaveStyle({ background: "#1b1c1f" });
    expect(screen.getByText("Sam chose Black")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Select" })).toBeInTheDocument();
    // You go to the Gradient (another tab), Sam follows: "You" when your pick made it so.
    fireEvent.click(frameButton("Gradient"));
    server(ws, {
      type: "booth",
      booth: styling({ frame: "black", frames: { host: "gradient", guest: "black" } }),
      by: "host",
    });
    server(ws, {
      type: "booth",
      booth: styling({ frame: "gradient", frames: { host: "gradient", guest: "gradient" } }),
      by: "guest",
    });
    expect(frameButton("Gradient")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("Sam chose Gradient")).toBeInTheDocument();
  });

  it("#30 P38: Sam's style is a shortcut to it (changed by #32 P29: the name in 'Sam is looking at Mint')", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(
      styling({ frame: "white", frames: { host: "white", guest: "mint" } }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Mint" }));
    expect(sent(ws, "set-frame")).toEqual([{ type: "set-frame", frame: "mint" }]);
  });

  it("clicking the frame that's already chosen sends nothing (changed by #30 P38: your own pick)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(styling({ frame: "black" }));
    fireEvent.click(frameButton("Black"));
    expect(sent(ws, "set-frame")).toEqual([]);
  });
});

describe("#19 P4: Done, together", () => {
  it("Select names the frame you saw; then it waits for Sam (changed by #32 P29: 'Select'; W: no '…')", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(styling({ frame: "gradient" }));
    fireEvent.click(screen.getByRole("button", { name: "Select" }));
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({
      type: "set-ready",
      ready: true,
      layout: "2-cut",
      frame: "gradient",
    });
    server(ws, {
      type: "booth",
      booth: styling({ frame: "gradient", ready: { host: true, guest: false } }),
      by: "host",
    });
    expect(screen.getByRole("status", { name: "Ready" })).toHaveTextContent("Waiting for Sam");
  });

  it("no Back on Style", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(styling());
    expect(screen.queryByRole("button", { name: /back/i })).toBeNull();
  });
});

describe("#19 P5, P6: the Done screen and Download", () => {
  it('"Your card is ready": the card in your frame, Download; no frames to choose; the steps bar on Done', async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(finished({ frame: "black" }));
    expect(screen.getByRole("heading", { name: "Your card is ready" })).toBeInTheDocument();
    expect(styleCard()).toHaveStyle({ background: "#1b1c1f" });
    expect(screen.queryByRole("group", { name: "Styles" })).toBeNull();
    expect(screen.getByRole("button", { name: "Download" })).toBeEnabled();
    const steps = screen.getByRole("list", { name: "Photobooth steps" });
    expect(within(steps).getByText("Done").closest("[aria-current]")).toHaveAttribute(
      "aria-current",
      "step",
    );
    expect(screen.getByRole("region", { name: "Booth" })).toBeInTheDocument();
  });

  it("Download draws the card from the full photos, in order, each with its sides, and saves it", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(finished({ frame: "gradient" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Download" }));
    });
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ layout: "2-cut", frame: "gradient", date: "2026-12-06" });
    // Photo 4: Sam on the left; photo 1: you on the left.
    // (The very files this browser kept, by identity: `toEqual` sees any two files as equal.)
    const sent = made[0]!.photos.flat();
    const expected = [
      keptHalf(3, "partner"),
      keptHalf(3, "you"),
      keptHalf(0, "you"),
      keptHalf(0, "partner"),
    ];
    expect(sent).toHaveLength(4);
    expected.forEach((file, i) => expect(sent[i]).toBe(file));
    expect(savedFiles.map((f) => f.name)).toEqual(["magnolia-2-cut-2026-12-06.jpg"]);
    expect(savedFiles[0]!.file.type).toBe("image/jpeg");
  });

  it("as often as you like; nothing is sent to the room or to Sam", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(finished());
    const before = ws.messages.length;
    for (let i = 0; i < 2; i++) {
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Download" }));
      });
    }
    expect(savedFiles).toHaveLength(2);
    expect(ws.messages.slice(before).filter((m) => m.type !== "signal")).toEqual([]);
  });

  it("negative: if the card can't be drawn, it says so and saves nothing (changed by #32 P30: shown and read aloud)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    makeFails = true;
    await renderRoom(finished());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Download" }));
    });
    expect(savedFiles).toEqual([]);
    expectLine("Couldn't make your card. Try again.");
  });
});

describe("#19 P8: only when the photos are all here", () => {
  it("Sam's half of photo 1 still arriving: Getting your photos…, Download waits (changed by #32 P30: shown and read aloud)", async () => {
    keptFromTheShoot([3]); // (photo 1's is still the preview)
    await renderRoom(finished());
    expect(screen.getByRole("button", { name: "Download" })).toBeDisabled();
    expectLine("Getting your photos…");
  });

  it("…and once it arrives, Download works", async () => {
    keptFromTheShoot([3]);
    const ws = await renderRoom(finished());
    await samConnects(ws, 4, { samSends: [0], samHasYours: [0, 1, 2, 3] });
    expect(screen.getByRole("button", { name: "Download" })).toBeEnabled();
    expectNoLine("Getting your photos…");
  });

  it("a photo lost (neither browser has it): the card can't be downloaded (changed by #32 P30: shown and read aloud)", async () => {
    keptFromTheShoot([3]);
    const ws = await renderRoom(finished());
    await samConnects(ws, 4, { samHasYours: [0, 1, 2, 3] }); // (Sam no longer has their half of photo 1)
    expect(screen.getByRole("button", { name: "Download" })).toBeDisabled();
    expectLine("A photo was lost, so this card can't be downloaded");
  });
});

describe("#19 P10: Go again, together", () => {
  it("Go again appears once you've downloaded (not before) (changed by #30 P19: Lobby / Again)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(finished());
    expect(screen.queryByRole("button", { name: "Again" })).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Download" }));
    });
    expect(screen.getByRole("button", { name: "Again" })).toBeEnabled();
  });

  it("(review) a photo was lost (the card can't be downloaded): Go again straight away, so you're not stuck (changed by #30 P19: Lobby / Again)", async () => {
    keptFromTheShoot([3]);
    const ws = await renderRoom(finished());
    await samConnects(ws, 4, { samHasYours: [0, 1, 2, 3] }); // (Sam no longer has their half of photo 1)
    expect(screen.getByRole("button", { name: "Download" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Again" })).toBeEnabled();
  });

  it("(review) the status lines are read aloud (in the status area) (changed by #32 P30: one status area for Done's lines)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(finished({ ready: { host: false, guest: true } }));
    expectLine("Sam is ready to go again");
    server(ws, { type: "peer-left", role: "guest" });
    expectLine("Sam left. You can still download your card.");
  });

  it("negative: a download that failed doesn't count (changed by #30 P19: Lobby / Again)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    makeFails = true;
    await renderRoom(finished());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Download" }));
    });
    expect(screen.queryByRole("button", { name: "Again" })).toBeNull();
  });

  it("Sam pressed it before you downloaded: a line says so, and Go again still waits for your download (changed by #30 P19: Lobby / Again) (changed by #32 P30: shown and read aloud)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(finished({ ready: { host: false, guest: true } }));
    expectLine("Sam is ready to go again");
    expect(screen.queryByRole("button", { name: "Again" })).toBeNull();
  });

  it("after downloading: Go again, with the warning to download first; it sends a Ready for the Done screen (changed by #30 P19: Lobby / Again) (changed by #32 P30: 'Don't forget to download your card'; W: no '…')", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(finished());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Download" }));
    });
    expect(screen.getByRole("button", { name: "Again" })).toBeEnabled();
    expect(screen.getByText("Don't forget to download your card")).toBeInTheDocument();
    expect(screen.queryByText("Download before you leave")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Again" }));
    expect(sent(ws, "set-ready").at(-1)).toEqual({
      type: "set-ready",
      ready: true,
      layout: "2-cut",
      again: true, // (its own message: a late Done can't count as it; and no style)
    });
    server(ws, {
      type: "booth",
      booth: finished({ ready: { host: true, guest: false } }),
      by: "host",
    });
    expectLine("Waiting for Sam");
  });

  it("both pressed it: back on Layout, and this round's photos are cleared from this browser", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(finished());
    server(ws, {
      type: "booth",
      // (Go again stays in the photobooth: its Layout, #20 P22.)
      booth: { ...DEFAULT_BOOTH, layout: "2-cut", step: "layout" },
      by: "guest",
    });
    expect(screen.getByRole("heading", { name: "Choose layout" })).toBeInTheDocument();
    await flush();
    expect(saved.get("ABCDEF")).toBeUndefined();
  });
});

describe("#19 P12: the cameras are one size on Style and Done, whatever the layout, and as on Pick", () => {
  it("Select, and Lobby / Again (changed by #30 P39: in the right-hand column on every layout, 4 cut too; Lobby and Again on one line) (changed by #32 P29: Style's button is Select)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(styling({ layout: "4-cut", pick: [3, 0, 1, 2] }));
    expect(screen.getByTestId("step-side")).toContainElement(
      screen.getByRole("button", { name: "Select" }),
    );
    expect(screen.getByTestId("step-cameras")).not.toContainElement(
      screen.getByRole("button", { name: "Select" }),
    );
    cleanup();
    FakeSocket.reset();
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(finished());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Download" }));
    });
    const side = screen.getByTestId("step-side");
    const lobby = screen.getByRole("button", { name: "Lobby" });
    const again = screen.getByRole("button", { name: "Again" });
    expect(side).toContainElement(screen.getByRole("button", { name: "Download" }));
    expect(side).toContainElement(lobby);
    // One line: side by side in one row of two.
    expect(lobby.parentElement).toBe(again.parentElement);
    expect(lobby.parentElement).toHaveClass("grid-cols-2");
  });

  it("the cameras' column is the same for every layout, on Pick, Style and Done (changed by #30 P39: one arrangement for all three, so the cameras never move)", async () => {
    const looks: string[] = [];
    for (const [layout, pick] of [
      ["2-cut", [3, 0]],
      ["4-cut", [3, 0, 1, 2]],
      ["grid", [3, 0, 1, 2]],
      ["polaroid", [3]],
    ] as const) {
      for (const step of ["pick", "style", "done"] as const) {
        keptFromTheShoot([0, 1, 2, 3]);
        await renderRoom(styling({ layout, pick: [...pick], step }));
        const cams = screen.getByRole("region", { name: "Booth" });
        expect(cams).toBe(screen.getByTestId("step-cameras"));
        // Nothing per layout or per step on the cameras or the columns (the sizes are measured in e2e).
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
    }
    expect(looks[0]).toMatch(/lg:grid-cols-\[minmax\(0,\d+rem\)_/); // (a fixed width in rem)
    expect(new Set(looks).size).toBe(1);
  });
});

describe("#19 P11: the Done screen is yours, even alone", () => {
  it("Sam leaves on the Done screen: you keep the card and Download; Go again waits (changed by #30 P19: Lobby / Again) (changed by #32 P30: shown and read aloud)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(finished());
    server(ws, { type: "peer-left", role: "guest" });
    expect(screen.getByRole("heading", { name: "Your card is ready" })).toBeInTheDocument();
    expect(screen.queryByText("Your room code")).toBeNull();
    expectLine("Sam left. You can still download your card.");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Download" }));
    });
    expect(savedFiles.map((f) => f.name)).toEqual(["magnolia-2-cut-2026-12-06.jpg"]);
    expect(screen.getByRole("button", { name: "Again" })).toBeDisabled();
  });

  it("alone after a reload on the Done screen: the card and Download, from this browser's photos (changed by #32 P30: shown and read aloud)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(finished(), host, { alone: true });
    expect(screen.getByRole("heading", { name: "Your card is ready" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download" })).toBeEnabled();
    expect(shownLines().some((l) => /You can still download your card/.test(l ?? ""))).toBe(true);
    expect(announced()).toHaveTextContent(/You can still download your card/);
  });

  it("#20 P9 (it was: alone on any other step, the 'invite your partner' screen): alone on Style, you stay on Style", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(styling(), host, { alone: true });
    expect(screen.getByRole("heading", { name: "Style your card" })).toBeInTheDocument();
    // (This browser never saw their name: "Your partner".)
    expect(screen.getByTestId("partner-tile")).toHaveTextContent(
      "Your partner left. They can rejoin with the code.",
    );
  });
});

describe("#19 P9: the card's date is the host's", () => {
  it("the card shows the room's date (the host's), the same for both of you (changed by #36 P9: on Done)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(finished({ date: "2026-12-06" }), guest);
    expect(within(styleCard()).getByText("Dec 6, 2026")).toBeInTheDocument();
  });

  it("#36 P9: Magnolia and the date only on Done; Style's band is empty", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(styling({ date: "2026-12-06" }));
    expect(within(styleCard()).queryByText("Magnolia")).not.toBeInTheDocument();
    expect(within(styleCard()).queryByText("Dec 6, 2026")).not.toBeInTheDocument();
    cleanup();
    FakeSocket.reset();
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(finished({ date: "2026-12-06" }));
    expect(within(styleCard()).getByText("Magnolia")).toBeInTheDocument();
    expect(within(styleCard()).getByText("Dec 6, 2026")).toBeInTheDocument();
  });

  it("the host's Ready tells the room its own date; the guest's doesn't", async () => {
    const at = new Date(Date.now());
    const today = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
    const ws = await renderRoom({ ...DEFAULT_BOOTH, step: "layout" });
    fireEvent.click(screen.getByRole("button", { name: "Select" })); // (Ready, on Layout)
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ date: today });
    cleanup();
    FakeSocket.reset();
    const ws2 = await renderRoom({ ...DEFAULT_BOOTH, step: "layout" }, guest);
    fireEvent.click(screen.getByRole("button", { name: "Select" })); // (Ready, on Layout)
    expect(sent(ws2, "set-ready").at(-1)).not.toHaveProperty("date");
  });

  it("boundary: no date from the room yet (an older booth): your own date, on the card and the file", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(finished({ date: null }));
    const at = new Date(Date.now());
    const today = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
    expect(
      within(styleCard()).getByText(
        at.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }),
      ),
    ).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Download" }));
    });
    expect(savedFiles[0]!.name).toBe(`magnolia-2-cut-${today}.jpg`);
  });
});

describe("#25 P1-P4: Back to lobby, next to Go again (now Lobby and Again, #30 P19)", () => {
  const lobbyButton = () => screen.getByRole("button", { name: "Lobby" });
  const downloaded = async () => {
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Download" }));
    });
  };
  const choosing = (over: Partial<BoothState> & { choice?: "again" | "lobby" | null }) =>
    finished(over as Partial<BoothState>);

  it("P1: once you've downloaded, Back to lobby on the left and Go again on the right (neither before) (changed by #30 P19: Lobby / Again)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(finished());
    expect(screen.queryByRole("button", { name: "Lobby" })).toBeNull();
    await downloaded();
    const back = lobbyButton();
    const again = screen.getByRole("button", { name: "Again" });
    expect(back).toBeEnabled();
    // Side by side, Back to lobby first (on the left).
    expect(back.compareDocumentPosition(again) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(back.parentElement!.parentElement).toBe(again.parentElement!.parentElement);
  });

  it("P1: a photo was lost: both straight away, so you're not stuck (changed by #30 P19: Lobby / Again)", async () => {
    keptFromTheShoot([3]);
    const ws = await renderRoom(finished());
    await samConnects(ws, 4, { samHasYours: [0, 1, 2, 3] });
    expect(lobbyButton()).toBeEnabled();
    expect(screen.getByRole("button", { name: "Again" })).toBeEnabled();
  });

  it("P2: Back to lobby sends its own Ready (saying so); then it waits for Sam, and can be taken back (changed by #30 P19: Lobby / Again) (changed by #32 P30, W: 'Waiting for Sam', shown and read aloud)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(finished());
    await downloaded();
    fireEvent.click(lobbyButton());
    expect(sent(ws, "set-ready").at(-1)).toEqual({
      type: "set-ready",
      ready: true,
      layout: "2-cut",
      lobby: true,
    });
    server(ws, {
      type: "booth",
      booth: choosing({ ready: { host: true, guest: false }, choice: "lobby" }),
      by: "host",
    });
    expectLine("Waiting for Sam");
    // Pressed, it says "Not yet"; pressing it takes it back.
    fireEvent.click(screen.getByRole("button", { name: "Not yet" }));
    expect(sent(ws, "set-ready").at(-1)).toEqual({
      type: "set-ready",
      ready: false,
      layout: "2-cut",
      lobby: true,
    });
  });

  it("P2: Sam chose Back to lobby: a line says so (read aloud), not 'ready to go again' (changed by #32 P30: shown and read aloud)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(choosing({ ready: { host: false, guest: true }, choice: "lobby" }));
    expectLine("Sam wants to go back to the lobby");
    expectNoLine("Sam is ready to go again");
  });

  it("P2: Sam chose Go again: that line, not the lobby one (changed by #32 P30: shown and read aloud)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(choosing({ ready: { host: false, guest: true }, choice: "again" }));
    expectLine("Sam is ready to go again");
    expectNoLine("Sam wants to go back to the lobby");
  });

  it("P2: you pressed Go again: Go again says Not yet, Back to lobby can still be pressed (it changes your choice) (changed by #30 P19: Lobby / Again)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(finished());
    await downloaded();
    server(ws, {
      type: "booth",
      booth: choosing({ ready: { host: true, guest: false }, choice: "again" }),
      by: "host",
    });
    expect(screen.getByRole("button", { name: "Not yet" })).toBeInTheDocument();
    fireEvent.click(lobbyButton());
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: true, lobby: true });
  });

  it("P3: alone (Sam left): Back to lobby works on your own; Go again waits (changed by #30 P19: Lobby / Again)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(finished());
    server(ws, { type: "peer-left", role: "guest" });
    await downloaded();
    expect(lobbyButton()).toBeEnabled();
    expect(screen.getByRole("button", { name: "Again" })).toBeDisabled();
  });

  it("P4: both pressed it: the lobby, and this round's photos are cleared from this browser", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(finished());
    server(ws, {
      type: "booth",
      booth: { ...DEFAULT_BOOTH, layout: "2-cut", step: "lobby" },
      by: "guest",
    });
    expect(screen.getByRole("heading", { name: "What shall we do?" })).toBeInTheDocument();
    await flush();
    expect(saved.get("ABCDEF")).toBeUndefined();
  });
});

describe("#51 P4, P6: on the Done screen", () => {
  const BOOTH = "k3m9x2pq7rtz4wcd";
  let stats: Array<{ event: string; props: Record<string, unknown> }>;
  beforeEach(async () => {
    resetAnalytics();
    resetDateFeedback();
    stats = [];
    startAnalytics({
      key: "phc_test",
      load: async () => ({
        init: () => {},
        capture: (event: string, props: Record<string, unknown>) =>
          void stats.push({ event, props }),
      }),
    });
    await act(async () => {});
  });
  const of = (name: string) => stats.filter((s) => s.event === name).map((s) => s.props);

  it("keepsake_saved when the card is downloaded (a Polaroid is a card)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(finished());
    setBooth(BOOTH);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Download" }));
    });
    expect(of("keepsake_saved")).toHaveLength(1);
    expect(of("keepsake_saved")[0]).toMatchObject({ booth: BOOTH, activity: "photobooth" });
    expect(["card", "strip"]).toContain(of("keepsake_saved")[0]!.format);
    expect(of("keepsake_failed")).toEqual([]);
  });

  it("keepsake_failed (drawing) when the card couldn't be made", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    makeFails = true;
    await renderRoom(finished());
    setBooth(BOOTH);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Download" }));
    });
    expect(of("keepsake_failed")).toEqual([
      { booth: BOOTH, activity: "photobooth", reason: "drawing", lang: "en" },
    ]);
    expect(of("keepsake_saved")).toEqual([]);
  });

  it("P6: How was your date? is the very last thing in the Done column", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(finished());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Download" }));
    });
    const column = doneSide();
    const ask = within(column).getByText("How was your date?");
    const reminder = within(column).getByText(/Don't forget to download your/);
    expect(reminder.compareDocumentPosition(ask) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const again = within(column).getByRole("button", { name: "Again" });
    expect(again.compareDocumentPosition(ask) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Nothing visible after it in the column.
    const all = Array.from(column.querySelectorAll("p, button")).filter(
      (el) => !el.classList.contains("sr-only"),
    );
    const last = all.at(-1)!;
    expect(last.closest("[data-testid=date-feedback]")).not.toBeNull();
  });
});
