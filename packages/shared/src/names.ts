/** Display names: optional, shown to your partner. Cleaned the same way in the browser and on the server. */
export const MAX_NAME_LENGTH = 24;

/** Removes control characters, collapses whitespace, trims, and caps the length (emoji-safe). */
export function cleanDisplayName(raw: string): string {
  const printable = Array.from(raw)
    .filter((ch) => {
      const code = ch.codePointAt(0) ?? 0;
      return code >= 0x20 && code !== 0x7f;
    })
    .join("");
  return Array.from(printable.replace(/\s+/g, " ").trim())
    .slice(0, MAX_NAME_LENGTH)
    .join("")
    .trim();
}
