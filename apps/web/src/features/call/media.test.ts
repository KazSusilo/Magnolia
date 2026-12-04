import { describe, expect, it, vi } from "vitest";
import { FakeStream, asStream } from "@/test/fakeMedia";
import {
  MEDIA_PROBLEM_MESSAGES,
  MIC_PROBLEM_MESSAGES,
  openMedia,
  problemFor,
  stopStream,
} from "./media";

const both = { camera: true, mic: true };

const fail = (name: string) => () => Promise.reject(new DOMException("x", name));

describe("openMedia: joining the call", () => {
  it("opens camera and mic, with the mic muted to start", async () => {
    const stream = new FakeStream();
    const result = await openMedia(both, () => Promise.resolve(asStream(stream)), true);
    expect(result).toMatchObject({ ok: true, hasMic: true });
    expect(stream.getAudioTracks()[0]!.enabled).toBe(false);
    expect(stream.getVideoTracks()[0]!.enabled).toBe(true);
  });

  it("asks for 720p from the front camera and a cleaned-up mic", async () => {
    const getUserMedia = vi.fn(() => Promise.resolve(asStream(new FakeStream())));
    await openMedia(both, getUserMedia, true);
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
    const result = await openMedia(both, getUserMedia, true);
    expect(result).toMatchObject({ ok: true, hasMic: false });
    expect(getUserMedia).toHaveBeenLastCalledWith(expect.objectContaining({ audio: false }));
  });

  it("blocked: says so (and doesn't retry without the mic, which would be blocked too)", async () => {
    const getUserMedia = vi.fn(fail("NotAllowedError"));
    expect(await openMedia(both, getUserMedia, true)).toEqual({ ok: false, problem: "denied" });
    expect(getUserMedia).toHaveBeenCalledOnce();
  });

  it("not on https: refuses before asking", async () => {
    const getUserMedia = vi.fn();
    expect(await openMedia(both, getUserMedia, false)).toEqual({ ok: false, problem: "insecure" });
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it("a browser without camera support", async () => {
    expect(await openMedia(both, null, true)).toEqual({ ok: false, problem: "unsupported" });
  });

  it("no camera (or it's busy), but the mic works: you join with sound only, and we say why", async () => {
    const getUserMedia = vi
      .fn()
      .mockImplementationOnce(fail("NotFoundError")) // camera + mic
      .mockImplementationOnce(fail("NotFoundError")) // camera alone
      .mockImplementationOnce(() => Promise.resolve(asStream(new FakeStream(["audio"]))));
    const result = await openMedia(both, getUserMedia, true);
    expect(result).toMatchObject({ ok: true, hasMic: true, cameraProblem: "no-camera" });
    expect(getUserMedia).toHaveBeenLastCalledWith(expect.objectContaining({ video: false }));
    if (result.ok) expect(result.stream.getAudioTracks()[0]!.enabled).toBe(false); // still muted
  });

  it("nothing works: reports why the camera failed", async () => {
    const getUserMedia = vi
      .fn()
      .mockImplementationOnce(fail("NotReadableError"))
      .mockImplementationOnce(fail("NotFoundError"))
      .mockImplementationOnce(fail("NotFoundError"));
    expect(await openMedia(both, getUserMedia, true)).toEqual({ ok: false, problem: "no-camera" });
  });
});

describe("openMedia: sound only, and adding the camera later", () => {
  it("sound only asks for the mic only: the camera is never requested", async () => {
    const stream = new FakeStream(["audio"]);
    const getUserMedia = vi.fn(() => Promise.resolve(asStream(stream)));
    const result = await openMedia({ camera: false, mic: true }, getUserMedia, true);
    expect(getUserMedia).toHaveBeenCalledOnce();
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ video: false }));
    expect(result).toMatchObject({ ok: true, hasMic: true, cameraProblem: null });
    expect(stream.getAudioTracks()[0]!.enabled).toBe(false); // muted to start
  });

  it("sound only, mic blocked: says so", async () => {
    expect(await openMedia({ camera: false, mic: true }, fail("NotAllowedError"), true)).toEqual({
      ok: false,
      problem: "denied",
    });
  });

  it("adding the camera later asks for the camera only", async () => {
    const getUserMedia = vi.fn(() => Promise.resolve(asStream(new FakeStream(["video"]))));
    const result = await openMedia({ camera: true, mic: false }, getUserMedia, true);
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false }));
    expect(result).toMatchObject({ ok: true, hasMic: false });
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

  it("every problem has a camera message and a mic message", () => {
    expect(MEDIA_PROBLEM_MESSAGES.denied).toBe(
      "Camera access is blocked. Allow the camera (and mic) for this site in your browser's address bar, then try again.",
    );
    expect(MIC_PROBLEM_MESSAGES.denied).toBe(
      "Microphone access is blocked. Allow the mic for this site in your browser's address bar, then try again.",
    );
    expect(MIC_PROBLEM_MESSAGES["no-camera"]).toBe(
      "We couldn't find a microphone. Plug one in or check it's turned on, then try again.",
    );
    for (const m of Object.values(MIC_PROBLEM_MESSAGES)) expect(m).not.toMatch(/camera/i);
  });
});

it("stopStream turns every track off (the camera light goes out)", () => {
  const stream = new FakeStream();
  stopStream(asStream(stream));
  expect(stream.tracks.every((t) => t.readyState === "ended")).toBe(true);
  stopStream(null); // nothing to stop: fine
});
