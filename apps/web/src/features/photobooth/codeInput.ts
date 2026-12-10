import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, normalizeRoomCode } from "@magnolia/shared";

/**
 * Turns whatever was typed into up to 6 uppercase characters (dashes/spaces/punctuation dropped).
 * Characters that can never appear in a code (0, O, 1, I) are kept so we can point them out.
 */
export function cleanCodeInput(raw: string): string {
  return normalizeRoomCode(raw)
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, ROOM_CODE_LENGTH);
}

/** "ABCD" -> "ABC-D": the dash appears once the 4th character is typed. */
export function displayCodeInput(clean: string): string {
  const half = ROOM_CODE_LENGTH / 2;
  return clean.length > half ? `${clean.slice(0, half)}-${clean.slice(half)}` : clean;
}

export type CodeProblem = "bad-characters" | "too-short" | null;

export function codeProblem(clean: string): CodeProblem {
  if (Array.from(clean).some((ch) => !ROOM_CODE_ALPHABET.includes(ch))) return "bad-characters";
  if (clean.length < ROOM_CODE_LENGTH) return "too-short";
  return null;
}

export const CODE_PROBLEM_MESSAGES: Record<Exclude<CodeProblem, null>, string> = {
  // (The same as the room's answer for a wrong code: it says nothing about what codes are made of.)
  "bad-characters": "No room with that code, check with your partner",
  "too-short": "No room with that code, check with your partner",
};
