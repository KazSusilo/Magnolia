import { describe, expect, it } from "vitest";
import { DEFAULT_BOOTH, LAYOUTS, layoutName } from "./booth";
import { parseClientMessage, parseServerMessage } from "./messages";

describe("the strip layouts (as agreed: written out here, not read from the code)", () => {
  it("five layouts, in this order, with these names and photo counts", () => {
    expect(LAYOUTS.map((l) => [l.id, l.name, l.shots])).toEqual([
      ["strip-4", "Classic strip", 4],
      ["grid-2x2", "Grid", 4],
      ["strip-3", "Short strip", 3],
      ["strip-2", "2-cut", 2],
      ["single", "Single photo", 1],
    ]);
  });

  it("each layout's name, for messages like 'Sam chose the Grid'", () => {
    expect(layoutName("strip-4")).toBe("Classic strip");
    expect(layoutName("grid-2x2")).toBe("Grid");
    expect(layoutName("strip-2")).toBe("2-cut");
    expect(layoutName("single")).toBe("Single photo");
  });

  it("a new booth starts with the classic strip, the host on the left", () => {
    expect(DEFAULT_BOOTH).toEqual({ layout: "strip-4", left: "host" });
  });
});

describe("booth messages", () => {
  const client = (m: unknown) => parseClientMessage(JSON.stringify(m));
  const server = (m: unknown) => parseServerMessage(JSON.stringify(m));

  it.each(["strip-4", "grid-2x2", "strip-3", "strip-2", "single"])(
    "choosing %s is accepted",
    (layout) => {
      expect(client({ type: "set-layout", layout })).toEqual({ type: "set-layout", layout });
    },
  );

  it.each([["strip-9"], [""], [4], [null], [{ id: "strip-4" }]])(
    "a made-up layout (%j) is refused",
    (layout) => {
      expect(client({ type: "set-layout", layout })).toBeNull();
    },
  );

  it("Swap sides is a message with nothing else in it", () => {
    expect(client({ type: "swap-sides" })).toEqual({ type: "swap-sides" });
    expect(client({ type: "swap-sides", left: "guest" })).toEqual({ type: "swap-sides" }); // extras dropped
  });

  it("the room's 'booth' update: the whole state, and who changed it", () => {
    const msg = { type: "booth", booth: { layout: "grid-2x2", left: "guest" }, by: "guest" };
    expect(server(msg)).toEqual(msg);
    expect(server({ ...msg, booth: { layout: "grid-2x2", left: "boss" } })).toBeNull();
    expect(server({ ...msg, booth: { layout: "poster", left: "host" } })).toBeNull();
  });

  it("the welcome carries the current booth state", () => {
    const welcome = {
      type: "welcome",
      you: { role: "guest", name: "Sam" },
      peers: [],
      maxParticipants: 2,
      booth: { layout: "single", left: "guest" },
    };
    expect(server(welcome)).toMatchObject({ booth: { layout: "single", left: "guest" } });
    expect(server({ ...welcome, booth: undefined })).toBeNull(); // (no booth state: refused)
  });
});
