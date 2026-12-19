import { describe, expect, it } from "vitest";
import { dialedLine } from "./dialedIn";

/**
 * #65 (Dialed In part 2), P14: the line under each guess at the reveal, from docs/specs/63-dialed-in.md (the table
 * and the never-the-same rules). Written before the code.
 */
const BANDS: Array<[number, number, string[]]> = [
  [100, 100, ["Are you cheating?", "FBI hearing division?", "Show-off"]],
  [90, 99.9, ["Smooth operator", "Okay, Mozart", "Your ears went to private school"]],
  [75, 89.9, ["Respectfully, almost", "Close enough for jazz", "Your ears had a good day"]],
  [55, 74.9, ["Respectable. Barely.", "Not bad for a human", "Points for confidence"]],
  [35, 54.9, ["Off key, but brave", "The vibes were there", "Karaoke-level accuracy"]],
  [15, 34.9, ["Did you mute the tab?", "That was a guess, wasn't it?", "Not even in the same key"]],
  [
    0,
    14.9,
    [
      "Are you deaf or something?",
      "Different postcode entirely",
      "That's not a note, that's a cry for help",
    ],
  ],
];
const STARTS = [166, 200, 244, 440, 612, 1082];

describe("#65 P14: the lines", () => {
  it("each band's lines, at both ends of the band", () => {
    for (const [low, high, lines] of BANDS)
      for (const s of [low, high])
        for (const start of STARTS)
          for (const seat of [0, 1] as const)
            for (let round = 0; round < 9; round++)
              expect(lines).toContain(dialedLine(s, seat, round, start));
  });

  it("just under a band's bottom is the band below (#65: 90 → 89.9, 15 → 14.9)", () => {
    expect(BANDS[2]![2]).toContain(dialedLine(89.9, 0, 0, 440));
    expect(BANDS[1]![2]).toContain(dialedLine(90, 0, 0, 440));
    expect(BANDS[5]![2]).toContain(dialedLine(15, 0, 0, 440));
    expect(BANDS[6]![2]).toContain(dialedLine(14.9, 0, 0, 440));
    expect(BANDS[0]![2]).toContain(dialedLine(100, 0, 0, 440));
    expect(BANDS[1]![2]).toContain(dialedLine(99.9, 0, 0, 440));
  });
  it("never the same as your partner's in the same band, the same round", () => {
    for (const [s] of BANDS)
      for (const start of STARTS)
        for (let round = 0; round < 9; round++)
          expect(dialedLine(s, 0, round, start)).not.toBe(dialedLine(s, 1, round, start));
  });

  it("never your own last round's again, in the same band two rounds running", () => {
    for (const [s] of BANDS)
      for (const start of STARTS)
        for (const seat of [0, 1] as const)
          for (let round = 1; round < 9; round++)
            expect(dialedLine(s, seat, round, start)).not.toBe(
              dialedLine(s, seat, round - 1, start),
            );
  });

  it("where the turning starts comes from the first note: not always the same first line", () => {
    const firsts = new Set(STARTS.map((start) => dialedLine(100, 0, 0, start)));
    expect(firsts.size).toBeGreaterThan(1);
  });

  it("the same answer every time (both screens agree)", () => {
    expect(dialedLine(72.3, 1, 4, 612.5)).toBe(dialedLine(72.3, 1, 4, 612.5));
  });
});
