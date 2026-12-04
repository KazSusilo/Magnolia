import { describe, expect, it } from "vitest";
import { SpeakingDetector, levelOf } from "./speaking";

describe("levelOf: how loud a slice of sound is", () => {
  it("silence is 0", () => {
    expect(levelOf(new Float32Array(256))).toBe(0);
  });

  it("a full-scale square wave is 1; half volume is 0.5", () => {
    expect(levelOf(Float32Array.from({ length: 256 }, (_, i) => (i % 2 ? 1 : -1)))).toBeCloseTo(1);
    expect(levelOf(Float32Array.from({ length: 256 }, (_, i) => (i % 2 ? 0.5 : -0.5)))).toBeCloseTo(
      0.5,
    );
  });
});

describe("SpeakingDetector: when a tile glows", () => {
  it("silence and faint background noise: no glow", () => {
    const d = new SpeakingDetector();
    expect(d.update(0, 0)).toBe(false);
    expect(d.update(0.005, 100)).toBe(false); // a quiet room, a fan
  });

  it("talking: glows straight away", () => {
    const d = new SpeakingDetector();
    expect(d.update(0.1, 0)).toBe(true);
  });

  it("keeps glowing through the short gaps between words (400 ms), then stops", () => {
    const d = new SpeakingDetector();
    d.update(0.1, 0);
    expect(d.update(0, 300)).toBe(true);
    expect(d.update(0, 399)).toBe(true);
    expect(d.update(0, 401)).toBe(false);
  });

  it("each new word restarts the hold", () => {
    const d = new SpeakingDetector();
    d.update(0.1, 0);
    d.update(0.1, 350);
    expect(d.update(0, 700)).toBe(true);
    expect(d.update(0, 751)).toBe(false);
  });
});
