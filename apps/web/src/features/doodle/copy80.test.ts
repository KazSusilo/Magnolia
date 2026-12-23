import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveSeatKey } from "@/features/rooms/storage";
import { fakePng, readFakePng } from "@/test/fakeDoodle";
import {
  DoodleCopies,
  memoryCopyStore,
  sweepDoodleCopiesOnVisit,
  type DoodleCopy,
  type DoodleCopyStore,
} from "./copy";

/**
 * #80 P10: a copy of the page on each device (IndexedDB, never our servers): the drawing as one PNG, its number,
 * the paper and the page number, at most 8 MB, written at most once a second, keyed to the room's code and your
 * seat, restored only into the same room, seat and page, cleared on leaving, the room ending and on any visit
 * (older than 8 hours, or no seat key for its room).
 */

const MB = 1024 * 1024;
const HOUR = 60 * 60 * 1000;
const WHITE = { tone: "white", pattern: "blank" } as const;

function copy(over: Partial<DoodleCopy> = {}): DoodleCopy {
  return {
    code: "ABCDEF",
    seat: "host",
    page: 7,
    seq: 3,
    paper: WHITE,
    png: fakePng("three"),
    at: Date.now(),
    ...over,
  };
}

/** A store that counts its writes. */
function countingStore() {
  const inner = memoryCopyStore();
  const puts: DoodleCopy[] = [];
  const store: DoodleCopyStore = {
    ...inner,
    put: async (c) => {
      puts.push(c);
      await inner.put(c);
    },
  };
  return { store, puts };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  vi.setSystemTime(new Date("2026-12-22T12:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

describe("#80 P10: keyed to the room, the seat and the page", () => {
  it("restores only an exact match: same code, seat and page", async () => {
    const copies = new DoodleCopies({ store: memoryCopyStore() });
    copies.save(copy());
    await copies.flush();
    const got = await copies.load("ABCDEF", "host", 7);
    expect(got).toMatchObject({ code: "ABCDEF", seat: "host", page: 7, seq: 3, paper: WHITE });
    expect(await readFakePng(got!.png)).toBe("three");
    expect(await copies.load("ABCDEF", "host", 8)).toBeNull(); // another page
    expect(await copies.load("ABCDEF", "guest", 7)).toBeNull(); // the other seat
    expect(await copies.load("GHJKLM", "host", 7)).toBeNull(); // another room
  });

  it("the two seats of one room keep their own copies", async () => {
    const copies = new DoodleCopies({ store: memoryCopyStore() });
    copies.save(copy({ seat: "host", seq: 4 }));
    copies.save(copy({ seat: "guest", seq: 9 }));
    await copies.flush();
    expect((await copies.load("ABCDEF", "host", 7))?.seq).toBe(4);
    expect((await copies.load("ABCDEF", "guest", 7))?.seq).toBe(9);
  });

  it("a newer page replaces the old one's copy (one per seat)", async () => {
    const copies = new DoodleCopies({ store: memoryCopyStore() });
    copies.save(copy({ page: 7 }));
    await vi.advanceTimersByTimeAsync(1000);
    copies.save(copy({ page: 8, seq: 1 }));
    await copies.flush();
    expect(await copies.load("ABCDEF", "host", 7)).toBeNull();
    expect((await copies.load("ABCDEF", "host", 8))?.seq).toBe(1);
  });
});

describe("#80 P10: written at most once a second, after the last change", () => {
  it("the first is written at once; more within the second wait, and only the latest is written", async () => {
    const { store, puts } = countingStore();
    const copies = new DoodleCopies({ store });
    copies.save(copy({ seq: 1 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(puts.map((c) => c.seq)).toEqual([1]);
    for (const [t, seq] of [
      [100, 2],
      [300, 3],
      [600, 4],
    ] as const) {
      await vi.advanceTimersByTimeAsync(
        t - (Date.now() - new Date("2026-12-22T12:00:00Z").getTime()),
      );
      copies.save(copy({ seq }));
    }
    await vi.advanceTimersByTimeAsync(300); // t = 900
    expect(puts.map((c) => c.seq)).toEqual([1]);
    await vi.advanceTimersByTimeAsync(100); // t = 1000
    expect(puts.map((c) => c.seq)).toEqual([1, 4]);
    expect((await copies.load("ABCDEF", "host", 7))?.seq).toBe(4);
  });

  it("steady changes for 5 seconds: about 5 writes, never two within a second", async () => {
    const { store, puts } = countingStore();
    const copies = new DoodleCopies({ store });
    const times: number[] = [];
    const real = store.put;
    store.put = async (c) => {
      times.push(Date.now());
      await real(c);
    };
    for (let i = 1; i <= 50; i++) {
      copies.save(copy({ seq: i }));
      await vi.advanceTimersByTimeAsync(100);
    }
    await vi.advanceTimersByTimeAsync(1000);
    expect(puts.length).toBeGreaterThanOrEqual(5);
    expect(puts.length).toBeLessThanOrEqual(6);
    for (let i = 1; i < times.length; i++)
      expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(1000);
    expect(puts.at(-1)?.seq).toBe(50);
  });
});

describe("#80 P10: at most 8 MB", () => {
  it("exactly 8 MB is kept; one byte more is refused (and nothing is written)", async () => {
    const { store, puts } = countingStore();
    const copies = new DoodleCopies({ store });
    expect(copies.save(copy({ png: new Blob([new Uint8Array(8 * MB)]) }))).toBe(true);
    await copies.flush();
    expect(puts).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(copies.save(copy({ seq: 5, png: new Blob([new Uint8Array(8 * MB + 1)]) }))).toBe(false);
    await vi.advanceTimersByTimeAsync(2000);
    expect(puts).toHaveLength(1);
    expect((await copies.load("ABCDEF", "host", 7))?.seq).toBe(3);
  });
});

describe("#80 review: the waiting actions and the numbered guest ids go in the copy too", () => {
  const stroke = {
    k: "stroke",
    tool: "brush",
    colour: "#2f62d6",
    size: 18,
    pts: "AAAAAA==",
  } as const;

  it("kept with the picture, and come back with it", async () => {
    const copies = new DoodleCopies({ store: memoryCopyStore() });
    const waiting = [{ id: 41, action: stroke }];
    const numbered: Array<[number, number]> = [[9001, 3]];
    expect(copies.save(copy({ waiting, numbered }))).toBe(true);
    const c = await copies.load("ABCDEF", "host", 7);
    expect(c?.waiting).toEqual(waiting);
    expect(c?.numbered).toEqual(numbered);
    expect(await readFakePng(c!.png)).toBe("three");
  });

  it("boundary: over 8 MB with them, the copy is saved without them (the page always fits)", async () => {
    const { store, puts } = countingStore();
    const copies = new DoodleCopies({ store });
    const png = new Blob([new Uint8Array(8 * MB - 10)]);
    const waiting = [{ id: 41, action: stroke }];
    expect(copies.save(copy({ png, waiting, numbered: [[9001, 3]] }))).toBe(true);
    await copies.flush();
    expect(puts).toHaveLength(1);
    expect(puts[0]!.png.size).toBe(8 * MB - 10);
    expect(puts[0]!.waiting).toBeUndefined();
    expect(puts[0]!.numbered).toBeUndefined();
    // Just under with them: all kept.
    const small = new Blob([new Uint8Array(8 * MB - 2000)]);
    vi.advanceTimersByTime(1000);
    copies.save(copy({ png: small, waiting, numbered: [[9001, 3]] }));
    await copies.flush();
    expect(puts.at(-1)!.waiting).toEqual(waiting);
    expect(puts.at(-1)!.numbered).toEqual([[9001, 3]]);
  });
});

describe("#80 P10: cleared", () => {
  it("clear removes this seat's copy and a write that was waiting", async () => {
    const { store, puts } = countingStore();
    const copies = new DoodleCopies({ store });
    copies.save(copy({ seq: 1 }));
    await vi.advanceTimersByTimeAsync(100);
    copies.save(copy({ seq: 2 })); // waiting for the second to pass
    await copies.clear("ABCDEF", "host");
    await vi.advanceTimersByTimeAsync(2000);
    expect(puts.map((c) => c.seq)).toEqual([1]);
    expect(await copies.load("ABCDEF", "host", 7)).toBeNull();
  });

  it("clear leaves the other seat's and other rooms' copies", async () => {
    const copies = new DoodleCopies({ store: memoryCopyStore() });
    copies.save(copy({ seat: "guest" }));
    copies.save(copy({ code: "GHJKLM" }));
    copies.save(copy());
    await copies.flush();
    await copies.clear("ABCDEF", "host");
    expect(await copies.load("ABCDEF", "guest", 7)).not.toBeNull();
    expect(await copies.load("GHJKLM", "host", 7)).not.toBeNull();
  });

  it("the sweep: over 8 hours old, or no seat key for its room, is deleted; the rest is kept", async () => {
    const store = memoryCopyStore();
    const copies = new DoodleCopies({ store });
    const now = Date.now();
    await store.put(copy({ code: "OLDONE", at: now - 8 * HOUR - 1 }));
    await store.put(copy({ code: "EIGHTH", at: now - 8 * HOUR }));
    await store.put(copy({ code: "NOKEYS", at: now - 1000 }));
    await store.put(copy({ code: "FRESHY", at: now - 1000 }));
    await copies.sweep(now, (code) => code !== "NOKEYS");
    const left = (await store.list()).map((r) => r.code).sort();
    expect(left).toEqual(["EIGHTH", "FRESHY"]);
  });

  it("on a visit: the seat keys this browser holds decide (an expired one counts as none)", async () => {
    const store = memoryCopyStore();
    const now = Date.now();
    saveSeatKey("KEPTKK", "k".repeat(43), now);
    saveSeatKey("STALEE", "s".repeat(43), now - 31 * 60 * 1000);
    await store.put(copy({ code: "KEPTKK" }));
    await store.put(copy({ code: "STALEE" }));
    await store.put(copy({ code: "NEVERR" }));
    await sweepDoodleCopiesOnVisit({ store, now });
    expect((await store.list()).map((r) => r.code)).toEqual(["KEPTKK"]);
  });
});

describe("a store that fails", () => {
  it("never throws: nothing is restored", async () => {
    const broken: DoodleCopyStore = {
      get: () => Promise.reject(new Error("no IndexedDB")),
      put: () => Promise.reject(new Error("full")),
      delete: () => Promise.reject(new Error("no")),
      list: () => Promise.reject(new Error("no")),
    };
    const copies = new DoodleCopies({ store: broken });
    copies.save(copy());
    await copies.flush();
    expect(await copies.load("ABCDEF", "host", 7)).toBeNull();
    await copies.clear("ABCDEF", "host");
    await copies.sweep(Date.now(), () => false);
  });
});
