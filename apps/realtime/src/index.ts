import {
  CheckRoomRequestSchema,
  CreateRoomRequestSchema,
  LIMITS,
  generateRoomCode,
  isValidDeviceId,
  isValidRoomCode,
  normalizeRoomCode,
} from "@magnolia/shared";
import { newBoothId } from "./stats";
import { brakeFor } from "./brake";
import { clockFor } from "./clock";
import { configured, localTestKeys } from "./config";
import {
  allowedOrigins,
  apiError,
  checkOrigin,
  corsHeaders,
  json,
  readJson,
  toSeconds,
  VISITOR_HEADER,
} from "./http";
import {
  clientIp,
  hashIdentity,
  ipBucket,
  localTesting,
  limiterFor,
  limiterForBucket,
  networkBuckets,
  networkKey,
  type NetworkBucket,
} from "./identity";
import { generateSecret, sha256Hex } from "./keys";
import type { GateResult } from "./limiter";
import { logLimit, type LimitScope } from "./log";
import { siteverifyUrl, verifyTurnstile } from "./turnstile";
import type { GateRule } from "./windows";

export { Limiter } from "./limiter";
export { Room } from "./room";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Public HTTP API (anonymous users, no login), protected in layers, cheapest checks first:
 * the flood limit → origin → settings → request format → Cloudflare's in-memory per-minute limits (#48 P2) → the
 * brake → bot check (create; busy networks) → per-device and per-network limits (IPv6: household, floor and
 * building, #40 P4).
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

    // #44 P5: a flood from one address is refused here, before anything that costs (no counter objects, no storage).
    // (Not for the local automated tests, whose browsers all share 127.0.0.1: see networkKey.)
    if (env.FLOOD && !localTesting(request, env)) {
      // Per address (an IPv6 household's /64), and for IPv6 per /48 too, at 10× (review: rotating /64s).
      const ip = clientIp(request);
      const building = networkBuckets(ip)[2];
      let success = (await env.FLOOD.limit({ key: ipBucket(ip) })).success;
      if (success && building && env.FLOOD_WIDE) {
        success = (await env.FLOOD_WIDE.limit({ key: building.bucket })).success;
      }
      if (!success) {
        logLimit("floodPerAddressPerMinute", "network");
        return apiError("too-many-requests", checkOrigin(request, env), { retryAfterSeconds: 60 });
      }
    }

    const origin = checkOrigin(request, env);
    if (request.method === "OPTIONS") {
      return origin
        ? new Response(null, { status: 204, headers: corsHeaders(origin) })
        : apiError("forbidden-origin", null);
    }
    if (!origin) return apiError("forbidden-origin", null);
    if (!configured(env, url)) return apiError("not-configured", origin);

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
        return checkRoom(
          request,
          env,
          origin,
          code,
          body.data.deviceId,
          body.data.turnstileToken,
          body.data.rejoin === true,
        );
      }
      if (match[2] === "ws" && request.method === "GET") {
        return joinRoom(request, env, origin, code, url.searchParams.get("device"));
      }
    }

    return json({ error: "not-found" }, 404, origin);
  },
} satisfies ExportedHandler<Env>;

type LimiterStub = DurableObjectStub<import("./limiter").Limiter>;
type RoomStub = DurableObjectStub<import("./room").Room>;

/** One level of a network's counters: the network itself, and for IPv6 its floor and building (#40 P4). */
interface Level {
  stub: LimiterStub;
  scale: number;
  scope: LimitScope;
  /** What it's counted by (an IPv4 address or an IPv6 prefix), for Cloudflare's in-memory limits (#48). */
  bucket: string;
}

async function levelsFor(request: Request, env: Env, deviceId: string): Promise<Level[]> {
  return Promise.all(
    networkBuckets(networkKey(request, env, deviceId)).map(async (b) => ({
      stub: await limiterForBucket(env, b.bucket),
      scale: b.scale,
      scope: b.scope,
      bucket: b.bucket,
    })),
  );
}

/** One of Cloudflare's in-memory limits (#44, #48): true if allowed (or if the plan doesn't offer them). */
async function allowed(limit: RateLimit | undefined, key: string): Promise<boolean> {
  return !limit || (await limit.limit({ key })).success;
}

/**
 * #48 P2: code checks and connections without a pass, per network and per IPv6 /48, in Cloudflare's memory, before
 * any counter object is woken (30 a minute; 600 per /48). Null if allowed, else the refusal.
 */
async function checksRefused(
  request: Request,
  env: Env,
  origin: string,
  deviceId: string,
): Promise<Response | null> {
  const buckets: NetworkBucket[] = networkBuckets(networkKey(request, env, deviceId));
  const building = buckets.find((b) => b.scope === "building");
  if (
    (await allowed(env.CHECKS, buckets[0]!.bucket)) &&
    (!building || (await allowed(env.CHECKS_WIDE, building.bucket)))
  ) {
    return null;
  }
  logLimit("codeChecksPerNetworkPerMinute", "network");
  return apiError("too-many-attempts", origin, { retryAfterSeconds: 60 });
}

/**
 * Checks a counter at every level and, if every level allows it, counts it at each. One network (IPv4): one call.
 * IPv6: a look at every level first, so a refusal at the floor or building writes nothing for the household (#48
 * review: counting level by level let rotating /64s write a new household counter on every refused request).
 */
async function gateAll(
  levels: Level[],
  ruleFor: (level: Level) => GateRule,
  botChecked: boolean,
): Promise<{ level: Level; answer: Exclude<GateResult, { ok: true }> } | null> {
  const run = async (count: boolean) => {
    for (const level of levels) {
      const answer = await level.stub.gate(ruleFor(level), botChecked, count);
      if (!("ok" in answer)) return { level, answer };
    }
    return null;
  };
  if (levels.length === 1) return run(true);
  return (await run(false)) ?? (await run(true));
}

/**
 * #48 P1: the bot check said no. Counted in Cloudflare's memory (10 a minute per network, 200 per IPv6 /48), so a
 * made-up answer writes nothing; only a network that goes over gets one "stopped" row, for 10 minutes (while it's
 * stopped, made-up answers are refused without being counted again, and real passes still get through).
 */
async function recordBotFailure(env: Env, levels: Level[]) {
  const household = levels[0]!;
  const building = levels.find((l) => l.scope === "building");
  const over: Level[] = [];
  if (!(await allowed(env.BOT_FAILS, household.bucket))) over.push(household);
  if (building && !(await allowed(env.BOT_FAILS_WIDE, building.bucket))) over.push(building);
  for (const level of over) await level.stub.block("bot-fails", LIMITS.failedBotCheckBlockMs);
}

function verifyHuman(
  env: Env,
  request: Request,
  token: string,
  action: "create" | "join",
): Promise<boolean> {
  const ip = clientIp(request);
  const url = siteverifyUrl(
    env.TURNSTILE_VERIFY_URL,
    env.LOCAL_DEV_IP_LIMITS_PER_DEVICE === "true",
  );
  // (#44 P6: solved on one of our own sites, for this.)
  const hostnames = [...allowedOrigins(env)].flatMap((o) => {
    try {
      return [new URL(o).hostname];
    } catch {
      return [];
    }
  });
  // (Not on your own machine with the test keys: Cloudflare names a placeholder site then; review.)
  const expected = localTestKeys(env, new URL(request.url)) ? undefined : { hostnames, action };
  return verifyTurnstile(env.TURNSTILE_SECRET_KEY, token, ip, url, expected);
}

/**
 * The brake (#40 P5): a refusal while it's on, else null. Joining a booth someone is already in (your partner
 * waiting for you) is a date in progress, so it goes on (review).
 */
async function braked(env: Env, origin: string, code?: string): Promise<Response | null> {
  const ms = await brakeFor(env);
  if (ms <= 0) return null;
  if (code && (await env.ROOMS.get(env.ROOMS.idFromName(code)).occupied())) return null;
  return apiError("busy-today", origin, { retryAfterSeconds: toSeconds(ms) });
}

async function createRoom(request: Request, env: Env, origin: string): Promise<Response> {
  const parsed = CreateRoomRequestSchema.safeParse(await readJson(request));
  if (!parsed.success || !isValidDeviceId(parsed.data.deviceId))
    return apiError("bad-request", origin);
  const { deviceId, turnstileToken, clock: askedClock, stackedRounds: askedRounds } = parsed.data;
  const brake = await braked(env, origin);
  if (brake) return brake;

  const device = await limiterFor(env, "device", deviceId);
  const levels = await levelsFor(request, env, deviceId);
  const rooms = (level: Level): GateRule => ({
    name: "rooms",
    limit: LIMITS.roomsCreatedPerIpPerDay * level.scale,
    windowMs: DAY_MS,
    perMinute: 0,
    challengeBlocks: ["bot-fails"],
  });
  const refusal = (r: NonNullable<Awaited<ReturnType<typeof gateAll>>>) => {
    if ("refused" in r.answer && r.answer.refused === "blocked") {
      logLimit("failedBotChecksPerNetwork", r.level.scope);
      return apiError("too-many-attempts", origin, {
        retryAfterSeconds: toSeconds(r.answer.retryAfterMs),
      });
    }
    logLimit("roomsCreatedPerIpPerDay", r.level.scope);
    const retry = ("retryAfterMs" in r.answer ? r.answer.retryAfterMs : 0) ?? 0;
    return apiError("too-many-rooms", origin, { retryAfterSeconds: toSeconds(retry) });
  };

  // A full network is refused before Turnstile is even asked. One stopped for made-up bot-check answers (#40 P2)
  // still lets a real pass through (a campus, a phone carrier), but its failures aren't counted again (no writes).
  let stoppedFor = 0;
  for (const level of levels) {
    const answer = await level.stub.gate(rooms(level), false, false);
    if ("needsBotCheck" in answer) stoppedFor = Math.max(stoppedFor, answer.retryAfterMs ?? 0);
    else if (!("ok" in answer)) return refusal({ level, answer });
  }
  if (!(await verifyHuman(env, request, turnstileToken, "create"))) {
    if (stoppedFor > 0) {
      logLimit("failedBotChecksPerNetwork", "network");
      return apiError("too-many-attempts", origin, { retryAfterSeconds: toSeconds(stoppedFor) });
    }
    await recordBotFailure(env, levels);
    return apiError("bot-check-failed", origin);
  }

  const byDevice = await device.consume("rooms", LIMITS.roomsCreatedPerDevicePerDay, DAY_MS);
  if (!byDevice.allowed) {
    logLimit("roomsCreatedPerDevicePerDay", "device");
    return apiError("too-many-rooms", origin, {
      retryAfterSeconds: toSeconds(byDevice.retryAfterMs),
    });
  }
  const byNetwork = await gateAll(levels, rooms, true);
  if (byNetwork) {
    await device.refund("rooms"); // the person didn't get a room, so it doesn't count against them
    return refusal(byNetwork);
  }

  // The creator's seat key gets them back into the host seat. The room only ever stores its hash.
  const seatKey = generateSecret();
  const hostKeyHash = await sha256Hex(seatKey);

  // ~1 billion codes, so a collision is very unlikely; retry a few times just in case.
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateRoomCode();
    const room = env.ROOMS.get(env.ROOMS.idFromName(code));
    const boothId = newBoothId();
    // (#75 P4: real speed unless this is a test server on this machine; see clock.ts. #85 P15: and 10 Stacked rounds.)
    const clock = clockFor(request, env, askedClock, Date.now(), askedRounds);
    if (await room.create(LIMITS.defaultMaxParticipants, hostKeyHash, code, boothId, clock)) {
      // The creator just passed the human check: let their first connection in without another one.
      await device.grantJoinPass(code, LIMITS.joinPassMs);
      return json({ code, seatKey, boothId }, 201, origin);
    }
  }
  await device.refund("rooms");
  for (const level of levels) await level.stub.refund("rooms");
  return json({ error: "try-again" }, 503, origin);
}

/** The room's answer for someone coming in, or null when they may (open, or full: the room decides seats). */
async function roomRefusal(
  room: RoomStub,
  status: Awaited<ReturnType<RoomStub["status"]>>,
  origin: string,
  /** Asked for someone without a seat (#48 P6): their wait includes the strangers' hour. */
  visitor = false,
): Promise<Response | null> {
  if (status === "not-found") return apiError("room-not-found", origin);
  if (status === "ended") return apiError("room-ended", origin);
  if (status === "busy") {
    logLimit("roomAwakeMsPerHour", "room");
    return apiError("room-busy", origin, {
      retryAfterSeconds: toSeconds(await room.busyFor({ visitor })),
    });
  }
  return null;
}

/**
 * Shared by /check and /ws without a pass: blocks, then looks the room up, recording a wrong code if it doesn't
 * exist. Returns the room stub when it can be joined, or an error response.
 *
 * Per-network limits go allow → challenge → block (#40 P2): up to 50 checks in 10 minutes need nothing extra,
 * then each needs a passed bot check (asking for one writes nothing), past 200 they're refused, and at most 30 a
 * minute. Every check counts (right, wrong or old codes), so a script can't hammer one known code for free.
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
  /** Already counted in Cloudflare's memory (a connection without a pass, #48 P2). */
  checked = false,
): Promise<{ room: RoomStub; device: LimiterStub } | Response> {
  if (!isValidRoomCode(code)) return apiError("bad-request", origin);
  if (!checked) {
    const refused = await checksRefused(request, env, origin, deviceId);
    if (refused) return refused;
  }
  const brake = await braked(env, origin, code);
  if (brake) return brake;

  const device = await limiterFor(env, "device", deviceId);
  const levels = await levelsFor(request, env, deviceId);
  // Wrong codes are counted per device AND network (#40 P8), in the network's counters, under the device's hash.
  const wrongKey = `wrong-codes:${(await hashIdentity(env.IP_HASH_SALT, "device", deviceId)).slice(0, 32)}`;
  const checks = (level: Level): GateRule => ({
    name: "code-checks",
    limit: LIMITS.codeChecksPerIpHardLimit * level.scale,
    windowMs: LIMITS.codeCheckIpWindowMs,
    perMinute: LIMITS.codeChecksPerNetworkPerMinute * level.scale,
    perDay: LIMITS.codeChecksPerNetworkPerDay * level.scale,
    softAt: LIMITS.codeChecksPerIpBeforeChallenge * level.scale,
    blocks: level === levels[0] ? [wrongKey] : [],
    challengeBlocks: ["bot-fails"],
  });

  let botChecked = false;
  for (;;) {
    const refused = await gateAll(levels, checks, botChecked);
    if (!refused) break;
    const { level, answer } = refused;
    if ("needsBotCheck" in answer) {
      if (botChecked) return apiError("challenge-required", origin); // (a race: counted meanwhile)
      const limit = answer.blockedBy
        ? "failedBotChecksPerNetworkPerMinute"
        : answer.day
          ? "codeChecksPerNetworkPerDay"
          : "codeChecksPerIpBeforeChallenge";
      if (!turnstileToken) {
        logLimit(limit, level.scope);
        return apiError("challenge-required", origin);
      }
      if (!(await verifyHuman(env, request, turnstileToken, "join"))) {
        // A network already stopped: refused, and not counted again (no writes); else counted (#40 P2).
        if (answer.blockedBy) {
          logLimit(limit, level.scope);
          return apiError("too-many-attempts", origin, {
            retryAfterSeconds: toSeconds(answer.retryAfterMs ?? 0),
          });
        }
        await recordBotFailure(env, levels);
        return apiError("challenge-required", origin);
      }
      botChecked = true;
      continue;
    }
    const limit =
      answer.refused === "blocked"
        ? "wrongCodesPerDevice"
        : answer.refused === "minute"
          ? "codeChecksPerNetworkPerMinute"
          : answer.refused === "day"
            ? "codeChecksPerNetworkPerDay"
            : "codeChecksPerIpHardLimit";
    logLimit(limit, limit === "wrongCodesPerDevice" ? "device" : level.scope);
    return apiError("too-many-attempts", origin, {
      retryAfterSeconds: toSeconds(answer.retryAfterMs),
    });
  }

  const room = env.ROOMS.get(env.ROOMS.idFromName(code));
  // (#48 P6: someone without a seat here: the room counts it apart from the couple's own time.)
  const status = await room.status({ visitor: true });
  if (status === "full" && !allowFull) return apiError("room-full", origin);
  // A real code that has been retired: someone with an old link, not a guess, so it isn't counted.
  if (status === "ended" || status === "busy")
    return (await roomRefusal(room, status, origin, true))!;
  if (status === "not-found") {
    const result = await levels[0]!.stub.recordWrongCode(
      {
        limit: LIMITS.wrongCodesPerDevice,
        windowMs: LIMITS.wrongCodeWindowMs,
        blockMs: LIMITS.wrongCodeBlockMs,
      },
      wrongKey,
    );
    if (result.blocked) logLimit("wrongCodesPerDevice", "device");
    return result.blocked
      ? apiError("too-many-attempts", origin, { retryAfterSeconds: toSeconds(result.retryAfterMs) })
      : apiError("room-not-found", origin, { attemptsLeft: result.attemptsLeft });
  }
  return { room, device };
}

/**
 * Someone who has had a seat in this booth (a reload, a reconnect): true if their rejoin pass lets them in. #48 P4:
 * counted in Cloudflare's memory (20 a minute per device per booth), so it writes nothing; past that, a normal check.
 */
async function rejoinPass(
  env: Env,
  device: LimiterStub,
  deviceId: string,
  code: string,
): Promise<boolean> {
  const key = `${(await hashIdentity(env.IP_HASH_SALT, "device", deviceId)).slice(0, 32)}:${code}`;
  if (!(await allowed(env.REJOINS, key))) {
    logLimit("rejoinsPerDevicePerRoom", "device");
    return false;
  }
  return device.hasRejoinPass(code);
}

async function checkRoom(
  request: Request,
  env: Env,
  origin: string,
  code: string,
  deviceId: string,
  turnstileToken?: string,
  /** The website holds a seat key for this booth (#48 P2: only then is a rejoin pass looked up). */
  rejoin = false,
) {
  // Someone who has had a seat in this booth (a reload, the Rejoin card): no counted check needed, and the brake
  // doesn't stop them (a date in progress carries on).
  if (rejoin && isValidRoomCode(code)) {
    const device = await limiterFor(env, "device", deviceId);
    if (await rejoinPass(env, device, deviceId, code)) {
      const room = env.ROOMS.get(env.ROOMS.idFromName(code));
      const refused = await roomRefusal(room, await room.status(), origin);
      return refused ?? json({ status: "open" }, 200, origin); // even if "full": their seat key decides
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
  // Junk (a made-up device ID or a badly formed code) is refused before anything is counted (#40 P3).
  if (!isValidDeviceId(deviceId) || !isValidRoomCode(code)) return apiError("bad-request", origin);

  // Normal path: the website checked this code moments ago, or you're back in your own booth: not counted.
  const device = await limiterFor(env, "device", deviceId);
  if ((await device.useJoinPass(code)) || (await rejoinPass(env, device, deviceId, code))) {
    const room = env.ROOMS.get(env.ROOMS.idFromName(code));
    const refused = await roomRefusal(room, await room.status(), origin);
    return refused ?? room.fetch(withoutVisitorMark(request)); // the room decides seats (incl. "full")
  }

  // No pass: counted against the network (30 a minute in memory, #48 P2; 2,000 a day), then treated like a check. On
  // a busy network this answers challenge-required, so the WebSocket can't be used to guess codes around it.
  const memory = await checksRefused(request, env, origin, deviceId);
  if (memory) return memory;
  const brake = await braked(env, origin, code);
  if (brake) return brake;
  const levels = await levelsFor(request, env, deviceId);
  const refused = await gateAll(
    levels,
    (level) => ({
      name: "connections",
      limit: LIMITS.connectionsPerNetworkPerDay * level.scale,
      windowMs: DAY_MS,
      perMinute: LIMITS.connectionsPerIpPerMinute * level.scale,
    }),
    false,
  );
  if (refused) {
    const { level, answer } = refused;
    const limit =
      "refused" in answer && answer.refused === "window"
        ? "connectionsPerNetworkPerDay"
        : "connectionsPerIpPerMinute";
    logLimit(limit, level.scope);
    // A floor or building over its limit: the website does a code check (with the bot check) instead.
    if (level.scope !== "network") return apiError("challenge-required", origin);
    return apiError("too-many-connections", origin, {
      retryAfterSeconds: toSeconds(("retryAfterMs" in answer ? answer.retryAfterMs : 0) ?? 0),
    });
  }
  const guarded = await guardJoin(request, env, origin, code, deviceId, undefined, true, true);
  if (guarded instanceof Response) return guarded;
  // (#48 P6: the room counts this connection as a visitor's until they sit down with a seat key.)
  const visiting = withoutVisitorMark(request);
  visiting.headers.set(VISITOR_HEADER, "1");
  return guarded.room.fetch(visiting);
}

function withoutVisitorMark(request: Request): Request {
  const copy = new Request(request);
  copy.headers.delete(VISITOR_HEADER);
  return copy;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
}
