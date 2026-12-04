import { describe, expect, it } from "vitest";
import { ANALYSER_SIZE, CHECK_EVERY_MS, SpeakingDetector, levelOf, loudestLevel } from "./speaking";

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

describe("loudestLevel: short sounds aren't missed or watered down", () => {
  const RATE = 48_000;
  const silenceWith = (ms: number, amplitude: number, at = 0.5) => {
    const samples = new Float32Array(ANALYSER_SIZE);
    const start = Math.floor(samples.length * at);
    for (let i = 0; i < (ms / 1000) * RATE; i++)
      samples[start + i] = i % 2 ? amplitude : -amplitude;
    return samples;
  };

  it("a short sound (a quick 'hi', a 20 ms beep) anywhere in the slice counts at full loudness", () => {
    expect(loudestLevel(silenceWith(20, 0.3, 0.1))).toBeCloseTo(0.3, 1);
    expect(loudestLevel(silenceWith(20, 0.3, 0.9))).toBeCloseTo(0.3, 1);
  });

  it("each check sees all the sound since the last one: the slice is longer than the gap between checks", () => {
    // At the most common rates (44.1 and 48 kHz), so no sound can fall between two checks.
    for (const rate of [44_100, 48_000]) {
      expect((ANALYSER_SIZE / rate) * 1000).toBeGreaterThan(CHECK_EVERY_MS);
    }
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
