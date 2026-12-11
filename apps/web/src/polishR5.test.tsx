import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CallController, CallState } from "@/features/call/call";
import { PartnerTile, SelfTile } from "@/features/call/CallTiles";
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

describe("P10, P11: signal bars on your partner's tag", () => {
  /** Your partner in the call with their camera on; their video's readings come from `samples` (one a second). */
  function renderWith(
    samples: Array<VideoSample | null>,
    over: { where?: "lobby" | "layout" | "shoot"; partnerCamera?: number; camera?: boolean } = {},
  ) {
    let i = 0;
    const controller = {
      videoSample: async () => samples[Math.min(i++, samples.length - 1)] ?? null,
    } as unknown as CallController;
    return render(
      <PartnerTile
        call={{
          ...call,
          local: {} as MediaStream,
          remote: {} as MediaStream,
          link: "connected",
          partnerMedia: { camera: over.camera ?? true, mic: true, hasMic: true },
          partnerCamera: over.partnerCamera,
        }}
        controller={controller}
        accent="blue"
        palette={BLUE}
        partnerName="Sienna"
        present
        step={over.where ?? "layout"}
      />,
    );
  }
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

  it("hover or tap: the note (in the photobooth: photos aren't affected)", async () => {
    renderWith([s(180)]);
    await tick();
    expect(screen.queryByText(/connection is weak/)).not.toBeInTheDocument();
    fireEvent.mouseEnter(bars()!);
    expect(screen.getByText("Sienna's connection is weak, photos aren't affected")).toBeVisible();
    fireEvent.mouseLeave(bars()!);
    expect(screen.queryByText(/connection is weak/)).not.toBeInTheDocument();
    fireEvent.click(bars()!);
    expect(screen.getByText("Sienna's connection is weak, photos aren't affected")).toBeVisible();
  });

  it("the note is drawn above the tag, not inside it (the tag cuts off what doesn't fit: a long name's …)", async () => {
    renderWith([s(180)]);
    await tick();
    fireEvent.click(bars()!);
    const note = screen.getByText("Sienna's connection is weak, photos aren't affected");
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
    expect(screen.getByText("Sienna's connection is weak, photos aren't affected")).toBeVisible();
    await tick();
    expect(screen.getByText("Sienna's connection is okay, photos aren't affected")).toBeVisible();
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
});
