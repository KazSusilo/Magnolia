import type { ApiError, ApiErrorCode } from "@magnolia/shared";

/** Origins (websites) allowed to call the browser-facing endpoints, from the ALLOWED_ORIGINS setting. */
export function allowedOrigins(env: Env): Set<string> {
  return new Set(
    (env.ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((o) => o.trim())
      .filter(Boolean),
  );
}

/** The request's Origin if it's on the allow list, otherwise null (missing origins are refused too). */
export function checkOrigin(request: Request, env: Env): string | null {
  const origin = request.headers.get("Origin");
  return origin && allowedOrigins(env).has(origin) ? origin : null;
}

export function corsHeaders(origin: string): HeadersInit {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

const SECURITY_HEADERS: HeadersInit = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

export function json(body: unknown, status: number, origin?: string | null): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...SECURITY_HEADERS,
      ...(origin ? corsHeaders(origin) : {}),
    },
  });
}

const STATUS: Record<ApiErrorCode, number> = {
  "bad-request": 400,
  "forbidden-origin": 403,
  "bot-check-failed": 403,
  "challenge-required": 403,
  "room-not-found": 404,
  "room-refreshed": 410,
  "room-ended": 410,
  "room-full": 409,
  "too-many-rooms": 429,
  "too-many-attempts": 429,
  "too-many-connections": 429,
  "not-configured": 503,
};

const MESSAGES: Record<ApiErrorCode, string> = {
  "bad-request": "That request doesn't look right.",
  "forbidden-origin": "This site isn't allowed to use Magnolia's server.",
  "bot-check-failed": "We couldn't verify you're a person. Please try again.",
  "challenge-required":
    "Lots of people on your network are using Magnolia. Please confirm you're a person.",
  "room-not-found": "No booth with that code.",
  "room-refreshed": "The host refreshed this booth. Ask them for the new code.",
  "room-ended": "This booth has ended.",
  "room-full": "This booth is already full.",
  "too-many-rooms": "You've made a lot of booths today. Please try again later.",
  "too-many-attempts": "Too many wrong codes. Please try again later.",
  "too-many-connections": "Too many connection attempts. Please wait a moment.",
  "not-configured": "The server isn't set up correctly.",
};

export function apiError(
  error: ApiErrorCode,
  origin: string | null,
  extra: Pick<ApiError, "attemptsLeft" | "retryAfterSeconds"> = {},
): Response {
  const body: ApiError = { error, message: MESSAGES[error], ...extra };
  const res = json(body, STATUS[error], origin);
  if (extra.retryAfterSeconds !== undefined)
    res.headers.set("Retry-After", String(extra.retryAfterSeconds));
  return res;
}

export const toSeconds = (ms: number) => Math.ceil(ms / 1000);

/** Reads a small JSON body (refuses anything over `maxBytes`). Returns undefined if invalid. */
export async function readJson(request: Request, maxBytes = 8 * 1024): Promise<unknown> {
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (declared > maxBytes) return undefined;
  const text = await request.text();
  if (text.length > maxBytes) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
