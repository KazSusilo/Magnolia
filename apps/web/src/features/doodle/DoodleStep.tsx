"use client";

// #80 part 1: the room's Doodle step: makes the sync and the page engine for this room, seat and page, and shows
// the screen with them. Loaded only on this step (RoomView loads it lazily).
import type { Role } from "@magnolia/shared";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { RoomConnection, RoomState } from "@/features/rooms/connection";
import { setDoodleStatsSource } from "@/features/rooms/roomStats";
import { Doodle, type DoodleProps, type DoodleRoom } from "./Doodle";
import { PageEngine } from "./engine";
import { DoodleSync } from "./sync";
import type { DoodleSyncLike, PageEngineLike } from "./types";

/** What the sync and engine are made for: this room, your seat and the room's page number (P1). */
export interface DoodleSetup {
  code: string;
  you: Role;
  page: number;
  /** The room's connection (Doodle's setup messages go through it, P11). */
  connection: RoomConnection | null;
}
export interface DoodleParts {
  sync: DoodleSyncLike;
  engine: PageEngineLike;
}
/** Makes them (null: not ready, nothing shown but the heading). The sync is destroyed when the page or step changes. */
export type CreateDoodle = (setup: DoodleSetup) => DoodleParts | null;

/**
 * The real ones: Doodle's sync (its own direct connection, the numbered list, the catch-up and the device copy) and
 * the page engine, joined up: the engine tells the sync what it merged into its base (the flattening handshake), and
 * the sync's page picture (the catch-up and the device copy) is the engine's, from the numbered entries only.
 * Nothing until the room is on Doodle's step.
 */
export const createDoodle: CreateDoodle = ({ connection }) => {
  if (!connection) return null;
  const s = connection.getState();
  if (s.phase !== "in-room" || !s.booth.doodle) return null;
  const sync = new DoodleSync(connection);
  const engine = new PageEngine({
    onFlattened: (upTo) => sync.flattened(upTo),
    // #82: a partner's pixels that wouldn't draw count toward the cut-off (P12).
    onBadPixels: () => sync.badPixels(),
  });
  sync.setPagePicture((entries) => engine.drawingPng(entries));
  return { sync, engine };
};

export default function DoodleStep({
  setup,
  create = createDoodle,
  headingRef,
  ...screen
}: { setup: DoodleSetup; create?: CreateDoodle } & Omit<DoodleProps, "sync" | "engine" | "room">) {
  const { code, you, page, connection } = setup;
  const [parts, setParts] = useState<DoodleParts | null>(null);
  // #83 (#80 P21, P24): Finish and the last look are the room's: its Readys, picks and screen, as each one changes.
  const state = useSyncExternalStore(
    connection?.subscribe ?? noSubscribe,
    () => connection?.getState() ?? null,
    () => null,
  );
  const room = useMemo(() => doodleRoom(state, connection), [state, connection]);
  // #83 (#80 P28): the host's stats read Doodle's counts when the last look opens (doodle_done).
  useEffect(() => {
    if (!parts || you !== "host") return;
    const sync = parts.sync;
    setDoodleStatsSource(() => sync.stats());
    return () => setDoodleStatsSource(null);
  }, [parts, you]);
  useEffect(() => {
    const made = create({ code, you, page, connection });
    // (Made in the effect, so each one made is destroyed, Strict Mode's second run too.)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setParts(made);
    return () => {
      made?.sync.destroy();
      setParts(null);
    };
    // (A new sync only for a new room, seat or page: not when the factory's identity changes.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, you, page, connection]);
  if (!parts)
    return (
      <h1 ref={headingRef} tabIndex={-1} className="sr-only">
        Doodle
      </h1>
    );
  return (
    <Doodle
      key={page}
      {...screen}
      headingRef={headingRef}
      sync={parts.sync}
      engine={parts.engine}
      room={room}
    />
  );
}

const noSubscribe = () => () => {};

/** The room's side of Doodle's Finish and last look, from its booth (undefined off Doodle). Exported for tests. */
export function doodleRoom(
  state: RoomState | null,
  connection: RoomConnection | null,
): DoodleRoom | undefined {
  if (!connection || state?.phase !== "in-room" || state.booth.step !== "draw") return undefined;
  const b = state.booth;
  if (!b.doodle) return undefined;
  const me = state.you.role;
  const them = me === "host" ? "guest" : "host";
  const pick = b.choice === "again" ? "keep" : b.choice === "lobby" ? "lobby" : null;
  const done = b.doodle.screen === "done";
  return {
    screen: b.doodle.screen,
    finish: { me: !done && b.ready[me], partner: !done && b.ready[them] },
    end: {
      me: done && b.ready[me] ? pick : null,
      partner: done && b.ready[them] ? pick : null,
    },
    clash: done && b.clash,
    onFinish: (ready) => connection.doodleReady("finish", ready),
    onEnd: (c, ready) => connection.doodleReady(c, ready),
  };
}
