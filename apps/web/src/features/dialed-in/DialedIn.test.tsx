import {
  DEFAULT_BOOTH,
  newDialedIn,
  type BoothState,
  type DialedInState,
  type DialedSettings,
  type Peer,
} from "@magnolia/shared";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { AudioLines } from "lucide-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PeerLinkOptions } from "@/features/call/peer";
import type { CheckResult } from "@/features/rooms/api";
import type { ConnectionDeps } from "@/features/rooms/connection";
import { FakeSocket } from "@/test/fakeSocket";
import { FakeStream, asStream } from "@/test/fakeMedia";
import { PartnerTile } from "@/features/call/CallTiles";
import { RoomView } from "@/features/photobooth/RoomView";
import { callQuiet } from "./DialedIn";

/**
 * #65 Dialed In part 2: the screens and the sound (tests written from docs/specs/63-dialed-in.md, P9-P16 and P19,
 * before the code). The room is a pretend server, the clock is faked, and the sound engine is replaced by a recorder
 * (the browser's Web Audio isn't in the test browser; tone.test.ts tests the engine itself).
 */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));
vi.mock("@/features/rooms/Turnstile", () => ({ Turnstile: () => null }));

type Played = { hz: number; volume: number; freqs: number[]; stopped: boolean; volumes: number[] };
const sound = vi.hoisted(() => ({ allowed: true, tones: [] as Played[] }));
vi.mock("./tone", async (original) => {
  const real = await original<typeof import("./tone")>();
  return {
    ...real,
    soundAllowed: () => sound.allowed,
    allowSound: async () => {
      sound.allowed = true;
    },
    playTone: (hz: number, volume: number) => {
      const t: Played = { hz, volume, freqs: [hz], stopped: false, volumes: [volume] };
      sound.tones.push(t);
      return {
        setFreq: (f: number) => t.freqs.push(f),
        setVolume: (v: number) => t.volumes.push(v),
        stop: () => {
          t.stopped = true;
        },
      };
    },
  };
});
const sounding = () => sound.tones.filter((t) => !t.stopped);

const NOW = 1_000_000;
const host: Peer = { role: "host", name: "Alex" };
const guest: Peer = { role: "guest", name: "Sam" };

function motion(on: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (q: string) => ({
      matches: q.includes("reduce") ? !on : false,
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    }),
  });
}

beforeEach(() => {
  FakeSocket.reset();
  sound.allowed = true;
  sound.tones = [];
  localStorage.clear();
  motion(false);
  vi.useFakeTimers({ now: NOW });
  Object.defineProperty(HTMLMediaElement.prototype, "play", {
    value: () => Promise.resolve(),
    configurable: true,
  });
});
afterEach(() => {
  vi.useRealTimers();
});

const deps = (): Partial<ConnectionDeps> => ({
  check: vi.fn(async () => ({ ok: true }) as CheckResult),
  takeJoinPass: () => false,
  createSocket: (url) => new FakeSocket(url) as unknown as WebSocket,
});
const callDeps = {
  openCamera: async () => ({ ok: true as const, stream: asStream(new FakeStream()), hasMic: true }),
  createLink: (opts: PeerLinkOptions) => ({
    session: opts.session,
    setLocalStream: () => {},
    handle: async () => {},
    close: () => {},
  }),
};

const DEFAULTS: DialedSettings = { hear: 3, answer: 20, firstTo: 3 };
const TARGET = 440;

const booth = (m: Partial<DialedInState> = {}, over: Partial<BoothState> = {}): BoothState => ({
  ...DEFAULT_BOOTH,
  colours: { host: "pink", guest: "blue" },
  names: { host: "Alex", guest: "Sam" },
  activity: "dialed-in",
  picks: { host: "dialed-in", guest: "dialed-in" },
  step: "dialed-in",
  dialedIn: { ...newDialedIn(DEFAULTS), ...m },
  ...over,
});
const playing = (
  s: DialedSettings = DEFAULTS,
  extra: Partial<DialedInState> = {},
  round: Partial<NonNullable<DialedInState["round"]>> = {},
) =>
  booth({
    settings: s,
    picks: { host: s, guest: s },
    screen: "round",
    round: {
      startedAt: NOW,
      pausedAt: null,
      target: TARGET,
      locked: { host: false, guest: false },
      guesses: { host: null, guest: null },
      ...round,
    },
    ...extra,
  });
type Round = DialedInState["rounds"][number];
const played = (
  point: Round["point"],
  guesses: Round["guesses"] = { host: 452.3, guest: 380 },
  scores: Round["scores"] = { host: 96.1, guest: 79.4 },
  target = TARGET,
): Round => ({ target, guesses, scores, point });
const revealing = (rounds: Round[], extra: Partial<DialedInState> = {}) =>
  booth({ screen: "reveal", round: null, rounds, ...extra });

async function renderRoom(b: BoothState, { alone = false, me = host } = {}) {
  render(<RoomView code="ABCDEF" connectionDeps={deps()} callDeps={callDeps} />);
  await act(async () => {});
  const ws = FakeSocket.latest();
  act(() => {
    ws.serverOpen();
    ws.serverSend({
      type: "welcome",
      you: me,
      peers: alone ? [] : [me.role === "host" ? guest : host],
      maxParticipants: 2,
      booth: b,
    });
  });
  return ws;
}
const update = (ws: FakeSocket, b: BoothState) =>
  act(() => ws.serverSend({ type: "booth", booth: b, by: "guest" }));
const sent = (ws: FakeSocket, type: string) => ws.messages.filter((m) => m.type === type);
const tick = (ms: number) => act(() => vi.advanceTimersByTime(ms));
const group = (name: string) => screen.getByRole("group", { name });
const dial = () => screen.getByRole("slider", { name: "Pitch" });
const text = () => document.body.textContent ?? "";

// --- The code review (part 2, independent) ---

describe("#65 the code review's bugs", () => {
  it("H: the test note still playing when the match starts stops (never plays on through the round)", async () => {
    const ws = await renderRoom(booth());
    fireEvent.click(screen.getByRole("button", { name: "Play a test note" }));
    await act(async () => {});
    expect(sounding()).toHaveLength(1);
    update(ws, playing());
    expect(sounding()).toHaveLength(0);
  });

  it("M: the note stops on the room's clock, not this browser's (the room 2 s behind)", async () => {
    render(<RoomView code="ABCDEF" connectionDeps={deps()} callDeps={callDeps} />);
    await act(async () => {});
    const ws = FakeSocket.latest();
    act(() => {
      ws.serverOpen();
      ws.serverSend({
        type: "welcome",
        you: host,
        peers: [guest],
        maxParticipants: 2,
        booth: playing(DEFAULTS, {}, { startedAt: NOW - 2000 }),
        at: NOW - 2000,
      });
    });
    tick(3000);
    expect(screen.getByText("Listen closely")).toBeTruthy();
    expect(sounding()).toHaveLength(1);
    tick(2800);
    expect(sounding()).toHaveLength(1);
    tick(300);
    expect(sounding()).toHaveLength(0);
  });

  it("L: two quick taps on a play button never leave a note playing", async () => {
    await renderRoom(revealing([played("host")]));
    const play = screen.getByRole("button", { name: "Play the note" });
    fireEvent.click(play);
    fireEvent.click(play);
    await act(async () => {});
    tick(1600);
    expect(sounding()).toHaveLength(0);
  });

  it("L: two quick taps on the sound check never leave a note playing", async () => {
    await renderRoom(booth());
    const play = screen.getByRole("button", { name: "Play a test note" });
    fireEvent.click(play);
    fireEvent.click(play);
    await act(async () => {});
    tick(1600);
    expect(sounding()).toHaveLength(0);
  });

  it("Next round is the mockup's own button (no line under it), “Not ready” once pressed; Sam's Ready still said", async () => {
    const ws = await renderRoom(revealing([played("host")]));
    expect(screen.queryByRole("status", { name: "Ready" })).toBeNull();
    update(ws, revealing([played("host")], {}));
    act(() =>
      ws.serverSend({
        type: "booth",
        booth: { ...revealing([played("host")]), ready: { host: true, guest: false } },
        by: "host",
      }),
    );
    expect(screen.getByRole("button", { name: "Not ready" })).toBeTruthy();
    act(() =>
      ws.serverSend({
        type: "booth",
        booth: { ...revealing([played("host")]), ready: { host: false, guest: true } },
        by: "guest",
      }),
    );
    expect(screen.getByText("Sam is ready")).toBeTruthy();
  });
});

// --- P1 on screen: the settings, agreed together ---

describe("#65 P1 on screen: the settings", () => {
  it("“Dialed In”, its line, and the three settings with the spec's choices", async () => {
    await renderRoom(booth());
    expect(screen.getByRole("heading", { name: "Dialed In" })).toBeTruthy();
    expect(
      screen.getByText(
        "Hear a note for a moment, then adjust the dial to match the tone, closest gets the point",
      ),
    ).toBeTruthy();
    for (const name of ["1s", "3s", "5s"])
      expect(within(group("Hear the note for")).getByRole("button", { name })).toBeTruthy();
    for (const name of ["10s", "20s", "30s", "No limit"])
      expect(within(group("Time to answer")).getByRole("button", { name })).toBeTruthy();
    for (const name of ["First to 3", "First to 5"])
      expect(within(group("Match")).getByRole("button", { name })).toBeTruthy();
  });

  it("a trophy beside First to 3 and First to 5: what you need to win (the owner)", async () => {
    await renderRoom(booth());
    for (const name of ["First to 3", "First to 5"])
      expect(
        within(group("Match")).getByRole("button", { name }).querySelector("svg.lucide-trophy"),
      ).toBeTruthy();
  });

  it("the defaults pressed: 3s, 20s, first to 3; both dots where you agree", async () => {
    await renderRoom(booth({ picks: { host: DEFAULTS, guest: { ...DEFAULTS, hear: 5 } } }));
    const three = within(group("Hear the note for")).getByRole("button", { name: "3s" });
    const five = within(group("Hear the note for")).getByRole("button", { name: "5s" });
    expect(three.getAttribute("aria-pressed")).toBe("true");
    expect(three.dataset.mine).toBe("true");
    expect(five.dataset.theirs).toBe("true");
    expect(three.dataset.agreed).toBeUndefined();
    const twenty = within(group("Time to answer")).getByRole("button", { name: "20s" });
    expect(twenty.dataset.agreed).toBe("true");
    const first3 = within(group("Match")).getByRole("button", { name: "First to 3" });
    expect(first3.dataset.agreed).toBe("true");
  });

  it("picking sends your own settings", async () => {
    const ws = await renderRoom(booth());
    fireEvent.click(within(group("Time to answer")).getByRole("button", { name: "No limit" }));
    expect(sent(ws, "set-dialed-settings").at(-1)).toEqual({
      type: "set-dialed-settings",
      hear: 3,
      answer: null,
      firstTo: 3,
    });
    fireEvent.click(within(group("Match")).getByRole("button", { name: "First to 5" }));
    // (Changed by #84 P2: a second change this quick waits out the room's 250 ms, then goes: it used to be lost.)
    expect(sent(ws, "set-dialed-settings")).toHaveLength(1);
    tick(350);
    expect(sent(ws, "set-dialed-settings").at(-1)).toMatchObject({ firstTo: 5 });
  });

  it("where you differ: “Sam wants 5s”, “Sam wants no limit”, “Sam wants first to 5”; tapping picks it", async () => {
    const ws = await renderRoom(
      booth({ picks: { host: DEFAULTS, guest: { hear: 5, answer: null, firstTo: 5 } } }),
    );
    expect(screen.getByRole("button", { name: "Sam wants 5s" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sam wants no limit" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sam wants first to 5" }));
    expect(sent(ws, "set-dialed-settings").at(-1)).toMatchObject({ firstTo: 5, hear: 3 });
  });

  it("Ready can't be pressed until you agree: “Pick the same settings to start”", async () => {
    await renderRoom(booth({ picks: { host: DEFAULTS, guest: { ...DEFAULTS, firstTo: 5 } } }));
    expect((screen.getByRole("button", { name: "Ready" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText("Pick the same settings to start")).toBeTruthy();
  });

  it("agreed: Ready sends the settings you saw; then “Not ready” and “Waiting for Sam”", async () => {
    const ws = await renderRoom(booth());
    fireEvent.click(screen.getByRole("button", { name: "Ready" }));
    await act(async () => {});
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: true, dialedIn: DEFAULTS });
    update(ws, booth({}, { ready: { host: true, guest: false } }));
    expect(screen.getByRole("button", { name: "Not ready" })).toBeTruthy();
    expect(screen.getByText(/Waiting for Sam/)).toBeTruthy();
  });

  it("your partner away: “Waiting for Sam to come back”, Ready can't be pressed", async () => {
    await renderRoom(booth(), { alone: true });
    expect(screen.getByText("Waiting for Sam to come back")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Ready" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});

// --- P10: the sound check and the volume ---

describe("#65 P10: the sound check and the volume", () => {
  it("“Sound check”, a play button, the volume slider (25% to begin with), “Headphones recommended”", async () => {
    await renderRoom(booth());
    expect(screen.getByText("Sound check")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play a test note" })).toBeTruthy();
    expect((screen.getByRole("slider", { name: "Volume" }) as HTMLInputElement).value).toBe("0.25");
    expect(screen.getByText("Headphones recommended")).toBeTruthy();
  });

  it("the test note: 440 Hz at your volume for 1.5 s; pressing again stops it", async () => {
    await renderRoom(booth());
    fireEvent.click(screen.getByRole("button", { name: "Play a test note" }));
    await act(async () => {});
    expect(sounding()).toHaveLength(1);
    expect(sound.tones[0]).toMatchObject({ hz: 440, volume: 0.25 });
    tick(1400);
    expect(sounding()).toHaveLength(1);
    tick(150);
    expect(sounding()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Play a test note" }));
    await act(async () => {});
    expect(sounding()).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Stop the test note" }));
    expect(sounding()).toHaveLength(0);
  });

  it("the volume is kept in this browser for next time, and used for every sound", async () => {
    await renderRoom(booth());
    fireEvent.change(screen.getByRole("slider", { name: "Volume" }), { target: { value: "0.6" } });
    expect(localStorage.getItem("magnolia:dialed-in:volume")).toBe("0.6");
    fireEvent.click(screen.getByRole("button", { name: "Play a test note" }));
    await act(async () => {});
    expect(sound.tones[0]!.volume).toBe(0.6);
  });

  it("a kept volume comes back", async () => {
    localStorage.setItem("magnolia:dialed-in:volume", "0.8");
    await renderRoom(booth());
    expect((screen.getByRole("slider", { name: "Volume" }) as HTMLInputElement).value).toBe("0.8");
  });

  it("a nonsense kept volume falls back to the quiet 25%", async () => {
    localStorage.setItem("magnolia:dialed-in:volume", "loud");
    await renderRoom(booth());
    expect((screen.getByRole("slider", { name: "Volume" }) as HTMLInputElement).value).toBe("0.25");
  });
});

// --- P2 on screen: get ready, then listen ---

describe("#65 P2, P9: get ready, then the note", () => {
  it("a big 3, 2, 1 and “Get ready to listen”, on the room's clock; nothing plays yet", async () => {
    await renderRoom(playing());
    expect(screen.getByText("Get ready to listen")).toBeTruthy();
    expect(screen.getByTestId("get-ready").textContent).toBe("3");
    tick(1100);
    expect(screen.getByTestId("get-ready").textContent).toBe("2");
    tick(1000);
    expect(screen.getByTestId("get-ready").textContent).toBe("1");
    expect(sound.tones).toHaveLength(0);
  });

  it("then “Listen closely”: the note plays, at its pitch, for the agreed time, then stops", async () => {
    await renderRoom(playing({ ...DEFAULTS, hear: 5 }));
    tick(3000);
    expect(screen.getByText("Listen closely")).toBeTruthy();
    expect(sounding()).toHaveLength(1);
    expect(sound.tones[0]!.hz).toBe(TARGET);
    tick(4900);
    expect(sounding().map((t) => t.hz)).toEqual([TARGET]);
    tick(200);
    expect(sound.tones[0]!.stopped).toBe(true);
  });

  it("while it plays: the sound bars behind the blur, never the note's Hz", async () => {
    await renderRoom(playing());
    tick(3000);
    expect(screen.getByTestId("listen-bars").className).toContain("blur");
    expect(text()).not.toMatch(/440/);
    expect(screen.queryByRole("slider", { name: "Pitch" })).toBeNull();
  });

  it("the seconds count down while it plays", async () => {
    await renderRoom(playing());
    tick(3000);
    expect(screen.getByTestId("countdown").textContent).toBe("3");
    tick(1100);
    expect(screen.getByTestId("countdown").textContent).toBe("2");
  });

  it("P11: back mid-note, only what's left of it plays (never the whole note again)", async () => {
    // The 3-2-1 ended 2 s ago: 1 s of a 3 s note is left.
    await renderRoom(playing(DEFAULTS, {}, { startedAt: NOW - 5000 }));
    expect(sounding()).toHaveLength(1);
    tick(900);
    expect(sounding()).toHaveLength(1);
    tick(200);
    expect(sounding()).toHaveLength(0);
  });

  it("P11: back after the note: it doesn't play again", async () => {
    await renderRoom(playing(DEFAULTS, {}, { startedAt: NOW - 7000 }));
    expect(sound.tones.filter((t) => t.hz === TARGET)).toHaveLength(0);
  });

  it("P10: sound not allowed yet: “Turn your sound on” with one button, instead of a silent note", async () => {
    sound.allowed = false;
    await renderRoom(playing());
    expect(screen.getByRole("heading", { name: "Turn your sound on" })).toBeTruthy();
    tick(3000);
    expect(sound.tones).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Turn sound on" }));
    await act(async () => {});
    expect(screen.getByText("Listen closely")).toBeTruthy();
    expect(sounding()).toHaveLength(1);
  });
});

// --- P11: the call's sound paused ---

describe("#65 P11: the call's sound, paused", () => {
  it("both cameras show the muted-speaker badge from the 3-2-1 until the reveal", async () => {
    const ws = await renderRoom(playing());
    expect(screen.getAllByLabelText("Call sound paused")).toHaveLength(2);
    tick(6000);
    expect(screen.getAllByLabelText("Call sound paused")).toHaveLength(2);
    update(ws, revealing([played("host")]));
    expect(screen.queryAllByLabelText("Call sound paused")).toHaveLength(0);
    expect(screen.getAllByLabelText("Call sound back on")).toHaveLength(2);
  });

  it("the badge sits under a “Camera off” chip, never on it (the screenshot review)", async () => {
    await renderRoom(playing());
    const cam = screen.getByTestId("di-camera-partner");
    expect(cam.className).toContain("di-camera");
    expect(cam.querySelector("[data-camera-off-chip]")).toBeTruthy();
    expect(within(cam).getByLabelText("Call sound paused").className).toContain("di-sound-badge");
    const css = (await import("node:fs")).readFileSync("src/app/globals.css", "utf8");
    expect(css).toMatch(
      /\.di-camera:has\(\[data-camera-off-chip\]\) \.di-sound-badge \{\s*top: 3\.25rem;/,
    );
  });

  it("not on the settings screen", async () => {
    await renderRoom(booth());
    expect(screen.queryAllByLabelText("Call sound paused")).toHaveLength(0);
  });

  it("the partner's voice is stopped only during a round", () => {
    expect(callQuiet(playing())).toBe(true);
    expect(callQuiet(booth())).toBe(false);
    expect(callQuiet(revealing([played("host")]))).toBe(false);
    expect(callQuiet({ ...playing(), step: "colour-match" })).toBe(false);
  });

  it("the partner's tile: silenced, their video plays muted (cameras stay on)", () => {
    const remote = asStream(new FakeStream());
    const call = {
      local: null,
      starting: false,
      problem: null,
      camera: true,
      mic: true,
      hasMic: true,
      audio: null,
      remote,
      partnerMedia: { camera: true, mic: true },
      link: "connected" as const,
      linkedOnce: true,
      photoChannel: null,
      notice: null,
    };
    const { rerender } = render(
      <PartnerTile
        call={call}
        controller={null}
        accent="blue"
        partnerName="Sam"
        present
        silenced
      />,
    );
    const video = screen.getByTestId("partner-video") as HTMLVideoElement;
    expect(video.muted).toBe(true);
    expect(video.className).not.toContain("invisible");
    rerender(<PartnerTile call={call} controller={null} accent="blue" partnerName="Sam" present />);
    expect((screen.getByTestId("partner-video") as HTMLVideoElement).muted).toBe(false);
  });
});

// --- P3 on screen, P11: matching ---

describe("#65 P3, P13: matching it", () => {
  async function matching(s: DialedSettings = DEFAULTS, me = host) {
    const ws = await renderRoom(playing(s), { me });
    tick(3000 + s.hear * 1000);
    return ws;
  }

  it("after the note: your note's picture, the dial (its seven pitches round it), your Hz, Lock in", async () => {
    await matching();
    expect(screen.getByRole("img", { name: "Your note" })).toBeTruthy();
    expect(dial()).toBeTruthy();
    for (const p of ["150", "210", "300", "420", "600", "850", "1200"])
      expect(within(dial()).getByText(p)).toBeTruthy();
    expect(dial().getAttribute("aria-valuetext")).toMatch(/^[\d,]+ Hz$/);
    expect(screen.getByRole("button", { name: "Lock in" })).toBeTruthy();
    expect(screen.getByText("Sam is matching…")).toBeTruthy();
  });

  it("the dial starts somewhere random each round, between 15% and 85% of the way round", async () => {
    const starts = new Set<string>();
    for (let i = 0; i < 6; i++) {
      FakeSocket.reset();
      document.body.innerHTML = "";
      await matching();
      const v = Number(dial().getAttribute("aria-valuenow"));
      expect(v).toBeGreaterThanOrEqual(15);
      expect(v).toBeLessThanOrEqual(85);
      starts.add(dial().getAttribute("aria-valuetext")!);
    }
    expect(starts.size).toBeGreaterThan(1);
  });

  it("P11: 0.9 s of quiet, then your guess plays the whole time, gliding as you turn", async () => {
    await matching();
    expect(sounding()).toHaveLength(0);
    tick(950);
    expect(sounding()).toHaveLength(1);
    const g = sounding()[0]!;
    const before = g.freqs.at(-1)!;
    fireEvent.keyDown(dial(), { key: "ArrowRight" });
    expect(g.freqs.at(-1)!).toBeGreaterThan(before);
    expect(sounding()).toHaveLength(1);
  });

  it("the keyboard: the arrows exactly 1 Hz (so any Hz can be reached, #65), Page Up/Down a lot", async () => {
    await matching();
    const hzNow = () => Number(dial().getAttribute("aria-valuetext")!.replace(/[^\d]/g, ""));
    const h = hzNow();
    fireEvent.keyDown(dial(), { key: "ArrowUp" });
    expect(hzNow()).toBe(h + 1);
    for (let i = 0; i < 4; i++) fireEvent.keyDown(dial(), { key: "ArrowRight" });
    expect(hzNow()).toBe(h + 5);
    for (let i = 0; i < 7; i++) fireEvent.keyDown(dial(), { key: "ArrowDown" });
    expect(hzNow()).toBe(h - 2);
    fireEvent.keyDown(dial(), { key: "ArrowLeft" });
    expect(hzNow()).toBe(h - 3);
    for (let i = 0; i < 3; i++) fireEvent.keyDown(dial(), { key: "ArrowUp" });
    expect(hzNow()).toBe(h);
    const at = () => Number(dial().getAttribute("aria-valuenow"));
    const v = at();
    fireEvent.keyDown(dial(), { key: "PageDown" });
    expect(at()).toBe(v - 5);
    fireEvent.keyDown(dial(), { key: "PageUp" });
    expect(at()).toBe(v);
  });

  it("Lock in sends what the dial shows (150-1,200 Hz); then “Locked in ✓”, the dial can't turn, your guess stops", async () => {
    const ws = await matching();
    tick(950);
    fireEvent.keyDown(dial(), { key: "PageUp" });
    const shown = Number(dial().getAttribute("aria-valuetext")!.replace(/[^\d]/g, ""));
    fireEvent.click(screen.getByRole("button", { name: "Lock in" }));
    tick(500);
    const lock = sent(ws, "dialed-lock").at(-1) as { round: number; guess: number };
    expect(lock.round).toBe(0);
    // #65: the whole Hz the dial shows, exactly.
    expect(lock.guess).toBe(shown);
    expect(screen.getByRole("button", { name: "Locked in ✓" })).toBeTruthy();
    expect(sounding()).toHaveLength(0);
    const v = dial().getAttribute("aria-valuenow");
    fireEvent.keyDown(dial(), { key: "PageUp" });
    expect(dial().getAttribute("aria-valuenow")).toBe(v);
  });

  it("after Lock in the sound stops but your strings keep moving (the owner: not frozen)", async () => {
    motion(true);
    await matching();
    tick(950);
    fireEvent.click(screen.getByRole("button", { name: "Lock in" }));
    tick(500);
    expect(screen.getByRole("button", { name: "Locked in ✓" })).toBeTruthy();
    expect(sounding()).toHaveLength(0);
    const wave = screen.getByRole("img", { name: "Your note" }).querySelector("path")!;
    const d = wave.getAttribute("d");
    tick(300);
    expect(wave.getAttribute("d")).not.toBe(d);
    expect(sounding()).toHaveLength(0);
  });

  it("the dial's ends: never outside 150-1,200 Hz (the room would refuse it)", async () => {
    const ws = await matching();
    for (let i = 0; i < 30; i++) fireEvent.keyDown(dial(), { key: "PageUp" });
    fireEvent.click(screen.getByRole("button", { name: "Lock in" }));
    tick(500);
    const top = (sent(ws, "dialed-lock").at(-1) as { guess: number }).guess;
    expect(top).toBeLessThanOrEqual(1200);
    expect(top).toBeGreaterThan(1199);
  });

  it("pressing Lock in without turning still counts as an answer", async () => {
    const ws = await matching();
    fireEvent.click(screen.getByRole("button", { name: "Lock in" }));
    tick(500);
    expect((sent(ws, "dialed-lock").at(-1) as { guess: number | null }).guess).not.toBeNull();
  });

  it("time's up: what the dial shows is locked in for you", async () => {
    const ws = await matching({ ...DEFAULTS, answer: 10 });
    fireEvent.keyDown(dial(), { key: "ArrowLeft" });
    tick(10_000 + 500);
    expect((sent(ws, "dialed-lock").at(-1) as { guess: number | null }).guess).not.toBeNull();
    expect(sent(ws, "dialed-lock")).toHaveLength(1);
  });

  it("time's up and the dial never moved: no answer", async () => {
    const ws = await matching({ ...DEFAULTS, answer: 10 });
    tick(10_000 + 500);
    expect(sent(ws, "dialed-lock").at(-1)).toEqual({ type: "dialed-lock", round: 0, guess: null });
  });

  it("with a time limit the seconds count down; with no limit there's none", async () => {
    await matching({ ...DEFAULTS, answer: 20 });
    expect(screen.getByTestId("countdown").textContent).toBe("20");
    document.body.innerHTML = "";
    FakeSocket.reset();
    await matching({ ...DEFAULTS, answer: null });
    expect(screen.queryByTestId("countdown")).toBeNull();
  });

  it("your partner: “Sam locked in” (never their guess)", async () => {
    const ws = await matching();
    update(
      ws,
      playing(
        DEFAULTS,
        {},
        { locked: { host: false, guest: true }, guesses: { host: null, guest: null } },
      ),
    );
    expect(screen.getByText("Sam locked in")).toBeTruthy();
  });

  it("a lock-in the room never confirms: Lock in comes back (2 s)", async () => {
    await matching();
    fireEvent.click(screen.getByRole("button", { name: "Lock in" }));
    tick(500);
    expect(screen.getByRole("button", { name: "Locked in ✓" })).toBeTruthy();
    tick(2100);
    expect(screen.getByRole("button", { name: "Lock in" })).toBeTruthy();
  });

  it("P8: your partner away: “Waiting for Sam to come back”, time's up doesn't lock in", async () => {
    const ws = await renderRoom(playing({ ...DEFAULTS, answer: 10 }), { alone: true });
    tick(6000 + 11_000);
    expect(screen.getByText("Waiting for Sam to come back")).toBeTruthy();
    // (The room says it stands still; the screen draws again, well past time's up on this browser's clock.)
    update(ws, playing({ ...DEFAULTS, answer: 10 }, {}, { pausedAt: NOW + 8000 }));
    expect(sent(ws, "dialed-lock")).toHaveLength(0);
  });
});

// --- P4, P5, P14 on screen: the reveal ---

describe("#65 P14-P15: the reveal", () => {
  it("the note: “The note” and its Hz big, a play button; the dial turned to it", async () => {
    await renderRoom(revealing([played("host")]));
    expect(screen.getByText("The note")).toBeTruthy();
    expect(screen.getByText("440 Hz")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Play the note" })).toBeTruthy();
  });

  it("beside each guess's Hz, how far off in whole Hz: +12 above the note, −60 below, ±0 on it (the owner)", async () => {
    const ws = await renderRoom(revealing([played("host")]));
    // The note 440: 452 is 12 above, 380 is 60 below.
    expect(within(screen.getByTestId("guess-host")).getByTestId("off").textContent).toBe("+12");
    expect(within(screen.getByTestId("guess-guest")).getByTestId("off").textContent).toBe("−60");
    expect(within(screen.getByTestId("guess-host")).getByText("12 Hz above the note")).toBeTruthy();
    expect(
      within(screen.getByTestId("guess-guest")).getByText("60 Hz below the note"),
    ).toBeTruthy();
    update(ws, revealing([played("both", { host: 440, guest: 440 }, { host: 100, guest: 100 })]));
    expect(within(screen.getByTestId("guess-host")).getByTestId("off").textContent).toBe("±0");
  });

  it("no answer: no “off” beside it", async () => {
    await renderRoom(
      revealing([played("host", { host: 452, guest: null }, { host: 96.1, guest: 0 })]),
    );
    expect(within(screen.getByTestId("guess-guest")).queryByTestId("off")).toBeNull();
  });

  it("each guess under its camera: Hz, its line, a play button, the score; +1 for the closer", async () => {
    await renderRoom(revealing([played("host")]));
    const mine = screen.getByTestId("guess-host");
    const theirs = screen.getByTestId("guess-guest");
    expect(within(mine).getByText("452 Hz")).toBeTruthy();
    expect(within(theirs).getByText("380 Hz")).toBeTruthy();
    expect(within(mine).getByText("96.1")).toBeTruthy();
    expect(within(theirs).getByText("79.4")).toBeTruthy();
    expect(within(mine).getByText("+1")).toBeTruthy();
    expect(within(theirs).queryByText("+1")).toBeNull();
    expect(within(mine).getByRole("button", { name: "Play your note" })).toBeTruthy();
    expect(within(theirs).getByRole("button", { name: "Play Sam's note" })).toBeTruthy();
    // The lines from the spec's bands (#65): 96.1 (90-99.9), 79.4 (75-89.9).
    expect(
      ["Smooth operator", "Okay, Mozart", "Your ears went to private school"].some((l) =>
        within(mine).queryByText(l),
      ),
    ).toBe(true);
    expect(
      ["Respectfully, almost", "Close enough for jazz", "Your ears had a good day"].some((l) =>
        within(theirs).queryByText(l),
      ),
    ).toBe(true);
  });

  it("the same band: you and your partner get different lines", async () => {
    await renderRoom(
      revealing([played("both", { host: 440, guest: 440.5 }, { host: 100, guest: 100 })]),
    );
    const lines = ["Are you cheating?", "FBI hearing division?", "Show-off"];
    const a = lines.find((l) => within(screen.getByTestId("guess-host")).queryByText(l));
    const b = lines.find((l) => within(screen.getByTestId("guess-guest")).queryByText(l));
    expect(a).toBeTruthy();
    expect(b).toBeTruthy();
    expect(a).not.toBe(b);
  });

  it("both screens show the same lines (by seat, not by who's looking)", async () => {
    const b = revealing([played("host")]);
    await renderRoom(b);
    const asHost = screen.getByTestId("guess-host").textContent;
    document.body.innerHTML = "";
    FakeSocket.reset();
    await renderRoom(b, { me: guest });
    expect(screen.getByTestId("guess-host").textContent).toBe(asHost);
  });

  it("no answer: “No answer” in a dashed card, no line, no play button", async () => {
    await renderRoom(
      revealing([played("guest", { host: null, guest: 380 }, { host: 0, guest: 79.4 })]),
    );
    const mine = screen.getByTestId("guess-host");
    expect(within(mine).getByText("No answer")).toBeTruthy();
    expect(within(mine).queryByRole("button")).toBeNull();
  });

  it("who gets the point, in words", async () => {
    const cases: Array<[Round["point"], string]> = [
      ["host", "You get the point"],
      ["guest", "Sam gets the point"],
      ["both", "A tie: a point each"],
      ["none", "Nobody gets the point"],
    ];
    for (const [p, words] of cases) {
      document.body.innerHTML = "";
      FakeSocket.reset();
      await renderRoom(revealing([played(p)]));
      expect(screen.getByRole("heading", { name: words })).toBeTruthy();
    }
  });

  it("nothing plays by itself; the note's play button plays it (1.5 s)", async () => {
    await renderRoom(revealing([played("host")]));
    tick(3000);
    expect(sound.tones).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Play the note" }));
    await act(async () => {});
    expect(sounding().map((t) => t.hz)).toEqual([TARGET]);
    tick(1600);
    expect(sounding()).toHaveLength(0);
  });

  it("Next round: the same Ready, for this round", async () => {
    const ws = await renderRoom(revealing([played("host")]));
    fireEvent.click(screen.getByRole("button", { name: "Next round" }));
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: true, round: 0 });
  });

  it("“Partner” with no name; “Your partner gets the point”", async () => {
    await renderRoom(revealing([played("guest")], {}), { me: host });
    // (Named: as above. Unnamed partner below.)
    document.body.innerHTML = "";
    FakeSocket.reset();
    render(<RoomView code="ABCDEF" connectionDeps={deps()} callDeps={callDeps} />);
    await act(async () => {});
    const ws = FakeSocket.latest();
    act(() => {
      ws.serverOpen();
      ws.serverSend({
        type: "welcome",
        you: host,
        peers: [{ role: "guest", name: "" }],
        maxParticipants: 2,
        booth: { ...revealing([played("guest")]), names: { host: "Alex", guest: "" } },
      });
    });
    expect(screen.getByRole("heading", { name: "Your partner gets the point" })).toBeTruthy();
    expect(screen.getByTestId("score").textContent).toContain("Partner");
  });
});

// --- P6 on screen: the deciding round, who won ---

const won3 = [
  played("host"),
  played("guest", { host: 300, guest: 445 }, { host: 40, guest: 98.2 }),
  played("host"),
  played("host"),
];

describe("#65 P6-P7 on screen: the end", () => {
  it("the deciding round's reveal stays 3 s (no Next round): “You win the match!”, then who won", async () => {
    await renderRoom(booth({ screen: "end", rounds: won3 }));
    expect(screen.queryByRole("button", { name: "Next round" })).toBeNull();
    expect(screen.getByText("You win the match!")).toBeTruthy();
    tick(2900);
    expect(screen.queryByRole("heading", { name: "You win!" })).toBeNull();
    tick(200);
    expect(screen.getByRole("heading", { name: "You win!" })).toBeTruthy();
  });

  it("“Sam wins the match!” / “It's a draw!”", async () => {
    await renderRoom(
      booth({
        screen: "end",
        rounds: won3.map((r) => ({ ...r, point: r.point === "host" ? "guest" : "host" })),
      }),
    );
    expect(screen.getByText("Sam wins the match!")).toBeTruthy();
    document.body.innerHTML = "";
    FakeSocket.reset();
    await renderRoom(
      booth({ screen: "end", rounds: [played("both"), played("both"), played("both")] }),
    );
    expect(screen.getByText("It's a draw!")).toBeTruthy();
  });

  it("who won: the trophy line, the totals, a card per round (three rows: yours, the note's, Sam's), the two scores", async () => {
    await renderRoom(booth({ screen: "end", rounds: won3 }));
    tick(3100);
    expect(screen.getByTestId("totals").textContent).toBe("You 3 – 1 Sam");
    const cards = screen.getAllByTestId("round-card");
    expect(cards).toHaveLength(4);
    const rows = within(cards[1]!).getAllByTestId("round-row");
    expect(rows.map((r) => r.textContent)).toEqual(["300 Hz", "440 Hz", "445 Hz"]);
    expect(within(cards[1]!).getByText("98.2")).toBeTruthy();
    expect(within(cards[1]!).getByText("40.0")).toBeTruthy();
  });

  it("at most two centred rows of cards (9 rounds: 5 and 4)", async () => {
    const nine = Array.from({ length: 9 }, (_, i) => played(i % 2 ? "guest" : "host"));
    await renderRoom(booth({ settings: { ...DEFAULTS, firstTo: 5 }, screen: "end", rounds: nine }));
    tick(3100);
    expect(
      screen.getAllByTestId("card-row").map((r) => within(r).getAllByTestId("round-card").length),
    ).toEqual([5, 4]);
  });

  it("“Draw” on a draw", async () => {
    await renderRoom(
      booth({ screen: "end", rounds: [played("both"), played("both"), played("both")] }),
    );
    tick(3100);
    expect(screen.getByRole("heading", { name: "Draw" })).toBeTruthy();
  });

  it("who won's little waves keep moving (the owner, round 16)", async () => {
    motion(true);
    await renderRoom(booth({ screen: "end", rounds: won3 }));
    tick(3100);
    const wave = screen.getAllByTestId("round-row")[0]!.querySelector("path")!;
    const d = wave.getAttribute("d");
    tick(300);
    expect(wave.getAttribute("d")).not.toBe(d);
  });

  it("before you choose, what your partner chose (as Suit Yourself's who won)", async () => {
    const ws = await renderRoom(booth({ screen: "end", rounds: won3 }));
    tick(3100);
    update(
      ws,
      booth(
        { screen: "end", rounds: won3 },
        { ready: { host: false, guest: true }, choice: "lobby" },
      ),
    );
    expect(screen.getByText("Sam wants to go back to the lobby")).toBeTruthy();
    update(
      ws,
      booth(
        { screen: "end", rounds: won3 },
        { ready: { host: false, guest: true }, choice: "again" },
      ),
    );
    expect(screen.getByText("Sam is ready to go again")).toBeTruthy();
    expect(screen.queryByText("Waiting for Sam")).toBeNull();
  });

  it("one Lobby, one Again: “You both need to pick the same one”", async () => {
    const ws = await renderRoom(booth({ screen: "end", rounds: won3 }));
    tick(3100);
    update(ws, booth({ screen: "end", rounds: won3 }, { clash: true }));
    expect(screen.getByText("You both need to pick the same one")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Lobby" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Again" })).toBeTruthy();
  });

  it("Lobby / Again (Again yellow and still yellow “Not yet” once pressed); “How was your date?”", async () => {
    const ws = await renderRoom(booth({ screen: "end", rounds: won3 }));
    tick(3100);
    fireEvent.click(screen.getByRole("button", { name: "Again" }));
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: true, again: true });
    update(
      ws,
      booth(
        { screen: "end", rounds: won3 },
        { ready: { host: true, guest: false }, choice: "again" },
      ),
    );
    expect(screen.getByRole("button", { name: "Not yet" })).toBeTruthy();
    expect(screen.getByText("Waiting for Sam")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Lobby" }));
    expect(sent(ws, "set-ready").at(-1)).toMatchObject({ ready: true, lobby: true });
    expect(screen.getByText("How was your date?")).toBeTruthy();
  });
});

// --- P12: the layout and the glass bar ---

describe("#65 P12: the layout", () => {
  it("the glass bar: “Dialed In” on the settings screen; then a pill per round and the score", async () => {
    const ws = await renderRoom(booth());
    expect(within(screen.getByRole("banner")).getByText("Dialed In")).toBeTruthy();
    update(ws, revealing([played("host")]));
    const pills = within(screen.getByRole("list", { name: "Rounds" })).getAllByRole("listitem");
    expect(pills).toHaveLength(1);
    expect(pills[0]!.getAttribute("aria-label")).toBe("Round 1: You");
    expect(pills[0]!.getAttribute("aria-current")).toBe("step");
    expect(screen.getByTestId("score").textContent).toBe("You 1 – 0 Sam");
  });

  it("no empty placeholder pills: the rounds so far and the current one, one more each round (the owner)", async () => {
    const pills = () =>
      within(screen.getByRole("list", { name: "Rounds" })).getAllByRole("listitem");
    const ws = await renderRoom(playing());
    expect(pills()).toHaveLength(1);
    expect(pills()[0]!.getAttribute("aria-current")).toBe("step");
    update(ws, playing(DEFAULTS, { rounds: [played("host")] }));
    expect(pills()).toHaveLength(2);
    expect(pills()[1]!.getAttribute("aria-current")).toBe("step");
    update(
      ws,
      playing(DEFAULTS, {
        rounds: [played("host"), played("guest"), played("both"), played("none")],
      }),
    );
    expect(pills()).toHaveLength(5);
    // First to 5: still only the rounds so far and the current one.
    update(ws, playing({ ...DEFAULTS, firstTo: 5 }, { rounds: [played("host")] }));
    expect(pills()).toHaveLength(2);
  });

  it("you on the left, your partner on the right, as the guest too", async () => {
    await renderRoom(playing(), { me: guest });
    const main = screen.getByTestId("dialed-in");
    const cams = within(main).getAllByTestId(/^di-camera-/);
    expect(cams.map((c) => c.dataset.testid)).toEqual(["di-camera-you", "di-camera-partner"]);
  });

  it("no photobooth steps bar in Dialed In", async () => {
    await renderRoom(booth());
    expect(screen.queryByText("Layout")).toBeNull();
  });
});

// --- P16: the animations ---

describe("#65 P16: the mockup's animations", () => {
  beforeEach(() => motion(true));

  it("the scores count up from 0 (0.7 s); +1 pops after", async () => {
    await renderRoom(revealing([played("host")]));
    const mine = screen.getByTestId("guess-host");
    const shown = () => Number(mine.querySelector("p.cm-score")!.firstChild!.textContent);
    expect(shown()).toBe(0);
    tick(300);
    expect(shown()).toBeGreaterThan(0);
    expect(shown()).toBeLessThan(96.1);
    tick(600);
    expect(shown()).toBe(96.1);
    expect(within(mine).getByText("+1").className).toContain("cm-pop");
  });

  it("the guess cards rise in; who won's cards rise in one by one (0.11 s apart)", async () => {
    await renderRoom(revealing([played("host")]));
    expect(screen.getByTestId("guess-host").className).toContain("pp-rise");
    document.body.innerHTML = "";
    FakeSocket.reset();
    await renderRoom(booth({ screen: "end", rounds: won3 }));
    tick(3100);
    const cards = screen.getAllByTestId("round-card");
    expect(cards[2]!.className).toContain("pp-rise");
    expect(cards[2]!.style.animationDelay).toBe("220ms");
  });

  it("each screen fades up as it comes in; the 3-2-1's numbers pop", async () => {
    await renderRoom(playing());
    expect(screen.getByTestId("di-middle").className).toContain("cs-fade");
    expect(screen.getByTestId("get-ready").className).toContain("cs-pop");
  });

  it("the yellow bar drains smoothly: one animation for the whole time", async () => {
    await renderRoom(playing());
    tick(3000);
    const bar = screen.getByTestId("countdown-bar");
    expect(bar.className).toContain("countdown-drain");
    expect(bar.style.animationDuration).toBe("3s");
  });
});

// --- P19: the lobby ---

describe("#65 P19: the lobby (with the preview switch until #66; live without it since)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });
  async function lobbyList(preview: string) {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_PREVIEW_ACTIVITIES", preview);
    return (await import("@/features/activities/activities")).LOBBY_ACTIVITIES;
  }

  it("switched on: “Dialed In”, the sound-bars icon, its line, about 3 minutes, choosable", async () => {
    const d = (await lobbyList("dialed-in")).find((a) => a.id === "dialed-in")!;
    expect(d).toMatchObject({
      name: "Dialed In",
      line: "Hear a note for a moment, then adjust the dial to match the tone, closest gets the point",
      time: "About 3 minutes",
      available: true,
      group: "play",
    });
    expect(d.icon).toBe(AudioLines);
  });

  it("Random lands on it: the roll lights Dialed In, and the panel shows it", async () => {
    const activities = await lobbyList("dialed-in");
    const { ActivityPicker } = await import("@/features/lobby/ActivityPicker");
    render(
      <ActivityPicker
        activities={activities}
        mine="dialed-in"
        theirs="dialed-in"
        myColour="#e8579c"
        partnerColour="#2f62d6"
        partnerName="Sam"
        onPick={vi.fn()}
        ready={{ me: false, partner: false }}
        onReady={vi.fn()}
        roll={{ activity: "dialed-in", at: Date.now() }}
        onRandom={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Random" })).toBeTruthy();
    tick(2600);
    expect(screen.getByRole("status", { name: "Random" }).textContent).toBe(
      "Random picked Dialed In for you both",
    );
    expect(screen.getByRole("radio", { name: /Dialed In/ }).getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(
      screen.getAllByText(
        "Hear a note for a moment, then adjust the dial to match the tone, closest gets the point",
      ).length,
    ).toBeGreaterThan(0);
  });

  it("switched off: in the lobby all the same (live since #66; it was Coming soon until part 3)", async () => {
    expect((await lobbyList("")).some((a) => a.id === "dialed-in" && a.available)).toBe(true);
  });

  it("the two lists agree: the website's lobby and the room's, the same games in the same order", async () => {
    const { ROOM_ACTIVITIES, rollableActivities } = await import("@magnolia/shared");
    const web = await lobbyList("dialed-in");
    const room = ROOM_ACTIVITIES.map((a) => a.id) as readonly string[];
    // Every game the website shows is the room's, in the room's order…
    const order = web.map((a) => room.indexOf(a.id));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // …and everything the room lets you play (or Random land on) is choosable on the website.
    const choosable = web.filter((a) => a.available).map((a) => a.id);
    expect(choosable).toEqual(rollableActivities(["dialed-in"]));
  });
});

describe("#66: the knob keeps up with your finger (the owner, trying part 3: it lagged behind its arrow)", () => {
  it("while you drag it: no glide; let go, and a click or an arrow key glides again", async () => {
    const { PitchDial } = await import("./PitchDial");
    const { fireEvent: fire, render: draw } = await import("@testing-library/react");
    const { getByRole, getByTestId } = draw(
      <PitchDial
        pos={0.5}
        onChange={() => {}}
        disabled={false}
        colour="blue"
        hzText="424 Hz"
        labels={[]}
      />,
    );
    const dial = getByRole("slider", { name: "Pitch" });
    Object.assign(dial, {
      setPointerCapture: () => {},
      hasPointerCapture: () => true,
      releasePointerCapture: () => {},
    });
    const glide = () => getByTestId("dial-grip").style.transition;
    expect(glide()).not.toBe("none");
    fire.pointerDown(dial, { pointerId: 1, clientX: 10, clientY: 10 });
    expect(glide()).toBe("none");
    fire.pointerMove(dial, { pointerId: 1, clientX: 12, clientY: 10 });
    expect(glide()).toBe("none");
    fire.pointerUp(dial, { pointerId: 1 });
    expect(glide()).not.toBe("none");
  });
});
