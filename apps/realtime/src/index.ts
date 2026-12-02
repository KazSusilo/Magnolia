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
import { clientIp, limiterFor } from "./identity";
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
        return checkRoom(request, env, origin, code, body.data.deviceId);
      }
      if (match[2] === "ws" && request.method === "GET") {
        return joinRoom(request, env, origin, code, url.searchParams.get("device"));
      }
    }

    return json({ error: "not-found" }, 404, origin);
  },
} satisfies ExportedHandler<Env>;

async function createRoom(request: Request, env: Env, origin: string): Promise<Response> {
  const parsed = CreateRoomRequestSchema.safeParse(await readJson(request));
  if (!parsed.success || !isValidDeviceId(parsed.data.deviceId))
    return apiError("bad-request", origin);
  const { deviceId, turnstileToken } = parsed.data;
  const ip = clientIp(request);

  // Bot check first, so scripts are refused before they touch anyone's counters.
  if (!(await verifyTurnstile(env.TURNSTILE_SECRET_KEY, turnstileToken, ip))) {
    return apiError("bot-check-failed", origin);
  }

  const device = await limiterFor(env, "device", deviceId);
  const byDevice = await device.consume("rooms", LIMITS.roomsCreatedPerDevicePerDay, DAY_MS);
  if (!byDevice.allowed) {
    return apiError("too-many-rooms", origin, {
      retryAfterSeconds: toSeconds(byDevice.retryAfterMs),
    });
  }
  const byIp = await (
    await limiterFor(env, "ip", ip)
  ).consume("rooms", LIMITS.roomsCreatedPerIpPerDay, DAY_MS);
  if (!byIp.allowed) {
    return apiError("too-many-rooms", origin, { retryAfterSeconds: toSeconds(byIp.retryAfterMs) });
  }

  // ~1 billion codes, so a collision is very unlikely; retry a few times just in case.
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateRoomCode();
    const room = env.ROOMS.get(env.ROOMS.idFromName(code));
    if (await room.create(LIMITS.defaultMaxParticipants)) return json({ code }, 201, origin);
  }
  return json({ error: "try-again" }, 503, origin);
}

/**
 * Shared by /check and /ws: blocks, then looks the room up, recording a wrong code if it doesn't exist.
 * Returns the room stub when it can be joined, or an error response.
 */
async function guardJoin(
  request: Request,
  env: Env,
  origin: string,
  code: string,
  deviceId: string,
): Promise<{ room: DurableObjectStub<import("./room").Room> } | Response> {
  if (!isValidRoomCode(code)) return apiError("bad-request", origin);

  const ip = clientIp(request);
  const device = await limiterFor(env, "device", deviceId);
  const ipLimiter = await limiterFor(env, "ip", ip);

  // A correct code is still refused while blocked, so blocking can't be bypassed.
  const blocked = await device.codeBlockedFor();
  if (blocked > 0)
    return apiError("too-many-attempts", origin, { retryAfterSeconds: toSeconds(blocked) });
  // Reserve this attempt against the IP's wrong-code budget BEFORE looking the room up, in one atomic
  // step, so a burst of simultaneous guesses can't all slip past the check before any of them is
  // counted. The reservation is given back if the code turns out to be a real room.
  const reserved = await ipLimiter.consume(
    "wrong-codes",
    LIMITS.wrongCodesPerIpPerWindow,
    LIMITS.wrongCodeIpWindowMs,
  );
  if (!reserved.allowed) {
    return apiError("too-many-attempts", origin, {
      retryAfterSeconds: toSeconds(reserved.retryAfterMs),
    });
  }

  const room = env.ROOMS.get(env.ROOMS.idFromName(code));
  const status = await room.status();
  if (status !== "not-found") await ipLimiter.refund("wrong-codes");
  if (status === "full") return apiError("room-full", origin);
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
  return { room };
}

async function checkRoom(
  request: Request,
  env: Env,
  origin: string,
  code: string,
  deviceId: string,
) {
  const guarded = await guardJoin(request, env, origin, code, deviceId);
  return guarded instanceof Response ? guarded : json({ status: "open" }, 200, origin);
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
    await limiterFor(env, "ip", clientIp(request))
  ).consume("connections", LIMITS.connectionsPerIpPerMinute, MINUTE_MS);
  if (!connections.allowed) {
    return apiError("too-many-connections", origin, {
      retryAfterSeconds: toSeconds(connections.retryAfterMs),
    });
  }

  const guarded = await guardJoin(request, env, origin, code, deviceId);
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
