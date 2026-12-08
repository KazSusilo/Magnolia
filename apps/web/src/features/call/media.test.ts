import { describe, expect, it, vi } from "vitest";
import { FakeStream, asStream } from "@/test/fakeMedia";
import { FakeTrack } from "@/test/fakeMedia";
import {
  MEDIA_CONSTRAINTS,
  MEDIA_PROBLEM_MESSAGES,
  openCamera,
  problemFor,
  setCameraSize,
  stopStream,
} from "./media";

const fail = (name: string) => () => Promise.reject(new DOMException("x", name));
/** You already allowed the mic for this site (in the browser's settings). */
const micAllowed = () => Promise.resolve(true);
const micNotAllowed = () => Promise.resolve(false);

describe("openCamera: the camera only, unless you've already allowed the mic", () => {
  it("asks for the camera only: never the mic (no mic prompt)", async () => {
    const stream = new FakeStream(["video"]);
    const getUserMedia = vi.fn(() => Promise.resolve(asStream(stream)));
    expect(await openCamera(getUserMedia, true, micNotAllowed)).toMatchObject({
      ok: true,
      hasMic: false,
    });
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false }));
  });

  it("if you've allowed the mic for this site in your browser's settings, it's used too, muted", async () => {
    const stream = new FakeStream();
    const getUserMedia = vi.fn(() => Promise.resolve(asStream(stream)));
    expect(await openCamera(getUserMedia, true, micAllowed)).toMatchObject({
      ok: true,
      hasMic: true,
    });
    expect(getUserMedia).toHaveBeenCalledWith(
      expect.objectContaining({ audio: expect.objectContaining({ echoCancellation: true }) }),
    );
    expect(stream.getAudioTracks()[0]!.enabled).toBe(false);
  });

  it("the browser can't tell us (or the check fails): camera only", async () => {
    const getUserMedia = vi.fn(() => Promise.resolve(asStream(new FakeStream(["video"]))));
    await openCamera(getUserMedia, true, () => Promise.reject(new TypeError("not supported")));
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false }));
  });

  it("camera blocked (mic never asked for): says so, without trying again", async () => {
    const getUserMedia = vi.fn(fail("NotAllowedError"));
    expect(await openCamera(getUserMedia, true, micNotAllowed)).toEqual({
      ok: false,
      problem: "denied",
    });
    expect(getUserMedia).toHaveBeenCalledOnce();
  });
});

describe("openCamera, when the mic is already allowed", () => {
  it("opens camera and mic, with the mic muted to start", async () => {
    const stream = new FakeStream();
    const result = await openCamera(() => Promise.resolve(asStream(stream)), true, micAllowed);
    expect(result).toMatchObject({ ok: true, hasMic: true });
    expect(stream.getAudioTracks()[0]!.enabled).toBe(false);
    expect(stream.getVideoTracks()[0]!.enabled).toBe(true);
  });

  it("asks for 720p from the front camera and a cleaned-up mic", async () => {
    const getUserMedia = vi.fn(() => Promise.resolve(asStream(new FakeStream())));
    await openCamera(getUserMedia, true, micAllowed);
    expect(getUserMedia).toHaveBeenCalledWith(
      expect.objectContaining({
        video: expect.objectContaining({ facingMode: "user" }),
        audio: expect.objectContaining({ echoCancellation: true }),
      }),
    );
  });

  it("no microphone? video alone still works", async () => {
    const getUserMedia = vi
      .fn()
      .mockImplementationOnce(fail("NotFoundError"))
      .mockImplementationOnce(() => Promise.resolve(asStream(new FakeStream(["video"]))));
    const result = await openCamera(getUserMedia, true, micAllowed);
    expect(result).toMatchObject({ ok: true, hasMic: false });
    expect(getUserMedia).toHaveBeenLastCalledWith(expect.objectContaining({ audio: false }));
  });

  it("mic blocked but camera allowed: the camera turns on without sound (sound isn't required)", async () => {
    const getUserMedia = vi
      .fn()
      .mockImplementationOnce(fail("NotAllowedError")) // camera + mic: the mic is blocked
      .mockImplementationOnce(() => Promise.resolve(asStream(new FakeStream(["video"]))));
    expect(await openCamera(getUserMedia, true, micAllowed)).toMatchObject({
      ok: true,
      hasMic: false,
    });
    expect(getUserMedia).toHaveBeenLastCalledWith(expect.objectContaining({ audio: false }));
  });

  it("camera blocked: says so, after trying the camera alone once (never the mic alone)", async () => {
    const getUserMedia = vi.fn(fail("NotAllowedError"));
    expect(await openCamera(getUserMedia, true, micAllowed)).toEqual({
      ok: false,
      problem: "denied",
    });
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(getUserMedia).toHaveBeenLastCalledWith(expect.objectContaining({ audio: false }));
  });

  it("not on https: refuses before asking", async () => {
    const getUserMedia = vi.fn();
    expect(await openCamera(getUserMedia, false, micAllowed)).toEqual({
      ok: false,
      problem: "insecure",
    });
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("a browser without camera support", async () => {
    expect(await openCamera(null, true, micAllowed)).toEqual({ ok: false, problem: "unsupported" });
  });

  it("no camera (or it's busy), even with a working mic: not opened, and says why (the booth is about video)", async () => {
    const getUserMedia = vi
      .fn()
      .mockImplementationOnce(fail("NotFoundError")) // camera + mic
      .mockImplementationOnce(fail("NotFoundError")) // camera alone (in case it's the mic that's missing)
      .mockImplementation(() => Promise.resolve(asStream(new FakeStream(["audio"]))));
    expect(await openCamera(getUserMedia, true, micAllowed)).toEqual({
      ok: false,
      problem: "no-camera",
    });
    expect(getUserMedia).toHaveBeenCalledTimes(2); // never asks for the mic alone
  });
});

describe("problemFor: each browser error gets the right message", () => {
  it.each([
    ["NotAllowedError", "denied"],
    ["PermissionDeniedError", "denied"],
    ["NotFoundError", "no-camera"],
    ["OverconstrainedError", "no-camera"],
    ["NotReadableError", "in-use"],
    ["AbortError", "in-use"],
    ["SecurityError", "insecure"],
    ["WeirdError", "unknown"],
  ])("%s → %s", (name, problem) => {
    expect(problemFor(new DOMException("x", name))).toBe(problem);
  });

  it("non-errors are 'unknown'", () => {
    expect(problemFor("nope")).toBe("unknown");
  });

  it("every problem has a message (the camera ones, word for word: about the camera, not the mic)", () => {
    expect(MEDIA_PROBLEM_MESSAGES.denied).toBe(
      "Camera access is blocked. Allow the camera for this site in your browser's address bar, then try again.",
    );
    expect(MEDIA_PROBLEM_MESSAGES["no-camera"]).toBe(
      "We couldn't find a camera. Plug one in, or open this room on your phone.",
    );
    for (const m of Object.values(MEDIA_PROBLEM_MESSAGES)) expect(m.length).toBeGreaterThan(10);
  });
});

it("stopStream turns every track off (the camera light goes out)", () => {
  const stream = new FakeStream();
  stopStream(asStream(stream));
  expect(stream.tracks.every((t) => t.readyState === "ended")).toBe(true);
  stopStream(null); // nothing to stop: fine
});

describe("#27 P1, P2b: the camera's size (1080p only for the shoot)", () => {
  const track = () => new FakeTrack("video");
  const asTrack = (t: FakeTrack) => t as unknown as MediaStreamTrack;

  it("P1: the camera opens at 720p (everywhere but the shoot), 30 frames a second, the front camera", () => {
    expect(MEDIA_CONSTRAINTS.video).toEqual({
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30 },
      facingMode: "user",
    });
  });

  it("P1: for the shoot: 1920 × 1080, 30 frames a second, still the front camera", async () => {
    const t = track();
    expect(await setCameraSize(asTrack(t), "photo")).toBe("photo");
    expect(t.asked).toEqual([
      {
        width: { ideal: 1920 },
        height: { ideal: 1080 },
        frameRate: { ideal: 30 },
        facingMode: "user",
      },
    ]);
  });

  it("P1: after the shoot: back to 1280 × 720", async () => {
    const t = track();
    await setCameraSize(asTrack(t), "photo");
    expect(await setCameraSize(asTrack(t), "call")).toBe("call");
    expect(t.asked.at(-1)).toEqual({
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30 },
      facingMode: "user",
    });
  });

  it("P2b boundary: 1080p at exactly 24 frames a second is kept", async () => {
    const t = track();
    t.fpsAt1080 = 24;
    expect(await setCameraSize(asTrack(t), "photo")).toBe("photo");
    expect(t.getSettings().height).toBe(1080);
  });

  it("P2b: 1080p at 23 frames a second (a cheap webcam): back to 720p, smooth video first", async () => {
    const t = track();
    t.fpsAt1080 = 23;
    expect(await setCameraSize(asTrack(t), "photo")).toBe("call");
    expect(t.getSettings()).toMatchObject({ height: 720, frameRate: 30 });
  });

  it("P1: a camera that can only do 720p (it stays 720p when asked for 1080p): fine, as today", async () => {
    const t = track();
    t.applyConstraints = async (c) => void t.asked.push(c); // (it ignores the bigger size)
    expect(await setCameraSize(asTrack(t), "photo")).toBe("call");
    expect(t.getSettings()).toMatchObject({ width: 1280, height: 720 });
  });

  it("negative: a browser that refuses the change: no error, the camera as it was", async () => {
    const t = track();
    t.refuses = true;
    expect(await setCameraSize(asTrack(t), "photo")).toBe("call");
    expect(t.getSettings()).toMatchObject({ height: 720 });
  });
});
