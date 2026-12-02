import { z } from "zod";
import { MAX_NAME_LENGTH } from "./names";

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
 * The secret proving you created the room (or were let back in as its host). Only the host can Refresh
 * the room. Kept in the creator's browser; sent only inside the `hello` message, never in a URL.
 */
export const HostKeySchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

const KnockIdSchema = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);

export const ServerMessageSchema = z.discriminatedUnion("type", [
  /** Sent once you have a seat. `hostKey` is included only when you were just given one (let back in as host). */
  z.object({
    type: z.literal("welcome"),
    you: PeerSchema,
    peers: z.array(PeerSchema),
    maxParticipants: z.number().int().min(1),
    hostKey: HostKeySchema.optional(),
  }),
  /** The host's seat is reserved; the person in the room has been asked to let you in. */
  z.object({ type: z.literal("waiting-for-approval") }),
  /** To the guest: someone is trying to take the empty host seat (e.g. the host on a new device). */
  z.object({
    type: z.literal("knock"),
    knockId: KnockIdSchema,
    name: z.string().max(MAX_NAME_LENGTH),
  }),
  /** The knock was answered or the person gave up. */
  z.object({ type: z.literal("knock-ended"), knockId: KnockIdSchema }),
  z.object({ type: z.literal("peer-joined"), peer: PeerSchema }),
  z.object({ type: z.literal("peer-updated"), peer: PeerSchema }),
  z.object({ type: z.literal("peer-left"), role: RoleSchema }),
  /** To the host after "Refresh room": go to this new room (its code and a new host key). */
  z.object({ type: z.literal("room-moved"), code: z.string(), hostKey: HostKeySchema }),
  z.object({
    type: z.literal("error"),
    code: z.enum(["bad-message", "rate-limited", "not-allowed"]),
    message: z.string(),
  }),
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

const NameSchema = z.string().max(200); // cleaned and capped on the server; this just bounds the input

export const ClientMessageSchema = z.discriminatedUnion("type", [
  /** Must be the first message after connecting. Include `hostKey` if you have one for this room. */
  z.object({ type: z.literal("hello"), name: NameSchema, hostKey: HostKeySchema.optional() }),
  z.object({ type: z.literal("set-name"), name: NameSchema }),
  /** The guest's answer to a knock. */
  z.object({ type: z.literal("knock-answer"), knockId: KnockIdSchema, allow: z.boolean() }),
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
  /** The host joined again from another tab/device; this older connection was replaced. */
  replaced: 4010,
  /** The person in the room didn't let you in. */
  notLetIn: 4011,
  /** Nobody answered the knock in time. */
  knockTimedOut: 4012,
  /** The host refreshed the room and removed you. */
  removed: 4013,
  /** You refreshed the room; reconnect to the new code from `room-moved`. */
  moved: 4014,
  /** No `hello` arrived in time. */
  helloTimedOut: 4015,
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
