import { describe, expect, it, vi } from "vitest";
import { FakeStream, asStream } from "@/test/fakeMedia";
import { MEDIA_PROBLEM_MESSAGES, openCamera, problemFor, stopStream } from "./media";

const fail = (name: string) => () => Promise.reject(new DOMException("x", name));

describe("openCamera", () => {
  it("opens camera and mic, with the mic muted to start", async () => {
    const stream = new FakeStream();
    const result = await openCamera(() => Promise.resolve(asStream(stream)), true);
    expect(result).toMatchObject({ ok: true, hasMic: true });
    expect(stream.getAudioTracks()[0]!.enabled).toBe(false);
    expect(stream.getVideoTracks()[0]!.enabled).toBe(true);
  });

  it("asks for 720p from the front camera and a cleaned-up mic", async () => {
    const getUserMedia = vi.fn(() => Promise.resolve(asStream(new FakeStream())));
    await openCamera(getUserMedia, true);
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
    const result = await openCamera(getUserMedia, true);
    expect(result).toMatchObject({ ok: true, hasMic: false });
    expect(getUserMedia).toHaveBeenLastCalledWith(expect.objectContaining({ audio: false }));
  });

  it("mic blocked but camera allowed: the camera turns on without sound (sound isn't required)", async () => {
    const getUserMedia = vi
      .fn()
      .mockImplementationOnce(fail("NotAllowedError")) // camera + mic: the mic is blocked
      .mockImplementationOnce(() => Promise.resolve(asStream(new FakeStream(["video"]))));
    expect(await openCamera(getUserMedia, true)).toMatchObject({ ok: true, hasMic: false });
    expect(getUserMedia).toHaveBeenLastCalledWith(expect.objectContaining({ audio: false }));
  });

  it("camera blocked: says so, after trying the camera alone once (never the mic alone)", async () => {
    const getUserMedia = vi.fn(fail("NotAllowedError"));
    expect(await openCamera(getUserMedia, true)).toEqual({ ok: false, problem: "denied" });
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(getUserMedia).toHaveBeenLastCalledWith(expect.objectContaining({ audio: false }));
  });

  it("not on https: refuses before asking", async () => {
    const getUserMedia = vi.fn();
    expect(await openCamera(getUserMedia, false)).toEqual({ ok: false, problem: "insecure" });
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("a browser without camera support", async () => {
    expect(await openCamera(null, true)).toEqual({ ok: false, problem: "unsupported" });
  });

  it("no camera (or it's busy), even with a working mic: not opened, and says why (the booth is about video)", async () => {
    const getUserMedia = vi
      .fn()
      .mockImplementationOnce(fail("NotFoundError")) // camera + mic
      .mockImplementationOnce(fail("NotFoundError")) // camera alone (in case it's the mic that's missing)
      .mockImplementation(() => Promise.resolve(asStream(new FakeStream(["audio"]))));
    expect(await openCamera(getUserMedia, true)).toEqual({ ok: false, problem: "no-camera" });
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
      "We couldn't find a camera. Plug one in, or open this booth on your phone.",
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
