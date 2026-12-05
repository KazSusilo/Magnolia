/** Display names: optional, shown to your partner. Cleaned the same way in the browser and on the server. */
export const MAX_NAME_LENGTH = 24;

/** The zero-width joiner: invisible, but it glues emoji like 👩‍❤️‍👨 together, so it's kept inside a name. */
const ZWJ = "\u200D";

/**
 * Invisible on its own: control characters (C0 and C1), "format" characters (zero-width spaces, text-direction
 * controls that could flip or fake text, soft hyphens, byte-order marks…) except the joiner, and the blank
 * "filler" letters that render as nothing (Hangul fillers).
 */
const INVISIBLE = /[\p{Cc}\p{Cf}\u115F\u1160\u3164\uFFA0]/u;

/** Invisible glue (joiners, emoji variation selectors, spaces): a name with nothing else in it is empty. */
const GLUE = /\u200D|[\uFE00-\uFE0F]|\s/gu;

/** A joiner (or space) at either end joins nothing. */
const LOOSE_ENDS = /^[\u200D\s]+|[\u200D\s]+$/gu;

/**
 * Removes control and invisible characters, collapses whitespace, trims, and caps the length (emoji-safe). A name
 * made only of invisible characters comes out empty.
 */
export function cleanDisplayName(raw: string): string {
  const visible = Array.from(raw)
    .filter((ch) => ch === ZWJ || !INVISIBLE.test(ch))
    .join("");
  const capped = Array.from(visible.replace(/\s+/g, " ").replace(LOOSE_ENDS, ""))
    .slice(0, MAX_NAME_LENGTH)
    .join("")
    .replace(LOOSE_ENDS, "");
  return capped.replace(GLUE, "") === "" ? "" : capped;
}
