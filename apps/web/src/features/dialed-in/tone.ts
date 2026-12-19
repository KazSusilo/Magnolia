// Dialed In's sound (#65 P9), carried over from the mockup (exp/perfect-pitch-mockups, tone.ts, the owner's "tone 1"
// of round 4): made in the browser (Web Audio), one pure note in a soft room, faded in and out gently, its pitch
// gliding as the dial turns. Nothing is recorded or sent. (The mockup's other spaces, never picked, are left out.)

let ctx: AudioContext | null = null;
function audio(): AudioContext {
  ctx ??= new AudioContext();
  return ctx;
}
/** Browsers start sound only after a tap: true once it's allowed (P10). */
export const soundAllowed = () => !!ctx && ctx.state === "running";
export async function allowSound() {
  await audio().resume();
}

/** The soft room (the mockup's "room"): rings on 1.4 s, 28% of it heard, softened above 5 kHz, a 70 ms fade in. */
const ROOM = { seconds: 1.4, wet: 0.28, bright: 5000, attack: 0.07 };
/** A comfortable maximum: the volume slider's 100%. */
const LOUDEST = 0.35;

let echo: AudioBuffer | null = null;
/** The room's echo (made, not recorded): noise fading out over its seconds. Made once. */
function roomEcho(a: AudioContext): AudioBuffer {
  if (echo) return echo;
  const len = Math.floor(a.sampleRate * ROOM.seconds);
  const b = a.createBuffer(2, len, a.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  }
  echo = b;
  return b;
}

export interface Tone {
  setFreq(hz: number): void;
  setVolume(v: number): void;
  stop(): void;
}

const level = (v: number) => Math.max(0, Math.min(1, v)) * LOUDEST;

/** A note at `hz`, at `volume` (0-1 of a comfortable maximum), faded in, in the soft room. */
export function playTone(hz: number, volume: number): Tone {
  const a = audio();
  const now = a.currentTime;
  const osc = a.createOscillator();
  osc.type = "sine";
  osc.frequency.value = hz;
  const env = a.createGain();
  env.gain.setValueAtTime(0, now);
  env.gain.linearRampToValueAtTime(1, now + ROOM.attack);
  osc.connect(env);
  osc.start();
  const master = a.createGain();
  master.gain.value = level(volume);
  // The dry note, and its room.
  const dry = a.createGain();
  dry.gain.value = 1 - ROOM.wet * 0.5;
  env.connect(dry).connect(master);
  const verb = a.createConvolver();
  verb.buffer = roomEcho(a);
  const soft = a.createBiquadFilter();
  soft.type = "lowpass";
  soft.frequency.value = ROOM.bright;
  const wet = a.createGain();
  wet.gain.value = ROOM.wet;
  env.connect(verb).connect(soft).connect(wet).connect(master);
  master.connect(a.destination);
  let stopped = false;
  return {
    setFreq(f) {
      if (!stopped) osc.frequency.setTargetAtTime(f, a.currentTime, 0.015);
    },
    setVolume(v) {
      if (!stopped) master.gain.setTargetAtTime(level(v), a.currentTime, 0.02);
    },
    stop() {
      if (stopped) return;
      stopped = true;
      const t = a.currentTime;
      env.gain.cancelScheduledValues(t);
      env.gain.setValueAtTime(env.gain.value, t);
      env.gain.setTargetAtTime(0, t, 0.06);
      osc.stop(t + 0.5);
      // (The room rings on after the note, then it's let go.)
      setTimeout(() => master.disconnect(), (ROOM.seconds + 1) * 1000);
    },
  };
}

/** The volume (P10): one for every sound in the game, quiet to begin with, kept in this browser. */
export const VOLUME_KEY = "magnolia:dialed-in:volume";
export const DEFAULT_VOLUME = 0.25;
export function keptVolume(): number {
  try {
    const v = Number(localStorage.getItem(VOLUME_KEY) ?? "x");
    return Number.isFinite(v) && v >= 0 && v <= 1 ? v : DEFAULT_VOLUME;
  } catch {
    return DEFAULT_VOLUME;
  }
}
export function keepVolume(v: number) {
  try {
    localStorage.setItem(VOLUME_KEY, String(v));
  } catch {
    // (Storage blocked: kept for this visit only.)
  }
}
