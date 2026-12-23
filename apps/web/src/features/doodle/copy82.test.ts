import { encodePoints, type DoodleAction } from "@magnolia/shared";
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

  it("over 8 MB with the page, the newest waiting ones are left out (the page never is)", async () => {
    const store = memoryCopyStore();
    const copies = new DoodleCopies({ store });
    const waiting = [1, 2, 3, 4, 5].map((id) => ({ id, action: pic(1.75 * MB) }));
    copies.save(copy({ waiting }));
    await copies.flush();
    const got = await copies.load("ABCDEF", "guest", 7);
    expect(got?.seq).toBe(3);
    // (#82 review: before, all five were left out; now the oldest four that fit are kept.)
    expect(got?.waiting?.map((w) => w.id)).toEqual([1, 2, 3, 4]);
  });

  it("a page that leaves no room: nothing but the page is kept", async () => {
    const store = memoryCopyStore();
    const copies = new DoodleCopies({ store });
    const big = new Blob([new Uint8Array(8 * MB - 4)], { type: "image/png" });
    copies.save(copy({ png: big, waiting: [{ id: 1, action: pic(10) }], numbered: [[9001, 1]] }));
    await copies.flush();
    const got = await copies.load("ABCDEF", "guest", 7);
    expect(got?.png.size).toBe(8 * MB - 4);
    expect(got?.waiting).toBeUndefined();
    expect(got?.numbered).toBeUndefined();
  });

  it("#82 review: over 8 MB, the oldest waiting ones that fit are kept and the newest pixels dropped; strokes kept", async () => {
    const store = memoryCopyStore();
    const copies = new DoodleCopies({ store });
    const stroke = (x: number): DoodleAction => ({
      k: "stroke",
      tool: "brush",
      colour: "#2f62d6",
      size: 18,
      pts: encodePoints([[x, 0.5]]),
    });
    const waiting = [
      { id: 1, action: stroke(0.1) },
      { id: 2, action: pic(3 * MB) },
      { id: 3, action: pic(3 * MB) },
      { id: 4, action: pic(3 * MB) }, // (doesn't fit: dropped)
      { id: 5, action: pic(MB / 2) }, // (would fit, but it's newer than one dropped)
      { id: 6, action: stroke(0.2) },
      { id: 7, action: { k: "undo", targets: [] } as never, targetIds: [2] },
      { id: 8, action: { k: "undo", targets: [] } as never, targetIds: [4] }, // (its target is gone)
    ];
    const numbered: Array<[number, number]> = [[9001, 1]];
    copies.save(copy({ waiting, numbered }));
    await copies.flush();
    const got = await copies.load("ABCDEF", "guest", 7);
    expect(got?.seq).toBe(3);
    expect(got?.waiting?.map((w) => w.id)).toEqual([1, 2, 3, 6, 7]);
    expect(got?.numbered).toEqual(numbered);
  });

  it("working out the size turns no bytes into text (work, not time: at most a few KB of text for 7 MB of pictures)", () => {
    const copies = new DoodleCopies({ store: memoryCopyStore() });
    const waiting = [1, 2, 3, 4].map((id) => ({ id, action: pic(1.75 * MB) }));
    const real = JSON.stringify;
    let text = 0;
    const spy = vi.spyOn(JSON, "stringify").mockImplementation((...a: Parameters<typeof real>) => {
      const out = real(...a);
      text += out?.length ?? 0;
      return out;
    });
    try {
      copies.save(copy({ waiting }));
    } finally {
      spy.mockRestore();
    }
    // (Measured: 371 characters. One picture's bytes as text would be millions.)
    expect(text).toBeGreaterThan(0);
    expect(text).toBeLessThan(4096);
  });
});
