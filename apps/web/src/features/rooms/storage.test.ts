import { LIMITS } from "@magnolia/shared";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  dismissRecentRoom,
  forgetRoom,
  getDeviceId,
  getSeatKey,
  recentRoomCode,
  saveSeatKey,
  sweepExpiredSeatKeys,
  touchSeatKey,
  useRecentRoom,
} from "./storage";

const KEY = "k".repeat(43);

describe("device ID", () => {
  it("is created once and then stays the same", () => {
    const id = getDeviceId();
    expect(id).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(getDeviceId()).toBe(id);
  });

  it("replaces a tampered stored value", () => {
    localStorage.setItem("magnolia:deviceId", "<script>");
    expect(getDeviceId()).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  });
});

describe("seat keys", () => {
  it("are saved per room", () => {
    saveSeatKey("ABCDEF", KEY);
    expect(getSeatKey("ABCDEF")).toBe(KEY);
    expect(getSeatKey("GHJKLM")).toBeNull();
  });

  it("are forgotten after 30 minutes away (so a shared computer's next user can't take your seat)", () => {
    const now = Date.now();
    saveSeatKey("ABCDEF", KEY, now);
    expect(getSeatKey("ABCDEF", now + LIMITS.seatKeyIdleMs - 1)).toBe(KEY);
    expect(getSeatKey("ABCDEF", now + LIMITS.seatKeyIdleMs + 1)).toBeNull();
    expect(getSeatKey("ABCDEF", now)).toBeNull(); // and actually deleted
  });

  it("30 minutes is longer than an empty room lasts (so roles can't swap after both leave)", () => {
    expect(LIMITS.seatKeyIdleMs).toBeGreaterThan(LIMITS.emptyRoomTtlMs);
  });

  it("are renewed while you're in the room, so they never expire mid-date", () => {
    const start = Date.now();
    saveSeatKey("ABCDEF", KEY, start);
    // 8 hours of keep-alives, every 25 s, long past 30 minutes.
    for (let t = start; t < start + LIMITS.maxSessionMs; t += 25_000) touchSeatKey("ABCDEF", t);
    expect(getSeatKey("ABCDEF", start + LIMITS.maxSessionMs)).toBe(KEY);
  });

  it("renewing doesn't bring back an expired key", () => {
    const now = Date.now();
    saveSeatKey("ABCDEF", KEY, now);
    touchSeatKey("ABCDEF", now + LIMITS.seatKeyIdleMs + 1);
    expect(getSeatKey("ABCDEF", now + LIMITS.seatKeyIdleMs + 2)).toBeNull();
  });

  it("corrupted entries are treated as no key", () => {
    localStorage.setItem("magnolia:seat:ABCDEF", "{oops");
    expect(getSeatKey("ABCDEF")).toBeNull();
    localStorage.setItem("magnolia:seat:ABCDEF", JSON.stringify({ key: 5 }));
    expect(getSeatKey("ABCDEF")).toBeNull();
  });

  it("forgetting a room removes its key and the Rejoin offer", () => {
    saveSeatKey("ABCDEF", KEY);
    forgetRoom("ABCDEF");
    expect(getSeatKey("ABCDEF")).toBeNull();
    expect(recentRoomCode()).toBeNull();
  });
});

describe("tidying up and blocked storage", () => {
  afterEach(() => vi.restoreAllMocks());

  it("expired keys for other booths are deleted (no list of old codes left on a shared computer)", () => {
    const old = Date.now() - LIMITS.seatKeyIdleMs - 1000;
    saveSeatKey("ABCDEF", KEY, old);
    saveSeatKey("GHJKLM", KEY, old);
    saveSeatKey("NPQRST", KEY); // still fresh
    sweepExpiredSeatKeys();
    const left = Object.keys(localStorage).filter((k) => k.startsWith("magnolia:seat:"));
    expect(left).toEqual(["magnolia:seat:NPQRST"]);
  });

  it("if the browser blocks storage, seat keys still work for this visit (so the creator stays host)", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    saveSeatKey("UVWXYZ", KEY);
    expect(getSeatKey("UVWXYZ")).toBe(KEY);
    expect(recentRoomCode()).toBe("UVWXYZ");
  });
});

describe("the Rejoin offer", () => {
  it("is the last room you got a seat in", () => {
    saveSeatKey("ABCDEF", KEY);
    saveSeatKey("GHJKLM", KEY);
    expect(recentRoomCode()).toBe("GHJKLM");
  });

  it("disappears when its key expires, or when dismissed (keeping the key)", () => {
    const now = Date.now();
    saveSeatKey("ABCDEF", KEY, now);
    expect(recentRoomCode(now + LIMITS.seatKeyIdleMs + 1)).toBeNull();

    saveSeatKey("ABCDEF", KEY);
    dismissRecentRoom();
    expect(recentRoomCode()).toBeNull();
    expect(getSeatKey("ABCDEF")).toBe(KEY);
  });

  it("shows for 5 minutes after you were last in the booth (an empty booth closes after 5)", () => {
    const now = Date.now();
    saveSeatKey("ABCDEF", KEY, now);
    expect(recentRoomCode(now + LIMITS.rejoinCardMs - 1000)).toBe("ABCDEF");
    expect(recentRoomCode(now + LIMITS.rejoinCardMs + 1000)).toBeNull();
    expect(getSeatKey("ABCDEF", now + LIMITS.rejoinCardMs + 1000)).toBe(KEY); // the key itself lasts longer
  });

  it("while you're in the booth, keep-alives keep the Rejoin offer fresh", () => {
    const start = Date.now();
    saveSeatKey("ABCDEF", KEY, start);
    for (let t = start; t <= start + 60 * 60 * 1000; t += 25_000) touchSeatKey("ABCDEF", t); // an hour of pings
    expect(recentRoomCode(start + 60 * 60 * 1000 + 60_000)).toBe("ABCDEF");
  });

  it("the Rejoin card never outlasts an empty booth", () => {
    expect(LIMITS.rejoinCardMs).toBeLessThanOrEqual(LIMITS.emptyRoomTtlMs);
  });

  it("ignores a tampered entry (only real room codes are offered)", () => {
    saveSeatKey("../../x", KEY); // even with a "key" stored for it
    expect(recentRoomCode()).toBeNull();
    localStorage.setItem("magnolia:recentRoom", JSON.stringify({ code: "ABCDEF", savedAt: "x" }));
    expect(recentRoomCode()).toBeNull();
  });

  it("the hook updates when it changes", () => {
    const { result } = renderHook(() => useRecentRoom());
    expect(result.current).toBeNull();
    act(() => saveSeatKey("ABCDEF", KEY));
    expect(result.current).toBe("ABCDEF");
    act(() => dismissRecentRoom());
    expect(result.current).toBeNull();
  });
});
