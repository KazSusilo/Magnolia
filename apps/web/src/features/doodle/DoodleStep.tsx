"use client";

// #80 part 1: the room's Doodle step: makes the sync and the page engine for this room, seat and page, and shows
// the screen with them. Loaded only on this step (RoomView loads it lazily).
import type { Role } from "@magnolia/shared";
import { useEffect, useState } from "react";
import type { RoomConnection } from "@/features/rooms/connection";
import { Doodle, type DoodleProps } from "./Doodle";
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
}: { setup: DoodleSetup; create?: CreateDoodle } & Omit<DoodleProps, "sync" | "engine">) {
  const { code, you, page, connection } = setup;
  const [parts, setParts] = useState<DoodleParts | null>(null);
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
    />
  );
}
