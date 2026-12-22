import { describe, expect, it } from "vitest";
import { DEFAULT_BOOTH, LAYOUTS, STEPS, layoutName, nextTimer, photoCount } from "./booth";
import { parseClientMessage, parseServerMessage } from "./messages";

describe("the layouts (as agreed: written out here, not read from the code)", () => {
  it("four layouts (#17: the 3-cut and the upright grid dropped), in this order, with their names, photo counts and print size", () => {
    // A "strip" is 2×6 in (printed as two identical strips side by side on a 4×6 sheet, like a real
    // photobooth); a "card" is a full 4×6 in, so its photos are bigger.
    expect(LAYOUTS.map((l) => [l.id, l.name, l.shots, l.format])).toEqual([
      ["4-cut", "4 cut", 4, "strip"],
      ["grid", "Grid", 4, "card"],
      ["2-cut", "2 cut", 2, "card"],
      ["polaroid", "Polaroid", 1, "card"],
    ]);
  });

  it("each layout's name, for messages like 'Sam chose the Grid'", () => {
    expect(layoutName("4-cut")).toBe("4 cut");
    expect(LAYOUTS.map((l) => l.line)).toEqual(["Classic", "2×2", "Two shots", "Instant photo"]);
    expect(layoutName("grid")).toBe("Grid");
    expect(layoutName("polaroid")).toBe("Polaroid");
  });

  it("the steps of the photobooth, in order", () => {
    // #17 P1: "Frame" became "Style" (the look of the card; "frame" was easy to confuse with the layout).
    expect(STEPS).toEqual(["layout", "shoot", "pick", "style", "done"]);
  });

  it("a new booth (#20 P1): in the lobby with the Photobooth chosen; the 4-cut, the host on the left, nobody ready", () => {
    expect(DEFAULT_BOOTH).toEqual({
      // #59: no Suit Yourself game unless you're in it.
      suitYourself: null,
      // #63: no Dialed In match unless you're in it.
      dialedIn: null,
      // #68: nor a Stacked game.
      stacked: null,
      // #80: nor a Doodle page.
      doodle: null,
      // #20 P1, P2: a new room starts in the lobby, the Photobooth chosen; no colours or names yet (each
      // person's is set when they arrive, P14).
      activity: "photobooth",
      // #30 P15, P11, P17: both on the Photobooth, no local times yet, no roll.
      picks: { host: "photobooth", guest: "photobooth" },
      times: { host: null, guest: null },
      roll: null,
      // #30 P33, P38, P35: each of you on the 4-cut and White to start; nobody has placed a photo.
      layouts: { host: "4-cut", guest: "4-cut" },
      frames: { host: "white", guest: "white" },
      pickBy: [],
      colours: { host: null, guest: null },
      names: { host: null, guest: null },
      layout: "4-cut",
      left: "host",
      step: "lobby",
      ready: { host: false, guest: false },
      // #32 P12: nobody has selected different ones.
      clash: false,
      // #17 P6: the Get ready settings start on 1 by 1 with a 3 s timer, Halves; no photos yet.
      shoot: {
        timer: 3,
        oneByOne: true,
        screen: "get-ready",
        photos: [],
        run: null,
        stopped: null,
      },
      // #18 P5: no card until the shoot is done.
      pick: [],
      // #19 P2, P9: White, and no date until the host says.
      frame: "white",
      date: null,
      // #25 P2, P9: no choice on the Done screen yet; nobody new in a seat.
      choice: null,
      newPerson: { host: false, guest: false },
      // #55: no Colour Match state outside it.
      colourMatch: null,
    });
  });

  it("#17 P2: every photo is one camera's shape (16:9), the Polaroid too; the Grid is sideways", () => {
    expect(LAYOUTS.map((l) => [l.id, l.orientation, l.photoAspect])).toEqual([
      ["4-cut", "upright", 16 / 9],
      ["grid", "sideways", 16 / 9],
      ["2-cut", "upright", 16 / 9],
      ["polaroid", "polaroid", 16 / 9],
    ]);
  });

  it("#17 P2: the cards are shaped to the 16:9 photos (width ÷ height): 2×5, 4×5, 6×4, 4×3 in", () => {
    expect(LAYOUTS.map((l) => [l.id, l.cardAspect])).toEqual([
      ["4-cut", 2 / 5],
      ["grid", 6 / 4],
      ["2-cut", 4 / 5],
      ["polaroid", 4 / 3],
    ]);
  });

  it("#17 P7: each layout's photos plus 2 extras for Pick: 6, 6, 4, 3", () => {
    expect(LAYOUTS.map((l) => photoCount(l.id))).toEqual([6, 6, 4, 3]);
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
    screen: "get-ready",
    photos: [],
    run: null,
    stopped: null,
  };
  const booth = {
    // #59: no Suit Yourself game outside it.
    suitYourself: null,
    // #63: nor a Dialed In match.
    dialedIn: null,
    // #68: nor a Stacked game.
    stacked: null,
    // #80: nor a Doodle page.
    doodle: null,
    activity: "photobooth",
    picks: { host: "photobooth", guest: "draw" },
    times: { host: 540, guest: null },
    roll: null,
    layouts: { host: "grid", guest: "grid" },
    frames: { host: "white", guest: "black" },
    pickBy: [],
    colours: { host: "pink", guest: "lime" }, // (changed by #36 P3: Teal is gone)
    names: { host: "Alex", guest: null },
    layout: "grid",
    left: "guest",
    step: "layout",
    ready: { host: true, guest: false },
    clash: false,
    shoot,
    pick: [],
    frame: "white",
    date: null,
    choice: null,
    newPerson: { host: false, guest: false },
    colourMatch: null,
  };

  it.each(["4-cut", "2-cut", "grid", "polaroid"])("choosing %s is accepted", (layout) => {
    expect(client({ type: "set-layout", layout })).toEqual({ type: "set-layout", layout });
  });

  it.each([
    ["strip-4"],
    ["single"],
    ["3-cut"],
    ["grid-vertical"],
    [""],
    [4],
    [null],
    [{ id: "4-cut" }],
  ])("a made-up (or old) layout (%j) is refused", (layout) => {
    expect(client({ type: "set-layout", layout })).toBeNull();
  });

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
    // #18: the card: at most 4 slots, photos 0–5.
    expect(server({ ...msg, booth: { ...booth, pick: [0, null, 5, 1] } })).not.toBeNull();
    expect(server({ ...msg, booth: { ...booth, pick: [0, 1, 2, 3, 4] } })).toBeNull();
    expect(server({ ...msg, booth: { ...booth, pick: [6] } })).toBeNull();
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
  const settings = { timer: 3, oneByOne: true };

  it("P6: the settings: a 3, 5 or 10 s timer and 1 by 1 on or off (Halves only: no crop to set)", () => {
    for (const timer of [3, 5, 10]) {
      expect(client({ type: "set-shoot", ...settings, timer })).toEqual({
        type: "set-shoot",
        ...settings,
        timer,
      });
    }
    // A crop (from an old page) is just dropped: there's no Full any more.
    expect(client({ type: "set-shoot", ...settings, crop: "full" })).toEqual({
      type: "set-shoot",
      ...settings,
    });
    for (const timer of [0, 1, 4, 11, 60, -3, "10", undefined]) {
      expect(client({ type: "set-shoot", ...settings, timer })).toBeNull();
    }
    expect(client({ type: "set-shoot", ...settings, oneByOne: "yes" })).toBeNull();
  });

  it("P8: a Ready can name the settings you saw", () => {
    const ready = { type: "set-ready", ready: true, layout: "grid", shoot: settings };
    expect(client(ready)).toEqual(ready);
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
