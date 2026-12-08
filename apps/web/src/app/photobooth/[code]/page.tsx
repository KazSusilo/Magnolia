import { isValidRoomCode } from "@magnolia/shared";
import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import { BadCodePage, parseCodeParam, roomPath } from "@/features/rooms/roomLinks";

interface Props {
  params: Promise<{ code: string }>;
}

export const metadata: Metadata = { title: "Room · Magnolia" };

/**
 * Old room links (#25 P6): /photobooth/CODE, from before rooms moved to /room/CODE. A permanent redirect there,
 * after the same code check: only ever to /room/<a valid code> on this site. A malformed code gets the "doesn't
 * look right" page, at the address you opened.
 */
export default async function OldRoomLink({ params }: Props) {
  const code = parseCodeParam((await params).code);
  if (!isValidRoomCode(code)) return <BadCodePage />;
  permanentRedirect(roomPath(code));
}
