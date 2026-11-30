/**
 * Room codes: 6 characters from a 32-character alphabet (~1 billion combinations).
 * Visually ambiguous characters (0/O, 1/I) are excluded so codes are easy to read aloud.
 * Codes are displayed as "ABC-DEF" but stored/compared without the dash.
 */
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 6;

const VALID_CODE = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

/** Generates a uniformly random room code. 256 is divisible by 32, so `byte % 32` has no bias. */
export function generateRoomCode(
  randomBytes: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n)),
): string {
  const bytes = randomBytes(ROOM_CODE_LENGTH);
  let code = "";
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
    code += ROOM_CODE_ALPHABET[(bytes[i] ?? 0) % ROOM_CODE_ALPHABET.length];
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
