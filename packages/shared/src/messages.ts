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

export const ServerMessageSchema = z.discriminatedUnion("type", [
  /** Sent to you right after you join. */
  z.object({
    type: z.literal("welcome"),
    you: PeerSchema,
    peers: z.array(PeerSchema),
    maxParticipants: z.number().int().min(1),
  }),
  z.object({ type: z.literal("peer-joined"), peer: PeerSchema }),
  z.object({ type: z.literal("peer-updated"), peer: PeerSchema }),
  z.object({ type: z.literal("peer-left"), role: RoleSchema }),
  z.object({
    type: z.literal("error"),
    code: z.enum(["bad-message", "rate-limited"]),
    message: z.string(),
  }),
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

const NameSchema = z.string().max(200); // cleaned and capped on the server; this just bounds the input

export const ClientMessageSchema = z.discriminatedUnion("type", [
  /** First message after connecting. */
  z.object({ type: z.literal("hello"), name: NameSchema }),
  z.object({ type: z.literal("set-name"), name: NameSchema }),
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
