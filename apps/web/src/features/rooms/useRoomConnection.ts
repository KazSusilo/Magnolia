"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { RoomConnection, type ConnectionDeps, type RoomState } from "./connection";

const CHECKING: RoomState = { phase: "checking" };

/**
 * Connects to a room for as long as the component is on screen. Leaving the page closes the connection
 * but keeps your seat key, so coming back (Back button, the link, Rejoin) puts you in the same seat.
 */
export function useRoomConnection(
  code: string,
  deps: Partial<ConnectionDeps> = {},
): { state: RoomState; connection: RoomConnection } {
  const connection = useMemo(() => new RoomConnection(code), [code]);

  // Keep callbacks (e.g. the current name) up to date without reconnecting. Runs before the effect below.
  useEffect(() => {
    connection.setDeps(deps);
  });

  useEffect(() => {
    connection.start();
    return () => connection.destroy();
  }, [connection]);

  const state = useSyncExternalStore(connection.subscribe, connection.getState, () => CHECKING);
  return { state, connection };
}
