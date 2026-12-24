import { describe, expect, it } from "vitest";
import { DEFAULT_BOOTH } from "./booth";
import { ROOM_ACTIVITIES } from "./lobby";
import { parseClientMessage, parseServerMessage } from "./messages";

/** #20 the lobby's messages (tests written from docs/specs/20-lobby.md before the code). */
describe("#20 the lobby's messages", () => {
  it("P2: the room's activities, in the home page's order (changed by #58: Colour Match live, second; #59: Suit Yourself third, Coming soon; #63: Dialed In fourth; #66: live; #67 P5: each with its group; #68: Stacked fifth; #73: live; #83: Doodle live)", () => {
    expect(ROOM_ACTIVITIES).toEqual([
      { id: "photobooth", available: true, group: "make" },
      { id: "colour-match", available: true, group: "play" },
      // #59: Suit Yourself (live since #62).
      { id: "suit-yourself", available: true, group: "play" },
      // #63: Dialed In (live since #66).
      { id: "dialed-in", available: true, group: "play" },
      // #68: Stacked (live since #73).
      { id: "stacked", available: true, group: "play" },
      // #80: Doodle (live since #83).
      { id: "draw", available: true, group: "make" },
      { id: "word-chain", available: false, group: "play" },
    ]);
  });

  it("P2: choosing an activity names it; only the room's 4 are messages", () => {
    for (const activity of ["photobooth", "draw", "word-chain", "colour-match"]) {
      expect(parseClientMessage(JSON.stringify({ type: "set-activity", activity }))).not.toBeNull();
    }
    for (const activity of ["chess", "", "Photobooth", 1]) {
      expect(parseClientMessage(JSON.stringify({ type: "set-activity", activity }))).toBeNull();
    }
  });

  it("P3: Ready in the lobby names the activity you saw", () => {
    const m = parseClientMessage(
      JSON.stringify({ type: "set-ready", ready: true, layout: "4-cut", activity: "photobooth" }),
    );
    expect(m).toMatchObject({ activity: "photobooth" });
  });

  it("P12, P16: a colour change, and a remembered colour in the hello: only the 8", () => {
    expect(
      // (changed by #36 P3: Teal is gone, so Lime stands in for a valid colour)
      parseClientMessage(JSON.stringify({ type: "set-colour", colour: "lime" })),
    ).not.toBeNull();
    expect(
      parseClientMessage(JSON.stringify({ type: "set-colour", colour: "#14b8a6" })),
    ).toBeNull();
    expect(
      parseClientMessage(JSON.stringify({ type: "hello", name: "Alex", colour: "violet" })),
    ).toMatchObject({ colour: "violet" });
    // (changed by #40 P8: a colour not on the list is ignored in the hello, so an old browser still gets in)
    const hello = parseClientMessage(
      JSON.stringify({ type: "hello", name: "Alex", colour: "gold" }),
    );
    expect(hello).toMatchObject({ type: "hello", name: "Alex" });
    expect(hello && "colour" in hello ? hello.colour : undefined).toBeUndefined();
  });

  it("a booth saved before #20 (no activity, colours or names) still reads, with the defaults", () => {
    const old: Record<string, unknown> = { ...DEFAULT_BOOTH, step: "layout" };
    for (const k of ["activity", "colours", "names"]) delete old[k];
    const m = parseServerMessage(JSON.stringify({ type: "booth", booth: old, by: "host", at: 1 }));
    expect(m && m.type === "booth" && m.booth).toMatchObject({
      step: "layout",
      activity: "photobooth",
      colours: { host: null, guest: null },
      names: { host: null, guest: null },
    });
  });

  it("the booth's colours are only the 8 (or not yet set)", () => {
    const booth = (colours: unknown) =>
      parseServerMessage(
        JSON.stringify({ type: "booth", booth: { ...DEFAULT_BOOTH, colours }, by: "host", at: 1 }),
      );
    expect(booth({ host: "lime", guest: null })).not.toBeNull(); // (changed by #36 P3: Teal is gone)
    expect(booth({ host: "#ff0000", guest: null })).toBeNull();
  });
});

describe("#20 review: names count emoji as one character (as the name box does)", () => {
  const welcome = (name: string, booth = DEFAULT_BOOTH) =>
    parseServerMessage(
      JSON.stringify({
        type: "welcome",
        you: { role: "guest", name },
        peers: [],
        maxParticipants: 2,
        booth: { ...booth, names: { host: null, guest: name } },
        at: 1,
      }),
    );

  it("boundary: 24 emoji (48 code units) is a name the room can send back; 25 isn't", () => {
    expect(welcome("💕".repeat(24))).not.toBeNull();
    expect(welcome("💕".repeat(25))).toBeNull();
    expect(welcome("a".repeat(24))).not.toBeNull();
    expect(welcome("a".repeat(25))).toBeNull();
  });
});

describe("#61: Random includes activities switched on early (the preview switch)", () => {
  it("previewed activities can be landed on, in the lobby's order; without the switch, only the released ones (changed by #62: Suit Yourself is live; #66: Dialed In; #73: Stacked; #83: Doodle, so Word Chain is the one previewed here)", async () => {
    const { rollableActivities } = await import("./lobby");
    const live = ["photobooth", "colour-match", "suit-yourself", "dialed-in", "stacked", "draw"];
    expect(rollableActivities(["word-chain"])).toEqual([...live, "word-chain"]);
    expect(rollableActivities([])).toEqual(live);
    // (A previewed one that's already released isn't counted twice.)
    expect(rollableActivities(["colour-match", "dialed-in"])).toEqual(live);
    // (#68: Stacked was switched on early; live since #73, it's not counted twice either.)
    expect(rollableActivities(["stacked"])).toEqual(live);
    // (#83: Doodle, switched on early until part 3, is live: not counted twice.)
    expect(rollableActivities(["draw"])).toEqual(live);
  });
});
