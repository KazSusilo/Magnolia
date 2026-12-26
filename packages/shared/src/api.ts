import { z } from "zod";

/**
 * HTTP API of the realtime server (request bodies and responses), shared so the website and server agree.
 *
 *   POST /rooms               create a room      -> 201 CreateRoomResponse
 *   POST /rooms/:code/check   is this code joinable? -> 200 { status: "open" } (or an ApiError)
 *   GET  /rooms/:code/ws      join (WebSocket). Call /check first: a successful check gives this
 *                             device a short "join pass" for that room, so the join isn't re-counted.
 */

export const CreateRoomRequestSchema = z.object({
  deviceId: z.string(),
  turnstileToken: z.string().max(4096),
  /**
   * #75 P3: the browser tests asking for a fast game clock (a speed). Taken as anything and checked by the server, which
   * honours it only on a test server on this machine; anywhere else, or anything but an allowed speed: real speed.
   */
  clock: z.unknown().optional(),
  /**
   * #85 P15: the browser tests asking for a short (2-round) Stacked game. Checked by the server the same way: honoured
   * only with the fast clock, on a test server on this machine; anything else: 10 rounds.
   */
  stackedRounds: z.unknown().optional(),
});
export type CreateRoomRequest = z.infer<typeof CreateRoomRequestSchema>;

/** `seatKey` is the host's seat key. Keep it in this browser only; send it in the WebSocket `hello`. */
export const CreateRoomResponseSchema = z.object({
  code: z.string(),
  seatKey: z.string(),
  /** #52 P5: the booth's random ID for the stats (never the code). */
  boothId: z.string().optional(),
});
export type CreateRoomResponse = z.infer<typeof CreateRoomResponseSchema>;

export const CheckRoomRequestSchema = z.object({
  deviceId: z.string(),
  /** Only needed when the server answered `challenge-required` (a busy shared network). */
  turnstileToken: z.string().max(4096).optional(),
  /** #48 P2: this browser holds a seat key for the booth (only then does the server look for a rejoin pass). */
  rejoin: z.boolean().optional(),
});
export type CheckRoomRequest = z.infer<typeof CheckRoomRequestSchema>;

export const CheckRoomResponseSchema = z.object({ status: z.literal("open") });

export const API_ERRORS = [
  "bad-request",
  "forbidden-origin",
  "bot-check-failed",
  /** Busy network: retry the same request with a Turnstile token. */
  "challenge-required",
  "too-many-rooms",
  "room-not-found",
  /** The code was real, but the booth has ended. Not counted as a wrong code. */
  "room-ended",
  "room-full",
  "too-many-attempts",
  "too-many-connections",
  "not-configured",
  /** #40 P1: this room has been kept awake too long; come back in `retryAfterSeconds`. */
  "room-busy",
  /** #40 P5: Magnolia is near today's free allowance; no new rooms or checks until 00:00 UTC (`retryAfterSeconds`). */
  "busy-today",
  /** #44 P5: one address sent too many requests this minute; wait `retryAfterSeconds`. */
  "too-many-requests",
] as const;
export type ApiErrorCode = (typeof API_ERRORS)[number];

export const ApiErrorSchema = z.object({
  error: z.enum(API_ERRORS),
  message: z.string(),
  /** For room-not-found: wrong codes this device can still try before being blocked. */
  attemptsLeft: z.number().int().min(0).optional(),
  /** For rate limits: seconds until it's allowed again. */
  retryAfterSeconds: z.number().int().min(0).optional(),
});
export type ApiError = z.infer<typeof ApiErrorSchema>;
