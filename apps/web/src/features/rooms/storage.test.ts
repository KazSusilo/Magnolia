import { LIMITS } from "@magnolia/shared";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  dismissRecentRoom,
  forgetRoom,
  getDeviceId,
  getSeatKey,
  recentRoomCode,
  saveSeatKey,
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
