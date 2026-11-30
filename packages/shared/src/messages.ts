import { z } from "zod";

/**
 * Messages between browsers and the realtime server. Every message is validated with these
 * schemas on both ends, so a malformed or malicious message is rejected instead of crashing.
 * This is the starting set; activities will add their own message types.
 */
export const RoleSchema = z.enum(["host", "guest"]);
export type Role = z.infer<typeof RoleSchema>;

export const ServerMessageSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("welcome"),
    role: RoleSchema,
    participantCount: z.number().int().min(1),
    maxParticipants: z.number().int().min(1),
  }),
  z.object({ type: z.literal("peer-joined"), participantCount: z.number().int().min(1) }),
  z.object({ type: z.literal("peer-left"), participantCount: z.number().int().min(0) }),
  z.object({
    type: z.literal("error"),
    code: z.enum(["room-full", "bad-message", "rate-limited"]),
    message: z.string(),
  }),
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

export const ClientMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("leave") }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

/** Parses a raw WebSocket payload. Returns null for anything invalid. */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (typeof raw !== "string") return null;
  try {
    const result = ClientMessageSchema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function parseServerMessage(raw: unknown): ServerMessage | null {
  if (typeof raw !== "string") return null;
  try {
    const result = ServerMessageSchema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
