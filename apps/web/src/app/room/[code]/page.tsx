import { isValidRoomCode } from "@magnolia/shared";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { BadCodePage, parseCodeParam } from "@/features/rooms/roomLinks";
import { RoomView } from "@/features/photobooth/RoomView";

interface Props {
  params: Promise<{ code: string }>;
}

// A generic title on purpose: the code isn't shown in tab titles, bookmarks' names or window lists (#12 P6,
// #25 P8). (It's still in the URL, which is how sharing the link works.)
export const metadata: Metadata = { title: "Room · Magnolia" };

/** A room's page: /room/CODE (#25 P5). */
export default async function RoomPage({ params }: Props) {
  const raw = (await params).code;
  const code = parseCodeParam(raw);
  if (!isValidRoomCode(code)) return <BadCodePage />;

  // Shared links may be lowercase or include the dash; send everyone to the same canonical URL.
  if (raw !== code) redirect(`/room/${code}`);

  return <RoomView code={code} />;
}
