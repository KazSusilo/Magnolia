// MOCKUP (exp/perfect-pitch-mockups): Perfect Pitch's sound, made in the browser (Web Audio): one tone at a time,
// faded in and out gently, its pitch gliding as the slider moves. Nothing is recorded or sent. Round 3 (the owner:
// "Pure is close but not perfect"): richer pure tones, each with a soft room around it (a short reverb) and gentle
// fades, so it sounds like a played note rather than a test beep.

export type ToneKind = "room" | "hall" | "cathedral" | "plate" | "echo" | "shimmer";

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

/**
 * Each tone (round 4, the owner: tone 1 kept, "a new batch… perhaps with more reverb"): the same pure note, in
 * different spaces. `seconds` is how long the space rings on, `wet` how much of it you hear, `bright` how much of the
 * echo's top end is kept, `delay` an echo repeating, `shimmer` a faint octave above, only in the echo.
 */
const SPACE: Record<
  ToneKind,
  { seconds: number; wet: number; bright: number; attack: number; delay?: number; shimmer?: number }
> = {
  room: { seconds: 1.4, wet: 0.28, bright: 5000, attack: 0.07 },
  hall: { seconds: 2.8, wet: 0.45, bright: 4200, attack: 0.09 },
  cathedral: { seconds: 4.5, wet: 0.6, bright: 3200, attack: 0.12 },
  plate: { seconds: 2, wet: 0.42, bright: 9000, attack: 0.05 },
  echo: { seconds: 1.8, wet: 0.32, bright: 5000, attack: 0.07, delay: 0.28 },
  shimmer: { seconds: 3.4, wet: 0.5, bright: 7000, attack: 0.1, shimmer: 0.12 },
};

const echoes = new Map<string, AudioBuffer>();
/** A space's echo (made, not recorded): noise fading out over `seconds`, softened by `bright`. */
function spaceEcho(a: AudioContext, seconds: number): AudioBuffer {
  const key = String(seconds);
  const have = echoes.get(key);
  if (have) return have;
  const len = Math.floor(a.sampleRate * seconds);
  const b = a.createBuffer(2, len, a.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  }
  echoes.set(key, b);
  return b;
}

export interface Tone {
  setFreq(hz: number): void;
  setVolume(v: number): void;
  stop(): void;
}

/** A tone at `hz`, at `volume` (0–1 of a comfortable maximum), faded in, in its space. */
export function playTone(kind: ToneKind, hz: number, volume: number): Tone {
  const a = audio();
  const sp = SPACE[kind] ?? SPACE.room;
  const now = a.currentTime;
  const osc = a.createOscillator();
  osc.type = "sine";
  osc.frequency.value = hz;
  const env = a.createGain();
  env.gain.setValueAtTime(0, now);
  env.gain.linearRampToValueAtTime(1, now + sp.attack);
  osc.connect(env);
  osc.start();
  const master = a.createGain();
  master.gain.value = Math.max(0, Math.min(1, volume)) * 0.35;
  // The dry note, and its space.
  const dry = a.createGain();
  dry.gain.value = 1 - sp.wet * 0.5;
  env.connect(dry).connect(master);
  const verb = a.createConvolver();
  verb.buffer = spaceEcho(a, sp.seconds);
  const tone = a.createBiquadFilter();
  tone.type = "lowpass";
  tone.frequency.value = sp.bright;
  const wet = a.createGain();
  wet.gain.value = sp.wet;
  env.connect(verb).connect(tone).connect(wet).connect(master);
  let shimmer: OscillatorNode | null = null;
  if (sp.shimmer) {
    // (A faint octave above, heard only in the space's echo: it shines without changing the note.)
    shimmer = a.createOscillator();
    shimmer.type = "sine";
    shimmer.frequency.value = hz * 2;
    const g = a.createGain();
    g.gain.value = sp.shimmer;
    shimmer.connect(g).connect(verb);
    shimmer.start();
  }
  if (sp.delay) {
    const d = a.createDelay(1);
    d.delayTime.value = sp.delay;
    const fb = a.createGain();
    fb.gain.value = 0.32;
    env.connect(d);
    d.connect(fb).connect(d);
    const out = a.createGain();
    out.gain.value = 0.35;
    d.connect(out).connect(master);
  }
  master.connect(a.destination);
  let stopped = false;
  return {
    setFreq(f) {
      if (stopped) return;
      osc.frequency.setTargetAtTime(f, a.currentTime, 0.015);
      shimmer?.frequency.setTargetAtTime(f * 2, a.currentTime, 0.015);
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
      env.gain.setTargetAtTime(0, t, 0.06);
      osc.stop(t + 0.5);
      shimmer?.stop(t + 0.5);
      // (The space rings on after the note, then it's let go.)
      setTimeout(() => master.disconnect(), (sp.seconds + 1) * 1000);
    },
  };
}

/** The slider's position (0–1) to a pitch: spaced the way we hear, so each step up sounds the same size. */
export const toHz = (pos: number, lo: number, hi: number) => lo * Math.pow(hi / lo, pos);
export const toPos = (hz: number, lo: number, hi: number) => Math.log(hz / lo) / Math.log(hi / lo);

/** How far off, in cents (100 a semitone, 1,200 an octave): + is high. */
export const centsOff = (guess: number, target: number) => 1200 * Math.log2(guess / target);

/**
 * A full 100 within 10 cents (a tenth of a semitone: about the smallest difference people can hear, so "spot on"
 * scores 100; round 8, the owner got 244 Hz on 244 Hz and saw 99.9), then down to 0 at an octave off (round 16:
 * locked, the half-an-octave option dropped).
 */
export const SPOT_ON_CENTS = 10;
export function score(guess: number, target: number): number {
  const zeroAt = 1200;
  const c = Math.abs(centsOff(guess, target));
  if (c <= SPOT_ON_CENTS) return 100;
  return Math.round(Math.max(0, 100 * (1 - (c - SPOT_ON_CENTS) / (zeroAt - SPOT_ON_CENTS))) * 10) / 10;
}

/**
 * How far off, with some personality (round 12, the owner: "more creativity, more personality", dialed.gg's cheek:
 * "Your ears filed a restraining order"). Three lines for each score band (round 15, the owner's picks); round 16,
 * the owner: the bands go by score, evenly, not by cents. Which line is picked comes from the note and the seat,
 * so both screens show the same (and the server and the browser agree).
 */
export const LINES: Array<[number, string[]]> = [
  // Spot on: 100.
  [100, ["Are you cheating?", "FBI hearing division?", "Show-off"]],
  // Very close: 95 to 99.9.
  [95, ["Smooth operator", "Okay, Mozart", "Your ears went to private school"]],
  // Close: 85 to under 95.
  [85, ["Respectfully, almost", "Close enough for jazz", "Your ears had a good day"]],
  // Decent: 70 to under 85.
  [70, ["Respectable. Barely.", "Not bad for a human", "Points for confidence"]],
  // Off: 50 to under 70.
  [50, ["Off key, but brave", "The vibes were there", "Karaoke-level accuracy"]],
  // Way off: 25 to under 50.
  [25, ["Did you mute the tab?", "That was a guess, wasn't it?", "Not even in the same key"]],
  // Lost: under 25.
  [0, ["Are you deaf or something?", "Different postcode entirely", "That's not a note, that's a cry for help"]],
];
/**
 * `seat` 0 is the host (on the left), 1 the guest; `round` counts from 0; `start` is the match's first note.
 * Round 16, the owner: "never do I wanna see the same message on each person's guess", and "if someone scored
 * within the same range twice in a row, the second time shouldn't have the same message": the line turns one along
 * each round, and the guest's is one along from the host's, so (with three a band) neither rule can break. Where the
 * turning starts comes from the first note, so the first round's lines aren't always the same.
 */
export function offWords(guess: number, target: number, seat: 0 | 1, round: number, start: number): string {
  const s = score(guess, target);
  const lines = LINES.find(([min]) => s >= min)![1];
  return lines[(Math.round(start * 3) + round + seat) % lines.length]!;
}
