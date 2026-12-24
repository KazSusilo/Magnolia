import { DEFAULT_BOOTH, WHITE_PAPER, type BoothState, type Peer } from "@magnolia/shared";
import { describe, expect, it, vi } from "vitest";
import type { RoomConnection, RoomState } from "@/features/rooms/connection";
import { doodleRoom } from "./DoodleStep";

/**
 * #83 (#80 P21, P24): what each screen shows comes from the room's booth: Finish's Readys only on the page; on the
 * last look, the pick on the table (the room's "again" is Keep drawing) for whoever pressed it; the clash.
 */
const host: Peer = { role: "host", name: "Alex" };
const guest: Peer = { role: "guest", name: "Sam" };

function state(over: Partial<BoothState>, you: Peer = host): RoomState {
  const booth = {
    ...DEFAULT_BOOTH,
    step: "draw",
    activity: "draw",
    doodle: { page: 1, screen: "draw", paper: WHITE_PAPER },
    ...over,
  } as unknown as BoothState;
  return {
    phase: "in-room",
    you,
    peers: [host, guest],
    reconnecting: false,
    notice: null,
    booth,
    colourWish: null,
    boothChangedBy: null,
    boothChange: null,
    clockOffset: 0,
  } as unknown as RoomState;
}
const done = (d: Partial<BoothState>) =>
  ({ doodle: { page: 1, screen: "done", paper: WHITE_PAPER }, ...d }) as Partial<BoothState>;
const conn = () =>
  ({ doodleReady: vi.fn() }) as unknown as RoomConnection & {
    doodleReady: ReturnType<typeof vi.fn>;
  };

describe("#83 the room's Doodle, as each screen sees it", () => {
  it("on the page: Finish pressed by you, or by your partner (seen from either seat)", () => {
    const r = doodleRoom(state({ ready: { host: true, guest: false } }), conn())!;
    expect(r.screen).toBe("draw");
    expect(r.finish).toEqual({ me: true, partner: false });
    expect(
      doodleRoom(state({ ready: { host: true, guest: false } }, guest), conn())!.finish,
    ).toEqual({
      me: false,
      partner: true,
    });
    expect(r.end).toEqual({ me: null, partner: null });
  });

  it("on the last look: a Ready is the pick on the table, never Finish; the room's again is Keep drawing", () => {
    const keep = doodleRoom(
      state(done({ ready: { host: true, guest: false }, choice: "again" })),
      conn(),
    )!;
    expect(keep.screen).toBe("done");
    expect(keep.finish).toEqual({ me: false, partner: false });
    expect(keep.end).toEqual({ me: "keep", partner: null });
    const lobby = doodleRoom(
      state(done({ ready: { host: true, guest: false }, choice: "lobby" }), guest),
      conn(),
    )!;
    expect(lobby.end).toEqual({ me: null, partner: "lobby" });
    expect(doodleRoom(state(done({ clash: true })), conn())!.clash).toBe(true);
    // (A clash only means something on the last look.)
    expect(doodleRoom(state({ clash: true }), conn())!.clash).toBe(false);
  });

  it("the answers go to the room as Doodle's Readys", () => {
    const c = conn();
    const r = doodleRoom(state(done({})), c)!;
    r.onEnd("keep", true);
    r.onEnd("lobby", false);
    r.onFinish(true);
    expect(c.doodleReady.mock.calls).toEqual([
      ["keep", true],
      ["lobby", false],
      ["finish", true],
    ]);
  });

  it("not on Doodle, not in the room, or no connection: nothing", () => {
    expect(
      doodleRoom(state({ step: "lobby", doodle: undefined } as never), conn()),
    ).toBeUndefined();
    expect(doodleRoom({ phase: "connecting" } as RoomState, conn())).toBeUndefined();
    expect(doodleRoom(state({}), null)).toBeUndefined();
  });
});
