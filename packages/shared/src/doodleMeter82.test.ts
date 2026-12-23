import { describe, expect, it } from "vitest";
import { DoodleMeter } from "./index";

/**
 * #82 (P12's heavy allowance, docs/specs/82-doodle-pixels.md): the bytes of areas and pictures each person makes, at
 * most 4 MiB at once, then 1 MiB a minute. Over it, yours is held back; your partner's browser counts what arrives
 * and past twice it (8 MiB at once, 2 MiB a minute) cuts the drawing off. Exactly at the limit is fine; one byte over
 * isn't; after the time it's fine again.
 */

const MiB = 1024 * 1024;
function meter() {
  let t = 5_000_000;
  const m = new DoodleMeter({ now: () => t });
  return { m, wait: (ms: number) => void (t += ms) };
}

describe("#82 P12 heavy: what you send", () => {
  it("4 MiB at once is fine; one byte more is held back (and not counted)", () => {
    const { m } = meter();
    expect(m.canSend("heavy", 4 * MiB)).toBe(true);
    expect(m.canSend("heavy", 1)).toBe(false);
    expect(m.canSend("heavy", 1)).toBe(false);
  });

  it("then 1 MiB a minute: after a minute exactly 1 MiB more, not a byte over", () => {
    const { m, wait } = meter();
    expect(m.canSend("heavy", 4 * MiB)).toBe(true);
    wait(60_000);
    expect(m.canSend("heavy", MiB + 1)).toBe(false);
    expect(m.canSend("heavy", MiB)).toBe(true);
    expect(m.canSend("heavy", 1)).toBe(false);
  });

  it("half a minute gives half a MiB; it never saves up past 4 MiB", () => {
    const { m, wait } = meter();
    expect(m.canSend("heavy", 4 * MiB)).toBe(true);
    wait(30_000);
    expect(m.canSend("heavy", MiB / 2)).toBe(true);
    expect(m.canSend("heavy", 1)).toBe(false);
    wait(60 * 60_000);
    expect(m.canSend("heavy", 4 * MiB + 1)).toBe(false);
    expect(m.canSend("heavy", 4 * MiB)).toBe(true);
  });

  it("a count that makes no sense is never allowed", () => {
    const { m } = meter();
    expect(m.canSend("heavy", -1)).toBe(false);
    expect(m.canSend("heavy", Number.NaN)).toBe(false);
  });
});

describe("#82 P12 heavy: what arrives from your partner", () => {
  it("4 MiB is fine, more is counted (over), past 8 MiB at once cuts the drawing off", () => {
    const { m } = meter();
    expect(m.arrived("heavy", 4 * MiB)).toBe("ok");
    expect(m.arrived("heavy", 1)).toBe("over");
    expect(m.arrived("heavy", 4 * MiB - 1)).toBe("over"); // exactly 8 MiB
    expect(m.isCut()).toBe(false);
    expect(m.arrived("heavy", 1)).toBe("cut");
    expect(m.isCut()).toBe(true);
  });

  it("past twice the minute's allowance (2 MiB a minute) cuts it off", () => {
    const { m, wait } = meter();
    expect(m.arrived("heavy", 8 * MiB)).toBe("over");
    wait(60_000);
    expect(m.arrived("heavy", 2 * MiB)).toBe("over");
    expect(m.arrived("heavy", 1)).toBe("cut");
  });

  it("an honest pace (1 MiB a minute) after the first 4 MiB is always fine", () => {
    const { m, wait } = meter();
    expect(m.arrived("heavy", 4 * MiB)).toBe("ok");
    for (let i = 0; i < 30; i++) {
      wait(60_000);
      expect(m.arrived("heavy", MiB)).toBe("ok");
    }
  });

  it("a nonsense count cuts it off; a new connection listens again", () => {
    const { m } = meter();
    expect(m.arrived("heavy", Number.NaN)).toBe("cut");
    m.opened();
    expect(m.isCut()).toBe(false);
  });
});
