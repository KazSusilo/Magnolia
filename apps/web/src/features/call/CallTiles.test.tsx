import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeStream, asStream } from "@/test/fakeMedia";
import type { CallController, CallState } from "./call";
import { PartnerTile, SelfTile } from "./CallTiles";

const base: CallState = {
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
const ctl = () =>
  ({
    turnOnCamera: vi.fn(async () => {}),
    setMic: vi.fn(),
    setCamera: vi.fn(),
    retry: vi.fn(),
  }) as unknown as CallController & Record<string, ReturnType<typeof vi.fn>>;

let play: ReturnType<typeof vi.fn>;
beforeEach(() => {
  play = vi.fn(() => Promise.resolve());
  Object.defineProperty(HTMLMediaElement.prototype, "play", { value: play, configurable: true });
});

describe("your tile", () => {
  it("before the camera is on: one 'Turn on camera' button, and nothing about the mic", () => {
    const c = ctl();
    render(<SelfTile call={base} controller={c} accent="pink" label="You (Alex)" />);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Turn on camera" }));
    expect(c.turnOnCamera).toHaveBeenCalled();
    expect(screen.queryByText(/mic/i)).not.toBeInTheDocument(); // it's about the camera: no mic talk
  });
  it("while starting: the button waits", () => {
    render(
      <SelfTile call={{ ...base, starting: true }} controller={ctl()} accent="pink" label="You" />,
    );
    expect(screen.getByRole("button", { name: "Starting…" })).toBeDisabled();
  });

  it("after a seat takeover: explains why the camera turned off", () => {
    render(
      <SelfTile
        call={{ ...base, notice: "new-person" }}
        controller={ctl()}
        accent="pink"
        label="You"
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(/Someone new took your partner's seat/);
    expect(screen.getByRole("button", { name: "Turn on camera" })).toBeInTheDocument();
  });

  it("a camera problem: the reason, and Try again", () => {
    render(
      <SelfTile
        call={{ ...base, problem: "in-use" }}
        controller={ctl()}
        accent="pink"
        label="You"
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(/camera is busy/);
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("camera on: your own video, silent (no echo) and mirrored, like a mirror", () => {
    const local = asStream(new FakeStream());
    render(
      <SelfTile
        call={{ ...base, local, camera: true }}
        controller={ctl()}
        accent="pink"
        label="You"
      />,
    );
    const video = screen.getByTestId("self-video") as HTMLVideoElement;
    expect(video.muted).toBe(true);
    expect(video.className).toContain("-scale-x-100");
    expect(video.srcObject).toBe(local);
  });

  it("camera off: says so to screen readers (changed by #30 P8b: your outline, a 'Camera off' badge) (changed by #36 P7: no 'Camera off' pill and no muted icon on your own tile; your buttons show both)", () => {
    render(
      <SelfTile
        call={{
          ...base,
          local: asStream(new FakeStream()),
          camera: false,
          mic: false,
          hasMic: true,
        }}
        controller={ctl()}
        accent="pink"
        label="You"
      />,
    );
    const pic = screen.getByRole("img", { name: "Your camera is off" });
    expect(within(pic).queryByText("Camera off")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("muted")).not.toBeInTheDocument();
  });
});

describe("your partner's tile", () => {
  it("nobody yet: waiting (changed by #30: a dashed tile, 'Waiting…' tag and 'Waiting for your partner…')", () => {
    render(
      <PartnerTile
        call={base}
        controller={ctl()}
        accent="blue"
        partnerName={null}
        present={false}
      />,
    );
    const tile = screen.getByTestId("partner-tile");
    // The name tag says "Waiting…" until they join; the box says what you're waiting for.
    expect(within(screen.getByTestId("tile-corner")).getByText("Waiting…")).toBeInTheDocument();
    expect(within(tile).getByText("Waiting for your partner…")).toBeInTheDocument();
    expect(tile).toHaveClass("border-dashed");
  });

  it("you're both in the call, but their camera's off (changed by #30 P8b: named outline, 'Camera off' badge)", () => {
    render(
      <PartnerTile
        call={{
          ...base,
          local: asStream(new FakeStream()),
          partnerMedia: { camera: false, mic: false },
        }}
        controller={ctl()}
        accent="blue"
        partnerName="Sam"
        present
      />,
    );
    const pic = screen.getByRole("img", { name: "Sam's camera is off" });
    expect(within(pic).getByText("Camera off")).toBeInTheDocument();
    expect(screen.getByLabelText("muted")).toBeInTheDocument();
  });

  it("they've turned their camera on (even if they then switched it off) but you haven't: 'Turn on your camera to see Sam'", () => {
    render(
      <PartnerTile
        call={{ ...base, partnerMedia: { camera: false, mic: true } }}
        controller={ctl()}
        accent="blue"
        partnerName="Sam"
        present
      />,
    );
    expect(screen.getByText("Turn on your camera to see Sam")).toBeInTheDocument();
  });

  it("they're in the call but you aren't yet: 'Turn on your camera to see Sam' (nothing connects first)", () => {
    render(
      <PartnerTile
        call={{ ...base, partnerMedia: { camera: true, mic: true } }}
        controller={ctl()}
        accent="blue"
        partnerName="Sam"
        present
      />,
    );
    expect(screen.getByText("Turn on your camera to see Sam")).toBeInTheDocument();
  });

  it("their camera's on, still connecting", () => {
    render(
      <PartnerTile
        call={{
          ...base,
          local: asStream(new FakeStream()),
          partnerMedia: { camera: true, mic: true },
          link: "connecting",
        }}
        controller={ctl()}
        accent="blue"
        partnerName="Sam"
        present
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Connecting video…");
    expect(screen.queryByLabelText("muted")).not.toBeInTheDocument();
  });

  it("connected: their video, with sound (not muted), mirrored like yours (both screens show the same picture)", () => {
    const remote = asStream(new FakeStream());
    render(
      <PartnerTile
        call={{ ...base, remote, partnerMedia: { camera: true, mic: true }, link: "connected" }}
        controller={ctl()}
        accent="blue"
        partnerName="Sam"
        present
      />,
    );
    const video = screen.getByTestId("partner-video") as HTMLVideoElement;
    expect(video.muted).toBe(false);
    expect(video.className).toContain("-scale-x-100");
    expect(video.className).not.toContain("invisible");
  });

  it("their camera off but mic on: the video keeps playing (for sound) but isn't shown (changed by #30 P8b)", () => {
    render(
      <PartnerTile
        call={{
          ...base,
          local: asStream(new FakeStream()),
          remote: asStream(new FakeStream()),
          partnerMedia: { camera: false, mic: true },
          link: "connected",
        }}
        controller={ctl()}
        accent="blue"
        partnerName="Sam"
        present
      />,
    );
    expect(screen.getByTestId("partner-video").className).toContain("invisible");
    expect(screen.getByRole("img", { name: "Sam's camera is off" })).toBeInTheDocument();
  });

  it("couldn't connect: explains, and Try again restarts the link", () => {
    const c = ctl();
    render(
      <PartnerTile
        call={{ ...base, partnerMedia: { camera: true, mic: false }, link: "failed" }}
        controller={c}
        accent="blue"
        partnerName="Sam"
        present
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(/Couldn't connect video/); // (wording: #38 P9)
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(c.retry).toHaveBeenCalled();
  });

  it("if the browser blocks sound until a click: 'Tap to hear'", async () => {
    play.mockImplementation(() => Promise.reject(new DOMException("x", "NotAllowedError")));
    render(
      <PartnerTile
        call={{
          ...base,
          remote: asStream(new FakeStream()),
          partnerMedia: { camera: true, mic: true },
          link: "connected",
        }}
        controller={ctl()}
        accent="blue"
        partnerName="Sam"
        present
      />,
    );
    const tap = await screen.findByRole("button", { name: /Tap to hear/ });
    play.mockImplementation(() => Promise.resolve());
    await act(async () => fireEvent.click(tap));
    expect(screen.queryByRole("button", { name: /Tap to hear/ })).not.toBeInTheDocument();
  });

  it("an unnamed partner is 'Your partner' (changed by #30 P8b)", () => {
    render(
      <PartnerTile
        call={{
          ...base,
          local: asStream(new FakeStream()),
          partnerMedia: { camera: false, mic: false },
        }}
        controller={ctl()}
        accent="blue"
        partnerName=""
        present
      />,
    );
    expect(screen.getByRole("img", { name: "Your partner's camera is off" })).toBeInTheDocument();
  });
});

describe("whose tile is whose", () => {
  it("each tile says whose seat it is (host or guest), for the left/right order", () => {
    render(
      <>
        <SelfTile call={base} controller={ctl()} accent="blue" label="You" role="guest" />
        <PartnerTile
          call={base}
          controller={ctl()}
          accent="pink"
          partnerName="Alex"
          present
          role="host"
        />
      </>,
    );
    expect(screen.getByTestId("self-tile")).toHaveAttribute("data-role", "guest");
    expect(screen.getByTestId("partner-tile")).toHaveAttribute("data-role", "host");
  });
});

describe("the speaking glow (like Discord's ring)", () => {
  it("your tile glows while your mic picks you up", () => {
    const { rerender } = render(
      <SelfTile
        call={{ ...base, local: asStream(new FakeStream()), camera: true }}
        controller={ctl()}
        accent="pink"
        label="You"
        speaking
      />,
    );
    expect(screen.getByTestId("self-tile")).toHaveAttribute("data-speaking", "true");
    rerender(
      <SelfTile
        call={{ ...base, local: asStream(new FakeStream()), camera: true }}
        controller={ctl()}
        accent="pink"
        label="You"
        speaking={false}
      />,
    );
    expect(screen.getByTestId("self-tile")).toHaveAttribute("data-speaking", "false");
  });

  it("your partner's tile glows while sound from them arrives, even with their camera off", () => {
    render(
      <PartnerTile
        call={{
          ...base,
          local: asStream(new FakeStream()),
          remote: asStream(new FakeStream()),
          partnerMedia: { camera: false, mic: true },
          link: "connected",
        }}
        controller={ctl()}
        accent="blue"
        partnerName="Sam"
        present
        speaking
      />,
    );
    expect(screen.getByTestId("partner-tile")).toHaveAttribute("data-speaking", "true");
  });

  it("the glow (the halo, changed by #30 P8) is the person's own colour: any colour, so a picked one works later", () => {
    render(
      <SelfTile
        call={{ ...base, local: asStream(new FakeStream()), camera: true }}
        controller={ctl()}
        accent="pink"
        color="#123456"
        label="You"
        speaking
      />,
    );
    const tile = screen.getByTestId("self-tile");
    expect(tile.style.getPropertyValue("--person-color")).toBe("#123456");
    // Speaking: the full-colour pulsing halo (drawn from --person-color in globals.css), never a fixed colour.
    expect(tile).toHaveClass("talk-halo");
    expect(tile).not.toHaveClass("halo");
    expect(tile.className).not.toMatch(/speaking\)|border-pink|#[0-9a-f]{3,6}/i);
  });

  it("…and your partner's tile uses their colour", () => {
    render(
      <PartnerTile
        call={{
          ...base,
          local: asStream(new FakeStream()),
          partnerMedia: { camera: false, mic: true },
        }}
        controller={ctl()}
        accent="blue"
        color="rgb(1, 2, 3)"
        partnerName="Sam"
        present
        speaking
      />,
    );
    expect(screen.getByTestId("partner-tile").style.getPropertyValue("--person-color")).toBe(
      "rgb(1, 2, 3)",
    );
  });

  it("your tile never glows before you've joined the call", () => {
    render(<SelfTile call={base} controller={ctl()} accent="pink" label="You" speaking />);
    expect(screen.getByTestId("self-tile")).toHaveAttribute("data-speaking", "false");
  });

  it("an empty seat never glows", () => {
    render(
      <PartnerTile
        call={base}
        controller={ctl()}
        accent="blue"
        partnerName={null}
        present={false}
        speaking
      />,
    );
    expect(screen.getByTestId("partner-tile")).toHaveAttribute("data-speaking", "false");
  });
});

describe("without a microphone", () => {
  it("your tile: no muted icon, and no mic button (there's nothing to unmute)", () => {
    const call = {
      ...base,
      local: asStream(new FakeStream(["video"])),
      camera: true,
      hasMic: false,
    };
    render(
      <>
        <SelfTile call={call} controller={ctl()} accent="pink" label="You" />
      </>,
    );
    expect(screen.queryByLabelText("muted")).not.toBeInTheDocument();
    expect(screen.queryByTestId("mic-toggle")).not.toBeInTheDocument();
    expect(screen.getByTestId("camera-toggle")).toBeInTheDocument();
  });

  it("your partner's tile: no muted icon when they have no mic; a muted icon when they do and it's off", () => {
    const { rerender } = render(
      <PartnerTile
        call={{
          ...base,
          local: asStream(new FakeStream()),
          partnerMedia: { camera: true, mic: false, hasMic: false },
        }}
        controller={ctl()}
        accent="blue"
        partnerName="Sam"
        present
      />,
    );
    expect(screen.queryByLabelText("muted")).not.toBeInTheDocument();
    rerender(
      <PartnerTile
        call={{
          ...base,
          local: asStream(new FakeStream()),
          partnerMedia: { camera: true, mic: false, hasMic: true },
        }}
        controller={ctl()}
        accent="blue"
        partnerName="Sam"
        present
      />,
    );
    expect(screen.getByLabelText("muted")).toBeInTheDocument();
  });
});

describe("controls", () => {
  it("#17: camera and mic are icons at the bottom right of your tile, with their pressed state; none under the videos", () => {
    const c = ctl();
    const live = {
      ...base,
      local: asStream(new FakeStream()),
      camera: true,
      mic: false,
      hasMic: true,
    };
    render(
      <>
        <SelfTile call={live} controller={c} accent="pink" label="You" />
      </>,
    );
    const buttons = screen.getByTestId("tile-buttons");
    expect(screen.getByTestId("self-tile")).toContainElement(buttons);
    const cam = within(buttons).getByRole("button", { name: "Turn camera off" });
    expect(cam).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(cam);
    expect(c.setCamera).toHaveBeenCalledWith(false);
    const mic = within(buttons).getByRole("button", { name: "Unmute" });
    expect(mic).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(mic);
    expect(c.setMic).toHaveBeenCalledWith(true);
  });

  it("#17: the camera button, the mic button and your name tag are all the same height (changed by #30: 36 px on laptops)", () => {
    const live = { ...base, local: asStream(new FakeStream()), camera: true, hasMic: true };
    render(<SelfTile call={live} controller={ctl()} accent="pink" label="You (Alex)" />);
    const heights = [
      screen.getByRole("button", { name: "Turn camera off" }),
      screen.getByRole("button", { name: /mute/i }),
      screen.getByText("You (Alex)").closest("[data-name-tag]")!,
    ];
    // On laptops (where the buttons show, #30 P12) all three are 36 px: the buttons size-9, the tag sm:h-9.
    expect(heights[0]).toHaveClass("size-9");
    expect(heights[1]).toHaveClass("size-9");
    expect(heights[2]).toHaveClass("sm:h-9");
  });

  it("#17: on first visit, Turn on camera in the middle; the corner icon only shows it's off; after, the icon is the toggle", () => {
    const c = ctl();
    const { rerender } = render(
      <SelfTile call={base} controller={c} accent="pink" label="You (Alex)" />,
    );
    const buttons = () => screen.getByTestId("tile-buttons");
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Turn on camera"]);
    expect(buttons()).not.toContainElement(screen.getByRole("button", { name: "Turn on camera" }));
    // The corner shows your camera is off (a crossed-out camera), without being a second button.
    expect(buttons().querySelector(".lucide-camera-off")).not.toBeNull();
    expect(within(buttons()).queryAllByRole("button")).toEqual([]);
    const live = { ...base, local: asStream(new FakeStream()), camera: false, hasMic: false };
    rerender(<SelfTile call={live} controller={c} accent="pink" label="You (Alex)" />);
    const on = within(buttons()).getByRole("button", { name: "Turn camera on" });
    expect(on).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(on);
    expect(c.setCamera).toHaveBeenCalledWith(true);
  });

  it("no microphone: no mic button at all (the camera one is on your tile)", () => {
    const call = {
      ...base,
      local: asStream(new FakeStream(["video"])),
      camera: true,
      hasMic: false,
    };
    render(
      <>
        <SelfTile call={call} controller={ctl()} accent="pink" label="You" />
      </>,
    );
    expect(screen.queryByRole("button", { name: /mute/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Turn camera off" })).toBeInTheDocument();
  });
});
