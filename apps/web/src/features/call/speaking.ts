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

/**
 * The loudest short stretch (10 ms) of a slice. A quick sound in a mostly quiet slice still counts at its real
 * loudness instead of being watered down by the silence around it.
 */
export function loudestLevel(samples: Float32Array, chunk = 480): number {
  let loudest = 0;
  for (let i = 0; i < samples.length; i += chunk) {
    loudest = Math.max(loudest, levelOf(samples.subarray(i, i + chunk)));
  }
  return loudest;
}

export const CHECK_EVERY_MS = 100;
/**
 * How much sound each check looks at: ~170 ms, longer than the gap between checks, so nothing falls in between
 * (looking at only the latest ~10 ms could keep missing short, regular sounds: found by Chrome's test mic, which
 * beeps for 20 ms every 500 ms, in step with the checks).
 */
export const ANALYSER_SIZE = 8192;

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
    analyser.fftSize = ANALYSER_SIZE;
    source.connect(analyser); // measured only: not connected to the speakers (the <video> plays the sound)
    const data = new Float32Array(analyser.fftSize);
    const detector = new SpeakingDetector();
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(data);
      setSpeaking(detector.update(loudestLevel(data), performance.now()));
    }, CHECK_EVERY_MS);
    return () => {
      clearInterval(timer);
      source.disconnect();
      setSpeaking(false);
    };
  }, [stream, audio]);

  return speaking && !!stream && !!audio;
}
