import { afterEach, describe, expect, it, vi } from "vitest";
import type { RoomConnection } from "@/features/rooms/connection";
import { fakeDoodleRoom } from "@/test/fakeDoodle";
import { createDoodle } from "./DoodleStep";
import { PageEngine } from "./engine";
import { DoodleSync } from "./sync";

/** #80 part 1: the room's Doodle step makes the real sync and page engine, joined up (P7, P8, P10). */
const asConnection = (r: unknown) => r as RoomConnection;
afterEach(() => vi.restoreAllMocks());

describe("#80: createDoodle, the sync and the engine joined up", () => {
  it("negative: no room connection yet: nothing made", () => {
    expect(createDoodle({ code: "ABCDEF", you: "host", page: 7, connection: null })).toBeNull();
  });

  it("negative: a room that isn't on Doodle's step: nothing made (never throws)", () => {
    const room = fakeDoodleRoom("host", { step: "pick", partner: false });
    expect(
      createDoodle({ code: "ABCDEF", you: "host", page: 7, connection: asConnection(room) }),
    ).toBeNull();
  });

  it("positive: in Doodle: a real DoodleSync on the room's page and a real PageEngine", () => {
    const room = fakeDoodleRoom("guest", { page: 42, partner: false });
    const made = createDoodle({
      code: "ABCDEF",
      you: "guest",
      page: 42,
      connection: asConnection(room),
    });
    expect(made?.sync).toBeInstanceOf(DoodleSync);
    expect(made?.engine).toBeInstanceOf(PageEngine);
    expect(made!.sync.getView().page).toBe(42);
    made!.sync.destroy();
  });

  it("P10: the engine's merges are told to the sync; the sync's page picture is the engine's, from the sync's entries", async () => {
    const flattened = vi.spyOn(DoodleSync.prototype, "flattened");
    const setPicture = vi.spyOn(DoodleSync.prototype, "setPagePicture");
    const room = fakeDoodleRoom("host", { partner: false });
    const made = createDoodle({
      code: "ABCDEF",
      you: "host",
      page: 7,
      connection: asConnection(room),
    })!;
    (made.engine as PageEngine).onFlattened?.(3);
    expect(flattened).toHaveBeenCalledWith(3);
    const png = vi.spyOn(made.engine, "drawingPng").mockResolvedValue(new Blob(["p"]));
    const make = setPicture.mock.calls[0]![0];
    const entries = [] as const;
    await make(entries);
    expect(png).toHaveBeenCalledWith(entries);
    made.sync.destroy();
  });

  it("#82: pixels from your partner that the engine can't draw are counted by the sync (toward the cut-off)", () => {
    const bad = vi.spyOn(DoodleSync.prototype, "badPixels");
    const room = fakeDoodleRoom("host", { partner: false });
    const made = createDoodle({
      code: "ABCDEF",
      you: "host",
      page: 7,
      connection: asConnection(room),
    })!;
    expect(bad).not.toHaveBeenCalled();
    made.engine.onBadPixels?.();
    expect(bad).toHaveBeenCalledTimes(1);
    made.sync.destroy();
  });
});
