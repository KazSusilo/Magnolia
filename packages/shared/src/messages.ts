import { z } from "zod";
import { MAX_NAME_LENGTH } from "./names";
import { isValidRoomCode } from "./roomCode";

/**
 * Messages over the room's WebSocket. Every message is validated with these schemas on both ends, so a
 * malformed or malicious message is rejected instead of crashing anything. Activities add their own later.
 */
export const RoleSchema = z.enum(["host", "guest"]);
export type Role = z.infer<typeof RoleSchema>;

export const PeerSchema = z.object({
  role: RoleSchema,
  /** "" when the person didn't give a name. */
  name: z.string().max(MAX_NAME_LENGTH),
});
export type Peer = z.infer<typeof PeerSchema>;

/**
 * The secret for your seat in a room, so you get the same seat back after a dropped connection. Kept in
 * your browser for that room; sent only inside the `hello` message, never in a URL. Joining from a new
 * device (no key) gives you an empty seat and a new key, and that seat's old key stops working.
 */
export const SeatKeySchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const ServerMessageSchema = z.discriminatedUnion("type", [
  /** Sent once you have a seat. `seatKey` is included when you were given a new one: keep it for this room. */
  z.object({
    type: z.literal("welcome"),
    you: PeerSchema,
    peers: z.array(PeerSchema),
    maxParticipants: z.number().int().min(1),
    seatKey: SeatKeySchema.optional(),
  }),
  z.object({ type: z.literal("peer-joined"), peer: PeerSchema }),
  z.object({ type: z.literal("peer-updated"), peer: PeerSchema }),
  z.object({ type: z.literal("peer-left"), role: RoleSchema }),
  /** To the host after "Refresh room": go to this new room (its code and your new seat key). */
  z.object({
    type: z.literal("room-moved"),
    code: z.string().refine(isValidRoomCode),
    seatKey: SeatKeySchema,
  }),
  z.object({
    type: z.literal("error"),
    code: z.enum(["bad-message", "rate-limited", "not-allowed"]),
    message: z.string(),
  }),
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

const NameSchema = z.string().max(200); // cleaned and capped on the server; this just bounds the input

export const ClientMessageSchema = z.discriminatedUnion("type", [
  /** Must be the first message after connecting. Include `seatKey` if you have one for this room. */
  z.object({ type: z.literal("hello"), name: NameSchema, seatKey: SeatKeySchema.optional() }),
  z.object({ type: z.literal("set-name"), name: NameSchema }),
  /** Host only: remove everyone else and move to a new code. */
  z.object({ type: z.literal("refresh-room") }),
  z.object({ type: z.literal("leave") }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

/**
 * Why the server closed a connection (WebSocket close codes 4000-4999 are for applications).
 * The website uses these to show the right message.
 */
export const CLOSE_CODES = {
  roomFull: 4003,
  roomNotFound: 4004,
  sessionEnded: 4008,
  /** You joined again from another tab or device with this seat's key; this older connection was replaced. */
  replaced: 4010,
  /** The host refreshed the room and removed you. */
  removed: 4013,
  /** You refreshed the room; reconnect to the new code from `room-moved`. */
  moved: 4014,
  /** No `hello` arrived in time. */
  helloTimedOut: 4015,
  /** Nothing heard from this connection for too long; its seat was freed (reconnect to get it back). */
  noResponse: 4016,
  tooManyMessages: 4029,
} as const;

function parseJson<T>(schema: z.ZodType<T>, raw: unknown): T | null {
  if (typeof raw !== "string") return null;
  try {
    const result = schema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/** Parses a raw WebSocket payload. Returns null for anything invalid. */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  return parseJson(ClientMessageSchema, raw);
}

export function parseServerMessage(raw: unknown): ServerMessage | null {
  return parseJson(ServerMessageSchema, raw);
}
