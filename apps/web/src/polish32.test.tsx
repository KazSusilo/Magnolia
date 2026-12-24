import { DEFAULT_BOOTH, type BoothState, type Peer } from "@magnolia/shared";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HomePage from "@/app/page";
import { ACTIVITIES, LOBBY_ACTIVITIES } from "@/features/activities/activities";
import { ActivityPicker, type PickerActivity } from "@/features/lobby/ActivityPicker";
import { CreateBoothDialog } from "@/features/photobooth/CreateBoothDialog";
import { JoinBoothDialog } from "@/features/photobooth/JoinBoothDialog";
import { CODE_PROBLEM_MESSAGES } from "@/features/photobooth/codeInput";
import {
  LayoutChooser,
  LayoutSketch,
  ReadyBox,
  layoutCopy,
} from "@/features/photobooth/LayoutStep";
import { PickStep } from "@/features/photobooth/PickStep";
import { RoomView } from "@/features/photobooth/RoomView";
import { HalfShotStrip, StripPreview } from "@/features/photobooth/SampleStrip";
import { CountdownOverlay } from "@/features/photobooth/ShootStep";
import { StyleChooser } from "@/features/photobooth/StyleStep";
import { problemMessage } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { showTimeRemembered, rememberShowTime } from "@/features/rooms/timeMemory";
import { THEME_KEY, themeScript } from "@/features/theme/theme";
import { FakeSocket } from "@/test/fakeSocket";

/** #32 polish (tests written from docs/specs/32-polish.md before the code). */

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

/** W: no full stop at the end of any line this PR changes. */
const noStop = (s: string) => expect(s.trim(), s).not.toMatch(/\.$/);

describe("P1, P2: the home page", () => {
  it("'Be together, wherever', 'Pick an activity, share your code, have fun', 'made for connection' + heart", () => {
    render(<HomePage />);
    expect(screen.getByText("Be together, wherever")).toBeInTheDocument();
    expect(screen.getByText("Pick an activity, share your code, have fun")).toBeInTheDocument();
    const footer = screen.getByRole("contentinfo");
    expect(footer).toHaveTextContent(/^made for connection$/);
    expect(footer.querySelector("svg")).not.toBeNull();
  });

  it("six cards: Photobooth, Colour Match, Suit Yourself, Dialed In, Stacked, Doodle (changed by #58: Colour Match live, second; by #62: Suit Yourself third, in Word Chain's place; by #66: Dialed In fourth; by #73: Stacked fifth; by #83: Doodle live, its line)", () => {
    expect(ACTIVITIES.map((a) => [a.name, a.description, a.status])).toEqual([
      ["Photobooth", "Create memories with a digital photo strip", "available"],
      ["Colour Match", "A memory game in every shade and form", "available"],
      ["Suit Yourself", "A card game of hunches, hearts, and high hopes", "available"],
      ["Dialed In", "A listening game with all the twists and tunes", "available"],
      ["Stacked", "A counting game that piles on the pressure", "available"],
      ["Doodle", "Draw on the same canvas to your heart's content", "available"],
    ]);
    render(<HomePage />);
    for (const gone of ["Questions", "Mini-games", "Draw Together", "Card Streak"])
      expect(screen.queryByText(gone)).not.toBeInTheDocument();
    for (const a of ACTIVITIES) noStop(a.description);
  });
});

describe("P4: the Photobooth page's sample card", () => {
  it("a 2 cut behind the strip: two photos, each split with the dotted line, with faces the strip doesn't have", () => {
    render(<StripPreview />);
    const card = screen.getByTestId("sample-2-cut");
    const photos = Array.from(card.children);
    expect(photos).toHaveLength(2);
    for (const p of photos) {
      expect(p.children).toHaveLength(2);
      expect(p.children[1]).toHaveClass("border-dashed");
    }
    const faces = (root: Element) =>
      Array.from(root.querySelectorAll("svg")).map((svg) => svg.innerHTML);
    const strip = render(<HalfShotStrip />).container;
    const stripFaces = new Set(faces(strip));
    for (const f of faces(card)) expect(stripFaces.has(f)).toBe(false);
  });
});

describe("P5: Create", () => {
  it("no help line under the name; the bot check sits above the button; the button says Create; e.g. Noah", () => {
    render(<CreateBoothDialog open onClose={() => {}} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog).not.toHaveTextContent(/Shown to your partner|Remembered on this device/);
    expect(within(dialog).getByLabelText(/your name/i)).toHaveAttribute("placeholder", "e.g. Noah");
    const button = within(dialog).getByRole("button", { name: "Create" });
    const check = within(dialog).getByText("Checking you're a person…");
    // The check comes before the button in the page (above it), never after.
    expect(check.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    noStop(dialog.querySelector("p")!.textContent!);
  });
});

describe("P6: Join", () => {
  it("'6 characters'; e.g. Sienna; Join; no help line; never lists the characters codes leave out", () => {
    render(<JoinBoothDialog open onClose={() => {}} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("6 characters");
    expect(within(dialog).getByLabelText(/your name/i)).toHaveAttribute(
      "placeholder",
      "e.g. Sienna",
    );
    expect(within(dialog).getByRole("button", { name: "Join" })).toBeInTheDocument();
    expect(dialog).not.toHaveTextContent(/Shown to your partner|Remembered on this device/);
    for (const m of Object.values(CODE_PROBLEM_MESSAGES)) {
      expect(m).not.toMatch(/\b0\b|\bO\b|\b1\b|\bI\b/);
      noStop(m);
    }
  });

  it("attack: a wrong code says 'No room with that code, check with your partner' (and the tries left)", () => {
    expect(problemMessage({ problem: "room-not-found" })).toBe(
      "No room with that code, check with your partner",
    );
    expect(problemMessage({ problem: "room-not-found", attemptsLeft: 2 })).toMatch(
      /^No room with that code, check with your partner \(2 tries left\)$/,
    );
  });
});

describe("P7: local time is off until you turn it on", () => {
  it("off on a new browser; on once you turn it on (remembered)", () => {
    expect(showTimeRemembered()).toBe(false);
    rememberShowTime(true);
    expect(showTimeRemembered()).toBe(true);
  });
});

describe("P9, P13: wording", () => {
  it("Photobooth's lobby line (changed by #32 P41: 'and create')", () => {
    expect(LOBBY_ACTIVITIES[0]!.line).toBe(
      "Take photos together, pick your favourites, and create memories to keep",
    );
  });
  it("the layouts' lines; '6 taken', '4 kept'", () => {
    expect(
      ["4-cut", "grid", "2-cut", "polaroid"].map((id) => layoutCopy(id as never).about),
    ).toEqual([
      "Four photos in a tall strip, the tried and true",
      "Four photos in a 2x2 card, room for every pose",
      "Your two favourites, one above the other",
      "Instant photo, instant memories",
    ]);
    render(
      <LayoutChooser
        booth={{ ...DEFAULT_BOOTH, step: "layout" }}
        you="host"
        partnerName="Sam"
        together
        myColour="#e8579c"
        partnerColour="#4a86e8"
        onChoose={vi.fn()}
        ready={null}
      />,
    );
    const panel = screen.getByTestId("layout-panel");
    expect(panel).toHaveTextContent("6 taken");
    expect(panel).toHaveTextContent("4 kept");
    expect(panel).not.toHaveTextContent("you keep");
  });
});

describe("P15: under Select", () => {
  const box = (ready: BoothState["ready"], partnerName = "Sam") =>
    render(
      <ReadyBox
        you="host"
        ready={ready}
        partnerName={partnerName}
        onReady={vi.fn()}
        label="Select"
        pressedLabel="Deselect"
        selected="Grid"
      />,
    );
  it("'Sam selected Grid' (not 'is ready'); 'Waiting for Sam' (no …); 'Waiting for your partner' without a name", () => {
    box({ host: false, guest: true });
    expect(screen.getByRole("status")).toHaveTextContent(/^Sam selected Grid$/);
    document.body.innerHTML = "";
    box({ host: true, guest: false });
    expect(screen.getByRole("status")).toHaveTextContent(/^Waiting for Sam$/);
    document.body.innerHTML = "";
    box({ host: true, guest: false }, "");
    expect(screen.getByRole("status")).toHaveTextContent(/^Waiting for your partner$/);
  });
});

// (By id: #58 put Colour Match second.)
const ACTS: PickerActivity[] = [
  { ...LOBBY_ACTIVITIES.find((a) => a.id === "photobooth")! },
  { ...LOBBY_ACTIVITIES.find((a) => a.id === "draw")!, available: true },
];
function picker(p: Partial<React.ComponentProps<typeof ActivityPicker>> = {}) {
  const props: React.ComponentProps<typeof ActivityPicker> = {
    activities: ACTS,
    mine: "photobooth",
    theirs: "draw",
    myColour: "#e8579c",
    partnerColour: "#4a86e8",
    partnerName: "Sam",
    onPick: vi.fn(),
    ready: { me: false, partner: false },
    onReady: vi.fn(),
    roll: null,
    onRandom: vi.fn(),
    ...p,
  };
  render(<ActivityPicker {...props} />);
  return props;
}

describe("P12: the lobby while you differ", () => {
  it("Ready still works; 'Sam is looking at Doodle', Doodle a shortcut to it", () => {
    const p = picker();
    const ready = screen.getByRole("button", { name: "Ready" });
    expect(ready).toBeEnabled();
    fireEvent.click(ready);
    expect(p.onReady).toHaveBeenCalledWith(true);
    expect(screen.getByText(/Sam is looking at/)).toHaveTextContent("Sam is looking at Doodle");
    expect(screen.queryByRole("button", { name: /Go to/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Doodle" }));
    expect(p.onPick).toHaveBeenCalledWith("draw");
  });
  it("P10: your pick alone shows just your dot: no ring, no outline, nothing outside it eating the gaps (changed by #32 P44)", () => {
    picker();
    const mine = screen.getByRole("radio", { name: /^Photobooth/ });
    expect(mine).toHaveAttribute("data-mine");
    expect(mine).not.toHaveAttribute("data-theirs"); // (the gold ring is only for a pick you share)
    expect(mine.className).not.toMatch(/outline-2|outline-primary/);
    expect(mine.className).not.toMatch(/shadow-\[0_0_0_/);
  });
  it("'Sam selected Doodle' once Sam has; the clash: 'You both need to pick the same one'", () => {
    picker({ ready: { me: false, partner: true } });
    expect(screen.getByText(/Sam selected/)).toHaveTextContent("Sam selected Doodle");
    document.body.innerHTML = "";
    picker({ clash: true } as never);
    expect(screen.getByText("You both need to pick the same one")).toBeInTheDocument();
  });
});

describe("P26: Pick's photo list says which slot", () => {
  it("'1/2' and the placer's dot on a placed photo", () => {
    render(
      <PickStep
        booth={{
          ...DEFAULT_BOOTH,
          step: "pick",
          layout: "2-cut",
          layouts: { host: "2-cut", guest: "2-cut" },
          pick: [0, null],
          pickBy: ["guest", null],
          shoot: {
            ...DEFAULT_BOOTH.shoot,
            screen: "done",
            photos: ["host", "host", "host", "host"],
          },
        }}
        photos={new Map()}
        you="host"
        partnerName="Sam"
        partnerHas={null}
        headingRef={{ current: null }}
        onMove={vi.fn()}
        onReady={vi.fn()}
        changes={null}
        cameras={null}
        colours={{ host: "#e8579c", guest: "#4a86e8" }}
      />,
    );
    const photo = within(screen.getByRole("list", { name: "Your photos" })).getByRole("button", {
      name: /^Photo 1\b/,
    });
    expect(photo).toHaveTextContent("1/2");
    expect(photo).not.toHaveTextContent("On the card");
    expect(photo.querySelector("[data-placed-by]")?.getAttribute("data-placed-by")).toBe("guest");
  });
});

describe("P27, P28: Style's tabs and colours", () => {
  it("tabs Classic and Special; each colour a rounded square (not a round dot)", () => {
    render(
      <StyleChooser
        booth={{ ...DEFAULT_BOOTH, step: "style", layout: "2-cut" }}
        you="host"
        partnerName="Sam"
        together
        myColour="#e8579c"
        partnerColour="#4a86e8"
        onFrame={vi.fn()}
        ready={null}
      />,
    );
    const tabs = within(screen.getByRole("tablist")).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent?.trim())).toEqual(["Classic", "Special"]);
    const swatch = screen.getByRole("radio", { name: /^Pink/ }).querySelector("[data-swatch]");
    expect(swatch).not.toBeNull();
    expect(swatch).not.toHaveClass("rounded-full");
  });
});

describe("P22: the countdown bar drains smoothly", () => {
  it("one sweep over the whole countdown, started where it is; not restarted each second", () => {
    const { rerender } = render(
      <div className="relative">
        <CountdownOverlay secondsLeft={3} msLeft={2600} totalMs={3000} photoAt={1} flash={null} />
      </div>,
    );
    const fill = () => screen.getByTestId("countdown-bar").firstElementChild as HTMLElement;
    const first = fill();
    expect(first.style.animationDuration).toBe("3000ms");
    expect(first.style.animationDelay).toBe("-400ms");
    rerender(
      <div className="relative">
        <CountdownOverlay secondsLeft={2} msLeft={1600} totalMs={3000} photoAt={1} flash={null} />
      </div>,
    );
    expect(fill()).toBe(first); // (the same bar: no restart)
    expect(fill().style.animationDelay).toBe("-400ms");
  });
});

describe("P37: small layout drawings", () => {
  it("each photo has a thin white edge, so a Grid reads as four", () => {
    const { container } = render(<LayoutSketch id="grid" box={2.25} />);
    const photos = container.querySelectorAll("[data-card] > span");
    expect(photos).toHaveLength(4);
    for (const p of photos) expect(p).toHaveClass("border-white");
  });
});

describe("P32: the dark-mode script", () => {
  it("has its storage key written plainly; still only 'light' / 'dark'", () => {
    expect(themeScript).toContain(`localStorage.getItem("${THEME_KEY}")`);
    expect(themeScript).not.toContain("${");
    expect(themeScript).toContain('t==="dark"');
    expect(themeScript).toContain('t!=="light"');
    // Code scanning reads the source, not the result: the script's text must not be built from a value there
    // (from mutation testing: built or written, the result is the same).
    const source = readFileSync(join(__dirname, "features/theme/theme.tsx"), "utf8");
    const script = source.slice(source.indexOf("export const themeScript"));
    expect(script.slice(0, script.indexOf(";\n"))).not.toMatch(/\$\{/);
  });
});

// --- In the room ---

const deps = (): Partial<ConnectionDeps> => ({
  check: vi.fn(async () => ({ ok: true }) as const),
  takeJoinPass: () => false,
  createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
});
const host: Peer = { role: "host", name: "Alex" };
const guest: Peer = { role: "guest", name: "Sam" };
async function inRoom(booth: BoothState, peers: Peer[] = [guest]) {
  render(<RoomView code="ABCDEF" connectionDeps={deps()} />);
  await act(async () => {});
  const ws = FakeSocket.latest();
  act(() => {
    ws.serverOpen();
    ws.serverSend({ type: "welcome", you: host, peers, maxParticipants: 2, booth });
  });
  return ws;
}

describe("P8: your tag shows just your name", () => {
  it("'Alex', not 'You (Alex)'; screen readers hear 'Alex (you), …'; no help line under the time switch", async () => {
    await inRoom(DEFAULT_BOOTH);
    const tag = screen.getByRole("button", { name: /^Alex \(you\), edit your name and colour/ });
    expect(tag).toHaveTextContent(/^Alex/);
    expect(screen.queryByText("You (Alex)")).not.toBeInTheDocument();
    fireEvent.click(tag);
    expect(screen.queryByText(/sees it on your video too/)).not.toBeInTheDocument();
  });
});

describe("P16: Layout while you differ (in the room)", () => {
  it("Select is there and works; 'Sam is looking at Classic'", async () => {
    await inRoom({ ...DEFAULT_BOOTH, step: "layout", layouts: { host: "grid", guest: "4-cut" } });
    expect(screen.getByRole("button", { name: "Select" })).toBeEnabled();
    expect(screen.getByText(/Sam is looking at/)).toHaveTextContent("Sam is looking at Classic");
  });
  it("the clash: 'You both need to pick the same one'", async () => {
    await inRoom({
      ...DEFAULT_BOOTH,
      step: "layout",
      layouts: { host: "grid", guest: "4-cut" },
      clash: true,
    } as BoothState);
    expect(screen.getByText("You both need to pick the same one")).toBeInTheDocument();
  });
});

const shootBooth = (screenName: "get-ready" | "shooting"): BoothState => ({
  ...DEFAULT_BOOTH,
  step: "shoot",
  layout: "grid",
  layouts: { host: "grid", guest: "grid" },
  shoot: { ...DEFAULT_BOOTH.shoot, screen: screenName, oneByOne: true, timer: 3 },
});

describe("P18–P20: the shoot", () => {
  it("Get ready: no Back anywhere; '6 photos, taken when you're ready, 3s countdown'", async () => {
    await inRoom(shootBooth("get-ready"));
    expect(screen.queryByRole("button", { name: /back/i })).not.toBeInTheDocument();
    expect(screen.getByText("6 photos, taken when you're ready, 3s countdown")).toBeInTheDocument();
  });
  it("shooting: '1/6' and Snap", async () => {
    await inRoom(shootBooth("shooting"));
    // On screen "1/6"; screen readers hear "Photo 1 of 6" (review: "1/6" can be read as a fraction or a date).
    const heading = screen.getByRole("heading", { name: "Photo 1 of 6" });
    expect(heading).toHaveTextContent(/^1\/6$/);
    expect(screen.getByRole("button", { name: "Snap" })).toBeInTheDocument();
    expect(screen.queryByText(/Take photo/)).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toMatch(/Take photo/);
  });
});

const styleBooth = (frames: BoothState["frames"]): BoothState => ({
  ...DEFAULT_BOOTH,
  step: "style",
  layout: "2-cut",
  layouts: { host: "2-cut", guest: "2-cut" },
  pick: [0, 1],
  pickBy: ["host", "host"],
  frames,
  frame: frames.host === frames.guest ? frames.host : "white",
  shoot: { ...DEFAULT_BOOTH.shoot, screen: "done", photos: ["host", "host", "host", "host"] },
});

describe("P14, P29: Style in the room", () => {
  it("the card shows your own pick even while you differ; the button is Select", async () => {
    await inRoom(styleBooth({ host: "pink", guest: "pink" }));
    const bothPink = screen.getByTestId("style-card").style.background;
    document.body.innerHTML = "";
    FakeSocket.reset();
    await inRoom(styleBooth({ host: "pink", guest: "white" }));
    expect(screen.getByTestId("style-card").style.background).toBe(bothPink);
    expect(screen.getByRole("button", { name: "Select" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Done" })).not.toBeInTheDocument();
    expect(screen.getByText(/Sam is looking at/)).toHaveTextContent("Sam is looking at White");
  });
});

describe("P30: Done's reminder", () => {
  it("'Don't forget to download your card' (or strip); not 'Download before you leave'", async () => {
    await inRoom({ ...styleBooth({ host: "white", guest: "white" }), step: "done" });
    expect(screen.getByText("Don't forget to download your card")).toBeInTheDocument();
    expect(screen.queryByText("Download before you leave")).not.toBeInTheDocument();
  });
});

describe("P34: Leave room", () => {
  it("asks with the new wording", async () => {
    await inRoom(DEFAULT_BOOTH);
    fireEvent.click(screen.getByRole("button", { name: "Leave room" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(
      "Are you sure you want to leave this room? You can come back with the code while the room is open.",
    );
    expect(within(dialog).getByRole("button", { name: "Stay" })).toBeInTheDocument();
  });
});
