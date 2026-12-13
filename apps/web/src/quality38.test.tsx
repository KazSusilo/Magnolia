import { StrictMode } from "react";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CallController, CallState } from "@/features/call/call";
import { PartnerTile, SelfTile } from "@/features/call/CallTiles";
import { useConnectionBars } from "@/features/call/useConnectionBars";
import type { VideoSample } from "@/features/call/signal";

/** #38 P6, P9 (written from docs/specs/38-call-quality.md before the code): what you see on your partner's video. */
const call: CallState = {
  local: {} as MediaStream,
  starting: false,
  problem: null,
  camera: true,
  mic: false,
  hasMic: false,
  audio: null,
  remote: {} as MediaStream,
  partnerMedia: { camera: true, mic: true, hasMic: true },
  link: "connected",
  linkedOnce: true,
  photoChannel: null,
  notice: null,
};
const BLUE = { colour: "#2f62d6", ink: "#1e4bb0", tint: "#e0e9fc" };

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function Partner({ controller, step }: { controller: CallController; step: "lobby" | "shoot" }) {
  const bars = useConnectionBars(controller, { mine: false, theirs: true });
  return (
    <PartnerTile
      call={call}
      controller={controller}
      accent="blue"
      palette={BLUE}
      partnerName="Sienna"
      present
      signal={bars.partner}
      sizeLabel={bars.partnerSize}
      step={step}
    />
  );
}

/** Sienna's picture arriving at these sizes, one a second (her camera gives 1080p; she's held back if weak). */
function renderPartner(samples: VideoSample[], step: "lobby" | "shoot" = "lobby") {
  let i = 0;
  const controller = {
    videoSample: async () => samples[Math.min(i++, samples.length - 1)] ?? null,
    sendingSample: async () => null,
    partnerInfo: () => ({ camera: 1080, held: true }),
  } as unknown as CallController;
  return render(<Partner controller={controller} step={step} />);
}
const s = (shortSide: number, fps = 30): VideoSample => ({ shortSide, fps, msSinceFrame: 0 });
const tick = () => act(async () => void (await vi.advanceTimersByTimeAsync(1_000)));
const label = () => screen.queryByTestId("size-label");

describe("#38 P6: '1080p' / '720p' on your partner's video for 3 s when their picture steps", () => {
  it("not on the first picture", async () => {
    renderPartner([s(720)]);
    for (let i = 0; i < 4; i++) await tick();
    expect(label()).toBeNull();
  });

  it("stepping up: '1080p' at the top left for 3 s, then gone", async () => {
    renderPartner([s(720), s(720), s(1080)]);
    await tick();
    await tick();
    await tick(); // 1080p arrives
    expect(label()).toBeNull(); // (changed by the review: it must hold for 2 readings)
    await tick();
    expect(label()).toHaveTextContent("1080p");
    await tick();
    await tick();
    expect(label()).toHaveTextContent("1080p");
    await tick(); // 3 s
    expect(label()).toBeNull();
  });

  it("stepping down: '720p'", async () => {
    // (1080p shown first, then, more than 10 s later, the step down: at most one label every 10 s.)
    renderPartner([...Array(12).fill(s(1080)), s(720)]);
    for (let i = 0; i < 14; i++) await tick();
    expect(label()).toHaveTextContent("720p");
  });

  it("looks like the local time pill: dark glass, white bold text, round", async () => {
    renderPartner([s(720), s(1080)]);
    await tick();
    await tick();
    await tick();
    expect(label()).toHaveClass("bg-black/60", "text-white", "font-bold", "rounded-full");
    expect(label()!.className).toMatch(/top-2\.5/);
    expect(label()!.className).toMatch(/left-2\.5/);
  });

  it("not while the connection note is showing at the top on Shoot (the note explains it)", async () => {
    // A good 1080p picture, then 720p at 15 frames a second: the label says 720p, then (2 s later) the bars and
    // their note open by themselves at the top on Shoot, and the label gives way.
    renderPartner([...Array(12).fill(s(1080)), s(720, 15)], "shoot");
    for (let i = 0; i < 14; i++) await tick();
    expect(label()).toHaveTextContent("720p");
    await tick();
    const tile = screen.getByTestId("partner-tile");
    expect(within(tile).getByTestId("tile-top-note")).toBeInTheDocument();
    expect(label()).toBeNull();
  });
});

describe("found while previewing #38: the Shoot note opens by itself on the development server too", () => {
  // The development server runs React's strict mode, which starts every effect, stops it and starts it again; the
  // "open once" note counted the first start as shown, so it never opened there (#36 P11; the real site was fine).
  it("in strict mode, arriving on Shoot with the bars already up: the note opens at the top, closes after 4 s", async () => {
    render(
      <StrictMode>
        <PartnerTile
          call={call}
          controller={null}
          accent="blue"
          palette={BLUE}
          partnerName="Sienna"
          present
          signal={{ bars: 1, whose: "partner" }}
          step="shoot"
        />
      </StrictMode>,
    );
    const tile = screen.getByTestId("partner-tile");
    expect(within(tile).getByTestId("tile-top-note")).toHaveTextContent(
      "Sienna's connection is weak, photos aren't affected",
    );
    for (let k = 0; k < 4; k++) await tick();
    expect(within(tile).queryByTestId("tile-top-note")).toBeNull();
  });
});

describe("#38 P9: 'Couldn't connect video' says what to try", () => {
  it("in the user's words, with Try again under it", () => {
    render(
      <PartnerTile
        call={{ ...call, link: "failed" }}
        controller={null}
        accent="blue"
        partnerName="Sienna"
        present
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Couldn't connect video. Some networks (offices, schools, etc.) block it. Please try on another network.",
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});

describe("found while trying #38: no button inside a button (your own tag in the lobby is a button)", () => {
  const menu = {
    name: "Noah",
    onRename: vi.fn(),
    colour: "pink" as const,
    partnerColour: null,
    partnerName: "Sienna",
    onColour: vi.fn(),
    showTime: true,
    onShowTime: vi.fn(),
  };
  const PINK = { colour: "#e8579c", ink: "#b3264f", tint: "#ffe3ee" };

  it("your own tile, lobby, your upload held back: the bars show, but not inside your tag's button", () => {
    render(
      <SelfTile
        call={{ ...call, local: {} as MediaStream }}
        controller={null}
        accent="pink"
        palette={PINK}
        label="Noah"
        menu={menu}
        signal={{ bars: 1, whose: "you" }}
        step="lobby"
      />,
    );
    const bars = screen.getByRole("button", { name: "Your connection: weak" });
    expect(bars.parentElement?.closest("button")).toBeNull();
    expect(document.querySelectorAll("button button")).toHaveLength(0);
    // Tapping the bars opens the note, not your name and colour menu.
    act(() => bars.click());
    expect(screen.getByText("Your connection is weak")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Your name" })).not.toBeInTheDocument();
  });
});
