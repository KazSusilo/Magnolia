/**
 * Log lines for tuning the limits on real traffic (#40 P9, P10). One JSON object per line, never an IP, a device
 * ID, a room code or a name: only which limit said no and at what level, or a room's totals.
 */
export type LimitScope = "device" | "network" | "floor" | "building" | "seat" | "room" | "global";

/** A limit said no. `limit` is its name in packages/shared/src/limits.ts. */
export function logLimit(limit: string, scope: LimitScope): void {
  console.log(JSON.stringify({ event: "limit", limit, scope }));
}

export interface RoomSummary {
  openMin: number;
  awakeSec: number;
  messages: number;
  writes: number;
  reconnects: number;
  endedBy: "empty" | "8-hours" | "busy";
}

/** A room ended: what it really cost. */
export function logRoomEnded(summary: RoomSummary): void {
  console.log(JSON.stringify({ event: "room-ended", ...summary }));
}
