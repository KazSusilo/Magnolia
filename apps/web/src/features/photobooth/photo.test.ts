import { describe, expect, it, vi } from "vitest";
import { capturePhoto, cropFor } from "./photo";

/** #17 P3, P15: what each of you takes (written from the spec: literal numbers, not the code's constants). */
describe("#17 P3: the crop", () => {
  it("Halves, 4-cut (4:3 photo): your half is 2:3, from the middle of a 1280×720 camera", () => {
    // 2:3 from 1280×720: the full height (720) and 480 wide, centred: x = (1280 − 480) / 2 = 400.
    expect(cropFor(1280, 720, 4 / 3, "halves")).toEqual({
      sx: 400,
      sy: 0,
      sw: 480,
      sh: 720,
      outW: 480,
      outH: 720,
    });
  });

  it("Halves, Polaroid (16:9 photo): your half is 8:9", () => {
    expect(cropFor(1280, 720, 16 / 9, "halves")).toEqual({
      sx: 320,
      sy: 0,
      sw: 640,
      sh: 720,
      outW: 640,
      outH: 720,
    });
  });

  it("Halves, 3-cut (square photo): your half is 1:2; on a 4:3 camera too", () => {
    expect(cropFor(640, 480, 1, "halves")).toEqual({
      sx: 200,
      sy: 0,
      sw: 240,
      sh: 480,
      outW: 240,
      outH: 480,
    });
  });

  it("Halves on a phone held upright (720×1280): a wide half is cut from the middle, top and bottom", () => {
    // 3:4 half (2-cut, 3:2 photo) from 720 wide: 720 × 960, centred: y = (1280 − 960) / 2 = 160.
    expect(cropFor(720, 1280, 3 / 2, "halves")).toEqual({
      sx: 0,
      sy: 160,
      sw: 720,
      sh: 960,
      outW: 720,
      outH: 960,
    });
  });

  it("Full: your whole camera, nothing cut", () => {
    expect(cropFor(1280, 720, 4 / 3, "full")).toEqual({
      sx: 0,
      sy: 0,
      sw: 1280,
      sh: 720,
      outW: 1280,
      outH: 720,
    });
  });

  it("P15: at full resolution up to 1920×1080: a 1920×1080 camera is kept; a 3840×2160 one is halved", () => {
    expect(cropFor(1920, 1080, 4 / 3, "full")).toMatchObject({ outW: 1920, outH: 1080 });
    expect(cropFor(3840, 2160, 4 / 3, "full")).toMatchObject({ sw: 3840, outW: 1920, outH: 1080 });
    expect(cropFor(3840, 2160, 4 / 3, "halves")).toMatchObject({ sw: 1440, outW: 720, outH: 1080 });
  });
});

describe("#17 P15: taking the photo", () => {
  function fakeCanvas() {
    const calls: Array<[string, ...unknown[]]> = [];
    const ctx = {
      translate: (...a: unknown[]) => calls.push(["translate", ...a]),
      scale: (...a: unknown[]) => calls.push(["scale", ...a]),
      drawImage: (...a: unknown[]) => calls.push(["drawImage", ...a]),
    };
    const canvas = {
      width: 0,
      height: 0,
      getContext: (kind: string) => (kind === "2d" ? ctx : null),
      toBlob: (done: (b: Blob | null) => void, type: string, quality: number) => {
        calls.push(["toBlob", type, quality]);
        done(new Blob(["jpeg"], { type }));
      },
    };
    return { canvas, calls };
  }
  const video = { videoWidth: 1280, videoHeight: 720 } as HTMLVideoElement;

  it("from your own camera, mirrored (as you see yourself), cropped, as a JPEG", async () => {
    const { canvas, calls } = fakeCanvas();
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const photo = await capturePhoto(video, 4 / 3, "halves", () => canvas as never);
    expect(photo?.type).toBe("image/jpeg");
    expect([canvas.width, canvas.height]).toEqual([480, 720]);
    expect(calls).toEqual([
      ["translate", 480, 0],
      ["scale", -1, 1],
      ["drawImage", video, 400, 0, 480, 720, 0, 0, 480, 720],
      ["toBlob", "image/jpeg", 0.92],
    ]);
    expect(fetchSpy).not.toHaveBeenCalled(); // never uploaded
    fetchSpy.mockRestore();
  });

  it("no picture yet (the camera hasn't started): no photo", async () => {
    const { canvas } = fakeCanvas();
    const empty = { videoWidth: 0, videoHeight: 0 } as HTMLVideoElement;
    expect(await capturePhoto(empty, 4 / 3, "halves", () => canvas as never)).toBeNull();
  });
});
