import { DEFAULT_BOOTH, type BoothState, type Peer } from "@magnolia/shared";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerLinkOptions } from "@/features/call/peer";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { FakeSocket, type ServerMessageWithoutClock } from "@/test/fakeSocket";
import { FakeStream, asStream } from "@/test/fakeMedia";
import { RoomView } from "./RoomView";

/**
 * #20 your colour (tests written from docs/specs/20-lobby.md before the code). The colours are the spec's,
 * written out. The camera and the video link are pretend ones.
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/features/rooms/Turnstile", () => ({ Turnstile: () => null }));

const host: Peer = { role: "host", name: "Alex" };
const guest: Peer = { role: "guest", name: "Sam" };

beforeEach(() => {
  FakeSocket.reset();
  localStorage.clear();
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
  createLink: (opts: PeerLinkOptions) => ({
    session: opts.session,
    setLocalStream: () => {},
    handle: async () => {},
    close: () => {},
  }),
};

const lobby = (over: Partial<BoothState> = {}): BoothState => ({
  ...DEFAULT_BOOTH,
  colours: { host: "pink", guest: "blue" },
  ...over,
});

async function renderRoom(b: BoothState = lobby(), { me = host, alone = false } = {}) {
  render(<RoomView code="ABCDEF" connectionDeps={deps()} callDeps={callDeps} />);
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
  return ws;
}
const server = (ws: FakeSocket, msg: ServerMessageWithoutClock) => act(() => ws.serverSend(msg));
const sent = (ws: FakeSocket, type: string) => ws.messages.filter((m) => m.type === type);
const brush = () => screen.getByRole("button", { name: "Change your colour" });
const panel = () => screen.getByRole("dialog", { name: "Your colour" });
const swatch = (name: RegExp | string) => within(panel()).getByRole("button", { name });
const personColour = (tile: HTMLElement) => tile.style.getPropertyValue("--person-color");
const selfTile = () => screen.getByTestId("self-tile");
const partnerTile = () => screen.getByTestId("partner-tile");
const tag = (tile: HTMLElement) =>
  (tile.querySelector("[data-name-tag]") ?? within(tile).getAllByRole("button")[0]) as HTMLElement;

describe("#20 P11: the brush", () => {
  it("on your own video only, first in the cluster, reachable with Tab; not on your partner's", async () => {
    await renderRoom();
    expect(within(selfTile()).getByRole("button", { name: "Change your colour" })).toBe(brush());
    expect(brush().tabIndex).not.toBe(-1);
    expect(within(partnerTile()).queryByRole("button", { name: "Change your colour" })).toBeNull();
  });

  it("alone in the lobby too", async () => {
    await renderRoom(lobby(), { alone: true });
    expect(brush()).toBeInTheDocument();
  });
});

describe("#20 P12: the panel", () => {
  it("opens over your own video: 'Your colour', the 8 named in order, yours ticked, your partner's crossed out", async () => {
    await renderRoom();
    fireEvent.click(brush());
    expect(selfTile()).toContainElement(panel());
    const names = within(panel())
      .getAllByRole("button")
      .filter((b) => b.getAttribute("aria-label") !== "Close")
      .map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual([
      "Blue, Sam's colour",
      "Pink",
      "Yellow",
      "Green",
      "Violet",
      "Red",
      "Teal",
      "Orange",
    ]);
    expect(swatch("Pink")).toHaveAttribute("aria-pressed", "true");
    expect(swatch("Red")).toHaveAttribute("aria-pressed", "false");
    // (Not clickable, but reachable with Tab, so a keyboard user hears "Sam's colour": review.)
    expect(swatch("Blue, Sam's colour")).toHaveAttribute("aria-disabled", "true");
    expect(swatch("Blue, Sam's colour")).not.toBeDisabled();
  });

  it("choosing one tells the room and changes it at once on your screen (your outline)", async () => {
    const ws = await renderRoom();
    fireEvent.click(brush());
    fireEvent.click(swatch("Teal"));
    expect(sent(ws, "set-colour")).toEqual([{ type: "set-colour", colour: "teal" }]);
    expect(personColour(selfTile())).toBe("#14b8a6");
    expect(swatch("Teal")).toHaveAttribute("aria-pressed", "true");
    // It stays open while you try them.
    expect(panel()).toBeInTheDocument();
  });

  it("your partner's crossed-out colour can't be chosen (nothing sent)", async () => {
    const ws = await renderRoom();
    fireEvent.click(brush());
    fireEvent.click(swatch("Blue, Sam's colour"));
    expect(sent(ws, "set-colour")).toEqual([]);
  });

  it("Esc closes it, focus back on the brush", async () => {
    await renderRoom();
    fireEvent.click(brush());
    fireEvent.keyDown(panel(), { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Your colour" })).not.toBeInTheDocument();
    expect(brush()).toHaveFocus();
  });

  it("✕ closes it, focus back on the brush", async () => {
    await renderRoom();
    fireEvent.click(brush());
    fireEvent.click(within(panel()).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog", { name: "Your colour" })).not.toBeInTheDocument();
    expect(brush()).toHaveFocus();
  });

  it("a click outside closes it", async () => {
    await renderRoom();
    fireEvent.click(brush());
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("dialog", { name: "Your colour" })).not.toBeInTheDocument();
  });

  it("the brush again closes it (a toggle)", async () => {
    await renderRoom();
    fireEvent.click(brush());
    fireEvent.click(brush());
    expect(screen.queryByRole("dialog", { name: "Your colour" })).not.toBeInTheDocument();
  });

  it("pressing Ready closes it", async () => {
    await renderRoom();
    fireEvent.click(brush());
    fireEvent.click(screen.getByRole("button", { name: "Ready" }));
    expect(screen.queryByRole("dialog", { name: "Your colour" })).not.toBeInTheDocument();
  });

  it("opening it puts focus on your colour (keyboard: then Tab through them)", async () => {
    await renderRoom();
    fireEvent.click(brush());
    expect(swatch("Pink")).toHaveFocus();
  });
});

describe("#20 P21: at most one colour change per 250 ms", () => {
  it("clicking fast: the first at once, then the last one you clicked (not every one)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const ws = await renderRoom();
    fireEvent.click(brush());
    fireEvent.click(swatch("Teal"));
    fireEvent.click(swatch("Red"));
    fireEvent.click(swatch("Green"));
    expect(sent(ws, "set-colour").map((m) => m.colour)).toEqual(["teal"]);
    // Your screen shows the last one at once.
    expect(personColour(selfTile())).toBe("#22c55e");
    act(() => vi.advanceTimersByTime(250));
    expect(sent(ws, "set-colour").map((m) => m.colour)).toEqual(["teal", "green"]);
  });
});

describe("#20 P14: the room's answer wins", () => {
  it("refused (your partner got there first): yours goes back to the room's", async () => {
    const ws = await renderRoom();
    fireEvent.click(brush());
    fireEvent.click(swatch("Teal"));
    server(ws, {
      type: "booth",
      booth: lobby({ colours: { host: "pink", guest: "teal" } }),
      by: "guest",
    });
    server(ws, {
      type: "error",
      code: "not-allowed",
      message: "That's your partner's colour.",
      about: "colour",
    });
    expect(personColour(selfTile())).toBe("#e8579c");
    expect(swatch("Teal, Sam's colour")).toHaveAttribute("aria-disabled", "true");
  });

  it("(review) refused with no booth message at all: yours still goes back to the room's", async () => {
    const ws = await renderRoom();
    fireEvent.click(brush());
    fireEvent.click(swatch("Teal"));
    server(ws, { type: "error", code: "not-allowed", message: "No.", about: "colour" });
    expect(personColour(selfTile())).toBe("#e8579c");
  });

  it("your partner's change shows on their outline", async () => {
    const ws = await renderRoom();
    server(ws, {
      type: "booth",
      booth: lobby({ colours: { host: "pink", guest: "violet" } }),
      by: "guest",
    });
    expect(personColour(partnerTile())).toBe("#a78bfa");
  });
});

describe("#20 P15: where your colour shows", () => {
  it("your tag: the tint, with the ink for its text; your outline (and its glow) the colour", async () => {
    await renderRoom(lobby({ colours: { host: "green", guest: "orange" } }));
    expect(personColour(selfTile())).toBe("#22c55e");
    expect(tag(selfTile())).toHaveStyle({ backgroundColor: "#dcfce7", color: "#15803d" });
    expect(personColour(partnerTile())).toBe("#f97316");
    expect(tag(partnerTile())).toHaveStyle({ backgroundColor: "#ffedd5", color: "#c2410c" });
  });

  it("the guest sees the same colours (each person's own, not 'me pink')", async () => {
    await renderRoom(lobby({ colours: { host: "green", guest: "orange" } }), { me: guest });
    expect(personColour(selfTile())).toBe("#f97316");
    expect(personColour(partnerTile())).toBe("#22c55e");
  });

  it("before a colour is known (an older room): the starting colours", async () => {
    await renderRoom(lobby({ colours: { host: null, guest: null } }));
    expect(personColour(selfTile())).toBe("#e8579c");
    expect(personColour(partnerTile())).toBe("#4a86e8");
  });

  it("in an activity too (Layout)", async () => {
    await renderRoom(lobby({ step: "layout", colours: { host: "red", guest: "teal" } }));
    expect(personColour(selfTile())).toBe("#ef4444");
    expect(personColour(partnerTile())).toBe("#14b8a6");
  });

  it("the Gradient style's preview is your two colours, the host's at the top", async () => {
    await renderRoom(
      lobby({
        step: "style",
        layout: "2-cut",
        pick: [0, 1],
        colours: { host: "teal", guest: "yellow" },
        shoot: { ...DEFAULT_BOOTH.shoot, screen: "done", photos: ["host", "host", "host", "host"] },
      }),
      { me: guest },
    );
    const preview = within(
      within(screen.getByRole("group", { name: "Styles" })).getByRole("button", {
        name: "Gradient",
      }),
    ).getByTestId("style-preview");
    const bg = preview.style.background || preview.style.backgroundImage;
    expect(bg.indexOf("#14b8a6") >= 0 || bg.indexOf("rgb(20, 184, 166)") >= 0).toBe(true);
    const host = Math.max(bg.indexOf("#14b8a6"), bg.indexOf("rgb(20, 184, 166)"));
    const guestAt = Math.max(bg.indexOf("#facc15"), bg.indexOf("rgb(250, 204, 21)"));
    expect(host).toBeLessThan(guestAt);
  });
});

describe("#20 review: the panel and the keyboard", () => {
  it("Tab out of the panel closes it", async () => {
    await renderRoom();
    fireEvent.click(brush());
    fireEvent.blur(swatch("Pink"), {
      relatedTarget: screen.getByRole("button", { name: "Ready" }),
    });
    expect(screen.queryByRole("dialog", { name: "Your colour" })).not.toBeInTheDocument();
  });

  it("moving between its own buttons keeps it open", async () => {
    await renderRoom();
    fireEvent.click(brush());
    fireEvent.blur(swatch("Pink"), { relatedTarget: swatch("Teal") });
    expect(panel()).toBeInTheDocument();
  });
});

describe("#20 review: before your partner arrives", () => {
  it("their empty tile isn't in your colour (you chose Blue: theirs shows the next free one)", async () => {
    await renderRoom(lobby({ colours: { host: "blue", guest: null } }), { alone: true });
    expect(personColour(selfTile())).toBe("#4a86e8");
    expect(personColour(partnerTile())).not.toBe("#4a86e8");
  });
});

describe("#20 P10: only in the lobby", () => {
  it("in an activity there's no 🖌, and your tag isn't a button (no ✏)", async () => {
    await renderRoom(lobby({ step: "layout" }));
    expect(screen.queryByRole("button", { name: "Change your colour" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /edit your name$/ })).not.toBeInTheDocument();
    expect(selfTile()).toHaveTextContent("You (Alex)");
  });

  it("in the lobby your tag edits your name", async () => {
    await renderRoom();
    expect(screen.getByRole("button", { name: /edit your name$/ })).toBeInTheDocument();
  });

  it("the panel closes if the activity starts while it's open", async () => {
    const ws = await renderRoom();
    fireEvent.click(brush());
    server(ws, { type: "booth", booth: lobby({ step: "layout" }), by: "guest" });
    expect(screen.queryByRole("dialog", { name: "Your colour" })).not.toBeInTheDocument();
  });
});

describe("#20 P16: remembered in this browser", () => {
  it("your last colour is sent in the hello next time (any room)", async () => {
    const ws = await renderRoom();
    expect(sent(ws, "hello")[0]).not.toHaveProperty("colour");
    fireEvent.click(brush());
    fireEvent.click(swatch("Violet"));
    cleanup();
    FakeSocket.reset();
    const again = await renderRoom();
    expect(sent(again, "hello")[0]).toMatchObject({ colour: "violet" });
  });

  it("the colour the room gives you (after a clash) is what's remembered", async () => {
    const ws = await renderRoom(lobby({ colours: { host: "violet", guest: "blue" } }));
    void ws;
    cleanup();
    FakeSocket.reset();
    const again = await renderRoom();
    expect(sent(again, "hello")[0]).toMatchObject({ colour: "violet" });
  });
});
