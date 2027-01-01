import {
  ApiErrorSchema,
  CheckRoomResponseSchema,
  CreateRoomResponseSchema,
  type ApiErrorCode,
  type CheckRoomRequest,
  type CreateRoomRequest,
} from "@magnolia/shared";
import { config, isConfigured } from "@/lib/config";
import { askedClock, askedStackedRounds } from "./gameClock";
import { getDeviceId, getSeatKey } from "./storage";

/** Why a request didn't work. `unreachable` = no answer (offline, server down); `unknown` = odd answer. */
export type RoomProblem = ApiErrorCode | "unreachable" | "unknown";

export interface Failure {
  ok: false;
  problem: RoomProblem;
  /** Wrong codes this device can still try (only for room-not-found). */
  attemptsLeft?: number;
  /** Seconds until it's allowed again (rate limits). */
  retryAfterSeconds?: number;
}

export type CreateResult = { ok: true; code: string; seatKey: string; boothId?: string } | Failure;
export type CheckResult = { ok: true } | Failure;

const TIMEOUT_MS = 10_000;

/**
 * Rooms this tab was just let into (created, or checked OK). The server gave this device a 2-minute join
 * pass for each, so the room page can connect straight away instead of checking again (which, on a busy
 * network, would ask for a second human check). In memory only, and used once.
 */
const passes = new Map<string, number>();
const PASS_MS = 90_000; // a little under the server's 2 minutes

export function takeJoinPass(code: string, now = Date.now()): boolean {
  const at = passes.get(code);
  passes.delete(code);
  return at !== undefined && now - at < PASS_MS;
}

async function post(
  path: string,
  body: unknown,
): Promise<{ status: number; json: unknown } | Failure> {
  if (!isConfigured()) return { ok: false, problem: "not-configured" };
  try {
    const res = await fetch(`${config.realtimeUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      // not JSON
    }
    return { status: res.status, json };
  } catch {
    return { ok: false, problem: "unreachable" };
  }
}

function failure(json: unknown): Failure {
  const parsed = ApiErrorSchema.safeParse(json);
  if (!parsed.success) return { ok: false, problem: "unknown" };
  const { error, attemptsLeft, retryAfterSeconds } = parsed.data;
  return { ok: false, problem: error, attemptsLeft, retryAfterSeconds };
}

/** Asks the realtime server for a new room. Needs a fresh Turnstile token (each token works once). */
export async function createRoom(turnstileToken: string): Promise<CreateResult> {
  // (#75 P3: the browser tests' ask for a fast room; only ever from their own build.)
  const clock = askedClock();
  // (#85 P15: and for the 2-round Stacked game; the same.)
  const stackedRounds = askedStackedRounds();
  const body: CreateRoomRequest = {
    deviceId: getDeviceId(),
    turnstileToken,
    ...(clock !== undefined ? { clock } : {}),
    ...(stackedRounds !== undefined ? { stackedRounds } : {}),
  };
  const res = await post("/rooms", body);
  if ("ok" in res) return res;
  if (res.status === 201) {
    const parsed = CreateRoomResponseSchema.safeParse(res.json);
    if (!parsed.success) return { ok: false, problem: "unknown" };
    passes.set(parsed.data.code, Date.now());
    return {
      ok: true,
      code: parsed.data.code,
      seatKey: parsed.data.seatKey,
      ...(parsed.data.boothId ? { boothId: parsed.data.boothId } : {}),
    };
  }
  return failure(res.json);
}

/**
 * "Can I join this code?" A yes also gives this device a 2-minute pass for joining that room. A Turnstile
 * token is only needed after the server answered `challenge-required` (a busy shared network).
 */
export async function checkRoom(code: string, turnstileToken?: string): Promise<CheckResult> {
  const body: CheckRoomRequest = {
    deviceId: getDeviceId(),
    ...(turnstileToken ? { turnstileToken } : {}),
    // (#48 P2: only then does the server look for this device's rejoin pass.)
    ...(getSeatKey(code) !== null ? { rejoin: true } : {}),
  };
  const res = await post(`/rooms/${encodeURIComponent(code)}/check`, body);
  if ("ok" in res) return res;
  if (res.status === 200 && CheckRoomResponseSchema.safeParse(res.json).success) {
    passes.set(code, Date.now());
    return { ok: true };
  }
  return failure(res.json);
}

/** Plain-English message for a problem (shared by the pop-ups and the room page). */
export function problemMessage(f: Pick<Failure, "problem" | "attemptsLeft" | "retryAfterSeconds">) {
  const wait = f.retryAfterSeconds ? ` Try again in ${formatWait(f.retryAfterSeconds)}.` : "";
  switch (f.problem) {
    case "room-not-found": {
      const left =
        f.attemptsLeft !== undefined && f.attemptsLeft <= 3
          ? ` (${f.attemptsLeft} ${f.attemptsLeft === 1 ? "try" : "tries"} left)`
          : "";
      return `No room with that code, check with your partner${left}`;
    }
    case "room-ended":
      return "This room has ended. Start a new one to keep going.";
    case "room-full":
      return "This room is already full.";
    case "too-many-attempts":
      return `Too many tries.${wait || " Try again later."}`;
    case "too-many-rooms":
      return `You've made a lot of rooms today.${wait || " Try again later."}`;
    case "too-many-connections":
      return `Too many connection attempts.${wait || " Please wait a moment."}`;
    case "bot-check-failed":
      return "We couldn't confirm you're a person. Please try again.";
    case "challenge-required":
      return "Lots of people on your network are using Magnolia. Please confirm you're a person.";
    case "unreachable":
      return "Can't reach Magnolia right now. Check your connection and try again.";
    case "not-configured":
      return "Rooms aren't set up on this site yet.";
    case "too-many-requests":
      return `Too many requests.${wait || " Please wait a minute."}`;
    case "room-busy":
      return `This room has been very busy. Please come back ${
        f.retryAfterSeconds ? `in ${formatWait(f.retryAfterSeconds)}` : "later"
      }.`;
    case "busy-today": {
      // (#40 P5) until 00:00 UTC, shown in your own time.
      if (!f.retryAfterSeconds) return "Magnolia is very busy today. Please try again later.";
      const at = new Date(Date.now() + f.retryAfterSeconds * 1000).toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      });
      return `Magnolia is very busy today. Please try again after ${at}.`;
    }
    default:
      return "Something went wrong. Please try again.";
  }
}

/** 42 → "42 seconds", 900 → "15 minutes", 7200 → "2 hours". */
export function formatWait(seconds: number): string {
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"}`;
  if (seconds < 60) return plural(seconds, "second");
  if (seconds < 3600) return plural(Math.ceil(seconds / 60), "minute");
  return plural(Math.ceil(seconds / 3600), "hour");
}
