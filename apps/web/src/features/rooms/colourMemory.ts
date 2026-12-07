import { ColourIdSchema, type ColourId } from "@magnolia/shared";

/**
 * Your last colour, remembered in this browser only (localStorage), like your name, for the next room you're in
 * (#20 P16). Sent in the hello; the room may give you another if it's your partner's (P14).
 */
export const COLOUR_KEY = "magnolia:colour";

export function rememberedColour(): ColourId | undefined {
  try {
    const parsed = ColourIdSchema.safeParse(localStorage.getItem(COLOUR_KEY));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined; // storage blocked (e.g. some private modes)
  }
}

export function rememberColour(colour: ColourId): void {
  try {
    localStorage.setItem(COLOUR_KEY, colour);
  } catch {
    // Storage unavailable: it still works for this visit, it just won't be remembered.
  }
}
