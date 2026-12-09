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

/** 2 cut on Style: photos 4 and 1 on the card (photo 4 taken with Sam on the left), in `frame`. */
const styling = (over: Partial<BoothState> = {}) =>
  ({
    ...DEFAULT_BOOTH,
    layout: "2-cut",
    step: "style",
    pick: [3, 0],
    frame: "white",
    date: "2026-12-06",
    ...over,
    shoot: {
      ...DEFAULT_BOOTH.shoot,
      screen: "done",
      photos: ["host", "host", "host", "guest"],
    },
  }) as BoothState;
const finished = (over: Partial<BoothState> = {}) => styling({ step: "done", ...over });

const frames = () => screen.getByRole("group", { name: "Styles" });
const frameButton = (name: string) => within(frames()).getByRole("button", { name });
const styleCard = () => screen.getByTestId("style-card");
/** What this browser kept: photo `i`'s halves (as stored). */
const keptHalf = (i: number, who: "you" | "partner") => saved.get("ABCDEF")!.get(i)![who]!;

describe("#19 P1: the Style screen", () => {
  it("the styles: one small card each, previewing your card's shape (2 cut: 2 slots) in its colours, scrolling up and down", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(styling({ layout: "2-cut" }));
    expect(frames()).toHaveStyle({ overflowY: "auto" });
    const pink = frameButton("Pink");
    const preview = within(pink).getByTestId("style-preview");
    expect(preview).toHaveStyle({ background: "#fbd3e1" });
    expect(within(preview).getAllByTestId("style-preview-slot")).toHaveLength(2);
    cleanup();
    FakeSocket.reset();
    await renderRoom(styling({ layout: "4-cut", pick: [3, 0, 1, 2] }));
    expect(
      within(within(frameButton("Mint")).getByTestId("style-preview")).getAllByTestId(
        "style-preview-slot",
      ),
    ).toHaveLength(4);
  });

  it('"Style your card": the card with the photos you picked, in their slots; the 8 styles; Done', async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(styling());
    expect(screen.getByRole("heading", { name: "Style your card" })).toBeInTheDocument();
    const slots = within(card()).getAllByRole("listitem");
    expect(slots).toHaveLength(2);
    expect(within(slots[0]!).getByRole("img", { name: "Photo 4, your half" })).toBeInTheDocument();
    expect(within(slots[1]!).getByRole("img", { name: "Photo 1, your half" })).toBeInTheDocument();
    expect(
      within(frames())
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Black", "White", "Cream", "Pink", "Blue", "Mint", "Slate", "Gradient"]);
    expect(screen.getByRole("button", { name: "Done" })).toBeEnabled();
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
    expect(frameButton("White")).toHaveAttribute("aria-pressed", "true");
  });

  it("Black: black, white text", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(styling({ frame: "black" }));
    expect(styleCard()).toHaveStyle({ background: "#1b1c1f", color: "#ffffff" });
  });

  it("Gradient: pink at the top to blue at the bottom, white text", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(styling({ frame: "gradient" }));
    expect(styleCard().style.background).toMatch(
      /linear-gradient\((to bottom, )?(#e8579c|rgb\(232, 87, 156\)),? ?(0%)?, ?(#4a86e8|rgb\(74, 134, 232\))/,
    );
    expect(styleCard()).toHaveStyle({ color: "#ffffff" });
  });
});

describe("#19 P3: one shared choice", () => {
  it("clicking a frame asks the room; the room's answer is what shows, with who chose it", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(styling());
    fireEvent.click(frameButton("Black"));
    expect(sent(ws, "set-frame")).toEqual([{ type: "set-frame", frame: "black" }]);
    expect(frameButton("White")).toHaveAttribute("aria-pressed", "true"); // (until the room says so)
    server(ws, { type: "booth", booth: styling({ frame: "black" }), by: "host" });
    expect(frameButton("Black")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("You chose Black")).toBeInTheDocument();
    server(ws, { type: "booth", booth: styling({ frame: "gradient" }), by: "guest" });
    expect(frameButton("Gradient")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Sam chose Gradient")).toBeInTheDocument();
  });

  it("clicking the frame that's already chosen sends nothing", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(styling({ frame: "black" }));
    fireEvent.click(frameButton("Black"));
    expect(sent(ws, "set-frame")).toEqual([]);
  });
});

describe("#19 P4: Done, together", () => {
  it("Done names the frame you saw; then it waits for Sam", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(styling({ frame: "gradient" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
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
    expect(screen.getByRole("status", { name: "Ready" })).toHaveTextContent("Waiting for Sam…");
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

  it("negative: if the card can't be drawn, it says so and saves nothing", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    makeFails = true;
    await renderRoom(finished());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Download" }));
    });
    expect(savedFiles).toEqual([]);
    expect(screen.getByText("Couldn't make your card. Try again.")).toBeInTheDocument();
  });
});

describe("#19 P8: only when the photos are all here", () => {
  it("Sam's half of photo 1 still arriving: Getting your photos…, Download waits", async () => {
    keptFromTheShoot([3]); // (photo 1's is still the preview)
    await renderRoom(finished());
    expect(screen.getByRole("button", { name: "Download" })).toBeDisabled();
    expect(screen.getByText("Getting your photos…")).toBeInTheDocument();
  });

  it("…and once it arrives, Download works", async () => {
    keptFromTheShoot([3]);
    const ws = await renderRoom(finished());
    await samConnects(ws, 4, { samSends: [0], samHasYours: [0, 1, 2, 3] });
    expect(screen.getByRole("button", { name: "Download" })).toBeEnabled();
    expect(screen.queryByText("Getting your photos…")).toBeNull();
  });

  it("a photo lost (neither browser has it): the card can't be downloaded", async () => {
    keptFromTheShoot([3]);
    const ws = await renderRoom(finished());
    await samConnects(ws, 4, { samHasYours: [0, 1, 2, 3] }); // (Sam no longer has their half of photo 1)
    expect(screen.getByRole("button", { name: "Download" })).toBeDisabled();
    expect(
      screen.getByText("A photo was lost, so this card can't be downloaded"),
    ).toBeInTheDocument();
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

  it("(review) the status lines are read aloud (in the status area)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(finished({ ready: { host: false, guest: true } }));
    const status = screen.getByText("Sam is ready to go again").closest("[role=status]");
    expect(status).not.toBeNull();
    server(ws, { type: "peer-left", role: "guest" });
    expect(
      screen.getByText("Sam left. You can still download your card.").closest("[role=status]"),
    ).not.toBeNull();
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

  it("Sam pressed it before you downloaded: a line says so, and Go again still waits for your download (changed by #30 P19: Lobby / Again)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(finished({ ready: { host: false, guest: true } }));
    expect(screen.getByText("Sam is ready to go again")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Again" })).toBeNull();
  });

  it("after downloading: Go again, with the warning to download first; it sends a Ready for the Done screen (changed by #30 P19: Lobby / Again)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(finished());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Download" }));
    });
    expect(screen.getByRole("button", { name: "Again" })).toBeEnabled();
    expect(screen.getByText("Download before you leave")).toBeInTheDocument();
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
    expect(screen.getByText("Waiting for Sam…")).toBeInTheDocument();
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
  it("Done and Go again: at the bottom of the left column on the 4 cut, below everything on the others", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(styling({ layout: "4-cut", pick: [3, 0, 1, 2] }));
    expect(screen.getByTestId("style-left")).toContainElement(
      screen.getByRole("button", { name: "Done" }),
    );
    cleanup();
    FakeSocket.reset();
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(styling());
    expect(screen.getByTestId("style-left")).not.toContainElement(
      screen.getByRole("button", { name: "Done" }),
    );
  });

  it("the left column's width is the same for every layout, on Style and on Done (changed by #30 P31: on Done the cameras are stacked in a fixed left column)", async () => {
    const styleWidths: string[] = [];
    const doneColumns: string[] = [];
    for (const [layout, pick] of [
      ["2-cut", [3, 0]],
      ["4-cut", [3, 0, 1, 2]],
      ["grid", [3, 0, 1, 2]],
      ["polaroid", [3]],
    ] as const) {
      for (const step of ["style", "done"] as const) {
        keptFromTheShoot([0, 1, 2, 3]);
        await renderRoom(styling({ layout, pick: [...pick], step }));
        if (step === "style") {
          expect(screen.getByRole("region", { name: "Booth" })).toHaveStyle({ width: "100%" });
          styleWidths.push(
            screen.getByTestId("style-left").parentElement!.style.getPropertyValue("--cam-w"),
          );
        } else {
          // Done: the cameras' column is set by the grid's template alone (nothing per layout on the cameras).
          const cams = screen.getByTestId("done-cameras");
          expect(cams).toBe(screen.getByRole("region", { name: "Booth" }));
          expect(cams.style.width).toBe("");
          expect(screen.getByTestId("done-layout")).toContainElement(cams);
          doneColumns.push(
            screen
              .getByTestId("done-layout")
              .className.split(" ")
              .filter((c) => c.startsWith("lg:grid-cols-"))
              .join(" "),
          );
        }
        cleanup();
        FakeSocket.reset();
      }
    }
    expect(styleWidths[0]).not.toBe("");
    expect(new Set(styleWidths).size).toBe(1);
    expect(doneColumns[0]).toMatch(/^lg:grid-cols-\[minmax\(0,\d+rem\)_/); // (a fixed width in rem)
    expect(new Set(doneColumns).size).toBe(1);
  });
});

describe("#19 P11: the Done screen is yours, even alone", () => {
  it("Sam leaves on the Done screen: you keep the card and Download; Go again waits (changed by #30 P19: Lobby / Again)", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    const ws = await renderRoom(finished());
    server(ws, { type: "peer-left", role: "guest" });
    expect(screen.getByRole("heading", { name: "Your card is ready" })).toBeInTheDocument();
    expect(screen.queryByText("Your room code")).toBeNull();
    expect(screen.getByText("Sam left. You can still download your card.")).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Download" }));
    });
    expect(savedFiles.map((f) => f.name)).toEqual(["magnolia-2-cut-2026-12-06.jpg"]);
    expect(screen.getByRole("button", { name: "Again" })).toBeDisabled();
  });

  it("alone after a reload on the Done screen: the card and Download, from this browser's photos", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(finished(), host, { alone: true });
    expect(screen.getByRole("heading", { name: "Your card is ready" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download" })).toBeEnabled();
    expect(screen.getByText(/You can still download your card/)).toBeInTheDocument();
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
  it("the card shows the room's date (the host's), the same for both of you", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(styling({ date: "2026-12-06" }), guest);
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

  it("P2: Back to lobby sends its own Ready (saying so); then it waits for Sam, and can be taken back (changed by #30 P19: Lobby / Again)", async () => {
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
    expect(screen.getByText("Waiting for Sam…").closest("[role=status]")).not.toBeNull();
    // Pressed, it says "Not yet"; pressing it takes it back.
    fireEvent.click(screen.getByRole("button", { name: "Not yet" }));
    expect(sent(ws, "set-ready").at(-1)).toEqual({
      type: "set-ready",
      ready: false,
      layout: "2-cut",
      lobby: true,
    });
  });

  it("P2: Sam chose Back to lobby: a line says so (read aloud), not 'ready to go again'", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(choosing({ ready: { host: false, guest: true }, choice: "lobby" }));
    const line = screen.getByText("Sam wants to go back to the lobby");
    expect(line.closest("[role=status]")).not.toBeNull();
    expect(screen.queryByText("Sam is ready to go again")).toBeNull();
  });

  it("P2: Sam chose Go again: that line, not the lobby one", async () => {
    keptFromTheShoot([0, 1, 2, 3]);
    await renderRoom(choosing({ ready: { host: false, guest: true }, choice: "again" }));
    expect(screen.getByText("Sam is ready to go again")).toBeInTheDocument();
    expect(screen.queryByText("Sam wants to go back to the lobby")).toBeNull();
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
