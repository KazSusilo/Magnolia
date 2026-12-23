import type { DoodleAction } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakePng } from "@/test/fakeDoodle";
import { DoodleCopies, memoryCopyStore, type DoodleCopy } from "./copy";

/**
 * #82 (P10, P20): the device copy keeps your waiting pixel actions with their bytes (a pasted picture stays only in
 * each device's own copy, never our server), the whole copy at most 8 MB: the bytes count as bytes (not as text).
 */

const MB = 1024 * 1024;
const WHITE = { tone: "white", pattern: "blank" } as const;
const place = { x: 25_600, y: 19_200, w: 22_528, h: 16_896, rot: 0 };
const pic = (size: number): DoodleAction => ({
  k: "pic",
  img: size,
  ...place,
  bin: new Uint8Array(size),
});
function copy(over: Partial<DoodleCopy> = {}): DoodleCopy {
  return {
    code: "ABCDEF",
    seat: "guest",
    page: 7,
    seq: 3,
    paper: WHITE,
    png: fakePng("three"),
    at: Date.now(),
    ...over,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(new Date("2026-12-23T12:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("#82 P10: waiting pictures in the device copy", () => {
  it("7 MB of waiting pictures fit beside a small page (bytes count as bytes)", async () => {
    const store = memoryCopyStore();
    const copies = new DoodleCopies({ store });
    const waiting = [1, 2, 3, 4].map((id) => ({ id, action: pic(1.75 * MB) }));
    copies.save(copy({ waiting }));
    await copies.flush();
    const got = await copies.load("ABCDEF", "guest", 7);
    expect(got?.waiting).toHaveLength(4);
    const a = got!.waiting![0]!.action;
    expect(a.k === "pic" && a.bin?.byteLength).toBe(1.75 * MB);
  });

  it("over 8 MB with the page, the waiting ones are left out (the page never is)", async () => {
    const store = memoryCopyStore();
    const copies = new DoodleCopies({ store });
    const waiting = [1, 2, 3, 4, 5].map((id) => ({ id, action: pic(1.75 * MB) }));
    copies.save(copy({ waiting }));
    await copies.flush();
    const got = await copies.load("ABCDEF", "guest", 7);
    expect(got?.seq).toBe(3);
    expect(got?.waiting).toBeUndefined();
  });

  it("working out the size is quick (no 8 MB of bytes turned into text)", () => {
    const copies = new DoodleCopies({ store: memoryCopyStore() });
    const waiting = [1, 2, 3, 4].map((id) => ({ id, action: pic(1.75 * MB) }));
    const t0 = performance.now();
    copies.save(copy({ waiting }));
    expect(performance.now() - t0).toBeLessThan(200);
  });
});
