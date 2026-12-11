import { DEFAULT_BOOTH, type BoothState, type Peer } from "@magnolia/shared";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
 * (changed by #36 P3: the new list and hexes; Teal and Yellow are gone, so Lime and Baby Blue stand in.)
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
// #30 P10: your colours moved from the brush's "Your colour" panel into your tag menu (your tag opens it).
const yourTag = () => screen.getByRole("button", { name: /edit your name and colour/i });
const openMenu = () => fireEvent.click(yourTag());
const colours = () => screen.getByRole("radiogroup", { name: /^Your colour/ });
const queryColours = () => screen.queryByRole("radiogroup", { name: /^Your colour/ });
const swatch = (name: RegExp | string) => within(colours()).getByRole("radio", { name });
/** A click outside the menu (Radix listens for the pointer going down). */
const clickOutside = async (on: Element = document.body) => {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0)); // (Radix starts listening a tick after opening)
  });
  await act(async () => {
    fireEvent.pointerDown(on);
    fireEvent.click(on);
  });
};
const personColour = (tile: HTMLElement) => tile.style.getPropertyValue("--person-color");
const selfTile = () => screen.getByTestId("self-tile");
const partnerTile = () => screen.getByTestId("partner-tile");
const tag = (tile: HTMLElement) =>
  (tile.querySelector("[data-name-tag]") ??
    within(tile).getByRole("button", { name: /edit your name/i })) as HTMLElement;

describe("#20 P11 (changed by #30 P10: the brush is gone; your colour is in your tag menu)", () => {
  it("your colours open from your own tag only, reachable with Tab; not from your partner's; no brush", async () => {
    await renderRoom();
    expect(within(selfTile()).getByRole("button", { name: /edit your name and colour/i })).toBe(
      yourTag(),
    );
    expect(yourTag().tabIndex).not.toBe(-1);
    expect(within(partnerTile()).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("button", { name: "Change your colour" })).not.toBeInTheDocument();
  });

  it("alone in the lobby too", async () => {
    await renderRoom(lobby(), { alone: true });
    openMenu();
    expect(colours()).toBeInTheDocument();
  });
});

describe("#20 P12: the panel (changed by #30 P10: the colours in your tag menu)", () => {
  it("'Your colour', the 8 named in order, yours ticked, your partner's crossed out (changed by #30 P10) (changed by #36 P3: the new order)", async () => {
    await renderRoom();
    openMenu();
    const names = within(colours())
      .getAllByRole("radio")
      .map((b) => b.getAttribute("aria-label"));
    expect(names).toEqual([
      "Blue, Sam's colour",
      "Pink",
      "Red",
      "Green",
      "Violet",
      "Baby Blue",
      "Lime",
      "Orange",
    ]);
    expect(swatch("Pink")).toHaveAttribute("aria-checked", "true");
    expect(swatch("Red")).toHaveAttribute("aria-checked", "false");
    // (Not clickable, but reachable with Tab, so a keyboard user hears "Sam's colour": review.)
    expect(swatch("Blue, Sam's colour")).toHaveAttribute("aria-disabled", "true");
    expect(swatch("Blue, Sam's colour")).not.toBeDisabled();
  });

  it("choosing one tells the room and changes it at once on your screen (your outline) (changed by #30 P10) (changed by #36 P3)", async () => {
    const ws = await renderRoom();
    openMenu();
    fireEvent.click(swatch("Lime"));
    expect(sent(ws, "set-colour")).toEqual([{ type: "set-colour", colour: "lime" }]);
    expect(personColour(selfTile())).toBe("#a3e635");
    expect(swatch("Lime")).toHaveAttribute("aria-checked", "true");
    // It stays open while you try them.
    expect(colours()).toBeInTheDocument();
  });

  it("your partner's crossed-out colour can't be chosen (nothing sent) (changed by #30 P10)", async () => {
    const ws = await renderRoom();
    openMenu();
    fireEvent.click(swatch("Blue, Sam's colour"));
    expect(sent(ws, "set-colour")).toEqual([]);
  });

  it("Esc closes it, focus back on your tag (changed by #30 P10: was the brush)", async () => {
    await renderRoom();
    openMenu();
    // (Esc where the focus is: the menu puts it inside itself when it opens. jsdom can't Tab like a browser:
    // moving focus by hand here confuses Radix's "focus left the menu" check, so Esc from a colour is for a browser test.)
    // (The menu moves focus into itself just after it opens: wait for that, then press Esc there.)
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Your name" })).toHaveFocus());
    await act(async () => fireEvent.keyDown(document.activeElement!, { key: "Escape" }));
    expect(queryColours()).not.toBeInTheDocument();
    // (Focus comes back just after the menu has closed.)
    await waitFor(() => expect(yourTag()).toHaveFocus());
  });

  it("a click outside closes it", async () => {
    await renderRoom();
    openMenu();
    await clickOutside();
    expect(queryColours()).not.toBeInTheDocument();
  });

  it("your tag again closes it (a toggle) (changed by #30 P10: was the brush)", async () => {
    await renderRoom();
    openMenu();
    openMenu();
    expect(queryColours()).not.toBeInTheDocument();
  });

  it("pressing Ready (a click outside) closes it (changed by #30 P10)", async () => {
    await renderRoom();
    openMenu();
    await clickOutside(screen.getByRole("button", { name: "Ready" }));
    expect(queryColours()).not.toBeInTheDocument();
  });

  it("opening it puts focus inside it, on your name first (changed by #30 P10: the name comes before the colours); Tab reaches your colour", async () => {
    await renderRoom();
    openMenu();
    expect(screen.getByRole("textbox", { name: "Your name" })).toHaveFocus();
    expect(swatch("Pink").tabIndex).not.toBe(-1);
  });
});

describe("#20 P21: at most one colour change per 250 ms", () => {
  it("clicking fast: the first at once, then the last one you clicked (not every one) (changed by #30 P10: in the tag menu) (changed by #36 P3)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const ws = await renderRoom();
    openMenu();
    fireEvent.click(swatch("Lime"));
    fireEvent.click(swatch("Red"));
    fireEvent.click(swatch("Green"));
    expect(sent(ws, "set-colour").map((m) => m.colour)).toEqual(["lime"]);
    // Your screen shows the last one at once.
    expect(personColour(selfTile())).toBe("#16a34a");
    act(() => vi.advanceTimersByTime(250));
    expect(sent(ws, "set-colour").map((m) => m.colour)).toEqual(["lime", "green"]);
  });
});

describe("#20 P14: the room's answer wins", () => {
  it("refused (your partner got there first): yours goes back to the room's (changed by #30 P10: in the tag menu) (changed by #36 P3)", async () => {
    const ws = await renderRoom();
    openMenu();
    fireEvent.click(swatch("Lime"));
    server(ws, {
      type: "booth",
      booth: lobby({ colours: { host: "pink", guest: "lime" } }),
      by: "guest",
    });
    server(ws, {
      type: "error",
      code: "not-allowed",
      message: "That's your partner's colour.",
      about: "colour",
    });
    expect(personColour(selfTile())).toBe("#e8579c");
    expect(swatch("Lime, Sam's colour")).toHaveAttribute("aria-disabled", "true");
  });

  it("(review) refused with no booth message at all: yours still goes back to the room's (changed by #30 P10: in the tag menu) (changed by #36 P3)", async () => {
    const ws = await renderRoom();
    openMenu();
    fireEvent.click(swatch("Lime"));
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
  it("your tag: a dot in your colour (changed by #30: the tag is the pill with the person's colour dot); your outline (the halo) the colour (changed by #36 P3: deeper green)", async () => {
    await renderRoom(lobby({ colours: { host: "green", guest: "orange" } }));
    const dot = (tile: HTMLElement) =>
      tag(tile).querySelector<HTMLElement>('[aria-hidden="true"]')!;
    expect(personColour(selfTile())).toBe("#16a34a");
    expect(dot(selfTile()).style.background).toBe("var(--person-color)");
    expect(personColour(partnerTile())).toBe("#f97316");
    expect(dot(partnerTile()).style.background).toBe("var(--person-color)");
  });

  it("the guest sees the same colours (each person's own, not 'me pink') (changed by #36 P3: deeper green)", async () => {
    await renderRoom(lobby({ colours: { host: "green", guest: "orange" } }), { me: guest });
    expect(personColour(selfTile())).toBe("#f97316");
    expect(personColour(partnerTile())).toBe("#16a34a");
  });

  it("before a colour is known (an older room): the starting colours (changed by #36 P3: deeper blue)", async () => {
    await renderRoom(lobby({ colours: { host: null, guest: null } }));
    expect(personColour(selfTile())).toBe("#e8579c");
    expect(personColour(partnerTile())).toBe("#2f62d6");
  });

  it("in an activity too (Layout) (changed by #36 P3: Lime for Teal)", async () => {
    await renderRoom(lobby({ step: "layout", colours: { host: "red", guest: "lime" } }));
    expect(personColour(selfTile())).toBe("#ef4444");
    expect(personColour(partnerTile())).toBe("#a3e635");
  });

  it("the Gradient style's preview is your two colours, the host's at the top (changed by #30 P38: a small swatch, under its own tab) (changed by #32 P27, P28: the Special tab; a rounded square) (changed by #36 P3: Lime and Baby Blue)", async () => {
    await renderRoom(
      lobby({
        step: "style",
        layout: "2-cut",
        pick: [0, 1],
        colours: { host: "lime", guest: "baby-blue" },
        shoot: { ...DEFAULT_BOOTH.shoot, screen: "done", photos: ["host", "host", "host", "host"] },
      }),
      { me: guest },
    );
    fireEvent.click(screen.getByRole("tab", { name: /Special/ }));
    const radio = within(screen.getByRole("radiogroup", { name: "Styles" })).getByRole("radio", {
      name: "Gradient",
    });
    // The swatch: the first picture in the option (the dots come after the name).
    const preview = radio.querySelector<HTMLElement>("[data-swatch]")!;
    expect(preview).not.toHaveClass("rounded-full");
    const bg = preview.style.background || preview.style.backgroundImage;
    expect(bg.indexOf("#a3e635") >= 0 || bg.indexOf("rgb(163, 230, 53)") >= 0).toBe(true);
    const host = Math.max(bg.indexOf("#a3e635"), bg.indexOf("rgb(163, 230, 53)"));
    const guestAt = Math.max(bg.indexOf("#7cc4f5"), bg.indexOf("rgb(124, 196, 245)"));
    expect(host).toBeLessThan(guestAt);
  });
});

describe("#20 review: the panel and the keyboard", () => {
  it("Tab out of the panel closes it (changed by #30 P10: the tag menu)", async () => {
    await renderRoom();
    openMenu();
    await act(async () => screen.getByRole("button", { name: "Ready" }).focus());
    expect(queryColours()).not.toBeInTheDocument();
  });

  it("moving between its own buttons keeps it open (changed by #30 P10: the tag menu) (changed by #36 P3)", async () => {
    await renderRoom();
    openMenu();
    await act(async () => swatch("Pink").focus());
    await act(async () => swatch("Lime").focus());
    expect(colours()).toBeInTheDocument();
  });
});

describe("#20 review: before your partner arrives", () => {
  it("their empty tile isn't in your colour (you chose Blue: theirs shows the next free one) (changed by #36 P3: deeper blue)", async () => {
    await renderRoom(lobby({ colours: { host: "blue", guest: null } }), { alone: true });
    expect(personColour(selfTile())).toBe("#2f62d6");
    expect(personColour(partnerTile())).not.toBe("#2f62d6");
  });
});

describe("#20 P10: only in the lobby", () => {
  it("in an activity there's no 🖌, and your tag isn't a button (no ✏) (changed by #30 P9: the tag's new name; #32 P8: just your name)", async () => {
    await renderRoom(lobby({ step: "layout" }));
    expect(screen.queryByRole("button", { name: "Change your colour" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /edit your name/i })).not.toBeInTheDocument();
    expect(within(selfTile()).queryByRole("button", { name: /You/ })).not.toBeInTheDocument();
    expect(within(selfTile()).queryByRole("button", { name: /Alex/ })).not.toBeInTheDocument();
    expect(selfTile()).toHaveTextContent("Alex");
    expect(selfTile()).not.toHaveTextContent("You (Alex)");
  });

  it("in the lobby your tag edits your name and colour (changed by #30 P10)", async () => {
    await renderRoom();
    openMenu();
    expect(screen.getByRole("textbox", { name: "Your name" })).toBeInTheDocument();
    expect(colours()).toBeInTheDocument();
  });

  it("the panel closes if the activity starts while it's open (changed by #30 P10: the tag menu)", async () => {
    const ws = await renderRoom();
    openMenu();
    server(ws, { type: "booth", booth: lobby({ step: "layout" }), by: "guest" });
    expect(queryColours()).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Your name" })).not.toBeInTheDocument();
  });
});

describe("#20 P16: remembered in this browser", () => {
  it("your last colour is sent in the hello next time (any room) (changed by #30 P10: chosen in the tag menu)", async () => {
    const ws = await renderRoom();
    expect(sent(ws, "hello")[0]).not.toHaveProperty("colour");
    openMenu();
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
