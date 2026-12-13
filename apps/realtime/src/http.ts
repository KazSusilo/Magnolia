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
  "room-ended": 410,
  "room-full": 409,
  "too-many-rooms": 429,
  "too-many-attempts": 429,
  "too-many-connections": 429,
  "not-configured": 503,
  "room-busy": 429,
  "busy-today": 503,
  "too-many-requests": 429,
};

const MESSAGES: Record<ApiErrorCode, string> = {
  "bad-request": "That request doesn't look right.",
  "forbidden-origin": "This site isn't allowed to use Magnolia's server.",
  "bot-check-failed": "We couldn't verify you're a person. Please try again.",
  "challenge-required":
    "Lots of people on your network are using Magnolia. Please confirm you're a person.",
  "room-not-found": "No room with that code.",
  "room-ended": "This room has ended.",
  "room-full": "This room is already full.",
  "too-many-rooms": "You've made a lot of rooms today. Please try again later.",
  "too-many-attempts": "Too many wrong codes. Please try again later.",
  "too-many-connections": "Too many connection attempts. Please wait a moment.",
  "not-configured": "The server isn't set up correctly.",
  "room-busy": "This room has been very busy. Please come back later.",
  "busy-today": "Magnolia is very busy today. Please try again later.",
  "too-many-requests": "Too many requests. Please wait a minute.",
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

/**
 * Reads a small JSON body, refusing anything over `maxBytes`. Returns undefined if invalid. The body is read with
 * a hard stop (#40 P8): a missing or lying size header can't make us read megabytes.
 */
export async function readJson(request: Request, maxBytes = 8 * 1024): Promise<unknown> {
  const declared = Number(request.headers.get("Content-Length") ?? "0");
  if (declared > maxBytes || !request.body) return undefined;
  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      return undefined;
    }
    parts.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return undefined;
  }
}

/**
 * #48 P6: the Worker's mark on a connection from someone without a pass (a visitor, not yet the couple), so the room
 * counts it apart from the couple's time. Set by the Worker only: anything a browser sends under it is removed first.
 */
export const VISITOR_HEADER = "X-Magnolia-Visitor";
