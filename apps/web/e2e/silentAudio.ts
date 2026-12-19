import type { BrowserContext } from "@playwright/test";

/**
 * #65: Dialed In plays notes (Web Audio). In these tests nothing may reach the computer's speakers or headphones:
 * Chrome and Firefox are muted by the config, but Safari (WebKit) has no mute, so every page gets a silent stand-in
 * for AudioContext that never opens a sound device. (The real sound engine is tested by tone.test.ts.)
 */
const SILENT = `(() => {
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  const node = (extra) => Object.assign({ connect(n) { return n; }, disconnect() {} }, extra);
  class SilentAudioContext {
    constructor() { this.state = "suspended"; this.currentTime = 0; this.sampleRate = 44100; this.destination = node({}); }
    async resume() { this.state = "running"; }
    async close() { this.state = "closed"; }
    createOscillator() { return node({ type: "sine", frequency: param(), start() {}, stop() {} }); }
    createGain() { return node({ gain: param() }); }
    createConvolver() { return node({ buffer: null }); }
    createBiquadFilter() { return node({ type: "lowpass", frequency: param() }); }
    createBuffer(channels, length) { const d = Array.from({ length: channels }, () => new Float32Array(length)); return { getChannelData: (c) => d[c] }; }
  }
  Object.defineProperty(window, "AudioContext", { value: SilentAudioContext, configurable: true, writable: true });
  Object.defineProperty(window, "webkitAudioContext", { value: SilentAudioContext, configurable: true, writable: true });
  window.__magnoliaSilentAudio = true;
})();`;

export async function silence(context: BrowserContext) {
  await context.addInitScript(SILENT);
}
