import { describe, expect, it } from "vitest";
import { DEFAULT_BOOTH, type BoothState } from "./booth";
import { cardFull, placePhoto } from "./pick";
import { finishShoot } from "./shoot";

/**
 * #18's Pick rules (docs/specs/18-pick.md), shared by the room (the referee) and both browsers. Numbers are the
 * spec's, written out.
 */
const picking = (
  pick: Array<number | null>,
  layout: BoothState["layout"] = "4-cut",
): BoothState => ({
  ...DEFAULT_BOOTH,
  layout,
  step: "pick",
  pick,
  shoot: {
    ...DEFAULT_BOOTH.shoot,
    screen: "done",
    photos: ["host", "host", "guest", "guest", "host", "host"],
  },
});

describe("#18 P5: Pick starts with an empty card", () => {
  it("the last photo of the shoot opens Pick with one empty slot per layout photo (4-cut: 4)", () => {
    const b: BoothState = {
      ...DEFAULT_BOOTH,
      step: "shoot",
      shoot: {
        ...DEFAULT_BOOTH.shoot,
        timer: 10,
        oneByOne: false,
        screen: "shooting",
        photos: ["host", "host", "host", "host", "host"],
        run: { startedAt: 0, count: 1, sides: [] },
      },
    };
    const after = finishShoot(b, 11_000);
    expect(after.step).toBe("pick");
    expect(after.pick).toEqual([null, null, null, null]);
  });

  it("2 cut: 2 slots; Polaroid: 1", () => {
    for (const [layout, slots] of [
      ["2-cut", 2],
      ["polaroid", 1],
    ] as const) {
      const b: BoothState = {
        ...DEFAULT_BOOTH,
        layout,
        step: "shoot",
        shoot: {
          ...DEFAULT_BOOTH.shoot,
          screen: "shooting",
          timer: 10,
          oneByOne: false,
          run: { startedAt: 0, count: slots + 2, sides: [] },
        },
      };
      expect(finishShoot(b, 1_000_000).pick).toHaveLength(slots);
    }
  });

  it("a new booth has no card yet", () => {
    expect(DEFAULT_BOOTH.pick).toEqual([]);
  });
});

describe("#18 P6: putting photos in slots", () => {
  it("a photo into an empty slot", () => {
    expect(placePhoto(picking([null, null, null, null]), 1, 4, null)?.pick).toEqual([
      null,
      4,
      null,
      null,
    ]);
  });

  it("a new photo onto a filled slot: it replaces it (the old one goes back to the photos)", () => {
    expect(placePhoto(picking([0, null, null, null]), 0, 5, 0)?.pick).toEqual([
      5,
      null,
      null,
      null,
    ]);
  });

  it("each photo only once: a photo already on the card moves, and swaps with what was there", () => {
    expect(placePhoto(picking([0, 1, null, null]), 1, 0, 1)?.pick).toEqual([1, 0, null, null]);
    expect(placePhoto(picking([0, null, null, null]), 3, 0, null)?.pick).toEqual([
      null,
      null,
      null,
      0,
    ]);
  });

  it("taking a photo off the card empties its slot", () => {
    expect(placePhoto(picking([0, 1, null, null]), 0, null, 0)?.pick).toEqual([
      null,
      1,
      null,
      null,
    ]);
  });

  it("a move clears both Nexts (you agree on the final card)", () => {
    const b = { ...picking([0, 1, 2, null]), ready: { host: true, guest: false } };
    expect(placePhoto(b, 3, 3, null)?.ready).toEqual({ host: false, guest: false });
  });
});

describe("#18 P6, P7: moves that don't count (attack, boundary, the same-instant race)", () => {
  const card = picking([0, null, null, null]);

  it("P7: the slot changed since you saw it (your partner dropped there first): refused", () => {
    expect(placePhoto(card, 0, 3, null)).toBeNull(); // you saw it empty; it holds photo 0 now
    expect(placePhoto(card, 1, 3, 0)).toBeNull();
  });

  it("slots: 0–3 on a 4-cut; slot 4 and −1 refused", () => {
    expect(placePhoto(card, 3, 2, null)).not.toBeNull();
    expect(placePhoto(card, 4, 2, null)).toBeNull();
    expect(placePhoto(card, -1, 2, null)).toBeNull();
    expect(placePhoto(picking([null], "polaroid"), 1, 0, null)).toBeNull();
  });

  it("photos: only ones that were taken (6 on a 4-cut: 0–5; 6 refused)", () => {
    expect(placePhoto(card, 1, 5, null)).not.toBeNull();
    expect(placePhoto(card, 1, 6, null)).toBeNull();
    expect(placePhoto(card, 1, -1, null)).toBeNull();
    expect(placePhoto(card, 1, 1.5, null)).toBeNull();
  });

  it("only on Pick (not on Layout, Shoot or Style)", () => {
    for (const step of ["layout", "shoot", "style", "done"] as const) {
      expect(placePhoto({ ...card, step }, 1, 2, null)).toBeNull();
    }
  });

  it("a move that changes nothing is not a change (no Nexts cleared, nothing sent)", () => {
    expect(placePhoto(card, 0, 0, 0)).toBeNull();
    expect(placePhoto(card, 1, null, null)).toBeNull();
  });
});

describe("#18 P8: Next needs every slot filled", () => {
  it("4 of 4: full; 3 of 4: not; an empty card: not", () => {
    expect(cardFull(picking([0, 1, 2, 3]))).toBe(true);
    expect(cardFull(picking([0, 1, 2, null]))).toBe(false);
    expect(cardFull(picking([]))).toBe(false);
  });
});
