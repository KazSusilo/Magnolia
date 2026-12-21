import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CallState } from "@/features/call/call";
import { PartnerTile, SelfTile, localTime } from "@/features/call/CallTiles";
import { ActivityPicker, type PickerActivity } from "@/features/lobby/ActivityPicker";
import { RoomChip } from "@/features/rooms/RoomChip";
import { readTheme, THEME_KEY, ThemeToggle, themeScript } from "@/features/theme/theme";
import { doneHeading, styleHeading } from "@/features/photobooth/StyleStep";
import { CountdownOverlay } from "@/features/photobooth/ShootStep";

/** #30 the new look (tests written from docs/specs/30-ui-revamp.md before the code). */

const call: CallState = {
  local: null,
  starting: false,
  problem: null,
  camera: false,
  mic: false,
  hasMic: false,
  audio: null,
  remote: null,
  partnerMedia: null,
  link: "idle",
  linkedOnce: false,
  photoChannel: null,
  notice: null,
};
const PINK = { colour: "#e8579c", ink: "#b3264f", tint: "#ffe3ee" };
// (changed by #36 P3: Blue is a little deeper.)
const BLUE = { colour: "#2f62d6", ink: "#1e4bb0", tint: "#e0e9fc" };

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  document.documentElement.className = "";
});

describe("P1: colours only as tokens", () => {
  it("no raw hex colours in the website's components (tokens instead)", () => {
    const allowed = new Set(["app/globals.css", "app/layout.tsx"]);
    const root = join(__dirname);
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(tsx|css)$/.test(name) && !/\.test\./.test(name)) files.push(p);
      }
    };
    walk(root);
    const offenders = files
      .map((f) => f.slice(root.length + 1))
      .filter((f) => !allowed.has(f))
      .filter((f) =>
        /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/.test(readFileSync(join(root, f), "utf8")),
      );
    expect(offenders).toEqual([]);
  });
});

describe("P5: dark mode", () => {
  it("a remembered choice is only ever 'light' or 'dark'", () => {
    expect(THEME_KEY).toBe("magnolia:theme");
    expect(readTheme("dark")).toBe("dark");
    expect(readTheme("light")).toBe("light");
    for (const bad of [null, "", "Dark", "<script>", "system"]) expect(readTheme(bad)).toBeNull();
  });

  it("the script that runs before the page paints follows the device unless you chose", () => {
    const run = (stored: string | null, deviceDark: boolean) => {
      document.documentElement.className = "";
      if (stored === null) localStorage.removeItem(THEME_KEY);
      else localStorage.setItem(THEME_KEY, stored);
      vi.spyOn(window, "matchMedia").mockReturnValue({ matches: deviceDark } as MediaQueryList);
      new Function(themeScript)();
      return document.documentElement.classList.contains("dark");
    };
    expect(run(null, true)).toBe(true);
    expect(run(null, false)).toBe(false);
    expect(run("light", true)).toBe(false); // your choice wins over the device
    expect(run("dark", false)).toBe(true);
    expect(run("junk", true)).toBe(true); // nonsense is ignored: the device again
  });

  it("the switch flips the theme and remembers it", () => {
    render(<ThemeToggle />);
    fireEvent.click(screen.getByRole("button", { name: "Dark mode" }));
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    fireEvent.click(screen.getByRole("button", { name: "Light mode" }));
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(localStorage.getItem(THEME_KEY)).toBe("light");
  });
});

describe("P7: the room code is the copy button", () => {
  const LINK = "http://127.0.0.1:3000/room/ABCDEF";
  let writeText: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    vi.useFakeTimers();
    writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  });

  it("'Room ABC-DEF' and a link icon; the link icon copies the room link and says Link copied for 1.6 s (changed by #32 P43: two buttons)", async () => {
    const { container } = render(<RoomChip code="ABC-DEF" link={LINK} />);
    expect(screen.getByRole("button", { name: "Room ABC-DEF: copy the code" })).toHaveTextContent(
      "ABC-DEF",
    );
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Copy the invite link" })),
    );
    expect(writeText).toHaveBeenCalledWith(LINK);
    expect(container).toHaveTextContent("Link copied");
    expect(screen.getByRole("status")).toHaveTextContent("Invite link copied");
    await act(async () => vi.advanceTimersByTime(1599));
    expect(container).toHaveTextContent("Link copied");
    await act(async () => vi.advanceTimersByTime(1));
    expect(container).not.toHaveTextContent("Link copied");
    expect(screen.getByRole("button", { name: /copy the code/ })).toHaveTextContent("ABC-DEF");
  });

  it("the code copies just the code: Code copied for 1.6 s (#32 P43)", async () => {
    const { container } = render(<RoomChip code="ABC-DEF" link={LINK} />);
    await act(async () => fireEvent.click(screen.getByRole("button", { name: /copy the code/ })));
    expect(writeText).toHaveBeenCalledWith("ABC-DEF");
    expect(container).toHaveTextContent("Code copied");
    expect(screen.getByRole("status")).toHaveTextContent("Room code copied");
    await act(async () => vi.advanceTimersByTime(1600));
    expect(container).not.toHaveTextContent("Code copied");
  });

  it("negative: if the browser refuses, it says so and shows the link to copy by hand (changed by #32 P43: from the link icon)", async () => {
    writeText.mockImplementation(() => Promise.reject(new Error("denied")));
    render(<RoomChip code="ABC-DEF" link={LINK} />);
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "Copy the invite link" })),
    );
    expect(screen.getByText("Couldn't copy")).toBeInTheDocument();
    expect(screen.getByText(LINK)).toBeInTheDocument();
  });
});

describe("P8: the halo", () => {
  it("talking: the full-colour pulsing halo; quiet: the pale ring", () => {
    const { rerender } = render(
      <PartnerTile
        call={call}
        controller={null}
        accent="blue"
        palette={BLUE}
        partnerName="Sam"
        present
        speaking
      />,
    );
    const tile = screen.getByTestId("partner-tile");
    expect(tile).toHaveClass("talk-halo");
    rerender(
      <PartnerTile
        call={call}
        controller={null}
        accent="blue"
        palette={BLUE}
        partnerName="Sam"
        present
      />,
    );
    expect(tile).not.toHaveClass("talk-halo");
    expect(tile).toHaveClass("halo");
  });
});

describe("P8b: camera off is the person's outline, not text on a dark box", () => {
  it("your partner's: their outline, a 'Camera off' badge, named for screen readers", () => {
    render(
      <PartnerTile
        call={{
          ...call,
          local: {} as MediaStream,
          partnerMedia: { camera: false, mic: false, hasMic: true },
        }}
        controller={null}
        accent="blue"
        palette={BLUE}
        partnerName="Sam"
        present
      />,
    );
    const pic = screen.getByRole("img", { name: "Sam's camera is off" });
    expect(within(pic).getByText("Camera off")).toBeInTheDocument();
  });

  it("yours: the same, 'Your camera is off'", () => {
    render(
      <SelfTile
        call={{ ...call, local: {} as MediaStream, camera: false }}
        controller={null}
        accent="pink"
        palette={PINK}
        label="You (Alex)"
      />,
    );
    expect(screen.getByRole("img", { name: "Your camera is off" })).toBeInTheDocument();
  });
});

describe("P9, P10: your tag opens your menu (name, colour, local time)", () => {
  const menu = () => ({
    name: "Alex",
    onRename: vi.fn(),
    colour: "pink" as const,
    partnerColour: "blue" as const,
    partnerName: "Sam",
    onColour: vi.fn(),
    showTime: true,
    onShowTime: vi.fn(),
  });

  it("in the lobby your tag is a button with the pencil; it opens the menu", () => {
    const m = menu();
    render(
      <SelfTile
        call={call}
        controller={null}
        accent="pink"
        palette={PINK}
        label="You (Alex)"
        menu={m}
      />,
    );
    const tag = screen.getByRole("button", { name: /edit your name and colour/ });
    expect(tag.querySelector(".tag-pencil")).not.toBeNull();
    fireEvent.click(tag);
    const box = screen.getByRole("textbox", { name: "Your name" });
    fireEvent.change(box, { target: { value: "Ally" } });
    expect(m.onRename).toHaveBeenCalledWith("Ally");
    // (changed by #36 P3: Teal is gone, so Lime.)
    fireEvent.click(screen.getByRole("radio", { name: "Lime" }));
    expect(m.onColour).toHaveBeenCalledWith("lime");
    // Your partner's colour is crossed out (never the same colour).
    // (changed by #36 P3: /Blue/ would now match Baby Blue too, so the partner's Blue by its full name.)
    expect(screen.getByRole("radio", { name: "Blue, Sam's colour" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    fireEvent.click(screen.getByRole("switch", { name: /Show my local time/ }));
    expect(m.onShowTime).toHaveBeenCalledWith(false);
  });

  it("Esc closes it and focus goes back to your tag", async () => {
    render(
      <SelfTile
        call={call}
        controller={null}
        accent="pink"
        palette={PINK}
        label="You (Alex)"
        menu={menu()}
      />,
    );
    const tag = screen.getByRole("button", { name: /edit your name and colour/ });
    fireEvent.click(tag);
    const box = screen.getByRole("textbox", { name: "Your name" });
    await act(async () => fireEvent.keyDown(box, { key: "Escape" }));
    expect(screen.queryByRole("textbox", { name: "Your name" })).not.toBeInTheDocument();
    expect(tag).toHaveFocus();
  });

  it("outside the lobby (no menu): your tag isn't a button", () => {
    render(
      <SelfTile call={call} controller={null} accent="pink" palette={PINK} label="You (Alex)" />,
    );
    expect(screen.queryByRole("button", { name: /Edit your name/ })).not.toBeInTheDocument();
  });
});

describe("P11: local time", () => {
  it("worked out from the offset and the clock: 12:40 UTC is 21:40 at +540, 07:40 at -300", () => {
    const at = Date.UTC(2026, 11, 8, 12, 40);
    expect(localTime(540, at)).toEqual({ text: "21:40", part: "evening" });
    expect(localTime(-300, at)).toEqual({ text: "07:40", part: "morning" });
    expect(localTime(0, at)).toEqual({ text: "12:40", part: "day" });
    expect(localTime(-720, Date.UTC(2026, 11, 8, 3, 0))).toEqual({ text: "15:00", part: "day" });
  });

  it("each video shows that person's time; none when they hide it", () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 11, 8, 12, 40));
    const { rerender } = render(
      <PartnerTile
        call={call}
        controller={null}
        accent="blue"
        palette={BLUE}
        partnerName="Sam"
        present
        offset={540}
      />,
    );
    expect(screen.getByText("21:40")).toBeInTheDocument();
    expect(screen.getByTitle("Sam's local time")).toBeInTheDocument();
    rerender(
      <PartnerTile
        call={call}
        controller={null}
        accent="blue"
        palette={BLUE}
        partnerName="Sam"
        present
        offset={null}
      />,
    );
    expect(screen.queryByText("21:40")).not.toBeInTheDocument();
  });
});

const ACTS: PickerActivity[] = [
  {
    id: "photobooth",
    name: "Photobooth",
    line: "Take four photos together, pick your favourites and download a card to keep.",
    time: "About 5 minutes",
    available: true,
    group: "make",
  },
  {
    id: "draw",
    name: "Draw Together",
    line: "One canvas, two pens.",
    time: "As long as you like",
    available: false,
    group: "make",
  },
  {
    id: "word-chain",
    name: "Questions",
    line: "Answer the same question.",
    time: "About 10 minutes",
    available: false,
    group: "time",
  },
  {
    id: "colour-match",
    name: "Mini-games",
    line: "Quick head-to-head games.",
    time: "A few minutes each",
    available: false,
    group: "play",
  },
];
const more = (n: number): PickerActivity[] =>
  Array.from({ length: n }, (_, i) => ACTS[i] ?? { ...ACTS[3]!, id: `x${i}`, name: `Extra ${i}` });

function picker(p: Partial<React.ComponentProps<typeof ActivityPicker>> = {}) {
  const props: React.ComponentProps<typeof ActivityPicker> = {
    activities: ACTS,
    mine: "photobooth",
    theirs: "photobooth",
    myColour: "#e8579c",
    partnerColour: "#2f62d6", // (changed by #36 P3: deeper blue)
    partnerName: "Sam",
    onPick: vi.fn(),
    ready: { me: false, partner: false },
    onReady: vi.fn(),
    roll: null,
    onRandom: vi.fn(),
    ...p,
  };
  const r = render(<ActivityPicker {...props} />);
  return {
    ...props,
    rerender: (q: Partial<React.ComponentProps<typeof ActivityPicker>>) =>
      r.rerender(<ActivityPicker {...props} {...q} />),
  };
}

describe("P13: no visible heading", () => {
  it("'What shall we do?' is there for screen readers only, and names the list", () => {
    picker();
    const h = screen.getByRole("heading", { name: "What shall we do?" });
    expect(h).toHaveClass("sr-only");
    expect(screen.getByRole("radiogroup", { name: "What shall we do?" })).toBeInTheDocument();
  });
});

describe("P14, P15: the list and the panel", () => {
  it("agreed: 'You both picked', the description, Ready", () => {
    const p = picker();
    expect(screen.getByText("You both picked")).toBeInTheDocument();
    expect(screen.getByText(/Take four photos together/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ready" }));
    expect(p.onReady).toHaveBeenCalledWith(true);
  });

  it("your pick is checked; theirs is named on theirs", () => {
    picker({ theirs: "word-chain" });
    expect(screen.getByRole("radio", { name: /^Photobooth/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByRole("radio", { name: /^Questions.*Sam's pick/ })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });

  it("not agreed: still describes yours; Ready stays; 'Sam is looking at Questions', its name the shortcut (changed by #32 P12)", () => {
    const p = picker({ theirs: "word-chain" });
    expect(screen.getByText("You picked")).toBeInTheDocument();
    expect(screen.getByText(/Take four photos together/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ready" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /Go to/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Sam is looking at/)).toHaveTextContent("Sam is looking at Questions");
    fireEvent.click(screen.getByRole("button", { name: "Questions" }));
    expect(p.onPick).toHaveBeenCalledWith("word-chain");
  });

  it("agreed on one that's coming soon: 'Coming soon', disabled", () => {
    picker({ mine: "draw", theirs: "draw" });
    expect(screen.getByRole("button", { name: "Coming soon" })).toBeDisabled();
  });

  it("alone: no Ready, 'Send your partner the room code to start' (changed by #32 P41)", () => {
    picker({ theirs: null });
    expect(screen.queryByRole("button", { name: "Ready" })).not.toBeInTheDocument();
    expect(screen.getByText("Send your partner the room code to start")).toBeInTheDocument();
  });

  it("Ready pressed: 'Waiting for Sam', and Not ready takes it back (changed by #32 W: no '…')", () => {
    const p = picker({ ready: { me: true, partner: false } });
    expect(screen.getByText("Waiting for Sam")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Not ready" }));
    expect(p.onReady).toHaveBeenCalledWith(false);
  });

  it("clicking another pill picks it (changed by #30 P22: an available one)", () => {
    const p = picker({ activities: ACTS.map((a) => ({ ...a, available: true })) });
    fireEvent.click(screen.getByRole("radio", { name: /^Questions/ }));
    expect(p.onPick).toHaveBeenCalledWith("word-chain");
  });
});

describe("P16: group tabs (changed by #67 P1: always shown, Versus and Co-op, an empty group hidden)", () => {
  it("6 activities: the tabs, All first and open; 7: the same", () => {
    picker({ activities: more(6) });
    let tabs = within(screen.getByRole("tablist")).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["All", "Versus", "Co-op", "Spend time"]);
    expect(tabs[0]).toHaveAttribute("aria-selected", "true");
    document.body.innerHTML = "";
    picker({ activities: more(7) });
    tabs = within(screen.getByRole("tablist")).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["All", "Versus", "Co-op", "Spend time"]);
  });

  it("a tab shows only its group", () => {
    picker({ activities: more(7) });
    fireEvent.click(screen.getByRole("tab", { name: /Spend time/ }));
    expect(
      screen.getAllByRole("radio").map((r) => r.getAttribute("aria-label")?.split(",")[0]),
    ).toEqual(["Questions"]);
  });
});

describe("P17: Random, once 2 or more are available", () => {
  const twoReady = ACTS.map((a) => (a.id === "draw" ? { ...a, available: true } : a));

  it("boundary: 1 available (today): no Random; 2: Random", () => {
    picker();
    expect(screen.queryByRole("button", { name: "Random" })).not.toBeInTheDocument();
    document.body.innerHTML = "";
    const p = picker({ activities: twoReady });
    fireEvent.click(screen.getByRole("button", { name: "Random" }));
    expect(p.onRandom).toHaveBeenCalled();
  });

  it("the roll: a highlight runs through the list, slowing down, and lands on the room's choice in 2.5 s", () => {
    vi.useFakeTimers();
    const at = Date.now();
    picker({ activities: twoReady, roll: { activity: "draw", at }, mine: "draw", theirs: "draw" });
    const lit = () =>
      screen.getAllByRole("radio").filter((r) => r.classList.contains("roll-on")).length;
    act(() => vi.advanceTimersByTime(100));
    expect(lit()).toBe(1);
    act(() => vi.advanceTimersByTime(2500));
    expect(lit()).toBe(0);
    expect(screen.getByRole("status", { name: "Random" })).toHaveTextContent(
      "Random picked Draw Together for you both",
    );
  });

  it("reduced motion: it lands at once (no running highlight)", () => {
    vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
    picker({
      activities: twoReady,
      roll: { activity: "draw", at: Date.now() },
      mine: "draw",
      theirs: "draw",
    });
    expect(
      screen.getAllByRole("radio").filter((r) => r.classList.contains("roll-on")),
    ).toHaveLength(0);
  });
});

describe("P18: card or strip, from the layout", () => {
  it("4-cut is a strip; Grid, Polaroid and the rest are cards", () => {
    expect(doneHeading("4-cut")).toBe("Your strip is ready");
    expect(styleHeading("4-cut")).toBe("Style your strip");
    for (const layout of ["grid", "polaroid", "2-cut"] as const) {
      expect(doneHeading(layout)).toBe("Your card is ready");
      expect(styleHeading(layout)).toBe("Style your card");
    }
  });
});

describe("#30 review: the roll and the picker", () => {
  const twoReady = ACTS.map((a) => (a.id === "draw" ? { ...a, available: true } : a));
  const lit = () =>
    screen.getAllByRole("radio").filter((r) => r.classList.contains("roll-on")).length;

  it("P17: another room update mid-roll (a new copy of the same roll) doesn't freeze it", () => {
    vi.useFakeTimers();
    const at = Date.now();
    const p = picker({
      activities: twoReady,
      roll: { activity: "draw", at },
      mine: "draw",
      theirs: "draw",
    });
    act(() => vi.advanceTimersByTime(1000));
    p.rerender({ roll: { activity: "draw", at } }); // (e.g. Sam renamed: the booth comes again)
    act(() => vi.advanceTimersByTime(1600));
    expect(lit()).toBe(0);
    expect(screen.getByRole("button", { name: "Ready" })).toBeEnabled();
  });

  it("P17: the roll follows the room's clock, not this computer's (a clock 30 s slow still rolls 2.5 s)", () => {
    vi.useFakeTimers();
    const serverNow = Date.now() + 30_000;
    picker({
      activities: twoReady,
      roll: { activity: "draw", at: serverNow },
      mine: "draw",
      theirs: "draw",
      clockOffset: 30_000,
    });
    act(() => vi.advanceTimersByTime(100));
    expect(lit()).toBe(1);
    act(() => vi.advanceTimersByTime(2500));
    expect(lit()).toBe(0);
  });

  it("P17: an old roll (back in the lobby later) isn't announced again", () => {
    vi.useFakeTimers();
    picker({
      activities: twoReady,
      roll: { activity: "draw", at: Date.now() - 60_000 },
      mine: "draw",
      theirs: "draw",
    });
    act(() => vi.advanceTimersByTime(100));
    expect(screen.getByRole("status", { name: "Random" })).toHaveTextContent("");
  });

  it("P17: a roll from All brings you to All, and you stay there after it lands (changed by #67 P4: a roll goes to its own tab)", () => {
    vi.useFakeTimers();
    const seven = more(7).map((a, i) => (i < 2 ? { ...a, available: true } : a));
    const p = picker({ activities: seven });
    fireEvent.click(screen.getByRole("tab", { name: /Versus/ }));
    p.rerender({ roll: { activity: "draw", at: Date.now() }, mine: "draw", theirs: "draw" });
    act(() => vi.advanceTimersByTime(2600));
    expect(screen.getByRole("tab", { name: /^All/ })).toHaveAttribute("aria-selected", "true");
  });

  it("keyboard: the list is one Tab stop; arrow keys move to (and pick) the next one (changed by #30 P22: an available one)", () => {
    const p = picker({
      activities: ACTS.map((a) => (a.id === "draw" ? { ...a, available: true } : a)),
    });
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1, -1]);
    fireEvent.keyDown(radios[0]!, { key: "ArrowDown" });
    expect(p.onPick).toHaveBeenCalledWith("draw");
    expect(radios[1]).toHaveFocus();
  });

  it("contrast: Coming soon pills aren't faded (they're clickable, so they need AA contrast)", () => {
    picker();
    for (const r of screen.getAllByRole("radio")) expect(r.className).not.toMatch(/opacity-/);
  });
});

describe("#30 review: press and hold", () => {
  it("P12: a touch that turns into a scroll (pointercancel) doesn't open your menu", () => {
    vi.useFakeTimers();
    render(
      <SelfTile
        call={call}
        controller={null}
        accent="pink"
        palette={PINK}
        label="You (Alex)"
        menu={{
          name: "Alex",
          onRename: vi.fn(),
          colour: "pink",
          partnerColour: null,
          partnerName: "Sam",
          onColour: vi.fn(),
          showTime: true,
          onShowTime: vi.fn(),
        }}
      />,
    );
    const tile = screen.getByTestId("self-tile");
    fireEvent.pointerDown(tile, { pointerType: "touch" });
    fireEvent.pointerCancel(tile, { pointerType: "touch" });
    act(() => vi.advanceTimersByTime(600));
    expect(screen.queryByRole("textbox", { name: "Your name" })).not.toBeInTheDocument();
  });
});

describe("#30 review: the colours are one Tab stop with arrow keys", () => {
  it("P10: only your colour is in the Tab order; arrows pick the next one, skipping your partner's", () => {
    const onColour = vi.fn();
    render(
      <SelfTile
        call={call}
        controller={null}
        accent="pink"
        palette={PINK}
        label="You (Alex)"
        menu={{
          name: "Alex",
          onRename: vi.fn(),
          colour: "blue",
          partnerColour: "pink",
          partnerName: "Sam",
          onColour,
          showTime: true,
          onShowTime: vi.fn(),
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /edit your name and colour/ }));
    const swatches = within(screen.getByRole("radiogroup", { name: /Your colour/ })).getAllByRole(
      "radio",
    );
    expect(swatches.map((r) => r.tabIndex)).toEqual([0, -1, -1, -1, -1, -1, -1, -1]);
    // (changed by #36 P3: the new order: Blue, then Pink is Sam's, so Red; was Yellow.)
    fireEvent.keyDown(swatches[0]!, { key: "ArrowRight" });
    expect(onColour).toHaveBeenCalledWith("red");
  });
});

describe("#30 P22: Coming soon is shown, not clickable", () => {
  it("greyed, 'Soon', not pickable, out of the Tab order; arrow keys skip it", () => {
    const p = picker();
    const draw = screen.getByRole("radio", { name: /^Draw Together, coming soon/ });
    expect(draw).toHaveAttribute("aria-disabled", "true");
    expect(draw).toHaveAttribute("tabIndex", "-1");
    fireEvent.click(draw);
    fireEvent.keyDown(screen.getByRole("radio", { name: /^Photobooth/ }), { key: "ArrowDown" });
    expect(p.onPick).not.toHaveBeenCalled();
  });
});

describe("#30 P27: flat buttons on the video", () => {
  it("your mic and camera buttons have no lip (no press shadow)", () => {
    render(
      <SelfTile
        call={{ ...call, local: {} as MediaStream, camera: true, mic: true, hasMic: true }}
        controller={null}
        accent="pink"
        palette={PINK}
        label="You (Alex)"
      />,
    );
    for (const b of [screen.getByTestId("mic-toggle"), screen.getByTestId("camera-toggle")]) {
      expect(b.className).not.toMatch(/\bpress\b/);
    }
  });
});

describe("#30 P26: the countdown doesn't hide you", () => {
  it("a see-through number (an outline, not a solid block) and a draining bar along the top (changed by #36 P2: the clean outline)", () => {
    render(<CountdownOverlay secondsLeft={3} flash={null} />);
    const n = screen.getByTestId("countdown");
    expect(n).toHaveTextContent("3");
    expect(n).toHaveClass("countdown-clean");
    expect(screen.getByTestId("countdown-bar")).toBeInTheDocument();
  });

  it("no bar and no number when nothing is counting", () => {
    render(<CountdownOverlay secondsLeft={null} flash={null} />);
    expect(screen.queryByTestId("countdown-bar")).not.toBeInTheDocument();
  });
});
