"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { RoomConnection } from "@/features/rooms/connection";
import { CallController, type CallDeps, type CallState } from "./call";

const IDLE: CallState = {
  local: null,
  starting: false,
  problem: null,
  camera: false,
  mic: false,
  hasMic: false,
  remote: null,
  partnerMedia: null,
  link: "idle",
  notice: null,
};
const noopSubscribe = () => () => {};

/** The video call for a room, for as long as the component is on screen (the camera stops when it goes). */
export function useCall(
  room: RoomConnection,
  deps?: Partial<CallDeps>,
): { call: CallState; controller: CallController | null } {
  const [controller, setController] = useState<CallController | null>(null);

  useEffect(() => {
    const c = new CallController(room, deps);
    // Subscribing here (not in render) keeps React's dev double-mount from leaking a camera.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setController(c);
    return () => {
      c.destroy();
      setController(null);
    };
    // deps are fixed for a component's lifetime (tests pass them once).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room]);

  const call = useSyncExternalStore(
    controller?.subscribe ?? noopSubscribe,
    controller?.getState ?? (() => IDLE),
    () => IDLE,
  );
  return { call, controller };
}
