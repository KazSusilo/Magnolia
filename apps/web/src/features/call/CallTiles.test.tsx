import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeStream, asStream } from "@/test/fakeMedia";
import type { CallController, CallState } from "./call";
import { CallControls, PartnerTile, SelfTile } from "./CallTiles";

const base: CallState = {
  local: null,
  starting: false,
  problem: null,
  camera: false,
  mic: false,
  hasMic: false,
  hasCamera: false,
  cameraProblem: null,
  audio: null,
  problemWith: "camera",
  remote: null,
  partnerMedia: null,
  link: "idle",
  notice: null,
};
const ctl = () =>
  ({
    joinCall: vi.fn(async () => {}),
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
  it("before joining: 'Join call' and 'Join with sound only', and a note that the mic starts muted", () => {
    const c = ctl();
    render(<SelfTile call={base} controller={c} accent="pink" label="You (Alex)" />);
    fireEvent.click(screen.getByRole("button", { name: "Join call" }));
    expect(c.joinCall).toHaveBeenLastCalledWith();
    fireEvent.click(screen.getByRole("button", { name: "Join with sound only" }));
    expect(c.joinCall).toHaveBeenLastCalledWith({ camera: false });
    expect(screen.getByText("Your mic starts muted.")).toBeInTheDocument();
  });

  it("in the call with sound only because the camera failed: says why", () => {
    render(
      <SelfTile
        call={{
          ...base,
          local: asStream(new FakeStream(["audio"])),
          hasMic: true,
          cameraProblem: "no-camera",
        }}
        controller={ctl()}
        accent="pink"
        label="You"
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "We couldn't find a camera. Plug one in or check it's turned on, then try again.",
    );
    expect(screen.getByTestId("self-tile")).toHaveTextContent(
      "You're in the call with sound only.",
    );
  });

  it("a failed sound-only join: the mic's message (not the camera's), with Try again and sound only", () => {
    render(
      <SelfTile
        call={{ ...base, problem: "denied", problemWith: "mic" }}
        controller={ctl()}
        accent="pink"
        label="You"
      />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Microphone access is blocked");
    expect(screen.getByRole("button", { name: "Join with sound only" })).toBeInTheDocument();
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
    expect(screen.getByRole("button", { name: "Join call" })).toBeInTheDocument();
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

  it("camera on: your own video, silent (no echo), NOT mirrored: you see exactly what your partner sees", () => {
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
    expect(video.className).not.toMatch(/scale-x/);
    expect(video.srcObject).toBe(local);
  });

  it("camera off: says so; your muted mic shows on your tag", () => {
    render(
      <SelfTile
        call={{ ...base, local: asStream(new FakeStream()), camera: false, mic: false }}
        controller={ctl()}
        accent="pink"
        label="You"
      />,
    );
    expect(screen.getByText("camera off")).toBeInTheDocument();
    expect(screen.getByLabelText("muted")).toBeInTheDocument();
  });
});

describe("your partner's tile", () => {
  it("nobody yet: waiting", () => {
    render(
      <PartnerTile
        call={base}
        controller={ctl()}
        accent="blue"
        partnerName={null}
        present={false}
      />,
    );
    expect(screen.getByTestId("partner-tile")).toHaveTextContent("waiting…");
  });

  it("you're both in the call, but their camera's off", () => {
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
    expect(screen.getByText("Sam's camera is off")).toBeInTheDocument();
    expect(screen.getByLabelText("muted")).toBeInTheDocument();
  });

  it("they're in the call with sound only, but you aren't yet: 'Join the call to see and hear Sam'", () => {
    render(
      <PartnerTile
        call={{ ...base, partnerMedia: { camera: false, mic: true } }}
        controller={ctl()}
        accent="blue"
        partnerName="Sam"
        present
      />,
    );
    expect(screen.getByText("Join the call to see and hear Sam")).toBeInTheDocument();
  });

  it("they're in the call but you aren't yet: 'Join the call to see and hear Sam' (nothing connects first)", () => {
    render(
      <PartnerTile
        call={{ ...base, partnerMedia: { camera: true, mic: true } }}
        controller={ctl()}
        accent="blue"
        partnerName="Sam"
        present
      />,
    );
    expect(screen.getByText("Join the call to see and hear Sam")).toBeInTheDocument();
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

  it("connected: their video, with sound (not muted, not mirrored)", () => {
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
    expect(video.className).not.toContain("-scale-x-100");
    expect(video.className).not.toContain("invisible");
  });

  it("their camera off but mic on: the video keeps playing (for sound) but isn't shown", () => {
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
    expect(screen.getByText("Sam's camera is off")).toBeInTheDocument();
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
    expect(screen.getByRole("alert")).toHaveTextContent(/Couldn't connect video/);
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

  it("an unnamed partner is 'Your partner'", () => {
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
    expect(screen.getByText("Your partner's camera is off")).toBeInTheDocument();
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

  it("the glow (and the tile's border) is the person's own colour: any colour, so a picked one works later", () => {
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
    expect(tile.className).toContain("var(--person-color)");
    expect(tile.className).toContain("border-[var(--person-color)]");
    expect(tile.className).not.toMatch(/speaking\)|border-pink/);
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

describe("controls", () => {
  it("joined with sound only: 'Turn camera on' asks for the camera", () => {
    const c = ctl();
    render(
      <CallControls
        call={{ ...base, local: asStream(new FakeStream(["audio"])), hasMic: true }}
        controller={c}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Turn camera on" }));
    expect(c.setCamera).toHaveBeenCalledWith(true);
  });

  it("hidden until your camera is on", () => {
    const { container } = render(<CallControls call={base} controller={ctl()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("mute/unmute and camera on/off, with their pressed state", () => {
    const c = ctl();
    render(
      <CallControls
        call={{
          ...base,
          local: asStream(new FakeStream()),
          camera: true,
          mic: false,
          hasMic: true,
        }}
        controller={c}
      />,
    );
    const mic = screen.getByRole("button", { name: "Unmute" });
    expect(mic).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(mic);
    expect(c.setMic).toHaveBeenCalledWith(true);
    const cam = screen.getByRole("button", { name: "Turn camera off" });
    expect(cam).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(cam);
    expect(c.setCamera).toHaveBeenCalledWith(false);
  });

  it("no microphone: the mic button is disabled", () => {
    render(
      <CallControls
        call={{ ...base, local: asStream(new FakeStream(["video"])), camera: true, hasMic: false }}
        controller={ctl()}
      />,
    );
    expect(screen.getByRole("button", { name: "Unmute" })).toBeDisabled();
  });
});
