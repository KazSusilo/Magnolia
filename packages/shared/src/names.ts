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

/** A joiner or space: at either end of a name, it joins nothing. */
const isLoose = (ch: string) => ch === ZWJ || /\s/.test(ch);

/** Drops joiners and spaces from both ends (a plain scan: a regex for this can be slow on long inputs). */
function trimLoose(chars: string[]): string[] {
  let start = 0;
  let end = chars.length;
  while (start < end && isLoose(chars[start]!)) start++;
  while (end > start && isLoose(chars[end - 1]!)) end--;
  return chars.slice(start, end);
}

/**
 * Removes control and invisible characters, collapses whitespace, trims, and caps the length (emoji-safe). A name
 * made only of invisible characters comes out empty.
 */
export function cleanDisplayName(raw: string): string {
  const visible = Array.from(raw)
    .filter((ch) => ch === ZWJ || !INVISIBLE.test(ch))
    .join("");
  const capped = trimLoose(
    trimLoose(Array.from(visible.replace(/\s+/g, " "))).slice(0, MAX_NAME_LENGTH),
  ).join("");
  return capped.replace(GLUE, "") === "" ? "" : capped;
}
