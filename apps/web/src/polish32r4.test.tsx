import { DEFAULT_BOOTH, type BoothState, type Peer } from "@magnolia/shared";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { LOBBY_ACTIVITIES } from "@/features/activities/activities";
import { ActivityPicker } from "@/features/lobby/ActivityPicker";
import { CreateBoothDialog } from "@/features/photobooth/CreateBoothDialog";
import { JoinBoothDialog } from "@/features/photobooth/JoinBoothDialog";
import { LayoutChooser } from "@/features/photobooth/LayoutStep";
import { PickStep } from "@/features/photobooth/PickStep";
import { RoomView } from "@/features/photobooth/RoomView";
import { ShootSettingsBar } from "@/features/photobooth/ShootStep";
import { StyleChooser } from "@/features/photobooth/StyleStep";
import { PhotoboothLobby } from "@/features/photobooth/PhotoboothLobby";
import { RoomChip } from "@/features/rooms/RoomChip";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { FakeSocket } from "@/test/fakeSocket";

/** #32 round 4 (tests written from docs/specs/32-polish.md P38–P47 before the code). */

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/photobooth",
}));
vi.mock("@/features/rooms/Turnstile", () => ({ Turnstile: () => null }));

beforeEach(() => {
  FakeSocket.reset();
  localStorage.clear();
});

const deps = (check: () => Promise<CheckResult>): Partial<ConnectionDeps> => ({
  check,
  takeJoinPass: () => false,
  createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
});
const host: Peer = { role: "host", name: "Noah" };
const guest: Peer = { role: "guest", name: "Sienna" };
async function inRoom(booth: BoothState, peers: Peer[] = [guest]) {
  render(<RoomView code="ABCDEF" connectionDeps={deps(async () => ({ ok: true }))} />);
  await act(async () => {});
  const ws = FakeSocket.latest();
  act(() => {
    ws.serverOpen();
    ws.serverSend({ type: "welcome", you: host, peers, maxParticipants: 2, booth });
  });
  return ws;
}

describe("P38: This room has ended", () => {
  it("just the title and Back, to the home page: no arrow, no other buttons, no text", async () => {
    render(
      <RoomView
        code="ABCDEF"
        connectionDeps={deps(async () => ({ ok: false, problem: "room-ended" }))}
      />,
    );
    await act(async () => {});
    expect(await screen.findByRole("heading", { name: "This room has ended" })).toBeInTheDocument();
    const links = screen.getAllByRole("link");
    expect(links.map((l) => l.textContent?.trim())).toEqual(["Back"]);
    expect(links[0]).toHaveAttribute("href", "/");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(/Photobooth|Enter a code|Create a new room/)).not.toBeInTheDocument();
  });
});

describe("P39: the code box says nothing about what codes are made of", () => {
  it("typing 0, O, 1 or I: still '6 characters'; Join on a code that can't be one: 'No room…', without the room", async () => {
    render(<JoinBoothDialog open onClose={() => {}} />);
    const dialog = screen.getByRole("dialog");
    const box = within(dialog).getByLabelText("Room code");
    for (const typed of ["0", "A0O", "A0O1I"]) {
      fireEvent.change(box, { target: { value: typed } });
      expect(dialog).toHaveTextContent("6 characters");
      expect(dialog).not.toHaveTextContent(/never use|isn't a room code|Codes are/);
    }
    fireEvent.click(within(dialog).getByRole("button", { name: "Join", exact: true }));
    expect(dialog).toHaveTextContent("No room with that code, check with your partner");
    fireEvent.change(box, { target: { value: "ABC" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Join", exact: true }));
    expect(dialog).toHaveTextContent("No room with that code, check with your partner");
  });
});

describe("P40, P41: names and words", () => {
  it("'Optional' is the name's help line, in Create and Join; Create's line", () => {
    render(<CreateBoothDialog open onClose={() => {}} />);
    let dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Your name")).toBeInTheDocument();
    expect(dialog).not.toHaveTextContent("(optional)");
    expect(within(dialog).getByLabelText(/your name/i)).toHaveAccessibleDescription(/^Optional/);
    expect(dialog).toHaveTextContent("Get a code to send to your partner");
    document.body.innerHTML = "";
    render(<JoinBoothDialog open onClose={() => {}} />);
    dialog = screen.getByRole("dialog");
    expect(within(dialog).getByLabelText(/your name/i)).toHaveAccessibleDescription(/^Optional/);
  });
  it("the Photobooth page's Create card; Photobooth's lobby line", () => {
    render(<PhotoboothLobby />);
    expect(screen.getByText("Get a code and share with your partner")).toBeInTheDocument();
    expect(LOBBY_ACTIVITIES[0]!.line).toBe(
      "Take photos together, pick your favourites, and create memories to keep",
    );
  });
  it("alone in the lobby: 'Send your partner the room code to start'; the top bar's Leave", async () => {
    await inRoom(DEFAULT_BOOTH, []);
    expect(screen.getByText("Send your partner the room code to start")).toBeInTheDocument();
    const leave = screen.getByRole("button", { name: "Leave room" });
    expect(leave).toHaveTextContent(/^Leave$/);
  });
});

describe("P42: Done, Lobby vs Again", () => {
  it("the clash: 'You both need to pick the same one'", async () => {
    await inRoom({
      ...DEFAULT_BOOTH,
      step: "done",
      layout: "2-cut",
      layouts: { host: "2-cut", guest: "2-cut" },
      pick: [0, 1],
      pickBy: ["host", "host"],
      clash: true,
      shoot: { ...DEFAULT_BOOTH.shoot, screen: "done", photos: ["host", "host", "host", "host"] },
    } as BoothState);
    // (Lobby / Again show once you've downloaded; the read-aloud line says it straight away.)
    expect(screen.getByRole("status", { name: "Ready" })).toHaveTextContent(
      "You both need to pick the same one",
    );
  });
});

describe("P43: the room chip copies the code or the link", () => {
  it("the code copies the code ('Code copied'); the link icon copies the link ('Link copied')", async () => {
    const writeText = vi.fn(async () => {});
    Object.assign(navigator, { clipboard: { writeText } });
    render(<RoomChip code="ABC-DEF" link="https://m.example/room/ABCDEF" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /copy the code/ }));
    });
    expect(writeText).toHaveBeenLastCalledWith("ABC-DEF");
    expect(screen.getByText("Code copied", { exact: true })).toBeInTheDocument();
    document.body.innerHTML = "";
    render(<RoomChip code="ABC-DEF" link="https://m.example/room/ABCDEF" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy the invite link" }));
    });
    expect(writeText).toHaveBeenLastCalledWith("https://m.example/room/ABCDEF");
    expect(screen.getByText("Link copied", { exact: true })).toBeInTheDocument();
  });
  it("each half is its own pressable button", () => {
    render(<RoomChip code="ABC-DEF" link="x" />);
    for (const b of [
      screen.getByRole("button", { name: /copy the code/ }),
      screen.getByRole("button", { name: "Copy the invite link" }),
    ])
      expect(b).toHaveClass("press");
  });
});

describe("P44: picks shrink and get a gold ring only when shared", () => {
  it("Layout: every pill shrinks; a shared pick has the ring marks, one only yours doesn't", () => {
    render(
      <LayoutChooser
        booth={{ ...DEFAULT_BOOTH, step: "layout", layouts: { host: "grid", guest: "4-cut" } }}
        you="host"
        partnerName="Sienna"
        together
        myColour="#e8579c"
        partnerColour="#4a86e8"
        onChoose={vi.fn()}
        ready={null}
      />,
    );
    const radios = within(screen.getByRole("radiogroup", { name: "Layout" })).getAllByRole("radio");
    for (const r of radios) {
      expect(r).toHaveClass("shrink", "pick-pill");
      expect(r).not.toHaveClass("bg-primary");
      expect(r.className).not.toMatch(/press-primary/);
    }
    const grid = screen.getByRole("radio", { name: /^Grid/ });
    expect(grid).toHaveAttribute("data-mine");
    expect(grid).not.toHaveAttribute("data-theirs");
  });
  it("Style's pills and tabs, the lobby's pills, Get ready's tiles and Pick's photos shrink", () => {
    render(
      <StyleChooser
        booth={{ ...DEFAULT_BOOTH, step: "style", layout: "2-cut" }}
        you="host"
        partnerName="Sienna"
        together
        myColour="#e8579c"
        partnerColour="#4a86e8"
        onFrame={vi.fn()}
        ready={null}
      />,
    );
    for (const el of [
      ...within(screen.getByRole("radiogroup", { name: "Styles" })).getAllByRole("radio"),
      ...screen.getAllByRole("tab"),
    ])
      expect(el).toHaveClass("shrink");
    document.body.innerHTML = "";
    render(
      <ActivityPicker
        activities={LOBBY_ACTIVITIES}
        mine="photobooth"
        theirs="photobooth"
        myColour="#e8579c"
        partnerColour="#4a86e8"
        partnerName="Sienna"
        onPick={vi.fn()}
        ready={{ me: false, partner: false }}
        onReady={vi.fn()}
        roll={null}
        onRandom={vi.fn()}
      />,
    );
    const shared = screen.getByRole("radio", { name: /^Photobooth/ });
    expect(shared).toHaveClass("shrink", "pick-pill");
    expect(shared).toHaveAttribute("data-mine");
    expect(shared).toHaveAttribute("data-theirs");
    expect(shared).not.toHaveClass("bg-primary");
    expect(screen.getByRole("button", { name: "Ready" })).not.toHaveClass("shrink");
    document.body.innerHTML = "";
    render(
      <ShootSettingsBar
        booth={{ ...DEFAULT_BOOTH, shoot: { ...DEFAULT_BOOTH.shoot, oneByOne: true } }}
        onChange={vi.fn()}
      />,
    );
    const oneByOne = screen.getByRole("button", { name: "1 by 1" });
    expect(oneByOne).toHaveClass("shrink", "pick-pill");
    expect(oneByOne).toHaveAttribute("data-mine"); // (on: the gold ring)
    expect(oneByOne).not.toHaveClass("bg-primary");
    // P45: a hand pointing up with one finger.
    expect(oneByOne.querySelector("svg")).toHaveClass("lucide-pointer");
    expect(screen.getByRole("button", { name: /^Timer/ })).toHaveClass("shrink");
  });
  it("P47: Pick's photos are two to a row, and shrink when pressed", () => {
    render(
      <PickStep
        booth={{
          ...DEFAULT_BOOTH,
          step: "pick",
          layout: "grid",
          layouts: { host: "grid", guest: "grid" },
          pick: [null, null, null, null],
          pickBy: [null, null, null, null],
          shoot: { ...DEFAULT_BOOTH.shoot, screen: "done", photos: Array(6).fill("host") },
        }}
        photos={new Map()}
        you="host"
        partnerName="Sienna"
        partnerHas={null}
        headingRef={{ current: null }}
        onMove={vi.fn()}
        onReady={vi.fn()}
        changes={null}
        cameras={null}
        colours={{ host: "#e8579c", guest: "#4a86e8" }}
      />,
    );
    const list = screen.getByRole("list", { name: "Your photos" });
    expect(list).toHaveClass("grid-cols-2");
    for (const b of within(list).getAllByRole("button")) expect(b).toHaveClass("shrink");
  });
});

describe("P44: quiet links", () => {
  it("'Sienna is looking at Classic': the shortcut is underlined, not bold, darker on hover", async () => {
    await inRoom({ ...DEFAULT_BOOTH, step: "layout", layouts: { host: "grid", guest: "4-cut" } });
    const shortcut = screen.getByRole("button", { name: "Classic", exact: true });
    expect(shortcut).toHaveClass("underline", "hover:text-foreground");
    expect(shortcut).not.toHaveClass("font-bold");
  });
  it("Leave is a quiet link: no shape, darker on hover", async () => {
    await inRoom(DEFAULT_BOOTH);
    const leave = screen.getByRole("button", { name: "Leave room" });
    expect(leave).toHaveClass("hover:text-foreground");
    expect(leave.className).not.toMatch(/hover:bg-|press/);
  });
});
