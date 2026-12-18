// MOCKUP (exp/perfect-pitch-mockups): Perfect Pitch's sound, made in the browser (Web Audio): one tone at a time,
// faded in and out gently, its pitch gliding as the slider moves. Nothing is recorded or sent. Round 3 (the owner:
// "Pure is close but not perfect"): richer pure tones, each with a soft room around it (a short reverb) and gentle
// fades, so it sounds like a played note rather than a test beep.

export type ToneKind = "pure" | "room" | "warm" | "glass" | "pad";

let ctx: AudioContext | null = null;
let room: AudioBuffer | null = null;
export function audio(): AudioContext {
  ctx ??= new AudioContext();
  return ctx;
}
/** Browsers start sound only after a tap: true once it's allowed. */
export const soundAllowed = () => !!ctx && ctx.state === "running";
export async function allowSound() {
  await audio().resume();
}

/** A small room's echo (made, not recorded): a short burst of noise fading out over ~1.4 s. */
function roomEcho(a: AudioContext): AudioBuffer {
  if (room) return room;
  const len = Math.floor(a.sampleRate * 1.4);
  room = a.createBuffer(2, len, a.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = room.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
  }
  return room;
}

/** Each tone's partials: [multiple of the note, loudness, detune in cents]. Pitch is always the note's. */
const PARTIALS: Record<ToneKind, Array<[number, number, number]>> = {
  pure: [[1, 1, 0]],
  room: [[1, 1, 0]],
  warm: [
    [1, 1, 0],
    [2, 0.12, 0],
    [3, 0.04, 0],
  ],
  glass: [
    [1, 1, 0],
    [2, 0.18, 0],
    [4, 0.06, 0],
  ],
  // (Three, a hair apart either side: a soft shimmer, still heard as the one note.)
  pad: [
    [1, 0.6, -5],
    [1, 0.6, 5],
    [1, 0.5, 0],
    [2, 0.06, 0],
  ],
};
const WET: Record<ToneKind, number> = { pure: 0, room: 0.28, warm: 0.3, glass: 0.4, pad: 0.38 };
const ATTACK: Record<ToneKind, number> = { pure: 0.04, room: 0.07, warm: 0.08, glass: 0.03, pad: 0.18 };

export interface Tone {
  setFreq(hz: number): void;
  setVolume(v: number): void;
  stop(): void;
  analyser: AnalyserNode;
}

/** A tone at `hz`, at `volume` (0–1 of a comfortable maximum), faded in. */
export function playTone(kind: ToneKind, hz: number, volume: number): Tone {
  const a = audio();
  const now = a.currentTime;
  const env = a.createGain();
  const master = a.createGain();
  const analyser = a.createAnalyser();
  analyser.fftSize = 2048;
  // (A gentle top cut: nothing sharp at the high end.)
  const soft = a.createBiquadFilter();
  soft.type = "lowpass";
  soft.frequency.value = 5000;
  const partials = PARTIALS[kind];
  const total = partials.reduce((t, [, l]) => t + l, 0);
  const oscs = partials.map(([mult, level, detune]) => {
    const o = a.createOscillator();
    o.type = "sine";
    o.frequency.value = hz * mult;
    o.detune.value = detune;
    const g = a.createGain();
    g.gain.value = level / total;
    o.connect(g).connect(env);
    o.start();
    return { o, mult };
  });
  env.gain.setValueAtTime(0, now);
  env.gain.linearRampToValueAtTime(1, now + ATTACK[kind]);
  env.connect(soft);
  // Dry and the room's echo, mixed.
  const dry = a.createGain();
  dry.gain.value = 1 - WET[kind] * 0.5;
  soft.connect(dry).connect(master);
  if (WET[kind] > 0) {
    const verb = a.createConvolver();
    verb.buffer = roomEcho(a);
    const wet = a.createGain();
    wet.gain.value = WET[kind];
    soft.connect(verb).connect(wet).connect(master);
  }
  // (A comfortable maximum: even at full volume, no louder than about a third of what the device can do.)
  master.gain.value = Math.max(0, Math.min(1, volume)) * 0.35;
  master.connect(analyser);
  analyser.connect(a.destination);
  let stopped = false;
  return {
    analyser,
    setFreq(f) {
      if (stopped) return;
      for (const { o, mult } of oscs) o.frequency.setTargetAtTime(f * mult, a.currentTime, 0.015);
    },
    setVolume(v) {
      if (!stopped)
        master.gain.setTargetAtTime(Math.max(0, Math.min(1, v)) * 0.35, a.currentTime, 0.02);
    },
    stop() {
      if (stopped) return;
      stopped = true;
      const t = a.currentTime;
      env.gain.cancelScheduledValues(t);
      env.gain.setValueAtTime(env.gain.value, t);
      // (A soft release, and the room's echo dies away after it.)
      env.gain.setTargetAtTime(0, t, 0.06);
      for (const { o } of oscs) o.stop(t + 0.5);
      setTimeout(() => master.disconnect(), 2000);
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
