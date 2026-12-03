import {
  CheckRoomRequestSchema,
  CreateRoomRequestSchema,
  LIMITS,
  generateRoomCode,
  isValidDeviceId,
  isValidRoomCode,
  normalizeRoomCode,
} from "@magnolia/shared";
import { apiError, checkOrigin, corsHeaders, json, readJson, toSeconds } from "./http";
import { clientIp, limiterFor, networkKey } from "./identity";
import { generateSecret, sha256Hex } from "./keys";
import { verifyTurnstile } from "./turnstile";

export { Limiter } from "./limiter";
export { Room } from "./room";

const DAY_MS = 24 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

/**
 * Public HTTP API (anonymous users, no login), protected in layers, cheapest checks first:
 * origin → request format → bot check (create only) → per-device limits → per-IP backstop.
 *
 *   GET  /health               liveness
 *   POST /rooms                create a room
 *   POST /rooms/:code/check    is this code joinable? (counts wrong codes)
 *   GET  /rooms/:code/ws       join the room (WebSocket)
 */
export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/health") return json({ ok: true }, 200);

    const origin = checkOrigin(request, env);
    if (request.method === "OPTIONS") {
      return origin
        ? new Response(null, { status: 204, headers: corsHeaders(origin) })
        : apiError("forbidden-origin", null);
    }
    if (!origin) return apiError("forbidden-origin", null);
    if (!env.IP_HASH_SALT || !env.TURNSTILE_SECRET_KEY) return apiError("not-configured", origin);

    if (url.pathname === "/rooms" && request.method === "POST") {
      return createRoom(request, env, origin);
    }

    const match = url.pathname.match(/^\/rooms\/([^/]{1,32})\/(check|ws)$/);
    if (match?.[1] && match[2]) {
      const code = normalizeRoomCode(safeDecode(match[1]));
      if (match[2] === "check" && request.method === "POST") {
        const body = CheckRoomRequestSchema.safeParse(await readJson(request));
        if (!body.success || !isValidDeviceId(body.data.deviceId))
          return apiError("bad-request", origin);
        return checkRoom(request, env, origin, code, body.data.deviceId, body.data.turnstileToken);
      }
      if (match[2] === "ws" && request.method === "GET") {
        return joinRoom(request, env, origin, code, url.searchParams.get("device"));
      }
    }

    return json({ error: "not-found" }, 404, origin);
  },
} satisfies ExportedHandler<Env>;

type LimiterStub = DurableObjectStub<import("./limiter").Limiter>;

/**
 * Verifies a Turnstile token, but stops calling Turnstile at all once this network has failed too many
 * checks (failed checks would otherwise be free for an attacker while costing us requests).
 */
async function verifyHuman(
  env: Env,
  ipLimiter: LimiterStub,
  token: string,
  ip: string,
): Promise<"ok" | "failed" | { tooMany: number }> {
  // Only failures are counted (and only after they happen), so lots of real people passing the check at
  // the same moment on a busy network are never slowed down. This caps cost over time, not exact bursts.
  if (await ipLimiter.isFull("bot-fails", LIMITS.failedBotChecksPerIp)) {
    return { tooMany: LIMITS.failedBotCheckWindowMs };
  }
  if (await verifyTurnstile(env.TURNSTILE_SECRET_KEY, token, ip)) return "ok";
  await ipLimiter.consume("bot-fails", LIMITS.failedBotChecksPerIp, LIMITS.failedBotCheckWindowMs);
  return "failed";
}

async function createRoom(request: Request, env: Env, origin: string): Promise<Response> {
  const parsed = CreateRoomRequestSchema.safeParse(await readJson(request));
  if (!parsed.success || !isValidDeviceId(parsed.data.deviceId))
    return apiError("bad-request", origin);
  const { deviceId, turnstileToken } = parsed.data;
  const ip = clientIp(request);
  const ipLimiter = await limiterFor(env, "ip", networkKey(request, env, deviceId));

  // Bot check first, so scripts are refused before they touch anyone's room counters.
  const human = await verifyHuman(env, ipLimiter, turnstileToken, ip);
  if (human === "failed") return apiError("bot-check-failed", origin);
  if (human !== "ok") {
    return apiError("too-many-attempts", origin, { retryAfterSeconds: toSeconds(human.tooMany) });
  }

  const device = await limiterFor(env, "device", deviceId);
  const byDevice = await device.consume("rooms", LIMITS.roomsCreatedPerDevicePerDay, DAY_MS);
  if (!byDevice.allowed) {
    return apiError("too-many-rooms", origin, {
      retryAfterSeconds: toSeconds(byDevice.retryAfterMs),
    });
  }
  const byIp = await ipLimiter.consume("rooms", LIMITS.roomsCreatedPerIpPerDay, DAY_MS);
  if (!byIp.allowed) {
    await device.refund("rooms"); // the person didn't get a room, so it doesn't count against them
    return apiError("too-many-rooms", origin, { retryAfterSeconds: toSeconds(byIp.retryAfterMs) });
  }

  // The creator's seat key gets them back into the host seat. The room only ever stores its hash.
  const seatKey = generateSecret();
  const hostKeyHash = await sha256Hex(seatKey);

  // ~1 billion codes, so a collision is very unlikely; retry a few times just in case.
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateRoomCode();
    const room = env.ROOMS.get(env.ROOMS.idFromName(code));
    if (await room.create(LIMITS.defaultMaxParticipants, hostKeyHash, {}, code)) {
      // The creator just passed the human check: let their first connection in without another one.
      await device.grantJoinPass(code, LIMITS.joinPassMs);
      return json({ code, seatKey }, 201, origin);
    }
  }
  await device.refund("rooms");
  await ipLimiter.refund("rooms");
  return json({ error: "try-again" }, 503, origin);
}

type RoomStub = DurableObjectStub<import("./room").Room>;

/**
 * Shared by /check and /ws: blocks, then looks the room up, recording a wrong code if it doesn't exist.
 * Returns the room stub when it can be joined, or an error response.
 *
 * Per-IP limits go allow → challenge → block: the first `codeChecksPerIpBeforeChallenge` checks in a
 * window need nothing extra, then each attempt needs a valid Turnstile token (so busy shared networks keep
 * working while scripts are stopped), and past `codeChecksPerIpHardLimit` checks are refused. Every check
 * counts (right, wrong or old codes), so a script can't hammer one known code for free.
 */
async function guardJoin(
  request: Request,
  env: Env,
  origin: string,
  code: string,
  deviceId: string,
  turnstileToken?: string,
  /** WebSocket joins let the room decide "full": a returning host (with their key) may still get in. */
  allowFull = false,
): Promise<{ room: RoomStub; device: LimiterStub } | Response> {
  if (!isValidRoomCode(code)) return apiError("bad-request", origin);

  const ip = clientIp(request);
  const device = await limiterFor(env, "device", deviceId);
  const ipLimiter = await limiterFor(env, "ip", networkKey(request, env, deviceId));

  // A correct code is still refused while blocked, so blocking can't be bypassed.
  const blocked = await device.codeBlockedFor();
  if (blocked > 0)
    return apiError("too-many-attempts", origin, { retryAfterSeconds: toSeconds(blocked) });

  // Count this check against the network's budget BEFORE looking the room up, in one atomic step, so a
  // burst of simultaneous checks can't all slip past before any of them is counted. Only a failed challenge
  // gives it back.
  const reserved = await ipLimiter.consume(
    "code-checks",
    LIMITS.codeChecksPerIpHardLimit,
    LIMITS.codeCheckIpWindowMs,
  );
  if (!reserved.allowed) {
    return apiError("too-many-attempts", origin, {
      retryAfterSeconds: toSeconds(reserved.retryAfterMs),
    });
  }
  const attemptsThisWindow = LIMITS.codeChecksPerIpHardLimit - reserved.remaining;
  if (attemptsThisWindow > LIMITS.codeChecksPerIpBeforeChallenge) {
    const human = turnstileToken ? await verifyHuman(env, ipLimiter, turnstileToken, ip) : "failed";
    if (human !== "ok") {
      await ipLimiter.refund("code-checks"); // a failed challenge doesn't use up the network's budget
      return typeof human === "object"
        ? apiError("too-many-attempts", origin, { retryAfterSeconds: toSeconds(human.tooMany) })
        : apiError("challenge-required", origin);
    }
  }

  const room = env.ROOMS.get(env.ROOMS.idFromName(code));
  const status = await room.status();
  if (status === "full" && !allowFull) return apiError("room-full", origin);
  // A real code that has been retired: someone with an old link, not a guess, so it isn't counted.
  if (status === "refreshed") return apiError("room-refreshed", origin);
  if (status === "ended") return apiError("room-ended", origin);
  if (status === "not-found") {
    const result = await device.recordWrongCode({
      limit: LIMITS.wrongCodesPerDevice,
      windowMs: LIMITS.wrongCodeWindowMs,
      blockMs: LIMITS.wrongCodeBlockMs,
    });
    return result.blocked
      ? apiError("too-many-attempts", origin, { retryAfterSeconds: toSeconds(result.retryAfterMs) })
      : apiError("room-not-found", origin, { attemptsLeft: result.attemptsLeft });
  }
  return { room, device };
}

async function checkRoom(
  request: Request,
  env: Env,
  origin: string,
  code: string,
  deviceId: string,
  turnstileToken?: string,
) {
  // Someone who has had a seat in this booth (a reload, the Rejoin card): no counted check needed.
  if (isValidRoomCode(code)) {
    const device = await limiterFor(env, "device", deviceId);
    if (
      (await device.useRejoinPass(code, LIMITS.rejoinsPerDevicePerRoom, LIMITS.rejoinWindowMs)) ===
      "ok"
    ) {
      const status = await env.ROOMS.get(env.ROOMS.idFromName(code)).status();
      if (status === "refreshed") return apiError("room-refreshed", origin);
      if (status === "ended") return apiError("room-ended", origin);
      if (status === "not-found") return apiError("room-not-found", origin);
      return json({ status: "open" }, 200, origin); // even if "full": their seat key decides
    }
  }
  const guarded = await guardJoin(request, env, origin, code, deviceId, turnstileToken);
  if (guarded instanceof Response) return guarded;
  // The WebSocket join that follows won't be counted or challenged again.
  await guarded.device.grantJoinPass(code, LIMITS.joinPassMs);
  return json({ status: "open" }, 200, origin);
}

async function joinRoom(
  request: Request,
  env: Env,
  origin: string,
  code: string,
  deviceId: string | null,
): Promise<Response> {
  if (request.headers.get("Upgrade") !== "websocket") {
    return new Response("Expected a WebSocket upgrade", { status: 426 });
  }
  if (!isValidDeviceId(deviceId)) return apiError("bad-request", origin);

  const connections = await (
    await limiterFor(env, "ip", networkKey(request, env, deviceId))
  ).consume("connections", LIMITS.connectionsPerIpPerMinute, MINUTE_MS);
  if (!connections.allowed) {
    return apiError("too-many-connections", origin, {
      retryAfterSeconds: toSeconds(connections.retryAfterMs),
    });
  }

  if (!isValidRoomCode(code)) return apiError("bad-request", origin);

  // Normal path: the website checked this code moments ago, so use that pass instead of counting again.
  const device = await limiterFor(env, "device", deviceId);
  const admitted =
    (await device.useJoinPass(code)) ||
    (await device.useRejoinPass(code, LIMITS.rejoinsPerDevicePerRoom, LIMITS.rejoinWindowMs)) ===
      "ok";
  if (admitted) {
    const room = env.ROOMS.get(env.ROOMS.idFromName(code));
    const status = await room.status();
    if (status === "not-found") return apiError("room-not-found", origin); // gone since the check
    if (status === "refreshed") return apiError("room-refreshed", origin);
    if (status === "ended") return apiError("room-ended", origin);
    return room.fetch(request); // the room decides seats (incl. "full")
  }

  // No pass: treat it like a check. On a busy network this answers challenge-required, so the WebSocket
  // can't be used to guess codes around the challenge.
  const guarded = await guardJoin(request, env, origin, code, deviceId, undefined, true);
  if (guarded instanceof Response) return guarded;
  return guarded.room.fetch(request);
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
}
