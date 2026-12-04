import { describe, expect, it } from "vitest";
import { DEFAULT_BOOTH, LAYOUTS, STEPS, layoutName } from "./booth";
import { parseClientMessage, parseServerMessage } from "./messages";

describe("the layouts (as agreed: written out here, not read from the code)", () => {
  it("five layouts, in this order, with their names, photo counts and print size", () => {
    // A "strip" is 2×6 in (printed as two identical strips side by side on a 4×6 sheet, like a real
    // photobooth); a "card" is a full 4×6 in, so its photos are bigger.
    expect(LAYOUTS.map((l) => [l.id, l.name, l.shots, l.format])).toEqual([
      ["4-cut", "4-cut", 4, "strip"],
      ["3-cut", "3-cut", 3, "strip"],
      ["2-cut", "2-cut", 2, "card"],
      ["grid", "Grid", 4, "card"],
      ["polaroid", "Polaroid", 1, "card"],
    ]);
  });

  it("each layout's name, for messages like 'Sam chose the Grid'", () => {
    expect(layoutName("4-cut")).toBe("4-cut");
    expect(layoutName("grid")).toBe("Grid");
    expect(layoutName("polaroid")).toBe("Polaroid");
  });

  it("the steps of the photobooth, in order", () => {
    expect(STEPS).toEqual(["layout", "shoot", "pick", "frame", "done"]);
  });

  it("a new booth: the 4-cut, the host on the left, on the Layout step, nobody ready", () => {
    expect(DEFAULT_BOOTH).toEqual({
      layout: "4-cut",
      left: "host",
      step: "layout",
      ready: { host: false, guest: false },
    });
  });
});

describe("booth messages", () => {
  const client = (m: unknown) => parseClientMessage(JSON.stringify(m));
  const server = (m: unknown) => parseServerMessage(JSON.stringify(m));
  const booth = {
    layout: "grid",
    left: "guest",
    step: "layout",
    ready: { host: true, guest: false },
  };

  it.each(["4-cut", "3-cut", "2-cut", "grid", "polaroid"])("choosing %s is accepted", (layout) => {
    expect(client({ type: "set-layout", layout })).toEqual({ type: "set-layout", layout });
  });

  it.each([["strip-4"], ["single"], [""], [4], [null], [{ id: "4-cut" }]])(
    "a made-up (or old) layout (%j) is refused",
    (layout) => {
      expect(client({ type: "set-layout", layout })).toBeNull();
    },
  );

  it("Swap sides, Ready / not ready, and Back are messages with nothing else in them", () => {
    expect(client({ type: "swap-sides" })).toEqual({ type: "swap-sides" });
    expect(client({ type: "swap-sides", left: "guest" })).toEqual({ type: "swap-sides" }); // extras dropped
    // Ready says which layout you saw, so it can't land on one your partner switched to a split-second earlier.
    const ready = { type: "set-ready", ready: true, layout: "grid" };
    expect(client(ready)).toEqual(ready);
    expect(client({ ...ready, ready: false })).toEqual({ ...ready, ready: false });
    expect(client({ ...ready, ready: "yes" })).toBeNull();
    expect(client({ type: "set-ready", ready: true })).toBeNull(); // (no layout: refused)
    expect(client({ type: "step-back" })).toEqual({ type: "step-back" });
  });

  it("the room's 'booth' update: the whole state, and who changed it", () => {
    const msg = { type: "booth", booth, by: "guest" };
    expect(server(msg)).toEqual(msg);
    expect(server({ ...msg, booth: { ...booth, left: "boss" } })).toBeNull();
    expect(server({ ...msg, booth: { ...booth, layout: "poster" } })).toBeNull();
    expect(server({ ...msg, booth: { ...booth, step: "party" } })).toBeNull();
    expect(server({ ...msg, booth: { ...booth, ready: { host: true } } })).toBeNull();
  });

  it("the welcome carries the current booth state", () => {
    const welcome = {
      type: "welcome",
      you: { role: "guest", name: "Sam" },
      peers: [],
      maxParticipants: 2,
      booth,
    };
    expect(server(welcome)).toMatchObject({ booth });
    expect(server({ ...welcome, booth: undefined })).toBeNull(); // (no booth state: refused)
  });
});
