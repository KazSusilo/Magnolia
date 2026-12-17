// MOCKUP (exp/perfect-pitch-mockups): Perfect Pitch's sound, made in the browser (Web Audio): one tone at a time,
// faded in and out so it never clicks, its pitch gliding as the slider moves. Nothing is recorded or sent.

export type ToneKind = "sine" | "triangle" | "warm" | "hollow" | "buzzy";

/** Each tone's own loudness, so switching between them doesn't jump in volume (squares and saws are much louder). */
const LEVEL: Record<ToneKind, number> = { sine: 1, triangle: 0.85, warm: 0.6, hollow: 0.3, buzzy: 0.3 };

let ctx: AudioContext | null = null;
export function audio(): AudioContext {
  ctx ??= new AudioContext();
  return ctx;
}
/** Browsers start sound only after a tap: true once it's allowed. */
export const soundAllowed = () => !!ctx && ctx.state === "running";
export async function allowSound() {
  await audio().resume();
}

export interface Tone {
  setFreq(hz: number): void;
  setVolume(v: number): void;
  stop(): void;
  analyser: AnalyserNode;
}

/** A tone at `hz`, at `volume` (0–1 of a comfortable maximum), faded in over 40 ms. */
export function playTone(kind: ToneKind, hz: number, volume: number): Tone {
  const a = audio();
  const osc = a.createOscillator();
  const gain = a.createGain();
  const master = a.createGain();
  const analyser = a.createAnalyser();
  analyser.fftSize = 2048;
  let filter: BiquadFilterNode | null = null;
  if (kind === "warm") {
    // An organ-like tone: the note and a few softer overtones.
    const real = new Float32Array([0, 1, 0.45, 0.22, 0.1, 0.05]);
    osc.setPeriodicWave(a.createPeriodicWave(real, new Float32Array(real.length)));
  } else if (kind === "hollow" || kind === "buzzy") {
    osc.type = kind === "hollow" ? "square" : "sawtooth";
    // (Softened: the harshest overtones taken off.)
    filter = a.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 2400;
  } else {
    osc.type = kind;
  }
  osc.frequency.value = hz;
  const now = a.currentTime;
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(LEVEL[kind], now + 0.04);
  // (A comfortable maximum: even at full volume, no louder than about a third of what the device can do.)
  master.gain.value = Math.max(0, Math.min(1, volume)) * 0.35;
  osc.connect(gain);
  (filter ? (gain.connect(filter), filter) : gain).connect(master);
  master.connect(analyser);
  analyser.connect(a.destination);
  osc.start();
  let stopped = false;
  return {
    analyser,
    setFreq(f) {
      if (!stopped) osc.frequency.setTargetAtTime(f, a.currentTime, 0.015);
    },
    setVolume(v) {
      if (!stopped) master.gain.setTargetAtTime(Math.max(0, Math.min(1, v)) * 0.35, a.currentTime, 0.02);
    },
    stop() {
      if (stopped) return;
      stopped = true;
      const t = a.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(gain.gain.value, t);
      gain.gain.linearRampToValueAtTime(0, t + 0.08);
      osc.stop(t + 0.1);
    },
  };
}

/** The slider's position (0–1) to a pitch: spaced the way we hear, so each step up sounds the same size. */
export const toHz = (pos: number, lo: number, hi: number) => lo * Math.pow(hi / lo, pos);
export const toPos = (hz: number, lo: number, hi: number) => Math.log(hz / lo) / Math.log(hi / lo);

/** How far off, in cents (100 a semitone, 1,200 an octave): + is high. */
export const centsOff = (guess: number, target: number) => 1200 * Math.log2(guess / target);

/** 100 exact, down to 0 at an octave off (or half an octave, the harder option). */
export function score(guess: number, target: number, zeroAt: 1200 | 600 = 1200): number {
  const c = Math.abs(centsOff(guess, target));
  return Math.round(Math.max(0, 100 * (1 - c / zeroAt)) * 10) / 10;
}

/** How far off, in plain words. */
export function offWords(guess: number, target: number): string {
  const c = centsOff(guess, target);
  const a = Math.abs(c);
  const way = c > 0 ? "high" : "low";
  if (a < 25) return "Spot on";
  if (a < 100) return `A touch ${way}`;
  if (a < 300) return `A little ${way}`;
  if (a < 700) return `Too ${way}`;
  return `Way too ${way}`;
}
