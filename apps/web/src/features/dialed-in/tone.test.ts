import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * #65 P9-P10: the tone, made in the browser (docs/specs/63-dialed-in.md): a pure note (a sine) in a soft room (a
 * 1.4 s echo), fading in over 70 ms and out gently; nothing recorded or sent. A pretend Web Audio records what's
 * built. Written before the code.
 */
class Param {
  value = 0;
  calls: Array<[string, ...number[]]> = [];
  setValueAtTime(v: number, t: number) {
    this.calls.push(["set", v, t]);
    this.value = v;
  }
  linearRampToValueAtTime(v: number, t: number) {
    this.calls.push(["ramp", v, t]);
  }
  setTargetAtTime(v: number, t: number, k: number) {
    this.calls.push(["target", v, t, k]);
  }
  cancelScheduledValues(t: number) {
    this.calls.push(["cancel", t]);
  }
}
class Node {
  connected: unknown[] = [];
  connect(n: unknown) {
    this.connected.push(n);
    return n;
  }
  disconnect() {
    this.connected = [];
  }
}
const made = vi.hoisted(() => ({
  oscs: [] as Array<{
    type: string;
    frequency: { value: number };
    started: boolean;
    stopAt: number | null;
  }>,
  gains: [] as Array<{ gain: { value: number } }>,
  buffers: [] as Array<{ length: number; rate: number }>,
  filters: [] as Array<{ type: string; frequency: { value: number } }>,
  contexts: 0,
  state: "suspended" as string,
}));
class FakeContext {
  currentTime = 10;
  sampleRate = 1000;
  destination = new Node();
  constructor() {
    made.contexts++;
  }
  get state() {
    return made.state;
  }
  async resume() {
    made.state = "running";
  }
  createOscillator() {
    const o = Object.assign(new Node(), {
      type: "",
      frequency: new Param(),
      started: false,
      stopAt: null as number | null,
      start() {
        o.started = true;
      },
      stop(t: number) {
        o.stopAt = t;
      },
    });
    made.oscs.push(o);
    return o;
  }
  createGain() {
    const g = Object.assign(new Node(), { gain: new Param() });
    made.gains.push(g);
    return g;
  }
  createConvolver() {
    return Object.assign(new Node(), { buffer: null as unknown });
  }
  createBiquadFilter() {
    const f = Object.assign(new Node(), { type: "", frequency: new Param() });
    made.filters.push(f);
    return f;
  }
  createBuffer(channels: number, length: number, rate: number) {
    made.buffers.push({ length, rate });
    const data = Array.from({ length: channels }, () => new Float32Array(length));
    return { getChannelData: (c: number) => data[c]! };
  }
}

beforeEach(() => {
  vi.resetModules();
  made.oscs = [];
  made.gains = [];
  made.buffers = [];
  made.filters = [];
  made.contexts = 0;
  made.state = "suspended";
  vi.stubGlobal("AudioContext", FakeContext);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const load = () => import("./tone");

describe("#65 P9: the tone", () => {
  it("a sine at the asked pitch, started at once", async () => {
    const { playTone } = await load();
    playTone(440, 0.5);
    expect(made.oscs).toHaveLength(1);
    expect(made.oscs[0]).toMatchObject({ type: "sine", started: true });
    expect(made.oscs[0]!.frequency.value).toBe(440);
  });

  it("fades in over 70 ms from silence", async () => {
    const { playTone } = await load();
    playTone(440, 0.5);
    const env = made.gains.find((g) =>
      (g.gain as unknown as Param).calls.some((c) => c[0] === "ramp"),
    )!.gain as unknown as Param;
    expect(env.calls[0]).toEqual(["set", 0, 10]);
    expect(env.calls[1]![0]).toBe("ramp");
    expect(env.calls[1]![1]).toBe(1);
    expect(env.calls[1]![2]).toBeCloseTo(10.07, 6);
  });

  it("in a soft room: a 1.4 s echo, softened (5 kHz)", async () => {
    const { playTone } = await load();
    playTone(440, 0.5);
    expect(made.buffers[0]).toEqual({ length: 1400, rate: 1000 });
    expect(made.filters[0]).toMatchObject({ type: "lowpass" });
    expect(made.filters[0]!.frequency.value).toBe(5000);
  });

  it("the volume: 0-1 of a comfortable maximum (35%), clamped", async () => {
    const { playTone } = await load();
    playTone(440, 0.5);
    expect(made.gains.some((g) => Math.abs(g.gain.value - 0.175) < 1e-9)).toBe(true);
    playTone(440, 7);
    expect(made.gains.some((g) => Math.abs(g.gain.value - 0.35) < 1e-9)).toBe(true);
  });

  it("glides to a new pitch; stops gently (fading out, not cut)", async () => {
    const { playTone } = await load();
    const t = playTone(300, 0.5);
    t.setFreq(320);
    const f = made.oscs[0]!.frequency as unknown as Param;
    expect(f.calls.at(-1)).toEqual(["target", 320, 10, 0.015]);
    t.stop();
    expect(made.oscs[0]!.stopAt).toBeCloseTo(10.5, 6);
    t.setFreq(500);
    expect(f.calls.at(-1)).toEqual(["target", 320, 10, 0.015]);
  });

  it("one echo made, then reused (not rebuilt for every note)", async () => {
    const { playTone } = await load();
    playTone(300, 0.5);
    playTone(400, 0.5);
    expect(made.buffers).toHaveLength(1);
    expect(made.contexts).toBe(1);
  });
});

describe("#65 P10: sound allowed", () => {
  it("not allowed until the browser has been asked (after a tap)", async () => {
    const { allowSound, soundAllowed } = await load();
    expect(soundAllowed()).toBe(false);
    await allowSound();
    expect(soundAllowed()).toBe(true);
  });
});
