"use client";

import { isValidRoomCode } from "@magnolia/shared";
import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { RoomView } from "@/features/photobooth/RoomView";
import { BadCodePage, parseCodeParam, roomPath } from "./roomLinks";

const subscribe = () => () => {};
/** The address's code part (/room/<this>), read in the browser (parseCodeParam decodes it). */
const rawCode = () => window.location.pathname.replace(/^\/room\/?/, "").split("/")[0] ?? "";

/**
 * A room's page (#25 P5), as a static page (#44 P1): the code comes from the address in the browser. A lowercase or
 * dashed code is tidied to /room/CODE (the server used to do it); one that can't be a code says so.
 */
export function RoomPage() {
  const router = useRouter();
  const raw = useSyncExternalStore(subscribe, rawCode, () => null);
  const code = raw === null ? null : parseCodeParam(raw);
  const tidy = raw !== null && code !== null && isValidRoomCode(code) && raw !== code;
  useEffect(() => {
    if (tidy && code) router.replace(roomPath(code));
  }, [tidy, code, router]);
  if (raw === null || tidy) return null;
  if (!code || !isValidRoomCode(code)) return <BadCodePage />;
  return <RoomView code={code} />;
}
