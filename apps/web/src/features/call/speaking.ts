"use client";

import { useEffect, useState } from "react";

/**
 * The speaking glow: a tile lights up while sound is actually coming through (your mic, or your partner's sound
 * arriving), measured from the audio itself, like Discord's speaking ring. Measured on this device only; nothing
 * is sent anywhere.
 */

/** How loud a slice of sound is (root mean square, 0 = silence, 1 = full scale). */
export function levelOf(samples: Float32Array): number {
  let sum = 0;
  for (const s of samples) sum += s * s;
  return samples.length ? Math.sqrt(sum / samples.length) : 0;
}

/** Glows as soon as it's loud enough, and keeps glowing through the short gaps between words. */
export class SpeakingDetector {
  private lastLoudAt = -Infinity;
  constructor(
    /** Louder than background noise (a fan, a quiet room), quieter than talking. */
    private readonly threshold = 0.015,
    private readonly holdMs = 400,
  ) {}

  update(level: number, now: number): boolean {
    if (level >= this.threshold) this.lastLoudAt = now;
    return now - this.lastLoudAt <= this.holdMs;
  }
}

const CHECK_EVERY_MS = 100;

/** Whether `stream` has sound right now. Needs the call's audio context (made by your Join click). */
export function useSpeaking(stream: MediaStream | null, audio: AudioContext | null): boolean {
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    if (!stream || !audio || stream.getAudioTracks().length === 0) return;
    let source: MediaStreamAudioSourceNode;
    try {
      source = audio.createMediaStreamSource(stream);
    } catch {
      return; // can't measure this stream: no glow, the call itself is unaffected
    }
    const analyser = audio.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser); // measured only: not connected to the speakers (the <video> plays the sound)
    const data = new Float32Array(analyser.fftSize);
    const detector = new SpeakingDetector();
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(data);
      setSpeaking(detector.update(levelOf(data), performance.now()));
    }, CHECK_EVERY_MS);
    return () => {
      clearInterval(timer);
      source.disconnect();
      setSpeaking(false);
    };
  }, [stream, audio]);

  return speaking && !!stream && !!audio;
}
