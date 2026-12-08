import { describe, expect, it, vi } from "vitest";
import { capturePhoto, cropFor } from "./photo";

/** #17 P3, P15: what each of you takes (written from the spec: literal numbers, not the code's constants). */
describe("#17 P3: the crop (Halves only)", () => {
  it("a 4:3 photo: your half is 2:3, from the middle of a 1280×720 camera", () => {
    // 2:3 from 1280×720: the full height (720) and 480 wide, centred: x = (1280 − 480) / 2 = 400.
    expect(cropFor(1280, 720, 4 / 3)).toEqual({
      sx: 400,
      sy: 0,
      sw: 480,
      sh: 720,
      outW: 480,
      outH: 720,
    });
  });

  it("every layout's 16:9 photo: your half is 8:9", () => {
    expect(cropFor(1280, 720, 16 / 9)).toEqual({
      sx: 320,
      sy: 0,
      sw: 640,
      sh: 720,
      outW: 640,
      outH: 720,
    });
  });

  it("a square photo: your half is 1:2; on a 4:3 camera too", () => {
    expect(cropFor(640, 480, 1)).toEqual({
      sx: 200,
      sy: 0,
      sw: 240,
      sh: 480,
      outW: 240,
      outH: 480,
    });
  });

  it("Halves on a phone held upright (720×1280): a wide half is cut from the middle, top and bottom", () => {
    // a 3:4 half (a 3:2 photo) from 720 wide: 720 × 960, centred: y = (1280 − 960) / 2 = 160.
    expect(cropFor(720, 1280, 3 / 2)).toEqual({
      sx: 0,
      sy: 160,
      sw: 720,
      sh: 960,
      outW: 720,
      outH: 960,
    });
  });

  it("P15: at full resolution up to 1920×1080: a 1080p camera keeps its height; a 4K one is halved", () => {
    expect(cropFor(1920, 1080, 4 / 3)).toMatchObject({ outW: 720, outH: 1080 }); // (a 2:3 half, full height)
    expect(cropFor(3840, 2160, 4 / 3)).toMatchObject({ sw: 1440, outW: 720, outH: 1080 });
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
    const photo = await capturePhoto(video, 4 / 3, () => canvas as never);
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
    expect(await capturePhoto(empty, 4 / 3, () => canvas as never)).toBeNull();
  });
});

describe("#27 P3: each half of a 16:9 photo", () => {
  it("a 1080p camera: 960 × 1080, from the middle", () => {
    expect(cropFor(1920, 1080, 16 / 9)).toEqual({
      sx: 480,
      sy: 0,
      sw: 960,
      sh: 1080,
      outW: 960,
      outH: 1080,
    });
  });
  it("boundary: a 4K camera is scaled down to 1080 tall: 960 × 1080", () => {
    expect(cropFor(3840, 2160, 16 / 9)).toMatchObject({
      sw: 1920,
      sh: 2160,
      outW: 960,
      outH: 1080,
    });
  });
  it("boundary: a 720p camera keeps its own size (never scaled up): 640 × 720", () => {
    expect(cropFor(1280, 720, 16 / 9)).toMatchObject({ outW: 640, outH: 720 });
  });
});

describe("#27 P3 (review): a phone held upright at 1080p", () => {
  it("1080 × 1920: the half is 960 × 1080, not 1080 × 1215 (your partner's browser refuses anything over 1080 tall)", () => {
    const c = cropFor(1080, 1920, 16 / 9);
    expect({ outW: c.outW, outH: c.outH }).toEqual({ outW: 960, outH: 1080 });
    expect({ sw: c.sw, sh: c.sh }).toEqual({ sw: 1080, sh: 1215 }); // (the middle of the picture, as before)
  });
  it("every half fits what your partner accepts (at most 960 × 1080), whatever the camera", () => {
    for (const [w, h] of [
      [1920, 1080],
      [1080, 1920],
      [3840, 2160],
      [2160, 3840],
      [1280, 720],
      [720, 1280],
      [1440, 1080],
    ]) {
      const c = cropFor(w!, h!, 16 / 9);
      expect(c.outH).toBeLessThanOrEqual(1080);
      expect(c.outW).toBeLessThanOrEqual(960);
    }
  });
});

describe("#27 P3 (mutation testing): the height limit holds for any photo shape", () => {
  it("a 4:3 photo (a 2:3 half) from a phone held upright at 1080p: 720 × 1080, not 960 × 1440", () => {
    expect(cropFor(1080, 1920, 4 / 3)).toMatchObject({ outW: 720, outH: 1080 });
  });
});
