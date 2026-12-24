import { DEFAULT_BOOTH, ROOM_ACTIVITIES, type BoothState, type Peer } from "@magnolia/shared";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerLinkOptions } from "@/features/call/peer";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { FakeSocket } from "@/test/fakeSocket";
import { FakeStream, asStream } from "@/test/fakeMedia";

/**
 * #83 Doodle goes live (part 3; tests written from docs/specs/80-doodle.md P25, P26 and P28's lobby, and
 * docs/specs/83-doodle-live.md's "Going live", before the code). The words are the spec's (and the mockup's,
 * exp/doodle-mockups, Surfaces.tsx), never read from the code.
 */
const push = vi.fn();
let search = new URLSearchParams();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/doodle",
  useSearchParams: () => search,
}));
vi.mock("@/features/rooms/Turnstile", () => ({
  Turnstile: ({ onToken }: { onToken: (t: string) => void }) => (
    <button type="button" onClick={() => onToken("tok")}>
      pass human check
    </button>
  ),
}));
const createRoom = vi.fn();
vi.mock("@/features/rooms/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/rooms/api")>()),
  createRoom: (...a: unknown[]) => createRoom(...a),
}));

import HomePage from "@/app/page";
import DoodlePage from "@/app/doodle/page";
import { LOBBY_ACTIVITIES } from "@/features/activities/activities";
import { perRow } from "@/features/activities/ActivityGrid";
import { ActivityPicker, type PickerActivity } from "@/features/lobby/ActivityPicker";
import { RoomView } from "@/features/photobooth/RoomView";
import { saveSeatKey } from "@/features/rooms/storage";
import { cleanEvent, pageName } from "@/lib/analytics";

const HOME_LINE = "Draw on the same canvas to your heart's content";
const TAGLINE = "Pick a colour, create the scene, one canvas supporting your wildest dream";
const ABOUT = "Draw, colour, and create together on one shared canvas";

beforeEach(() => {
  FakeSocket.reset();
  push.mockReset();
  createRoom.mockReset();
  sessionStorage.clear();
  search = new URLSearchParams();
  Object.defineProperty(HTMLMediaElement.prototype, "play", {
    value: () => Promise.resolve(),
    configurable: true,
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("#83 going live: no preview switch", () => {
  it("the room lets you start Doodle (draw): available in the room's list", () => {
    expect(ROOM_ACTIVITIES.find((a) => a.id === "draw")?.available).toBe(true);
  });

  it("the website's list has it live with the switch off, not as a preview", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_PREVIEW_ACTIVITIES", "");
    const list = (await import("@/features/activities/activities")).LOBBY_ACTIVITIES;
    expect(list.find((a) => a.id === "draw")).toMatchObject({ available: true, preview: false });
    vi.resetModules();
  });

  it("negative: the switch naming it changes nothing (it isn't counted as a preview)", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_PREVIEW_ACTIVITIES", "draw");
    const list = (await import("@/features/activities/activities")).LOBBY_ACTIVITIES;
    expect(list.find((a) => a.id === "draw")).toMatchObject({
      available: true,
      preview: false,
      line: ABOUT,
    });
    vi.resetModules();
  });
});

describe("#83 P25: the home card", () => {
  it("sixth of six: Photobooth, Colour Match, Suit Yourself, Dialed In, Stacked, Doodle; none Coming soon", () => {
    render(<HomePage />);
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    const order = ["Photobooth", "Colour Match", "Suit Yourself", "Dialed In", "Stacked", "Doodle"];
    expect(order.map((n) => items.findIndex((i) => within(i).queryByText(n)))).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
    expect(items).toHaveLength(6);
    expect(screen.queryByText("Coming soon")).toBeNull();
    // (Every card a link now: six links in the list.)
    expect(within(screen.getByRole("list")).getAllByRole("link")).toHaveLength(6);
  });

  it("its card: “Draw on the same canvas to your heart's content”, the Brush, linking to /doodle", () => {
    render(<HomePage />);
    const card = screen.getByRole("link", { name: /Doodle/ });
    expect(card.getAttribute("href")).toBe("/doodle");
    expect(card.textContent).toContain(HOME_LINE);
    expect(card.querySelector("svg.lucide-brush")).toBeTruthy();
    // (Not the old line.)
    expect(card.textContent).not.toContain("Draw on the same page at the same time");
  });

  it("blue, so the colours still alternate", () => {
    render(<HomePage />);
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    const tint = (i: number) =>
      items[i]!.querySelector("[class*='-tint']")!.className.match(/bg-(pink|blue)-tint/)![1];
    expect([0, 1, 2, 3, 4, 5].map(tint)).toEqual(["pink", "blue", "pink", "blue", "pink", "blue"]);
  });

  it("six cards, 3 and 3", () => {
    expect(perRow(6)).toBe(3);
    render(<HomePage />);
    expect(screen.getByRole("list").style.getPropertyValue("--across")).toBe("3");
  });
});

describe("#83 P26: Doodle's own page (/doodle)", () => {
  it("“Doodle”, its tagline, Create and Join with their lines, back to all activities", () => {
    render(<DoodlePage />);
    expect(screen.getByRole("heading", { level: 1, name: "Doodle" })).toBeTruthy();
    expect(screen.getByText(TAGLINE)).toBeTruthy();
    const create = screen.getByRole("button", { name: /Create/ });
    expect(create.textContent).toContain("Get a code and share with your partner");
    // (Create's icon is the Brush, as the mockup's; Join's the ticket.)
    expect(create.querySelector("svg.lucide-brush")).toBeTruthy();
    const join = screen.getByRole("button", { name: /Join/ });
    expect(join.textContent).toContain("Enter your code and be with your person");
    expect(join.querySelector("svg.lucide-ticket")).toBeTruthy();
    expect(screen.getByRole("link", { name: /All activities/ }).getAttribute("href")).toBe("/");
    // (Its picture, the loop: P27.)
    expect(screen.getByTestId("doodle-picture")).toBeTruthy();
  });

  it("the Rejoin card like the other pages: shown for a room you were just in, above Create", () => {
    saveSeatKey("ABCDEF", "k".repeat(43));
    render(<DoodlePage />);
    const card = screen.getByRole("region", { name: "Rejoin your room" });
    expect(card.textContent).toContain("ABC-DEF");
    expect(within(card).getByRole("link", { name: "Rejoin" })).toBeTruthy();
    const create = screen.getByRole("button", { name: /Create/ });
    expect(card.compareDocumentPosition(create) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    localStorage.clear();
  });

  it("negative: no room to go back to, no Rejoin card", () => {
    localStorage.clear();
    render(<DoodlePage />);
    expect(screen.queryByRole("region", { name: "Rejoin your room" })).toBeNull();
  });

  it("its Create: the room it makes is remembered as Doodle's (draw)", async () => {
    search = new URLSearchParams("action=create");
    createRoom.mockResolvedValue({ ok: true, code: "ABCDEF", seatKey: "k".repeat(43) });
    render(<DoodlePage />);
    fireEvent.change(screen.getByLabelText(/your name/i), { target: { value: "Alex" } });
    fireEvent.click(screen.getByRole("button", { name: "pass human check" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /^create$/i })));
    expect(sessionStorage.getItem("magnolia:start:ABCDEF")).toBe("draw");
  });

  it("its Join opens the join pop-up", () => {
    search = new URLSearchParams("action=join");
    render(<DoodlePage />);
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("arriving in the lobby from it: your pick goes to Doodle, once", async () => {
    sessionStorage.setItem("magnolia:start:ABCDEF", "draw");
    const deps = (): Partial<ConnectionDeps> => ({
      check: vi.fn(async () => ({ ok: true }) as CheckResult),
      takeJoinPass: () => false,
      createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
    });
    const callDeps = {
      openCamera: async () => ({
        ok: true as const,
        stream: asStream(new FakeStream()),
        hasMic: true,
      }),
      createLink: (opts: PeerLinkOptions) => ({
        session: opts.session,
        setLocalStream: () => {},
        handle: async () => {},
        close: () => {},
      }),
    };
    const host: Peer = { role: "host", name: "Alex" };
    render(<RoomView code="ABCDEF" connectionDeps={deps()} callDeps={callDeps} />);
    await act(async () => {});
    const ws = FakeSocket.latest();
    act(() => {
      ws.serverOpen();
      ws.serverSend({
        type: "welcome",
        you: host,
        peers: [],
        maxParticipants: 2,
        booth: { ...DEFAULT_BOOTH, colours: { host: "pink", guest: "blue" } } as BoothState,
      });
    });
    expect(ws.messages.filter((m) => m.type === "set-activity")).toEqual([
      { type: "set-activity", activity: "draw" },
    ]);
    expect(sessionStorage.getItem("magnolia:start:ABCDEF")).toBeNull();
  });
});

describe("#83 P28: the lobby", () => {
  const BLUE = "#2f62d6";
  const PINK = "#e8579c";
  type Props = React.ComponentProps<typeof ActivityPicker>;
  function picker(p: Partial<Props> = {}) {
    render(
      <ActivityPicker
        {...({
          activities: LOBBY_ACTIVITIES as PickerActivity[],
          mine: "draw",
          theirs: "draw",
          myColour: BLUE,
          partnerColour: PINK,
          partnerName: "Sam",
          onPick: vi.fn(),
          ready: { me: false, partner: false },
          onReady: vi.fn(),
          roll: null,
          onRandom: vi.fn(),
          ...p,
        } as Props)}
      />,
    );
  }
  const pills = () =>
    within(screen.getByTestId("pick-list"))
      .getAllByRole("radio")
      .map((r) => r.getAttribute("aria-label")!.split(",")[0]);

  it("its line and time: “Draw, colour, and create together on one shared canvas”, “As long as you like”; Co-op", () => {
    const a = LOBBY_ACTIVITIES.find((x) => x.id === "draw")!;
    expect(a.name).toBe("Doodle");
    expect(a.available).toBe(true);
    expect(a.preview).toBe(false);
    expect(a.line).toBe(ABOUT);
    expect(a.time).toBe("As long as you like");
    // (Co-op is the code's "make" group, #67.)
    expect(a.group).toBe("make");
  });

  it("in the All tab: picked, its card reads “Doodle”, the line, “The two of you”, “As long as you like”, Ready", () => {
    picker();
    expect(pills()).toEqual([
      "Photobooth",
      "Colour Match",
      "Suit Yourself",
      "Dialed In",
      "Stacked",
      "Doodle",
    ]);
    const panel = screen.getByTestId("pick-panel");
    expect(within(panel).getByRole("heading", { name: "Doodle" })).toBeTruthy();
    expect(panel.textContent).toContain(ABOUT);
    expect(panel.textContent).toContain("The two of you");
    expect(panel.textContent).toContain("As long as you like");
    expect(within(panel).getByRole("button", { name: "Ready" })).not.toBeDisabled();
    expect(panel.textContent).not.toContain("Coming soon");
  });

  it("in the Co-op tab: the Photobooth and Doodle, Doodle pickable", () => {
    const onPick = vi.fn();
    picker({ mine: "photobooth", theirs: "photobooth", onPick });
    fireEvent.click(screen.getByRole("tab", { name: /^Co-op/ }));
    expect(pills()).toEqual(["Photobooth", "Doodle"]);
    fireEvent.click(
      within(screen.getByTestId("pick-list")).getByRole("radio", { name: /^Doodle/ }),
    );
    expect(onPick).toHaveBeenCalledWith("draw");
  });

  it("Random in Co-op (two live there now) and in All asks the room (it can land on Doodle: the room's tests)", () => {
    const onRandom = vi.fn();
    picker({ mine: "photobooth", theirs: "photobooth", onRandom });
    fireEvent.click(screen.getByRole("tab", { name: /^Co-op/ }));
    const random = screen.getByRole("button", { name: "Random" });
    expect(random).not.toBeDisabled();
    fireEvent.click(random);
    expect(onRandom).toHaveBeenLastCalledWith("make");
    fireEvent.click(screen.getByRole("tab", { name: /^All/ }));
    fireEvent.click(screen.getByRole("button", { name: "Random" }));
    expect(onRandom).toHaveBeenLastCalledWith("all");
  });

  it("the two lists agree (#67 P5): the same games in the same order and groups, the same ones live", () => {
    const room = ROOM_ACTIVITIES.filter((a) => a.id !== "word-chain");
    expect(LOBBY_ACTIVITIES.map((a) => [a.id, a.group])).toEqual(room.map((a) => [a.id, a.group]));
    expect(LOBBY_ACTIVITIES.filter((a) => a.available).map((a) => a.id)).toEqual(
      ROOM_ACTIVITIES.filter((a) => a.available).map((a) => a.id),
    );
    expect(LOBBY_ACTIVITIES.filter((a) => a.available).map((a) => a.id)).toContain("draw");
  });
});

describe("#83 P28: the stats know Doodle", () => {
  const BOOTH = "abcdefgh12345678";
  const props = (event: string, p: Record<string, unknown>) =>
    cleanEvent({ event, properties: p })?.properties ?? {};

  it("its page is `doodle`", () => {
    expect(pageName("/doodle")).toBe("doodle");
    expect(pageName("/doodle/")).toBe("doodle");
    // (Not the code's id.)
    expect(pageName("/draw")).toBe("other");
  });

  it("page_viewed with page doodle passes the allow-list", () => {
    expect(props("page_viewed", { page: "doodle", from: "direct" })).toMatchObject({
      page: "doodle",
    });
  });

  it("activity_started, activity_finished and activity_left (step draw) with activity draw pass", () => {
    expect(props("activity_started", { booth: BOOTH, activity: "draw" })).toMatchObject({
      activity: "draw",
    });
    expect(
      props("activity_finished", { booth: BOOTH, activity: "draw", seconds: 600 }),
    ).toMatchObject({ activity: "draw", seconds: 600 });
    expect(props("activity_left", { booth: BOOTH, activity: "draw", step: "draw" })).toMatchObject({
      activity: "draw",
      step: "draw",
    });
  });

  it("negative: Doodle's name, its address or a made-up step are still dropped", () => {
    expect(
      props("activity_started", { booth: BOOTH, activity: "doodle" }).activity,
    ).toBeUndefined();
    expect(props("page_viewed", { page: "draw" }).page).toBeUndefined();
    expect(
      props("activity_left", { booth: BOOTH, activity: "draw", step: "drawing" }).step,
    ).toBeUndefined();
  });
});
