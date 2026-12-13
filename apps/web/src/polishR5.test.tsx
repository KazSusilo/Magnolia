import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CallController, CallState } from "@/features/call/call";
import { PartnerTile, SelfTile } from "@/features/call/CallTiles";
import { useConnectionBars } from "@/features/call/useConnectionBars";
import type { VideoSample } from "@/features/call/signal";
import { CountdownOverlay } from "@/features/photobooth/ShootStep";
import { rememberedColour } from "@/features/rooms/colourMemory";

/** #36 polish round 5 (written from docs/specs/36-polish-r5.md before the code). */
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
const BLUE = { colour: "#2f62d6", ink: "#1e4bb0", tint: "#e0e9fc" };

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  localStorage.clear();
});

describe("P7: your own video is less cluttered; your partner's keeps both", () => {
  it("yours, camera off and mic muted: no 'Camera off' pill, no muted icon; still named for screen readers", () => {
    render(
      <SelfTile
        call={{ ...call, local: {} as MediaStream, camera: false, hasMic: true, mic: false }}
        controller={null}
        accent="pink"
        palette={PINK}
        label="Noah"
      />,
    );
    const tile = screen.getByTestId("self-tile");
    expect(within(tile).getByRole("img", { name: "Your camera is off" })).toBeInTheDocument();
    expect(within(tile).queryByText("Camera off")).not.toBeInTheDocument();
    expect(within(tile).queryByLabelText("muted")).not.toBeInTheDocument();
  });

  it("your partner's, camera off and muted: both kept", () => {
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
        partnerName="Sienna"
        present
      />,
    );
    const tile = screen.getByTestId("partner-tile");
    expect(within(tile).getByText("Camera off")).toBeInTheDocument();
    expect(within(tile).getByLabelText("muted")).toBeInTheDocument();
  });
});

describe("P3: a remembered Yellow or Teal (gone) isn't used", () => {
  it("falls back (the room then gives the seat's starting colour)", () => {
    for (const gone of ["yellow", "teal"]) {
      localStorage.setItem("magnolia:colour", gone);
      expect(rememberedColour()).toBeUndefined();
    }
    localStorage.setItem("magnolia:colour", "baby-blue");
    expect(rememberedColour()).toBe("baby-blue");
  });
});

describe("P2: the countdown's outline has nothing inside the numbers", () => {
  it("drawn with the clean-outline filter, not a text stroke", () => {
    render(<CountdownOverlay secondsLeft={3} flash={null} />);
    const number = screen.getByTestId("countdown");
    expect(number).toHaveClass("countdown-clean");
    expect(number).not.toHaveClass("countdown-ghost");
    expect(document.querySelector("filter#countdown-outline")).not.toBeNull();
  });
});

type Sending = { sample: VideoSample; held: boolean } | null;
const good: VideoSample = { shortSide: 720, fps: 30, msSinceFrame: 0 };

/** Both tiles, as the room shows them, with the bars placed by whose connection it is (#36 P10). */
function Both({
  controller,
  callState,
  step,
  mine = true,
}: {
  controller: CallController;
  callState: CallState;
  step: "lobby" | "layout" | "shoot";
  mine?: boolean;
}) {
  // (#36 review: the partner's camera size and "held back" are read from the controller each second, not state.)
  const bars = useConnectionBars(controller, {
    mine,
    theirs: callState.partnerMedia?.camera ?? false,
  });
  return (
    <>
      <SelfTile
        call={callState}
        controller={controller}
        accent="pink"
        palette={PINK}
        label="Noah"
        signal={bars.you}
        step={step}
      />
      <PartnerTile
        call={callState}
        controller={controller}
        accent="blue"
        palette={BLUE}
        partnerName="Sienna"
        present
        signal={bars.partner}
        step={step}
      />
    </>
  );
}

/**
 * You and Sienna, both cameras on. What you receive of her comes from `samples`, what you send from `sending`
 * (one a second); `partnerHeld` is what her browser said about its own upload (undefined: not said yet).
 */
function renderBoth(
  samples: Array<VideoSample | null>,
  over: {
    where?: "lobby" | "layout" | "shoot";
    partnerCamera?: number;
    camera?: boolean;
    partnerHeld?: boolean | "unsaid";
    sending?: Sending[];
  } = {},
) {
  let i = 0;
  let j = 0;
  const sending = over.sending ?? [{ sample: good, held: false }];
  const held = over.partnerHeld === "unsaid" ? undefined : (over.partnerHeld ?? true);
  const controller = {
    videoSample: async () => samples[Math.min(i++, samples.length - 1)] ?? null,
    sendingSample: async () => sending[Math.min(j++, sending.length - 1)] ?? null,
    // (By default her browser says she's held back, so a weak picture is hers: on her tile.)
    partnerInfo: () => ({ camera: over.partnerCamera, held }),
  } as unknown as CallController;
  const props = (mine: boolean) => ({
    controller,
    mine,
    step: over.where ?? "layout",
    callState: {
      ...call,
      local: {} as MediaStream,
      camera: true,
      remote: {} as MediaStream,
      link: "connected" as const,
      partnerMedia: { camera: over.camera ?? true, mic: true, hasMic: true },
    },
  });
  const view = render(<Both {...props(true)} />);
  return { ...view, setMine: (mine: boolean) => view.rerender(<Both {...props(mine)} />) };
}
const renderWith = renderBoth;

describe("P10, P11: signal bars (her upload held back: on her tile)", () => {
  const tick = () => act(async () => void (await vi.advanceTimersByTimeAsync(1_000)));
  const bars = () => screen.queryByRole("button", { name: /^Sienna's connection/ });
  const s = (shortSide: number, fps = 30): VideoSample => ({ shortSide, fps, msSinceFrame: 0 });

  it("a weak start: red (1 bar), then yellow (2), then green (3) for 2 s, then gone", async () => {
    renderWith([s(180), s(400), s(720), s(720), s(720), s(720)]);
    await tick();
    expect(bars()).toHaveAccessibleName("Sienna's connection: weak");
    expect(bars()).toHaveAttribute("data-bars", "1");
    await tick();
    expect(bars()).toHaveAccessibleName("Sienna's connection: okay"); // (changed after trying it: weak / okay / good)
    expect(bars()).toHaveAttribute("data-bars", "2");
    await tick();
    expect(bars()).toHaveAccessibleName("Sienna's connection: good");
    expect(bars()).toHaveAttribute("data-bars", "3");
    await tick();
    expect(bars()).toBeInTheDocument();
    await tick();
    expect(bars()).not.toBeInTheDocument();
  });

  it("green stays for 2 s before going (checked every half second; changed after trying it)", async () => {
    renderWith([s(180), s(720), s(720), s(720), s(720)]);
    const half = () => act(async () => void (await vi.advanceTimersByTimeAsync(500)));
    await tick(); // 1 s: red
    await tick(); // 2 s: green
    expect(bars()).toHaveAttribute("data-bars", "3");
    for (let i = 0; i < 3; i++) {
      await half(); // 2.5, 3, 3.5 s: still green
      expect(bars()).toHaveAttribute("data-bars", "3");
    }
    await half(); // 4 s: 2 s of green, gone
    expect(bars()).not.toBeInTheDocument();
  });

  it("an empty reading in the middle keeps the bars (changed after trying it)", async () => {
    renderWith([s(180), null, s(180)]);
    await tick();
    expect(bars()).toHaveAttribute("data-bars", "1");
    await tick();
    expect(bars()).toHaveAttribute("data-bars", "1");
  });

  it("good from the start, at their camera's most (480p): green, then gone", async () => {
    renderWith([s(480), s(480), s(480), s(480)], { partnerCamera: 480 });
    await tick();
    expect(bars()).toHaveAttribute("data-bars", "3");
    await tick();
    await tick();
    expect(bars()).not.toBeInTheDocument();
  });

  it("their camera off: no bars", async () => {
    renderWith([s(180), s(180)], { camera: false });
    await tick();
    await tick();
    expect(bars()).not.toBeInTheDocument();
  });

  it("hover or tap: the note (off Shoot: just the connection; changed by #38 P11)", async () => {
    renderWith([s(180)]);
    await tick();
    expect(screen.queryByText(/connection is weak/)).not.toBeInTheDocument();
    fireEvent.mouseEnter(bars()!);
    expect(screen.getByText("Sienna's connection is weak")).toBeVisible();
    fireEvent.mouseLeave(bars()!);
    expect(screen.queryByText(/connection is weak/)).not.toBeInTheDocument();
    fireEvent.click(bars()!);
    expect(screen.getByText("Sienna's connection is weak")).toBeVisible();
  });

  it("the note is drawn above the tag, not inside it (the tag cuts off what doesn't fit: a long name's …)", async () => {
    renderWith([s(180)]);
    await tick();
    fireEvent.click(bars()!);
    const note = screen.getByText("Sienna's connection is weak");
    const tag = screen.getByTestId("partner-tile").querySelector("[data-name-tag]")!;
    expect(tag).toContainElement(bars());
    expect(tag).not.toContainElement(note);
    expect(
      screen.getByTestId("partner-tile").querySelector("[data-testid=tile-corner]"),
    ).toContainElement(note);
  });

  it("the note follows the bars: weak, okay, good (changed after trying it: it said weak when green)", async () => {
    renderWith([s(180), s(400), s(720)]);
    await tick();
    fireEvent.click(bars()!);
    expect(screen.getByText("Sienna's connection is weak")).toBeVisible();
    await tick();
    expect(screen.getByText("Sienna's connection is okay")).toBeVisible();
    await tick();
    expect(screen.getByText("Sienna's connection is good")).toBeVisible();
  });

  it("in the lobby the note is just the connection", async () => {
    renderWith([s(180)], { where: "lobby" });
    await tick();
    fireEvent.click(bars()!);
    expect(screen.getByText("Sienna's connection is weak")).toBeVisible();
  });

  it("on the Shoot step the note opens by itself the first time, for 4 s (then only on hover or tap)", async () => {
    renderWith(
      [s(180), s(180), s(180), s(180), s(180), s(720), s(720), s(720), s(300), s(300), s(300)],
      {
        where: "shoot",
      },
    );
    await tick();
    expect(screen.getByText("Sienna's connection is weak, photos aren't affected")).toBeVisible();
    await tick();
    await tick();
    await tick();
    await tick(); // (4 s)
    expect(screen.queryByText(/connection is weak/)).not.toBeInTheDocument();
    // Good, gone, then weak again: the bars come back, the note doesn't open by itself again.
    for (let i = 0; i < 6; i++) await tick();
    expect(bars()).toBeInTheDocument();
    expect(screen.queryByText(/connection is weak/)).not.toBeInTheDocument();
  });

  it("#36 P11: on Shoot the note that opened by itself is still open at 3.5 s and closed at 4 s (the bars still red)", async () => {
    renderWith(Array(8).fill(s(180)), { where: "shoot" });
    const note = () => screen.queryByText("Sienna's connection is weak, photos aren't affected");
    const after = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    await tick(); // (the first reading: red, the note opens by itself)
    expect(note()).toBeVisible();
    await after(3_500);
    expect(note()).toBeVisible();
    await after(500); // (4 s open)
    expect(note()).not.toBeInTheDocument();
    expect(bars()).toHaveAttribute("data-bars", "1"); // (closed by time, not because the picture recovered)
  });
});

describe("P10, P11: the bars go on the tile of whoever's connection is the problem (changed after trying it)", () => {
  const tick = () => act(async () => void (await vi.advanceTimersByTimeAsync(1_000)));
  const s = (shortSide: number, fps = 30): VideoSample => ({ shortSide, fps, msSinceFrame: 0 });
  const self = () => screen.getByTestId("self-tile");
  const theirs = () => screen.getByTestId("partner-tile");
  const barsIn = (tile: HTMLElement) => within(tile).queryByRole("button", { name: /connection/ });

  it("her picture is poor and she says she's held back: on her tile, 'Sienna's connection'", async () => {
    renderBoth([s(180)], { partnerHeld: true });
    await tick();
    expect(barsIn(theirs())).toHaveAccessibleName("Sienna's connection: weak");
    expect(barsIn(self())).toBeNull();
  });

  it("her picture is poor but she says she's sending fine: your download, on your tile, 'Your connection'", async () => {
    renderBoth([s(180)], { partnerHeld: false });
    await tick();
    expect(barsIn(self())).toHaveAccessibleName("Your connection: weak");
    expect(barsIn(theirs())).toBeNull();
    fireEvent.click(barsIn(self())!);
    expect(screen.getByText("Your connection is weak")).toBeVisible(); // (Layout: #38 P11)
  });

  it("not known yet (she hasn't said): on both tiles, 'The connection'", async () => {
    renderBoth([s(180)], { partnerHeld: "unsaid" });
    await tick();
    expect(barsIn(self())).toHaveAccessibleName("The connection: weak");
    expect(barsIn(theirs())).toHaveAccessibleName("The connection: weak");
    fireEvent.click(barsIn(theirs())!);
    expect(screen.getByText("The connection is weak")).toBeVisible(); // (Layout: #38 P11)
  });

  it("your own upload held back (what you send is poor): on your tile after 2 s, 'Your connection'", async () => {
    renderBoth([good], {
      sending: [
        { sample: s(180), held: true },
        { sample: s(180), held: true },
        { sample: s(180), held: true },
      ],
    });
    await tick();
    await tick();
    expect(barsIn(self())).toBeNull(); // (a drop of your own must last 2 s)
    await tick();
    expect(barsIn(self())).toHaveAccessibleName("Your connection: weak");
  });

  it("your upload not held back: nothing on your tile, even with a small picture going out", async () => {
    renderBoth([good], { sending: [{ sample: s(180), held: false }] });
    for (let i = 0; i < 4; i++) await tick();
    expect(barsIn(self())).toBeNull();
  });

  it("both held back: each on its own tile", async () => {
    renderBoth([s(180)], {
      partnerHeld: true,
      sending: [{ sample: s(180), held: true }],
    });
    for (let i = 0; i < 3; i++) await tick();
    expect(barsIn(self())).toHaveAccessibleName("Your connection: weak");
    expect(barsIn(theirs())).toHaveAccessibleName("Sienna's connection: weak");
  });

  it("on Shoot the note opens by itself at the top of the tile (clear of the countdown)", async () => {
    renderBoth([s(180)], { partnerHeld: true, where: "shoot" });
    await tick();
    const note = screen.getByText("Sienna's connection is weak, photos aren't affected");
    expect(within(theirs()).getByTestId("tile-top-note")).toContainElement(note);
  });
});

describe("#36 review fixes", () => {
  const tick = () => act(async () => void (await vi.advanceTimersByTimeAsync(1_000)));
  const s = (shortSide: number, fps = 30): VideoSample => ({ shortSide, fps, msSinceFrame: 0 });
  const theirs = () => screen.getByTestId("partner-tile");
  const self = () => screen.getByTestId("self-tile");
  const barsIn = (tile: HTMLElement) => within(tile).queryByRole("button", { name: /connection/ });

  it("on Shoot, a note that opened by itself closes when the picture recovers within its 4 s (it used to stay open)", async () => {
    renderBoth([s(180), s(720)], { where: "shoot" });
    await tick();
    expect(screen.getByText("Sienna's connection is weak, photos aren't affected")).toBeVisible();
    await tick(); // (green after 1 s)
    expect(screen.queryByText(/connection is/)).not.toBeInTheDocument();
  });

  it("bars that vanish under the mouse don't leave the note to pop up next time", async () => {
    renderBoth([s(180), s(720), s(720), s(720), s(300), s(300), s(300)]);
    await tick();
    fireEvent.mouseEnter(barsIn(theirs())!); // (hovering: the note shows)
    await tick();
    await tick();
    await tick(); // (green 2 s: the bars go, still under the mouse)
    expect(barsIn(theirs())).toBeNull();
    await tick();
    await tick();
    await tick(); // (a 2 s drop: back)
    expect(barsIn(theirs())).not.toBeNull();
    expect(screen.queryByText(/connection is/)).not.toBeInTheDocument();
  });

  it("nothing going out any more (the call dropped): your own bars go, they don't freeze", async () => {
    renderBoth([s(720)], {
      camera: false,
      sending: [
        { sample: s(180), held: true },
        { sample: s(180), held: true },
        { sample: s(180), held: true },
        null,
      ],
    });
    await tick();
    await tick();
    await tick();
    expect(barsIn(self())).not.toBeNull();
    await tick();
    expect(barsIn(self())).toBeNull();
  });

  it("turning your own camera off and on doesn't restart your partner's bars (no green flash)", async () => {
    const { setMine } = renderBoth([s(720)]);
    await tick();
    await tick();
    await tick(); // (good from the start: green 2 s, then gone)
    expect(barsIn(theirs())).toBeNull();
    setMine(false);
    setMine(true);
    await tick();
    expect(barsIn(theirs())).toBeNull();
  });
});
