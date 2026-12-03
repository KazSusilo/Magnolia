import { isValidRoomCode, normalizeRoomCode } from "@magnolia/shared";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { button } from "@/components/ui/styles";
import { RoomView } from "@/features/photobooth/RoomView";

interface Props {
  params: Promise<{ code: string }>;
}

function parse(raw: string): string {
  try {
    return normalizeRoomCode(decodeURIComponent(raw));
  } catch {
    return ""; // malformed %-encoding
  }
}

// A generic title on purpose: the code isn't shown in tab titles, bookmarks' names or window lists.
// (It's still in the URL, which is how sharing the link works.)
export const metadata: Metadata = { title: "Photobooth · Magnolia" };

export default async function RoomPage({ params }: Props) {
  const raw = (await params).code;
  const code = parse(raw);

  if (!isValidRoomCode(code)) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center gap-4 px-5 text-center">
        <h1 className="font-hand text-6xl font-bold">Hmm, that code doesn&apos;t look right</h1>
        <p className="text-ink-soft">
          Booth codes are 6 characters, like ABC-DEF. Ask your partner to send it again.
        </p>
        <Link href="/photobooth?action=join" className={button.primary}>
          Enter a code
        </Link>
      </main>
    );
  }

  // Shared links may be lowercase or include the dash; send everyone to the same canonical URL.
  if (raw !== code) redirect(`/photobooth/${code}`);

  return <RoomView code={code} />;
}
