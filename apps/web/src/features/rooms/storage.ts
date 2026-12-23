import { LIMITS, generateDeviceId, isValidDeviceId, isValidRoomCode } from "@magnolia/shared";
import { useSyncExternalStore } from "react";

/**
 * What this browser remembers about rooms (localStorage only, never sent anywhere except as noted):
 * - a random device ID, used by the server only to count limits per device (it identifies nothing else);
 * - each room's seat key, sent only in that room's `hello` so you get your own seat back after a drop;
 * - the most recent room, for the "Rejoin your room" card.
 * Seat keys are forgotten after 30 minutes away from the room (renewed while you're in it).
 */
const DEVICE_KEY = "magnolia:deviceId";
const SEAT_PREFIX = "magnolia:seat:";
const RECENT_KEY = "magnolia:recentRoom";

interface Saved {
  key: string;
  savedAt: number;
}

/**
 * Used only when the browser blocks storage (some privacy settings, in-app browsers): seat keys still work
 * for this visit, so the creator is still the host; they just aren't remembered after closing the tab.
 */
const memory = new Map<string, string>();

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null; // storage blocked
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    if (value === null) memory.delete(key);
    else memory.set(key, value);
  }
}

let memoryDeviceId: string | null = null;

/** This browser's device ID (created on first use). */
export function getDeviceId(): string {
  const stored = read(DEVICE_KEY);
  if (isValidDeviceId(stored)) return stored;
  const id = memoryDeviceId ?? generateDeviceId();
  memoryDeviceId = id;
  write(DEVICE_KEY, id);
  return id;
}

const expired = (savedAt: number, now: number) => now - savedAt > LIMITS.seatKeyIdleMs;

/** The seat key saved for this room, if it hasn't expired. */
export function getSeatKey(code: string, now = Date.now()): string | null {
  const raw = read(SEAT_PREFIX + code);
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw) as Partial<Saved>;
    if (typeof saved.key !== "string" || typeof saved.savedAt !== "number") throw new Error();
    if (expired(saved.savedAt, now)) throw new Error();
    return saved.key;
  } catch {
    write(SEAT_PREFIX + code, null);
    return null;
  }
}

/** Remembers your seat key for this room, and this room as your most recent one. */
export function saveSeatKey(code: string, key: string, now = Date.now()) {
  write(SEAT_PREFIX + code, JSON.stringify({ key, savedAt: now } satisfies Saved));
  write(RECENT_KEY, JSON.stringify({ code, savedAt: now }));
  notify();
}

/** Deletes every expired seat key (so a shared computer doesn't keep a list of old booth codes). */
export function sweepExpiredSeatKeys(now = Date.now()) {
  let keys: string[];
  try {
    keys = Object.keys(localStorage);
  } catch {
    keys = [...memory.keys()];
  }
  for (const k of keys) if (k.startsWith(SEAT_PREFIX)) getSeatKey(k.slice(SEAT_PREFIX.length), now);
}

/** "Still here": renews this room's seat key so it doesn't expire while you're in the room. */
export function touchSeatKey(code: string, now = Date.now()) {
  const key = getSeatKey(code, now);
  if (key) write(SEAT_PREFIX + code, JSON.stringify({ key, savedAt: now } satisfies Saved));
}

/** Forgets this room (you left it, or it no longer exists). */
export function forgetRoom(code: string) {
  write(SEAT_PREFIX + code, null);
  if (readRecent()?.code === code) write(RECENT_KEY, null);
  notify();
}

/** Hides the "Rejoin" card without forgetting the seat key. */
export function dismissRecentRoom() {
  write(RECENT_KEY, null);
  notify();
}

function readRecent(): { code: string; savedAt: number } | null {
  const raw = read(RECENT_KEY);
  if (!raw) return null;
  try {
    const recent = JSON.parse(raw) as { code?: unknown; savedAt?: unknown };
    if (typeof recent.code !== "string" || !isValidRoomCode(recent.code)) return null;
    if (typeof recent.savedAt !== "number") return null;
    return { code: recent.code, savedAt: recent.savedAt };
  } catch {
    return null;
  }
}

/**
 * The most recent room to offer "Rejoin" for: you still hold its seat key, and you were in it within the last
 * 5 minutes (an empty booth closes after 5, so older ones have probably closed).
 */
export function recentRoomCode(now = Date.now()): string | null {
  const recent = readRecent();
  if (!recent || !getSeatKey(recent.code, now)) return null;
  const lastIn = seatSavedAt(recent.code);
  if (lastIn === null || now - lastIn > LIMITS.rejoinCardMs) return null;
  return recent.code;
}

function seatSavedAt(code: string): number | null {
  try {
    const saved = JSON.parse(read(SEAT_PREFIX + code) ?? "null") as Partial<Saved> | null;
    return typeof saved?.savedAt === "number" ? saved.savedAt : null;
  } catch {
    return null;
  }
}

/**
 * #80 P10: tidies Doodle's copies on this device (rooms with no seat key here any more, or older than 8 hours). Loaded
 * only when needed (it reads seat keys from this file, so it can't be imported here directly).
 */
export function sweepDoodleCopies() {
  void import("@/features/doodle/copy").then((m) => m.sweepDoodleCopiesOnVisit()).catch(() => {});
}

const listeners = new Set<() => void>();
function notify() {
  listeners.forEach((fn) => fn());
}
function subscribe(onChange: () => void) {
  sweepExpiredSeatKeys(); // tidy up whenever the lobby (or anything showing Rejoin) opens
  sweepDoodleCopies(); // (#80: and Doodle's copies with them)
  listeners.add(onChange);
  const onStorage = (event: StorageEvent) => {
    if (event.key === RECENT_KEY || event.key?.startsWith(SEAT_PREFIX)) onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onStorage);
  };
}

/** The room to offer "Rejoin" for (null on the server and when there's none). */
export function useRecentRoom(): string | null {
  return useSyncExternalStore(
    subscribe,
    () => recentRoomCode(),
    () => null,
  );
}
