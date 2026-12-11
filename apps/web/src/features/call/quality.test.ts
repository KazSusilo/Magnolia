import { afterEach, describe, expect, it, vi } from "vitest";
import { QualityStepper, SizeLabel, devUploadOverride, isPhone } from "./quality";

/**
 * #38 P2–P6 (written from docs/specs/38-call-quality.md before the code): when a direct call steps between 720p
 * and 1080p, and the short label saying so. Readings come once a second; numbers are the spec's, not the code's.
 */
const FAST = 5_100_000; // over 4.5 Mbit/s (what Chrome reports on a good connection at 720p)
const OK = 4_200_000; // between 4 and 4.5: neither up nor down
const SLOW = 3_900_000; // under 4 Mbit/s

/** Feeds one reading a second from `from` (ms) for `seconds` readings; returns the size after each. */
function feed(q: QualityStepper, from: number, seconds: number, bps: number | null) {
  const out: number[] = [];
  for (let i = 0; i < seconds; i++) out.push(q.next(from + i * 1000, bps));
  return out;
}

describe("#38 P1, P2: start at 720p, step up to 1080p after 5 s over 4.5 Mbit/s, not before 6 s", () => {
  it("starts at 720p", () => {
    const q = new QualityStepper();
    q.restart(0);
    expect(q.size).toBe(720);
  });

  it("fast from the very start: 1080p at 6 s (the settle), not at 5 s", () => {
    const q = new QualityStepper();
    q.restart(0);
    // Readings at 0,1,…,5 s: 5 s of fast by the 6th, but only 5 s into the call.
    expect(feed(q, 0, 6, FAST)).toEqual([720, 720, 720, 720, 720, 720]);
    expect(q.next(6000, FAST)).toBe(1080);
  });

  it("boundary: 4.9 s of fast is not enough; 5 s is", () => {
    const q = new QualityStepper();
    q.restart(0);
    feed(q, 0, 10, OK); // settled, nothing fast yet (0–9 s)
    expect(q.next(10_000, FAST)).toBe(720); // fast from 10 s
    expect(q.next(14_900, FAST)).toBe(720); // 4.9 s
    expect(q.next(15_000, FAST)).toBe(1080); // 5 s
  });

  it("exactly 4.5 Mbit/s is not 'over' (changed after measuring Chrome: was 5)", () => {
    const q = new QualityStepper();
    q.restart(0);
    expect(feed(q, 0, 20, 4_500_000).every((s) => s === 720)).toBe(true);
    expect(feed(q, 20_000, 20, 4_510_000).at(-1)).toBe(1080);
  });

  it("the 5 s must be in a row: a dip in between starts it again", () => {
    const q = new QualityStepper();
    q.restart(0);
    feed(q, 0, 10, OK);
    feed(q, 10_000, 4, FAST); // 10–13 s
    q.next(14_000, OK); // dip
    expect(feed(q, 15_000, 5, FAST)).toEqual([720, 720, 720, 720, 720]); // 15–19: only 4 s since 15
    expect(q.next(20_000, FAST)).toBe(1080);
  });

  it("no reading (a browser that doesn't say): stays at 720p", () => {
    const q = new QualityStepper();
    q.restart(0);
    expect(feed(q, 0, 30, null).every((s) => s === 720)).toBe(true);
  });

  it("a reconnected call starts the 6 s settle again (and goes back to 720p)", () => {
    const q = new QualityStepper();
    q.restart(0);
    feed(q, 0, 7, FAST);
    expect(q.size).toBe(1080);
    q.restart(100_000);
    expect(q.size).toBe(720);
    expect(feed(q, 100_000, 6, FAST).at(-1)).toBe(720); // 100–105 s
    expect(q.next(106_000, FAST)).toBe(1080);
  });
});

describe("#38 P3: step down after 3 s under 4 Mbit/s; then no step up for 10 s", () => {
  function at1080() {
    const q = new QualityStepper();
    q.restart(0);
    feed(q, 0, 7, FAST); // 1080p from 6 s
    expect(q.size).toBe(1080);
    return q;
  }

  it("boundary: 2.9 s under stays; 3 s steps down", () => {
    const q = at1080();
    q.next(10_000, SLOW);
    expect(q.next(12_900, SLOW)).toBe(1080);
    expect(q.next(13_000, SLOW)).toBe(720);
  });

  it("exactly 4 Mbit/s is not 'under': no step down", () => {
    const q = at1080();
    expect(feed(q, 10_000, 10, 4_000_000).every((s) => s === 1080)).toBe(true);
  });

  it("between 4 and 4.5 Mbit/s: stays where it is (no flip-flop)", () => {
    const q = at1080();
    expect(feed(q, 10_000, 20, OK).every((s) => s === 1080)).toBe(true);
  });

  it("the 3 s must be in a row", () => {
    const q = at1080();
    feed(q, 10_000, 2, SLOW); // 10, 11
    q.next(12_000, OK);
    expect(feed(q, 13_000, 3, SLOW)).toEqual([1080, 1080, 1080]); // 13, 14, 15: 2 s since 13
    expect(q.next(16_000, SLOW)).toBe(720);
  });

  it("after a step down: 9.9 s later still no step up, even if fast; at 10 s it can", () => {
    const q = at1080();
    feed(q, 10_000, 4, SLOW); // down at 13 s
    expect(q.size).toBe(720);
    feed(q, 14_000, 8, FAST); // fast from 14 s: 5 s in a row by 19 s, but within 10 s of the step down
    expect(q.next(22_900, FAST)).toBe(720); // 9.9 s after
    expect(q.next(23_000, FAST)).toBe(1080); // 10 s after
  });
});

describe("#38 P4: camera back on starts again at 720p with the same rules", () => {
  it("restart: 720p, and 6 s before stepping up", () => {
    const q = new QualityStepper();
    q.restart(0);
    feed(q, 0, 7, FAST);
    q.restart(50_000); // camera back on
    expect(q.size).toBe(720);
    expect(q.next(55_000, FAST)).toBe(720);
  });
});

describe("#38 P5: phones stay at 720p", () => {
  it("however fast", () => {
    const q = new QualityStepper({ phone: true });
    q.restart(0);
    expect(feed(q, 0, 60, 50_000_000).every((s) => s === 720)).toBe(true);
  });

  it("phones are told apart from laptops", () => {
    expect(isPhone({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" })).toBe(
      true,
    );
    expect(isPhone({ userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) Mobile Safari" })).toBe(
      true,
    );
    expect(isPhone({ userAgent: "x", userAgentData: { mobile: true } })).toBe(true);
    expect(
      isPhone({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140" }),
    ).toBe(false);
    expect(
      isPhone({
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140",
        userAgentData: { mobile: false },
      }),
    ).toBe(false);
  });
});

describe("#38 P6: the label, 3 s when your partner's picture steps up or down", () => {
  it("not on the first picture of a call", () => {
    const l = new SizeLabel();
    expect(l.next(720, 0)).toBeNull();
    expect(l.next(720, 1000)).toBeNull();
  });

  // Changed after the real-browser test (#38 Changes): a picture starts tiny (180p) and sharpens, so the first
  // size seen can already be 1080p; calls always start at 720p, so reaching 1080p is a step up.
  it("a picture that sharpens from small straight to 1080p: that's the step up, labelled", () => {
    const l = new SizeLabel();
    expect(l.next(180, 0)).toBeNull();
    expect(l.next(540, 1000)).toBeNull();
    expect(l.next(1080, 2000)).toBeNull();
    expect(l.next(1080, 3000)).toBe("1080p");
  });

  it("a picture that sharpens to 720p (where every call starts): no label", () => {
    const l = new SizeLabel();
    l.next(180, 0);
    expect(l.next(720, 1000)).toBeNull();
  });

  // (Changed by the review: a new size must hold for 2 readings before it's labelled.)
  it("stepping up: '1080p' once it has held 2 readings, for 3 s, then gone", () => {
    const l = new SizeLabel();
    l.next(720, 0);
    expect(l.next(1080, 10_000)).toBeNull(); // 1st reading at 1080p
    expect(l.next(1080, 11_000)).toBe("1080p"); // held
    expect(l.next(1080, 13_999)).toBe("1080p");
    expect(l.next(1080, 14_000)).toBeNull();
  });

  it("stepping down: '720p' for 3 s", () => {
    const l = new SizeLabel();
    l.next(1080, 0);
    l.next(1080, 1000); // ("1080p" shown)
    l.next(720, 15_000);
    expect(l.next(720, 16_000)).toBe("720p");
    expect(l.next(720, 19_000)).toBeNull();
  });

  it("review: a dip for a single reading (Chrome's own brief adaptation) isn't labelled", () => {
    const l = new SizeLabel();
    l.next(1080, 0);
    l.next(1080, 1000);
    expect(l.next(720, 20_000)).toBeNull();
    expect(l.next(1080, 21_000)).toBeNull();
    expect(l.next(1080, 22_000)).toBeNull();
  });

  it("review: at most one label every 10 s, however often the size changes (a partner's browser flipping)", () => {
    const l = new SizeLabel();
    const shown: Array<string | null> = [];
    for (let t = 0; t < 40; t++) {
      const size = Math.floor(t / 2) % 2 === 0 ? 1080 : 720; // flips every 2 s
      shown.push(l.next(size, t * 1000));
    }
    // 40 s: at most 4 labels of 3 s each, so shown for at most 12 of the 40 readings (without the 10 s gap: ~37).
    expect(shown.filter((s) => s !== null).length).toBeLessThanOrEqual(12);
    expect(shown.filter((s) => s !== null).length).toBeGreaterThan(0);
  });

  it("a phone held upright counts its short side (1080 × 1920 is 1080p)", () => {
    const l = new SizeLabel();
    l.next(720, 0);
    l.next(1080, 1000);
    expect(l.next(1080, 2000)).toBe("1080p");
  });

  it("smaller than 720p is the bars' job: no label, and it doesn't count as a step", () => {
    const l = new SizeLabel();
    l.next(1080, 0);
    l.next(1080, 1000); // (the step up: labelled until 4 s)
    expect(l.next(480, 20_000)).toBeNull();
    expect(l.next(1080, 21_000)).toBeNull(); // back to what it was: no step
    expect(l.next(1080, 22_000)).toBeNull();
  });

  it("no reading this second: what's shown stays", () => {
    const l = new SizeLabel();
    l.next(720, 0);
    l.next(1080, 1000);
    l.next(1080, 2000);
    expect(l.next(null, 3000)).toBe("1080p");
  });

  it("a new picture (restart): starts again from 720p, so a 1080p picture shown before isn't remembered", () => {
    const l = new SizeLabel();
    l.next(1080, 0);
    l.restart();
    expect(l.next(720, 1000)).toBeNull(); // (not "720p": it's where the new picture starts)
  });
});

describe("#38 testing aid: pretend your upload is slow, on the development server only", () => {
  const KEY = "magnolia:dev:uploadMbps";
  afterEach(() => {
    vi.unstubAllEnvs();
    localStorage.clear();
  });

  it("development: the number in localStorage (Mbit/s) is used as your upload speed", () => {
    vi.stubEnv("NODE_ENV", "development");
    localStorage.setItem(KEY, "3");
    expect(devUploadOverride()).toBe(3_000_000);
    localStorage.setItem(KEY, "5.5");
    expect(devUploadOverride()).toBe(5_500_000);
  });

  it("attack: the real site (production) ignores it completely", () => {
    vi.stubEnv("NODE_ENV", "production");
    localStorage.setItem(KEY, "3");
    expect(devUploadOverride()).toBeNull();
  });

  it("not set, or junk: ignored", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(devUploadOverride()).toBeNull();
    for (const bad of ["", "abc", "-1", "Infinity", "1e9"]) {
      localStorage.setItem(KEY, bad);
      expect(devUploadOverride()).toBeNull();
    }
  });
});
