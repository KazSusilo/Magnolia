"use client";

import { isValidRoomCode } from "@magnolia/shared";
import { useRouter } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";
import { RoomView } from "@/features/photobooth/RoomView";
import { BadCodePage, parseCodeParam, roomPath } from "./roomLinks";
import { sweepDoodleCopies } from "./storage";

const subscribe = () => () => {};
/** The address after /room/, read in the browser: the code, and anything after it (tidied away). */
const rawPath = () => window.location.pathname.replace(/^\/room\/?/, "");

/**
 * A room's page (#25 P5), as a static page (#44 P1): the code comes from the address in the browser. A lowercase or
 * dashed code is tidied to /room/CODE (the server used to do it); one that can't be a code says so.
 */
export function RoomPage() {
  const router = useRouter();
  const raw = useSyncExternalStore(subscribe, rawPath, () => null);
  const code = raw === null ? null : parseCodeParam(raw.split("/")[0] ?? "");
  // #80 P10: a visit tidies Doodle's old copies on this device.
  useEffect(() => sweepDoodleCopies(), []);
  const tidy = raw !== null && code !== null && isValidRoomCode(code) && raw !== code;
  useEffect(() => {
    if (tidy && code) router.replace(roomPath(code));
  }, [tidy, code, router]);
  if (raw === null || tidy) return null;
  if (!code || !isValidRoomCode(code)) return <BadCodePage />;
  return <RoomView code={code} />;
}
