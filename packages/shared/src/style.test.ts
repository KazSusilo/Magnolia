import { describe, expect, it } from "vitest";
import { BoothStateSchema, DEFAULT_BOOTH } from "./booth";
import { parseClientMessage } from "./messages";
import {
  CARD_PIXELS,
  FRAMES,
  FRAME_NAMES,
  cardFileName,
  cardPlan,
  formatCardDate,
  frameLook,
  localCardDate,
  plausibleCardDate,
} from "./style";

/** #19's Style rules (docs/specs/19-style.md). Numbers and colours are the spec's, written out. */

describe("#19 P2: the 8 styles", () => {
  it("Black, White, Cream, Pink, Blue, Mint, Slate, Gradient, in that order; White by default", () => {
    expect(FRAMES).toEqual([
      "black",
      "white",
      "cream",
      "pink",
      "blue",
      "mint",
      "slate",
      "gradient",
    ]);
    expect(FRAMES.map((f) => FRAME_NAMES[f])).toEqual([
      "Black",
      "White",
      "Cream",
      "Pink",
      "Blue",
      "Mint",
      "Slate",
      "Gradient",
    ]);
    expect(DEFAULT_BOOTH.frame).toBe("white");
  });

  it.each([
    ["black", "#1b1c1f", "#ffffff"],
    ["white", "#ffffff", "#1f1b24"],
    ["cream", "#f3e6d3", "#5c4a32"],
    ["pink", "#fbd3e1", "#8a2c4f"],
    ["blue", "#d4e3fb", "#2a4f8a"],
    ["mint", "#d6efe2", "#2f5e45"],
    ["slate", "#5b5e63", "#ffffff"],
  ] as const)("%s: a %s frame, %s text", (frame, fill, text) => {
    expect(frameLook(frame)).toEqual({ fill: [fill], text });
  });

  it("Gradient: the host's colour at the top fading to the guest's (pink to blue today), white text", () => {
    expect(frameLook("gradient")).toEqual({ fill: ["#e8579c", "#4a86e8"], text: "#ffffff" });
  });
});

describe("#19 P7: the download sizes, exactly the card on screen", () => {
  it.each([
    ["4-cut", 1200, 2836, 1116, 628],
    ["grid", 3000, 1890, 1387.5, 780],
    ["2-cut", 2000, 2432, 1860, 1046],
    ["polaroid", 2400, 1650, 2208, 1242],
  ] as const)("%s: %i × %i, each photo %d × %d", (layout, w, h, pw, ph) => {
    const plan = cardPlan(layout);
    expect({ width: plan.width, height: plan.height }).toEqual({ width: w, height: h });
    for (const p of plan.photos) expect({ w: p.w, h: p.h }).toEqual({ w: pw, h: ph });
  });

  it("4 cut: 4 photos down one column, the border and gaps 42 px, the band 156 px at the bottom", () => {
    const plan = cardPlan("4-cut");
    expect(plan.photos.map((p) => [p.x, p.y])).toEqual([
      [42, 42],
      [42, 712],
      [42, 1382],
      [42, 2052],
    ]);
    expect(plan.band).toEqual({ y: 2680, h: 156 });
  });

  it("Grid: 2 × 2, left to right then down (slots 1 2 / 3 4), gaps 75 px", () => {
    const plan = cardPlan("grid");
    expect(plan.photos.map((p) => [p.x, p.y])).toEqual([
      [75, 75],
      [1537.5, 75],
      [75, 930],
      [1537.5, 930],
    ]);
    expect(plan.band).toEqual({ y: 1710, h: 180 });
  });

  it("the text is the card's width × 0.065 / 0.028 / 0.045 / 0.04 (the date 0.72 of it), as on Pick", () => {
    expect(cardPlan("4-cut").text).toBeCloseTo(78);
    expect(cardPlan("grid").text).toBeCloseTo(84);
    expect(cardPlan("2-cut").text).toBeCloseTo(90);
    expect(cardPlan("polaroid").text).toBeCloseTo(96);
    expect(cardPlan("4-cut").dateText).toBeCloseTo(78 * 0.72);
  });

  it("every size is under the 16.7 megapixels an iPhone allows a drawing canvas", () => {
    for (const { width, height } of Object.values(CARD_PIXELS)) {
      expect(width * height).toBeLessThan(16_777_216);
    }
  });
});

describe("#19 P6, P9: the file name and the card's date", () => {
  it("magnolia-<layout>-<the card's date>.jpg", () => {
    expect(cardFileName("4-cut", "2026-12-06")).toBe("magnolia-4-cut-2026-12-06.jpg");
    expect(cardFileName("polaroid", "2027-01-31")).toBe("magnolia-polaroid-2027-01-31.jpg");
  });

  it("written as on Pick, the same in every time zone: Dec 6, 2026", () => {
    expect(formatCardDate("2026-12-06")).toBe("Dec 6, 2026");
    expect(formatCardDate("2027-01-31")).toBe("Jan 31, 2027");
  });

  it("your own date, from your clock (local time, not UTC)", () => {
    expect(localCardDate(new Date(2026, 11, 6, 23, 59))).toBe("2026-12-06");
    expect(localCardDate(new Date(2027, 0, 1, 0, 0))).toBe("2027-01-01");
  });

  const at = Date.UTC(2026, 11, 6, 12, 0); // noon UTC on 6 Dec 2026
  it("a date that is today somewhere on Earth counts (the UTC day before, of, or after)", () => {
    for (const d of ["2026-12-05", "2026-12-06", "2026-12-07"]) {
      expect(plausibleCardDate(d, at)).toBe(true);
    }
  });

  it("attack: two days away, or not a real date, doesn't", () => {
    for (const d of [
      "2026-12-04",
      "2026-12-08",
      "2025-12-06",
      "2026-02-30",
      "2026-13-01",
      "06/12/2026",
      "",
      "2026-12-6",
    ]) {
      expect(plausibleCardDate(d, at)).toBe(false);
    }
  });

  it("attack: a day that doesn't exist, even inside the window (Nov 31 on Nov 30; Feb 29 in 2026)", () => {
    expect(plausibleCardDate("2026-11-31", Date.UTC(2026, 10, 30, 12))).toBe(false);
    expect(plausibleCardDate("2026-02-29", Date.UTC(2026, 1, 28, 12))).toBe(false);
    expect(plausibleCardDate("2028-02-29", Date.UTC(2028, 1, 29, 12))).toBe(true); // (a leap year)
  });

  it("boundary: just after midnight UTC, yesterday still counts (UTC-12 is still on it)", () => {
    const early = Date.UTC(2026, 11, 6, 0, 1);
    expect(plausibleCardDate("2026-12-05", early)).toBe(true);
    expect(plausibleCardDate("2026-12-04", early)).toBe(false);
  });
});

describe("#19 the booth and the messages", () => {
  it("the booth keeps a frame (White by default) and the host's date (none until it's known)", () => {
    const old = { ...DEFAULT_BOOTH } as Record<string, unknown>;
    delete old.frame;
    delete old.date;
    const parsed = BoothStateSchema.parse(old);
    expect(parsed.frame).toBe("white");
    expect(parsed.date).toBeNull();
    expect(BoothStateSchema.safeParse({ ...DEFAULT_BOOTH, frame: "gold" }).success).toBe(false);
    expect(BoothStateSchema.safeParse({ ...DEFAULT_BOOTH, date: "2026-12-06" }).success).toBe(true);
    expect(BoothStateSchema.safeParse({ ...DEFAULT_BOOTH, date: "<b>hi</b>" }).success).toBe(false);
  });

  it("P3: choose a style: one of the 8", () => {
    for (const frame of ["black", "white", "cream", "pink", "blue", "mint", "slate", "gradient"]) {
      const m = { type: "set-frame", frame };
      expect(parseClientMessage(JSON.stringify(m))).toEqual(m);
    }
  });

  it.each([
    { type: "set-frame", frame: "gold" },
    { type: "set-frame", frame: "ours" }, // (renamed Gradient)
    { type: "set-frame", frame: "" },
    { type: "set-frame", frame: 1 },
    { type: "set-frame" },
  ])("P3 attack: refuses %j", (m) => {
    expect(parseClientMessage(JSON.stringify(m))).toBeNull();
  });

  it("P10: Go again is a Ready that says so", () => {
    const m = { type: "set-ready", ready: true, layout: "4-cut", again: true };
    expect(parseClientMessage(JSON.stringify(m))).toEqual(m);
    expect(parseClientMessage(JSON.stringify({ ...m, again: "yes" }))).toBeNull();
  });

  it("P4, P9: a Ready names the frame you saw, and can carry your date", () => {
    const m = {
      type: "set-ready",
      ready: true,
      layout: "4-cut",
      frame: "gradient",
      date: "2026-12-06",
    };
    expect(parseClientMessage(JSON.stringify(m))).toEqual(m);
    expect(parseClientMessage(JSON.stringify({ ...m, frame: "gold" }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ ...m, date: "x".repeat(11) }))).toBeNull();
  });
});
