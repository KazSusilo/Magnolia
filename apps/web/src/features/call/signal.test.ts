import { describe, expect, it } from "vitest";
import { SignalMeter, gradeOf, placeBars, signalNote } from "./signal";

describe("#36 P11: the note says what the bars say (changed after trying it: it said weak when green)", () => {
  // (Changed by #38 P11: "photos aren't affected" only on Shoot, where photos are taken; it was every photobooth
  // step.)
  it("on Shoot: weak / okay (photos aren't affected), good", () => {
    expect(signalNote("Sienna", "shoot", 1, "partner").text).toBe(
      "Sienna's connection is weak, photos aren't affected",
    );
    expect(signalNote("Sienna", "shoot", 2, "partner").text).toBe(
      "Sienna's connection is okay, photos aren't affected",
    );
    expect(signalNote("Sienna", "shoot", 3, "partner").text).toBe("Sienna's connection is good");
  });

  it("#38 P11: every other step (Layout, Pick, Style, Done): just the connection", () => {
    for (const step of ["layout", "pick", "style", "done"] as const) {
      expect(signalNote("Sienna", step, 1, "partner").text).toBe("Sienna's connection is weak");
      expect(signalNote("Sienna", step, 2, "partner").text).toBe("Sienna's connection is okay");
      expect(signalNote("Sienna", step, 3, "partner").text).toBe("Sienna's connection is good");
    }
  });

  it("in the lobby: just the connection", () => {
    expect(signalNote("Sienna", "lobby", 1, "partner").text).toBe("Sienna's connection is weak");
    expect(signalNote("Sienna", "lobby", 2, "partner").text).toBe("Sienna's connection is okay");
    expect(signalNote("Sienna", "lobby", 3, "partner").text).toBe("Sienna's connection is good");
  });

  it("opens by itself only on the Shoot step, and only for red or yellow", () => {
    expect(signalNote("Sienna", "shoot", 1, "partner").autoOpen).toBe(true);
    expect(signalNote("Sienna", "shoot", 2, "partner").autoOpen).toBe(true);
    expect(signalNote("Sienna", "shoot", 3, "partner").autoOpen).toBe(false);
    for (const step of ["lobby", "layout", "pick", "style", "done"] as const)
      expect(signalNote("Sienna", step, 1, "partner").autoOpen).toBe(false);
  });
});

describe("#36 P11: whose connection the note names (changed after trying it)", () => {
  it("yours, hers, or not known yet", () => {
    expect(signalNote("Sienna", "shoot", 1, "you").text).toBe(
      "Your connection is weak, photos aren't affected",
    );
    expect(signalNote("Sienna", "shoot", 1, "unknown").text).toBe(
      "The connection is weak, photos aren't affected",
    );
    expect(signalNote("Sienna", "pick", 1, "you").text).toBe("Your connection is weak"); // (#38 P11)
    expect(signalNote("Sienna", "lobby", 2, "you").text).toBe("Your connection is okay");
    expect(signalNote("Sienna", "lobby", 3, "unknown").text).toBe("The connection is good");
  });
});

describe("#36 P10: which tile the bars go on", () => {
  it("what you receive is poor: hers if she's held back; yours if she's sending fine; both if not known", () => {
    expect(placeBars({ incoming: 1, outgoing: null, partnerHeld: true })).toEqual({
      you: null,
      partner: { bars: 1, whose: "partner" },
    });
    expect(placeBars({ incoming: 1, outgoing: null, partnerHeld: false })).toEqual({
      you: { bars: 1, whose: "you" },
      partner: null,
    });
    expect(placeBars({ incoming: 2, outgoing: null, partnerHeld: undefined })).toEqual({
      you: { bars: 2, whose: "unknown" },
      partner: { bars: 2, whose: "unknown" },
    });
  });

  it("your own upload held back: yours; with a poor download too, the worse of the two", () => {
    expect(placeBars({ incoming: null, outgoing: 2, partnerHeld: true })).toEqual({
      you: { bars: 2, whose: "you" },
      partner: null,
    });
    expect(placeBars({ incoming: 1, outgoing: 2, partnerHeld: false })).toEqual({
      you: { bars: 1, whose: "you" },
      partner: null,
    });
    // Not known yet and you're held back: yours is yours; hers says "The connection".
    expect(placeBars({ incoming: 1, outgoing: 2, partnerHeld: undefined })).toEqual({
      you: { bars: 1, whose: "you" },
      partner: { bars: 1, whose: "unknown" },
    });
  });

  it("nothing weak: nothing shown", () => {
    expect(placeBars({ incoming: null, outgoing: null, partnerHeld: undefined })).toEqual({
      you: null,
      partner: null,
    });
  });
});

describe("#36 P10: your own upload's meter starts hidden", () => {
  it("good from the start: never shown (no green flash on your tile); a held-back drop shows after 2 s", () => {
    const m = new SignalMeter({ startHidden: true });
    const at = (shortSide: number) => ({ shortSide, fps: 30, msSinceFrame: 0 });
    expect(m.next(at(720), 0, 720)).toBeNull();
    expect(m.next(at(200), 1_000, 720)).toBeNull();
    expect(m.next(at(200), 2_000, 720)).toBeNull();
    expect(m.next(at(200), 3_000, 720)).toBe(1);
  });
});

/** #36 P10: the signal bars' rules, written from docs/specs/36-polish-r5.md before the code. */
const at = (shortSide: number, fps = 30, msSinceFrame = 0) => ({ shortSide, fps, msSinceFrame });

describe("#36 P10: how a picture is graded (720p camera)", () => {
  it("green: 720p (the short side) at 20+ frames a second", () => {
    expect(gradeOf(at(720, 30), 720)).toBe(3);
    expect(gradeOf(at(720, 20), 720)).toBe(3);
    expect(gradeOf(at(1080, 30), 720)).toBe(3); // (more than full is still full)
  });

  it("yellow: 360p up to just under 720p, or 12–19 frames a second", () => {
    expect(gradeOf(at(719), 720)).toBe(2);
    expect(gradeOf(at(360), 720)).toBe(2);
    expect(gradeOf(at(720, 19.9), 720)).toBe(2);
    expect(gradeOf(at(720, 12), 720)).toBe(2);
  });

  it("red: under 360p, or under 12 frames a second, or no new frame for 1 s", () => {
    expect(gradeOf(at(359), 720)).toBe(1);
    expect(gradeOf(at(720, 11.9), 720)).toBe(1);
    expect(gradeOf(at(720, 30, 1_000), 720)).toBe(1);
    expect(gradeOf(at(720, 30, 999), 720)).toBe(3);
  });

  it("the worse of size and smoothness wins", () => {
    expect(gradeOf(at(359, 30), 720)).toBe(1);
    expect(gradeOf(at(720, 5), 720)).toBe(1);
    expect(gradeOf(at(500, 15), 720)).toBe(2);
  });
});

describe("#36 Decision 4: a partner whose camera gives less than 720p", () => {
  it("full means the most their camera gives: a 480p camera at 480p is green", () => {
    expect(gradeOf(at(480), 480)).toBe(3);
    expect(gradeOf(at(479), 480)).toBe(2);
  });

  it("a camera claiming more than 720p still needs only 720p (the call is sent at 720p at most)", () => {
    expect(gradeOf(at(720), 2160)).toBe(3);
    expect(gradeOf(at(719), 2160)).toBe(2);
  });
});

describe("#36 P10: when the bars show (one reading a second)", () => {
  /** Feeds one reading a second from `from`, returning what's shown after each. */
  function run(
    meter: SignalMeter,
    from: number,
    readings: Array<ReturnType<typeof at> | null>,
    full = 720,
  ) {
    return readings.map((r, i) => meter.next(r, from + i * 1_000, full));
  }

  it("at the start of a call they show straight away, then green for 2 s once good, then gone", () => {
    const m = new SignalMeter();
    expect(run(m, 0, [at(180), at(400), at(720), at(720), at(720), at(720)])).toEqual([
      1,
      2,
      3,
      3,
      null, // (green for 2 s: shown at 2 s and 3 s, gone at 4 s)
      null,
    ]);
  });

  it("a drop must last 2 s before they show (a 1 s blip shows nothing)", () => {
    const m = new SignalMeter();
    run(m, 0, [at(720), at(720), at(720)]); // (good from the start: green, then gone)
    expect(run(m, 10_000, [at(400), at(720), at(720)])).toEqual([null, null, null]);
    expect(run(m, 20_000, [at(400), at(400), at(400), at(720)])).toEqual([null, null, 2, 3]);
  });

  it("while shown they follow the picture; green again lasts 2 s, a drop during it shows again at once", () => {
    const m = new SignalMeter();
    run(m, 0, [at(720), at(720), at(720)]);
    expect(
      run(m, 10_000, [
        at(300),
        at(300),
        at(300),
        at(500),
        at(720),
        at(400),
        at(720),
        at(720),
        at(720),
      ]),
    ).toEqual([null, null, 1, 2, 3, 2, 3, 3, null]);
  });

  it("an empty reading (the statistics skipped a beat) changes nothing: green still lasts its full 2 s (changed after trying it)", () => {
    const m = new SignalMeter();
    expect(m.next(at(200), 0, 720)).toBe(1);
    expect(m.next(null, 1_000, 720)).toBe(1); // (kept, not cleared)
    expect(m.next(at(720), 2_000, 720)).toBe(3);
    expect(m.next(null, 3_000, 720)).toBe(3);
    expect(m.next(at(720), 3_999, 720)).toBe(3); // (1.999 s of green)
    expect(m.next(at(720), 4_000, 720)).toBeNull(); // (2 s: gone)
  });

  it("before any picture: nothing shown", () => {
    const m = new SignalMeter();
    expect(m.next(null, 0, 720)).toBeNull();
    expect(m.next(at(200), 1_000, 720)).toBe(1); // (the first picture: straight away)
  });
});
