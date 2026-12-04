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
  remote: null,
  partnerMedia: null,
  link: "idle",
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
  it("before the camera is on: a 'Turn on camera' button, and a note that the mic starts muted", () => {
    const c = ctl();
    render(<SelfTile call={base} controller={c} accent="pink" label="You (Alex)" />);
    fireEvent.click(screen.getByRole("button", { name: "Turn on camera" }));
    expect(c.turnOnCamera).toHaveBeenCalled();
    expect(screen.getByText("Your mic starts muted.")).toBeInTheDocument();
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

  it("camera on: your own video, silent (no echo) and mirrored", () => {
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

  it("here but their camera's off", () => {
    render(
      <PartnerTile
        call={{ ...base, partnerMedia: { camera: false, mic: false } }}
        controller={ctl()}
        accent="blue"
        partnerName="Sam"
        present
      />,
    );
    expect(screen.getByText("Sam's camera is off")).toBeInTheDocument();
    expect(screen.getByLabelText("muted")).toBeInTheDocument();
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
        call={{ ...base, partnerMedia: { camera: false, mic: false } }}
        controller={ctl()}
        accent="blue"
        partnerName=""
        present
      />,
    );
    expect(screen.getByText("Your partner's camera is off")).toBeInTheDocument();
  });
});

describe("controls", () => {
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
