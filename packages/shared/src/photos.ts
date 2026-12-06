import { z } from "zod";
import { MAX_PHOTOS } from "./booth";

/**
 * The text messages on the photo channel between the two browsers (#18; the photos themselves follow as binary
 * pieces). Checked on arrival like the room's messages: anything else is ignored.
 */
const PhotoIndex = z
  .number()
  .int()
  .min(0)
  .max(MAX_PHOTOS - 1);
export const PhotoChannelMessageSchema = z.discriminatedUnion("t", [
  /** What I already hold: my own halves, and copies of yours. */
  z.object({
    t: z.literal("have"),
    mine: z.array(PhotoIndex).max(MAX_PHOTOS),
    theirs: z.array(PhotoIndex).max(MAX_PHOTOS),
  }),
  /** A photo follows (`size` bytes): my half ("sender"), or your own half sent back ("receiver"). */
  z.object({
    t: z.literal("photo"),
    // Any whole number here: one out of range is read and dropped, not a reason to cut the partner off.
    i: z.number().int(),
    whose: z.enum(["sender", "receiver"]),
    size: z.number().int().positive(),
  }),
]);
export type PhotoChannelMessage = z.infer<typeof PhotoChannelMessageSchema>;

/** Parses a text message from the photo channel (null for anything invalid, or longer than 1 KB). */
export function parsePhotoChannelMessage(text: string): PhotoChannelMessage | null {
  if (text.length > 1024) return null;
  try {
    const result = PhotoChannelMessageSchema.safeParse(JSON.parse(text));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
