import { describe, expect, it } from "vitest";
import { blockedFor, consume, recordWrongCode, refund, takeToken } from "../src/windows";

const MIN = 60 * 1000;

describe("consume (fixed windows)", () => {
  it("allows up to the limit, then refuses until the window resets", () => {
    let w = undefined;
    for (let i = 1; i <= 30; i++) {
      const r = consume(w, 0, 30, 24 * 60 * MIN);
      expect(r.allowed).toBe(true);
      expect(r.remaining).toBe(30 - i);
      w = r.next;
    }
    const blocked = consume(w, 1000, 30, 24 * 60 * MIN);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterMs).toBe(24 * 60 * MIN - 1000);

    // A new day: allowed again, counting from 1.
    const nextDay = consume(blocked.next, 24 * 60 * MIN, 30, 24 * 60 * MIN);
    expect(nextDay.allowed).toBe(true);
    expect(nextDay.remaining).toBe(29);
  });

  it("refund gives back one event in the current window only", () => {
    const w = { count: 3, resetAt: 10 * MIN };
    expect(refund(w, 0)).toEqual({ count: 2, resetAt: 10 * MIN });
    expect(refund(w, 10 * MIN)).toBe(w); // window expired: nothing to give back
    expect(refund({ count: 0, resetAt: 10 * MIN }, 0)).toEqual({ count: 0, resetAt: 10 * MIN });
    expect(refund(undefined, 0)).toBeUndefined();
  });
});

describe("recordWrongCode (5 guesses, then a 15-minute block)", () => {
  const policy = { limit: 5, windowMs: 15 * MIN, blockMs: 15 * MIN };

  it("counts down 4, 3, 2, 1, then blocks on the 5th wrong code", () => {
    let state = undefined;
    const left: number[] = [];
    for (let i = 0; i < 4; i++) {
      const r = recordWrongCode(state, i * 1000, policy);
      expect(r.blocked).toBe(false);
      left.push(r.attemptsLeft);
      state = r.next;
    }
    expect(left).toEqual([4, 3, 2, 1]);

    const fifth = recordWrongCode(state, 5000, policy);
    expect(fifth.blocked).toBe(true);
    expect(fifth.attemptsLeft).toBe(0);
    expect(fifth.retryAfterMs).toBe(15 * MIN);
  });

  it("is still blocked at minute 14 and free again at minute 16", () => {
    let state = undefined;
    for (let i = 0; i < 5; i++) state = recordWrongCode(state, 0, policy).next;
    expect(blockedFor(state, 14 * MIN)).toBe(1 * MIN);
    expect(blockedFor(state, 16 * MIN)).toBe(0);

    // After the block, the person gets a full set of 5 again.
    expect(recordWrongCode(state, 16 * MIN, policy).attemptsLeft).toBe(4);
  });

  it("wrong codes while blocked don't extend or reset the block", () => {
    let state = undefined;
    for (let i = 0; i < 5; i++) state = recordWrongCode(state, 0, policy).next;
    const during = recordWrongCode(state, 10 * MIN, policy);
    expect(during.blocked).toBe(true);
    expect(during.retryAfterMs).toBe(5 * MIN);
  });

  it("forgets old wrong codes after the window", () => {
    let state = recordWrongCode(undefined, 0, policy).next;
    state = recordWrongCode(state, 1000, policy).next;
    expect(recordWrongCode(state, 15 * MIN, policy).attemptsLeft).toBe(4);
  });
});

describe("takeToken (message rate: 20/s, burst 50)", () => {
  it("allows a burst of 50, then refuses until tokens refill", () => {
    let bucket = { tokens: 50, refilledAt: 0 };
    for (let i = 0; i < 50; i++) {
      const r = takeToken(bucket, 0, 20, 50);
      expect(r.allowed).toBe(true);
      bucket = r.next;
    }
    expect(takeToken(bucket, 0, 20, 50).allowed).toBe(false);
    // 100 ms later, 2 tokens have refilled.
    const later = takeToken(bucket, 100, 20, 50);
    expect(later.allowed).toBe(true);
  });

  it("never holds more than the burst size", () => {
    const r = takeToken({ tokens: 0, refilledAt: 0 }, 60_000, 20, 50);
    expect(r.next.tokens).toBe(49);
  });
});
