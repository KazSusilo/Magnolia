import { normalizeRoomCode } from "@magnolia/shared";
import Link from "next/link";
import { button } from "@/components/ui/styles";

/** A room's page (#25 P5): /room/CODE. Every link to a room uses this. */
export const roomPath = (code: string) => `/room/${code}`;

/** The code from a room link's address, normalised ("" if its %-encoding is broken). */
export function parseCodeParam(raw: string): string {
  try {
    return normalizeRoomCode(decodeURIComponent(raw));
  } catch {
    return ""; // malformed %-encoding
  }
}

/** A link whose code can't be a room code (#06 P10): what codes look like, and a way to type one in. */
export function BadCodePage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center gap-4 px-5 text-center">
      <h1 className="text-4xl font-black tracking-tight">Hmm, that code doesn&apos;t look right</h1>
      <p className="text-ink-soft">
        Room codes are 6 characters, like ABC-DEF. Ask your partner to send it again.
      </p>
      <Link href="/photobooth?action=join" className={button.primary}>
        Enter a code
      </Link>
    </main>
  );
}
