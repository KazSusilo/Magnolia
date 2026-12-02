/**
 * Room codes: 6 characters from a 32-character alphabet (~1 billion combinations).
 * Visually ambiguous characters (0/O, 1/I) are excluded so codes are easy to read aloud.
 * Codes are displayed as "ABC-DEF" but stored/compared without the dash.
 */
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 6;

const VALID_CODE = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

/**
 * The alphabet has exactly 32 (2^5) characters, so the low 5 bits of a random byte pick a character
 * with no bias. If the alphabet ever changes size, this check fails loudly instead of skewing codes.
 */
const INDEX_MASK = 0b11111;
if (ROOM_CODE_ALPHABET.length !== INDEX_MASK + 1) {
  throw new Error("ROOM_CODE_ALPHABET must have exactly 32 characters");
}

/** Generates a uniformly random room code from cryptographically secure random bytes. */
export function generateRoomCode(
  randomBytes: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n)),
): string {
  const bytes = randomBytes(ROOM_CODE_LENGTH);
  let code = "";
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ROOM_CODE_ALPHABET[(bytes[i] ?? 0) & INDEX_MASK];
  }
  return code;
}

/** Turns user input like " abc-def " into "ABCDEF". Does not validate. */
export function normalizeRoomCode(input: string): string {
  return input.replace(/[\s-]/g, "").toUpperCase();
}

export function isValidRoomCode(code: string): boolean {
  return VALID_CODE.test(code);
}

/** "ABCDEF" -> "ABC-DEF" */
export function formatRoomCode(code: string): string {
  const half = ROOM_CODE_LENGTH / 2;
  return `${code.slice(0, half)}-${code.slice(half)}`;
}
