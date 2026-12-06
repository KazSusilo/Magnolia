import { describe, expect, it } from "vitest";
import {
  DEFAULT_BOOTH,
  LAYOUTS,
  STEPS,
  canChooseCrop,
  layoutName,
  nextTimer,
  photoCount,
} from "./booth";
import { parseClientMessage, parseServerMessage } from "./messages";

describe("the layouts (as agreed: written out here, not read from the code)", () => {
  it("six layouts (#17 added Grid L), in this order, with their names, photo counts and print size", () => {
    // A "strip" is 2×6 in (printed as two identical strips side by side on a 4×6 sheet, like a real
    // photobooth); a "card" is a full 4×6 in, so its photos are bigger.
    expect(LAYOUTS.map((l) => [l.id, l.name, l.shots, l.format])).toEqual([
      ["4-cut", "4-cut", 4, "strip"],
      ["3-cut", "3-cut", 3, "strip"],
      ["2-cut", "2-cut", 2, "card"],
      ["grid", "Grid W", 4, "card"], // (wide: the sideways grid)
      ["grid-vertical", "Grid L", 4, "card"], // (long: the upright grid)
      ["polaroid", "Polaroid", 1, "card"],
    ]);
  });

  it("each layout's name, for messages like 'Sam chose the Grid W'", () => {
    expect(layoutName("4-cut")).toBe("4-cut");
    expect(layoutName("grid")).toBe("Grid W");
    expect(layoutName("grid-vertical")).toBe("Grid L");
    expect(layoutName("polaroid")).toBe("Polaroid");
  });

  it("the steps of the photobooth, in order", () => {
    // #17 P1: "Frame" became "Style" (the look of the card; "frame" was easy to confuse with the layout).
    expect(STEPS).toEqual(["layout", "shoot", "pick", "style", "done"]);
  });

  it("a new booth: the 4-cut, the host on the left, on the Layout step, nobody ready", () => {
    expect(DEFAULT_BOOTH).toEqual({
      layout: "4-cut",
      left: "host",
      step: "layout",
      ready: { host: false, guest: false },
      // #17 P6: the Get ready settings start on 1 by 1 with a 3 s timer, Halves; no photos yet.
      shoot: {
        timer: 3,
        oneByOne: true,
        crop: "halves",
        screen: "get-ready",
        photos: [],
        run: null,
        stopped: null,
      },
    });
  });

  it("#17 P2: most photos are one camera's shape (16:9); Grid vertical and Polaroid are square; Grid is sideways", () => {
    expect(LAYOUTS.map((l) => [l.id, l.orientation, l.photoAspect])).toEqual([
      ["4-cut", "upright", 16 / 9],
      ["3-cut", "upright", 16 / 9],
      ["2-cut", "upright", 16 / 9],
      ["grid", "sideways", 16 / 9],
      ["grid-vertical", "upright", 1],
      ["polaroid", "polaroid", 1],
    ]);
  });

  it("#17 P3: Halves or Full is a choice on the 2-cut and the Grid only (the rest are always Halves)", () => {
    expect(LAYOUTS.map((l) => [l.id, canChooseCrop(l.id)])).toEqual([
      ["4-cut", false],
      ["3-cut", false],
      ["2-cut", true],
      ["grid", true],
      ["grid-vertical", false],
      ["polaroid", false],
    ]);
  });

  it("#17 P7: each layout's photos plus 2 extras for Pick: 6, 5, 4, 6, 6, 3", () => {
    expect(LAYOUTS.map((l) => photoCount(l.id))).toEqual([6, 5, 4, 6, 6, 3]);
  });

  it("#17 P6: the timer cycles 3 → 5 → 10 → 3", () => {
    expect([nextTimer(3), nextTimer(5), nextTimer(10)]).toEqual([5, 10, 3]);
  });
});

describe("booth messages", () => {
  const client = (m: unknown) => parseClientMessage(JSON.stringify(m));
  const server = (m: unknown) => parseServerMessage(JSON.stringify(m));
  const shoot = {
    timer: 3,
    oneByOne: true,
    crop: "halves",
    screen: "get-ready",
    photos: [],
    run: null,
    stopped: null,
  };
  const booth = {
    layout: "grid",
    left: "guest",
    step: "layout",
    ready: { host: true, guest: false },
    shoot,
  };

  it.each(["4-cut", "3-cut", "2-cut", "grid", "grid-vertical", "polaroid"])(
    "choosing %s is accepted",
    (layout) => {
      expect(client({ type: "set-layout", layout })).toEqual({ type: "set-layout", layout });
    },
  );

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
    const msg = { type: "booth", booth, by: "guest", at: 1_000 };
    expect(server(msg)).toEqual(msg);
    expect(server({ ...msg, at: undefined })).toBeNull(); // (#17: the room's clock, for the countdown)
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
      at: 1_000,
    };
    expect(server(welcome)).toMatchObject({ booth });
    expect(server({ ...welcome, booth: undefined })).toBeNull(); // (no booth state: refused)
  });
});

describe("#17 shoot messages", () => {
  const client = (m: unknown) => parseClientMessage(JSON.stringify(m));
  const server = (m: unknown) => parseServerMessage(JSON.stringify(m));
  const settings = { timer: 3, oneByOne: true, crop: "halves" };

  it("P6: the settings: a 3, 5 or 10 s timer, 1 by 1 on or off, Halves or Full", () => {
    for (const timer of [3, 5, 10]) {
      expect(client({ type: "set-shoot", ...settings, timer })).toEqual({
        type: "set-shoot",
        ...settings,
        timer,
      });
    }
    expect(
      client({ type: "set-shoot", ...settings, crop: "full", oneByOne: false }),
    ).not.toBeNull();
    for (const timer of [0, 1, 4, 11, 60, -3, "10", undefined]) {
      expect(client({ type: "set-shoot", ...settings, timer })).toBeNull();
    }
    expect(client({ type: "set-shoot", ...settings, crop: "quarters" })).toBeNull();
    expect(client({ type: "set-shoot", ...settings, oneByOne: "yes" })).toBeNull();
  });

  it("P8: a Ready can name the settings you saw", () => {
    const ready = { type: "set-ready", ready: true, layout: "grid", shoot: settings };
    expect(client(ready)).toEqual(ready);
    expect(client({ ...ready, shoot: { ...settings, crop: "zoomed" } })).toBeNull();
    expect(client({ ...ready, shoot: { ...settings, timer: 7 } })).toBeNull();
  });

  it("P19, P20: Stop, with why (you pressed it, your camera went off, the video connection dropped)", () => {
    for (const reason of ["stop", "camera-off", "connection"]) {
      expect(client({ type: "stop-shoot", reason })).toEqual({ type: "stop-shoot", reason });
    }
    // ("left" is only the room's to say: someone's connection to it closed.)
    expect(client({ type: "stop-shoot", reason: "left" })).toBeNull();
    expect(client({ type: "stop-shoot" })).toBeNull();
  });

  it("the shoot state: at most 6 photos, each with who was on the left; a run of 1 to 6", () => {
    const shoot = {
      ...settings,
      screen: "shooting",
      photos: ["host", "guest"],
      run: { startedAt: 5_000, count: 4, sides: ["guest"] },
      stopped: { by: "host", reason: "left" },
    };
    const base = {
      type: "booth",
      by: "host",
      at: 9_000,
      booth: { layout: "4-cut", left: "host", step: "shoot", ready: { host: false, guest: false } },
    };
    expect(server({ ...base, booth: { ...base.booth, shoot } })).not.toBeNull();
    const bad = [
      { ...shoot, photos: Array(7).fill("host") },
      { ...shoot, photos: ["boss"] },
      { ...shoot, run: { ...shoot.run, count: 0 } },
      { ...shoot, run: { ...shoot.run, count: 7 } },
      { ...shoot, screen: "party" },
      { ...shoot, stopped: { by: "host", reason: "bored" } },
    ];
    for (const b of bad) expect(server({ ...base, booth: { ...base.booth, shoot: b } })).toBeNull();
  });
});
