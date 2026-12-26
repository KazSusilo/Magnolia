import {
  encodePoints,
  roundDoodlePoint,
  type DoodleMessage,
  type Entry,
  type Pt,
  type Role,
} from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  FakePc,
  fakeChannelPair,
  fakeDoodleRoom,
  fakePng,
  readFakePng,
  settle,
  type FakeChannel,
  type FakeDoodleRoom,
  relayRooms,
} from "@/test/fakeDoodle";
import { DoodleCopies, memoryCopyStore, type DoodleCopyStore } from "./copy";
import {
  DoodleConnection,
  type DoodleConnectionLike,
  type DoodleConnectionState,
} from "./doodleConnection";
import { DoodleLink } from "./link";
import { DoodleSync } from "./sync";

/**
 * #80 P6, P7, P8, P10, P12: two DoodleSyncs (host and guest) really talking over an in-memory channel pair (in
 * order, with controllable buffering), each with a pretend page engine that merges what it's allowed to and makes
 * "pictures" that list what's drawn in them.
 */

const KIB = 1024;
const MIB = 1024 * KIB;
const T0 = new Date("2026-12-22T12:00:00Z").getTime();
const PAGE = 7;
const BLUE = "#2f62d6";

class FakeConn implements DoodleConnectionLike {
  state: DoodleConnectionState = { status: "idle", channel: null };
  private ls = new Set<() => void>();
  retries = 0;
  restarts = 0;
  drawWith = 0;
  destroyed = false;
  getState = () => this.state;
  subscribe = (fn: () => void) => {
    this.ls.add(fn);
    return () => this.ls.delete(fn);
  };
  set(next: DoodleConnectionState) {
    this.state = next;
    this.ls.forEach((fn) => fn());
  }
  retry() {
    this.retries++;
  }
  restart() {
    this.restarts++;
  }
  drawWithThem() {
    this.drawWith++;
  }
  destroy() {
    this.destroyed = true;
  }
}

/** What an entry looks like in a pretend picture. */
const key = (e: Entry) => (e.action.k === "stroke" ? `${e.by}:${e.action.pts}` : e.action.k);

/** A pretend page engine: merges what `flattenUpTo` allows, says so, and makes pictures listing what's in them. */
class FakeEngine {
  baseKey = -1;
  baseItems: string[] = [];
  merged: string[] = [];
  mark = 0;
  chain: Promise<void> = Promise.resolve();
  /** Pads its pictures to this many bytes (for the big catch-up). */
  padTo = 0;
  pictures = 0;
  constructor(readonly sync: DoodleSync) {
    sync.setPagePicture((entries) => this.png(entries));
    sync.subscribe(() => this.update());
    this.update();
  }
  update() {
    const v = this.sync.getView();
    this.chain = this.chain.then(async () => {
      if (v.baseKey !== this.baseKey) {
        this.baseKey = v.baseKey;
        const text = await readFakePng(v.base);
        this.baseItems = text.trim() ? (JSON.parse(text) as string[]) : [];
        this.merged = [];
        this.mark = 0;
      }
      for (const e of v.entries)
        if (e.seq !== null && e.seq <= v.flattenUpTo && e.seq > this.mark) this.merged.push(key(e));
      if (v.flattenUpTo > this.mark) {
        this.mark = v.flattenUpTo;
        this.sync.flattened(this.mark);
      }
    });
  }
  async png(entries: readonly Entry[]): Promise<Blob> {
    await this.chain;
    this.pictures++;
    const items = [...this.baseItems, ...this.merged, ...this.unmerged(entries)];
    const text = JSON.stringify(items);
    return fakePng(text.padEnd(Math.max(text.length, this.padTo - 33), " "));
  }
  private unmerged(entries: readonly Entry[]) {
    return entries.filter((e) => e.seq === null || e.seq > this.mark).map(key);
  }
  /** Everything on the page as this engine would draw it. */
  async drawn(): Promise<string[]> {
    await settle();
    await this.chain;
    return [...this.baseItems, ...this.merged, ...this.unmerged(this.sync.getView().entries)];
  }
}

interface Side {
  role: Role;
  room: FakeDoodleRoom;
  conn: FakeConn;
  store: DoodleCopyStore;
  sync: DoodleSync;
  engine: FakeEngine;
  ch: FakeChannel | null;
}

let keys: Set<string>;

function makeSide(role: Role, store: DoodleCopyStore, firstId: number): Side {
  const room = fakeDoodleRoom(role);
  const conn = new FakeConn();
  const sync = new DoodleSync(room, {
    connection: conn,
    copies: new DoodleCopies({ store }),
    now: () => Date.now(),
    firstId,
    hasSeatKey: (code) => keys.has(code),
  });
  const engine = new FakeEngine(sync);
  return { role, room, conn, store, sync, engine, ch: null };
}

function world({ hostStore = memoryCopyStore(), guestStore = memoryCopyStore() } = {}) {
  let ids = 0;
  const w = {
    host: makeSide("host", hostStore, 1000),
    guest: makeSide("guest", guestStore, 5000),
    open() {
      const [a, b] = fakeChannelPair();
      w.host.ch = a;
      w.guest.ch = b;
      w.host.conn.set({ status: "connected", channel: a as unknown as RTCDataChannel });
      w.guest.conn.set({ status: "connected", channel: b as unknown as RTCDataChannel });
      return [a, b] as const;
    },
    close() {
      w.host.ch?.close();
      w.guest.ch?.close();
      w.host.conn.set({ status: "connecting", channel: null });
      w.guest.conn.set({ status: "connecting", channel: null });
    },
    /** A reload: a new page load (a new sync) for that seat, with this browser's own device copies. */
    reload(which: "host" | "guest") {
      const s = w[which];
      s.sync.destroy();
      w[which] = makeSide(which, s.store, (which === "host" ? 20_000 : 60_000) + ++ids * 1000);
    },
  };
  return w;
}

async function pump(ms = 100) {
  await vi.advanceTimersByTimeAsync(ms);
  for (let i = 0; i < 3; i++) {
    await settle(40);
    await new Promise<void>((r) => setImmediate(r)); // (a picture's bytes may take a real moment)
  }
}

/** A one-point stroke at x (easy to tell apart). */
async function tap(s: Side, x: number) {
  s.sync.startStroke("brush", BLUE, 18, [x, 0.5]);
  s.sync.endStroke();
}
const tapKey = (by: Role, x: number) => `${by}:${encodePoints([[x, 0.5]])}`;

const texts = (ch: FakeChannel | null) => (ch?.texts ?? []) as unknown as DoodleMessage[];
const ofType = <T extends DoodleMessage["t"]>(ch: FakeChannel | null, t: T) =>
  texts(ch).filter((m): m is Extract<DoodleMessage, { t: T }> => m.t === t);

/** The most sent in any 1-second window, by `measure`. */
function busiestSecond(ch: FakeChannel, measure: (m: DoodleMessage) => number) {
  const list = ch.sent.map((d, i) => ({ at: ch.sentAt[i]!, d }));
  let most = 0;
  for (let i = 0; i < list.length; i++) {
    let sum = 0;
    for (let j = i; j < list.length && list[j]!.at - list[i]!.at < 1000; j++) {
      const d = list[j]!.d;
      if (typeof d === "string") sum += measure(JSON.parse(d) as DoodleMessage);
    }
    most = Math.max(most, sum);
  }
  return most;
}
/** The shortest time between two messages of a kind. */
function shortestGap(ch: FakeChannel, t: DoodleMessage["t"]) {
  const at = ch.sent
    .map((d, i) => ({ d, at: ch.sentAt[i]! }))
    .filter(({ d }) => typeof d === "string" && (JSON.parse(d) as DoodleMessage).t === t)
    .map(({ at }) => at);
  let least = Infinity;
  for (let i = 1; i < at.length; i++) least = Math.min(least, at[i]! - at[i - 1]!);
  return least;
}
const isLive = (m: DoodleMessage) => (m.t === "live" || m.t === "pt" ? 1 : 0);
const livePoints = (m: DoodleMessage) => (m.t === "live" ? atob(m.pts).length / 4 : 0);

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  vi.setSystemTime(T0);
  keys = new Set(["ABCDEF"]);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("#80 P6: your stroke streams while you draw", () => {
  it("your partner sees it grow, then it joins the list when you lift the pen (same id)", async () => {
    const w = world();
    w.open();
    await pump();
    w.host.sync.startStroke("brush", BLUE, 18, [0.1, 0.1]);
    for (let i = 1; i <= 5; i++) {
      w.host.sync.addPoint([0.1 + i / 100, 0.1]);
      await pump(50);
    }
    const live = w.guest.sync.getView().live;
    expect(live).toHaveLength(1);
    expect(live[0]).toMatchObject({ by: "host", tool: "brush", colour: BLUE, size: 18 });
    expect(live[0]!.pts).toHaveLength(6);
    // My own live stroke is drawn from the same rounded points.
    expect(w.host.sync.getView().live[0]!.pts).toEqual(live[0]!.pts);
    w.host.sync.endStroke();
    await pump();
    expect(w.guest.sync.getView().live).toEqual([]);
    expect(w.host.sync.getView().live).toEqual([]);
    const entries = w.guest.sync.getView().entries;
    expect(entries).toHaveLength(1);
    expect(entries[0]!.id).toBe(live[0]!.id);
    expect(entries[0]!.action).toMatchObject({ k: "stroke", pts: encodePoints(live[0]!.pts) });
  });

  it("points are rounded to 1/32 of a page pixel before they're drawn or sent", async () => {
    const w = world();
    w.open();
    await pump();
    const raw: Pt = [0.123456789, 0.987654321];
    w.host.sync.startStroke("brush", BLUE, 18, raw);
    await pump();
    expect(w.host.sync.getView().live[0]!.pts[0]).toEqual(roundDoodlePoint(raw));
    expect(w.guest.sync.getView().live[0]!.pts[0]).toEqual(roundDoodlePoint(raw));
  });

  it("at the limit (120 points a second): at most 20 messages a second and nothing held back", async () => {
    const w = world();
    const [h] = w.open();
    await pump();
    w.host.sync.startStroke("brush", BLUE, 18, [0, 0.5]);
    let n = 1;
    for (let tick = 1; tick <= 60; tick++) {
      for (let k = 0; k < 6; k++) w.host.sync.addPoint([(n++ % 1000) / 1000, 0.5]);
      await pump(50);
    }
    expect(busiestSecond(h, isLive)).toBeLessThanOrEqual(20);
    expect(busiestSecond(h, livePoints)).toBeLessThanOrEqual(120);
    // Spread out, not in bursts: 1/20 s apart.
    expect(shortestGap(h, "live")).toBeGreaterThanOrEqual(50);
    // Your partner's copy is never more than a tick or two behind.
    expect(w.guest.sync.getView().live[0]!.pts.length).toBeGreaterThanOrEqual(n - 12);
  });

  it("over the limit (240 a second): held back to 120 a second; the finished stroke has every point", async () => {
    const w = world();
    const [h] = w.open();
    await pump();
    w.host.sync.startStroke("brush", BLUE, 18, [0, 0.5]);
    const pts: Pt[] = [roundDoodlePoint([0, 0.5])];
    for (let tick = 1; tick <= 40; tick++) {
      for (let k = 0; k < 12; k++) {
        const p: Pt = [(pts.length % 1000) / 1000, 0.25];
        pts.push(roundDoodlePoint(p));
        w.host.sync.addPoint(p);
      }
      await pump(50);
    }
    expect(busiestSecond(h, livePoints)).toBeLessThanOrEqual(120);
    expect(busiestSecond(h, isLive)).toBeLessThanOrEqual(20);
    expect(w.guest.sync.getView().live[0]!.pts.length).toBeLessThan(pts.length);
    w.host.sync.endStroke();
    await pump();
    expect(w.guest.sync.getView().entries[0]!.action).toMatchObject({ pts: encodePoints(pts) });
    expect(w.guest.sync.getView().cutOff).toBe(false);
  });

  it("a stroke over 5,000 points is finished, and a new one carries on from its last point", async () => {
    const w = world();
    w.open();
    await pump();
    const pts: Pt[] = [];
    for (let i = 0; i < 5003; i++) pts.push(roundDoodlePoint([(i % 997) / 997, (i % 13) / 13]));
    w.host.sync.startStroke("eraser", "#ffffff", 48, pts[0]!);
    for (const p of pts.slice(1)) w.host.sync.addPoint(p);
    w.host.sync.endStroke();
    await pump(2000);
    for (const side of [w.host, w.guest]) {
      const e = side.sync.getView().entries;
      expect(e).toHaveLength(2);
      expect(e[0]!.action).toEqual({
        k: "stroke",
        tool: "eraser",
        colour: "#ffffff",
        size: 48,
        pts: encodePoints(pts.slice(0, 5000)),
      });
      expect(e[1]!.action).toMatchObject({ tool: "eraser", pts: encodePoints(pts.slice(4999)) });
    }
  });

  it("a colour that isn't #RRGGBB or a size outside 1–80 never starts a stroke (nothing sent, nothing drawn)", async () => {
    const w = world();
    const [h] = w.open();
    await pump();
    const n = h.sent.length;
    for (const [colour, size] of [
      ["red", 18],
      ["#12345", 18],
      [BLUE, 0],
      [BLUE, 81],
      [BLUE, Number.NaN],
    ] as const) {
      w.host.sync.startStroke("brush", colour, size, [0.5, 0.5]);
      w.host.sync.addPoint([0.6, 0.6]);
      w.host.sync.endStroke();
    }
    // (A size between whole numbers is rounded: 17.6 draws at 18.)
    w.host.sync.startStroke("brush", BLUE, 17.6, [0.5, 0.5]);
    w.host.sync.endStroke();
    await pump();
    expect(w.host.sync.getView().entries.map((e) => e.action)).toEqual([
      expect.objectContaining({ size: 18 }),
    ]);
    expect(h.sent.length - n).toBeLessThanOrEqual(2);
    expect(w.guest.sync.getView().entries).toEqual(w.host.sync.getView().entries);
  });

  it("a pinch drops the stroke on both screens", async () => {
    const w = world();
    w.open();
    await pump();
    w.guest.sync.startStroke("brush", BLUE, 6, [0.5, 0.5]);
    w.guest.sync.addPoint([0.6, 0.5]);
    await pump();
    expect(w.host.sync.getView().live).toHaveLength(1);
    w.guest.sync.dropStroke();
    await pump();
    for (const side of [w.host, w.guest]) {
      expect(side.sync.getView().live).toEqual([]);
      expect(side.sync.getView().entries).toEqual([]);
    }
    // A later endStroke does nothing (there's no stroke).
    w.guest.sync.endStroke();
    w.guest.sync.addPoint([0.7, 0.7]);
    await pump();
    expect(w.host.sync.getView().entries).toEqual([]);
  });
});

describe("#80 P6: your partner's pointer", () => {
  it("at most 20 a second while it moves; the latest place, their colour and tool", async () => {
    const w = world();
    const [h] = w.open();
    await pump();
    for (let i = 0; i < 100; i++) {
      w.host.sync.pointer([i / 100, 0.5], BLUE, "brush");
      await pump(10);
    }
    await pump(100);
    expect(busiestSecond(h, (m) => (m.t === "pt" ? 1 : 0))).toBeLessThanOrEqual(20);
    expect(shortestGap(h, "pt")).toBeGreaterThanOrEqual(50);
    const p = w.guest.sync.getView().pointer!;
    expect(p.x).toBeCloseTo(0.99, 4);
    expect(p).toMatchObject({ y: 0.5, colour: BLUE, tool: "brush" });
  });

  it("only when it moved: still, nothing more is sent, and movedAt stays put (so it dims after 3 s)", async () => {
    const w = world();
    const [h] = w.open();
    await pump();
    w.host.sync.pointer([0.3, 0.3], BLUE, "brush");
    await pump();
    const movedAt = w.guest.sync.getView().pointer!.movedAt;
    expect(movedAt).toBe(Date.now() - 100);
    const n = ofType(h, "pt").length;
    for (let i = 0; i < 20; i++) {
      w.host.sync.pointer([0.3, 0.3], BLUE, "brush");
      await pump(200);
    }
    expect(ofType(h, "pt").length).toBe(n);
    expect(w.guest.sync.getView().pointer!.movedAt).toBe(movedAt);
  });

  it("not sent while you draw (your line shows where you are); sent again when you lift the pen", async () => {
    const w = world();
    const [h] = w.open();
    await pump();
    w.host.sync.startStroke("brush", BLUE, 18, [0.1, 0.1]);
    for (let i = 0; i < 10; i++) {
      w.host.sync.addPoint([0.1 + i / 100, 0.1]);
      w.host.sync.pointer([0.1 + i / 100, 0.1], BLUE, "brush");
      await pump(60);
    }
    expect(ofType(h, "pt")).toHaveLength(0);
    // Their pen is where their line is.
    expect(w.guest.sync.getView().pointer).toMatchObject({
      x: roundDoodlePoint([0.19, 0.1])[0],
      colour: BLUE,
    });
    w.host.sync.endStroke();
    await pump();
    expect(ofType(h, "pt")).toHaveLength(1);
  });

  it("away: hidden on your partner's screen, said once", async () => {
    const w = world();
    const [h] = w.open();
    await pump();
    w.host.sync.pointer([0.3, 0.3], "#e8579c", "eraser");
    await pump();
    expect(w.guest.sync.getView().pointer).toMatchObject({ colour: "#e8579c", tool: "eraser" });
    w.host.sync.pointer(null, BLUE, "brush");
    w.host.sync.pointer(null, BLUE, "brush");
    await pump();
    expect(w.guest.sync.getView().pointer).toBeNull();
    expect(texts(h).filter((m) => m.t === "pt" && "away" in m)).toHaveLength(1);
  });

  it("hidden (and their live stroke gone) when the connection closes", async () => {
    const w = world();
    w.open();
    await pump();
    w.host.sync.pointer([0.3, 0.3], BLUE, "brush");
    await pump();
    w.host.sync.startStroke("brush", BLUE, 18, [0.2, 0.2]);
    await pump();
    expect(w.guest.sync.getView().live).toHaveLength(1);
    w.close();
    await pump();
    expect(w.guest.sync.getView().pointer).toBeNull();
    expect(w.guest.sync.getView().live).toEqual([]);
  });
});

describe("#80 P7: one order, the same page", () => {
  it("interleaved drawing from both ends with identical entries on both screens", async () => {
    const w = world();
    w.open();
    await pump();
    for (let i = 0; i < 30; i++) {
      await tap(i % 3 === 0 ? w.guest : w.host, i / 100);
      if (i % 2) await tap(w.guest, 0.5 + i / 100);
      await pump(i % 4 === 0 ? 0 : 60);
    }
    await pump(500);
    const h = w.host.sync.getView().entries;
    expect(h.length).toBeGreaterThan(30);
    expect(h.every((e) => e.seq !== null)).toBe(true);
    expect(w.guest.sync.getView().entries).toEqual(h);
    expect(await w.guest.engine.drawn()).toEqual(await w.host.engine.drawn());
  });

  it("your own action shows at once, on top, before its number comes back", async () => {
    const w = world();
    const [h] = w.open();
    await pump();
    h.held = true; // the host's replies wait
    await tap(w.guest, 0.42);
    expect(w.guest.sync.getView().entries).toEqual([
      expect.objectContaining({ seq: null, by: "guest" }),
    ]);
    await pump();
    h.release();
    await pump();
    expect(w.guest.sync.getView().entries[0]!.seq).toBe(1);
  });
});

describe("#80 P8: undo and redo, your own only", () => {
  it("an undo shows on both screens, and redo puts it back on top on both", async () => {
    const w = world();
    w.open();
    await pump();
    await tap(w.guest, 0.1);
    await tap(w.host, 0.2);
    await pump();
    expect(w.guest.sync.getView().canUndo).toBe(true);
    w.guest.sync.undo();
    await pump();
    for (const s of [w.host, w.guest])
      expect(await s.engine.drawn()).toEqual([tapKey("host", 0.2)]);
    expect(w.guest.sync.getView().canRedo).toBe(true);
    w.guest.sync.redo();
    await pump();
    for (const s of [w.host, w.guest])
      expect(await s.engine.drawn()).toEqual([tapKey("host", 0.2), tapKey("guest", 0.1)]);
    expect(w.guest.sync.getView().entries).toEqual(w.host.sync.getView().entries);
  });

  it("Undo waits while you're drawing a stroke (it can't take back half a line)", async () => {
    const w = world();
    w.open();
    await pump();
    await tap(w.host, 0.1);
    w.host.sync.startStroke("brush", BLUE, 18, [0.3, 0.3]);
    w.host.sync.undo();
    w.host.sync.endStroke();
    await pump();
    expect(await w.guest.engine.drawn()).toHaveLength(2);
  });
});

describe("#80 P10: coming back", () => {
  it("a guest's reload gets the actions it missed (not a whole page)", async () => {
    const w = world();
    w.open();
    await pump();
    for (let i = 0; i < 5; i++) await tap(w.host, i / 10);
    await pump(1500); // (its device copy is written)
    w.close();
    w.reload("guest");
    for (let i = 5; i < 12; i++) await tap(w.host, i / 10);
    await pump();
    const [h] = w.open();
    await pump(500);
    expect(ofType(h, "page")).toHaveLength(0);
    expect(ofType(h, "act").length).toBe(7);
    expect(await w.guest.engine.drawn()).toEqual(await w.host.engine.drawn());
    expect(await w.guest.engine.drawn()).toHaveLength(12);
  });

  it("a long absence gets the whole page: exactly `size` bytes in 16 KiB chunks, the buffer kept under 1 MiB", async () => {
    const w = world();
    w.host.engine.padTo = 3 * MIB + 5000;
    w.open();
    await pump();
    await tap(w.guest, 0.999);
    await pump();
    w.close();
    for (let i = 0; i < 250; i++) await tap(w.host, i / 1000);
    await pump(1500);
    const [h] = w.open();
    h.held = true;
    const sentBytes = () => h.binaries.reduce((n, c) => n + c.byteLength, 0);
    for (let i = 0; i < 2000; i++) {
      await pump(5);
      h.release(8);
      const page = ofType(h, "page")[0];
      if (page && sentBytes() === page.size && !h.waiting) break;
    }
    h.held = false;
    h.release();
    await pump(500);
    const pages = ofType(h, "page");
    expect(pages).toHaveLength(1);
    const chunks = h.binaries;
    expect(chunks.reduce((n, c) => n + c.byteLength, 0)).toBe(pages[0]!.size);
    expect(pages[0]!.size).toBeGreaterThan(3 * MIB);
    expect(chunks.slice(0, -1).every((c) => c.byteLength === 16 * KIB)).toBe(true);
    expect(chunks.at(-1)!.byteLength).toBeLessThanOrEqual(16 * KIB);
    expect(h.maxBuffered).toBeLessThanOrEqual(1 * MIB);
    expect(pages[0]).toMatchObject({ seq: 251, paper: { tone: "white", pattern: "blank" } });
    // The guest's page is the host's, and both undo lists start again from it (D5).
    const drawn = await w.host.engine.drawn();
    expect(drawn).toHaveLength(251);
    expect(await w.guest.engine.drawn()).toEqual(drawn);
    expect(w.guest.sync.getView().base).not.toBeNull();
    expect(w.guest.sync.getView().canUndo).toBe(false);
    expect(w.host.sync.getView().canUndo).toBe(false);
    // And they carry on together.
    await tap(w.guest, 0.5);
    await tap(w.host, 0.6);
    await pump();
    expect(await w.guest.engine.drawn()).toEqual(await w.host.engine.drawn());
    expect(w.guest.sync.getView().entries).toEqual(w.host.sync.getView().entries);
  });

  it("a host's reload waits to hear from the guest, then numbers after what the guest has", async () => {
    const hostStore = memoryCopyStore();
    const w = world({ hostStore });
    w.open();
    await pump();
    for (let i = 0; i < 4; i++) await tap(w.guest, i / 10);
    await pump();
    w.close();
    // The host's last second was never saved.
    await hostStore.delete("ABCDEF", "host");
    w.reload("host");
    await pump();
    await tap(w.host, 0.77);
    await pump();
    expect(w.host.sync.getView().entries).toEqual([expect.objectContaining({ seq: null })]);
    w.open();
    await pump(500);
    const e = w.host.sync.getView().entries;
    expect(e.map((x) => x.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(e.at(-1)!.by).toBe("host");
    expect(w.guest.sync.getView().entries).toEqual(e);
  });

  it("drawing while your partner's away: sent when you're connected again, on top", async () => {
    const w = world();
    w.open();
    await pump();
    w.close();
    await tap(w.guest, 0.1);
    await tap(w.host, 0.2);
    await pump();
    w.open();
    await pump(500);
    // The host's first, the guest's on top.
    expect(await w.guest.engine.drawn()).toEqual([tapKey("host", 0.2), tapKey("guest", 0.1)]);
    expect(await w.host.engine.drawn()).toEqual([tapKey("host", 0.2), tapKey("guest", 0.1)]);
  });

  it("300 waiting actions: the tools wait", async () => {
    const w = world();
    for (let i = 0; i < 300; i++) await tap(w.guest, i / 1000);
    expect(w.guest.sync.getView().waitingFull).toBe(true);
    await tap(w.guest, 0.9999);
    expect(w.guest.sync.getView().entries).toHaveLength(300);
    w.open();
    await pump(2000);
    expect(w.guest.sync.getView().waitingFull).toBe(false);
    expect(await w.host.engine.drawn()).toHaveLength(300);
    expect(await w.guest.engine.drawn()).toEqual(await w.host.engine.drawn());
    expect(w.guest.sync.getView().cutOff).toBe(false);
    expect(w.host.sync.getView().cutOff).toBe(false);
  });
});

describe("#80 P10: a copy on each device", () => {
  it("is written from the numbered page, at most once a second", async () => {
    const hostStore = memoryCopyStore();
    const puts: number[] = [];
    const put = hostStore.put;
    hostStore.put = async (c) => {
      puts.push(c.seq);
      await put(c);
    };
    const w = world({ hostStore });
    w.open();
    await pump();
    for (let i = 0; i < 10; i++) {
      await tap(w.host, i / 10);
      await pump(100);
    }
    await pump(1500);
    expect(puts.length).toBeLessThanOrEqual(3);
    expect(puts.at(-1)).toBe(10);
    const c = await hostStore.get("ABCDEF", "host");
    expect(c).toMatchObject({ code: "ABCDEF", seat: "host", page: PAGE, seq: 10 });
    expect(JSON.parse(await readFakePng(c!.png))).toHaveLength(10);
  });

  it("restored on start as a whole page (before any connection)", async () => {
    const guestStore = memoryCopyStore();
    await guestStore.put({
      code: "ABCDEF",
      seat: "guest",
      page: PAGE,
      seq: 3,
      paper: { tone: "night", pattern: "grid" },
      png: fakePng(JSON.stringify(["a", "b", "c"])),
      at: Date.now(),
    });
    const w = world({ guestStore });
    await pump();
    const v = w.guest.sync.getView();
    expect(v.base).not.toBeNull();
    expect(v.paper).toEqual({ tone: "night", pattern: "grid" });
    expect(await w.guest.engine.drawn()).toEqual(["a", "b", "c"]);
  });

  it("only the same page's copy: another page number starts blank", async () => {
    const guestStore = memoryCopyStore();
    await guestStore.put({
      code: "ABCDEF",
      seat: "guest",
      page: PAGE + 1,
      seq: 3,
      paper: { tone: "white", pattern: "blank" },
      png: fakePng(JSON.stringify(["x"])),
      at: Date.now(),
    });
    const w = world({ guestStore });
    await pump();
    expect(w.guest.sync.getView().base).toBeNull();
  });

  it("both reload with copies: both restored, then the higher number wins", async () => {
    const hostStore = memoryCopyStore();
    const guestStore = memoryCopyStore();
    const paper = { tone: "white", pattern: "blank" } as const;
    const items = (n: number) => Array.from({ length: n }, (_, i) => `item${i}`);
    await hostStore.put({
      code: "ABCDEF",
      seat: "host",
      page: PAGE,
      seq: 5,
      paper,
      png: fakePng(JSON.stringify(items(5))),
      at: Date.now(),
    });
    await guestStore.put({
      code: "ABCDEF",
      seat: "guest",
      page: PAGE,
      seq: 8,
      paper,
      png: fakePng(JSON.stringify(items(8))),
      at: Date.now(),
    });
    const w = world({ hostStore, guestStore });
    await pump();
    expect(await w.host.engine.drawn()).toEqual(items(5));
    expect(await w.guest.engine.drawn()).toEqual(items(8));
    const [h, g] = w.open();
    await pump(500);
    expect(ofType(g, "page")).toHaveLength(1);
    expect(ofType(h, "page")).toHaveLength(0);
    expect(await w.host.engine.drawn()).toEqual(items(8));
    // The host numbers again from there.
    await tap(w.host, 0.5);
    await pump();
    expect(w.guest.sync.getView().entries.map((e) => e.seq)).toEqual([9]);
    expect(await w.guest.engine.drawn()).toEqual(await w.host.engine.drawn());
  });

  it("equal numbers: nothing to send", async () => {
    const w = world();
    w.open();
    await pump();
    await tap(w.host, 0.1);
    await pump(1500);
    w.close();
    w.reload("host");
    w.reload("guest");
    await pump();
    const [h, g] = w.open();
    await pump(500);
    expect(ofType(h, "page")).toHaveLength(0);
    expect(ofType(g, "page")).toHaveLength(0);
    expect(ofType(h, "act")).toHaveLength(0);
    expect(await w.guest.engine.drawn()).toEqual([tapKey("host", 0.1)]);
  });

  it("cleared when you Leave", async () => {
    const w = world();
    w.open();
    await pump();
    await tap(w.host, 0.1);
    await pump(1500);
    expect(await w.host.store.get("ABCDEF", "host")).not.toBeNull();
    w.host.room.setState({ phase: "ended", reason: "left" });
    await pump();
    expect(await w.host.store.get("ABCDEF", "host")).toBeNull();
  });

  it("cleared when the room ends (its seat key gone); kept when only the connection gave up", async () => {
    const w = world();
    w.open();
    await pump();
    await tap(w.host, 0.1);
    await pump(1500);
    w.guest.room.setState({ phase: "ended", reason: "unreachable" });
    await pump();
    expect(await w.guest.store.get("ABCDEF", "guest")).not.toBeNull();
    keys.delete("ABCDEF");
    w.host.room.setState({ phase: "ended", reason: "session-ended" });
    await pump();
    expect(await w.host.store.get("ABCDEF", "host")).toBeNull();
  });

  it("cleared when the room's page is no longer this one (back in the lobby)", async () => {
    const w = world();
    w.open();
    await pump();
    await tap(w.host, 0.1);
    await pump(1500);
    w.host.room.setStep("lobby");
    await pump();
    expect(await w.host.store.get("ABCDEF", "host")).toBeNull();
  });
});

describe("#80 P12: the cut-off at twice the limits", () => {
  /** A guest whose partner the test plays by hand. */
  async function guestAlone() {
    const w = world();
    const [h, g] = fakeChannelPair();
    w.guest.ch = g;
    w.guest.conn.set({ status: "connected", channel: g as unknown as RTCDataChannel });
    await pump();
    const send = (m: unknown) => h.send(typeof m === "string" ? m : JSON.stringify(m));
    send({ t: "hello", p: PAGE, have: 0, caught: true });
    await pump();
    return { w, h, send, view: () => w.guest.sync.getView() };
  }
  const live = (id: number, x = 1) => ({
    t: "live",
    p: PAGE,
    id,
    tool: "brush",
    colour: BLUE,
    size: 6,
    pts: encodePoints(Array.from({ length: x }, () => [0.5, 0.5] as Pt)),
    from: 0,
  });

  it("an honest stream at the limits is never cut off", async () => {
    const w = world();
    w.open();
    await pump();
    for (let s = 0; s < 3; s++) {
      w.host.sync.startStroke("brush", BLUE, 18, [0, 0]);
      for (let tick = 0; tick < 20; tick++) {
        for (let k = 0; k < 6; k++) w.host.sync.addPoint([Math.random(), Math.random()]);
        await pump(50);
      }
      w.host.sync.endStroke();
      for (let tick = 0; tick < 20; tick++) {
        w.host.sync.pointer([Math.random(), Math.random()], BLUE, "brush");
        await pump(50);
      }
    }
    for (let i = 0; i < 40; i++) {
      await tap(w.host, i / 100);
      await pump(50);
    }
    await pump(500);
    expect(w.guest.sync.getView().cutOff).toBe(false);
    expect(w.guest.sync.getView().entries).toEqual(w.host.sync.getView().entries);
  });

  it("40 live messages in a second is fine (over 20: ignored); the 41st cuts them off", async () => {
    const { send, view } = await guestAlone();
    for (let i = 1; i <= 20; i++) send(live(i));
    await settle();
    const shown = view().live;
    expect(shown.at(-1)?.id).toBe(20);
    // Past 20 they're ignored (nothing changes on the page), but not cut off yet.
    for (let i = 21; i <= 40; i++) send(live(i));
    await settle();
    expect(view().cutOff).toBe(false);
    expect(view().live).toEqual(shown);
    send(live(41));
    await settle();
    expect(view().cutOff).toBe(true);
    // The rest of this connection is ignored, even a fine action.
    send({
      t: "act",
      p: PAGE,
      id: 9,
      by: "host",
      seq: 1,
      a: { k: "stroke", tool: "brush", colour: BLUE, size: 6, pts: encodePoints([[0.1, 0.1]]) },
    });
    await settle();
    expect(view().entries).toEqual([]);
  });

  it("after the window it's fine again", async () => {
    const { send, view } = await guestAlone();
    for (let i = 1; i <= 40; i++) send(live(i));
    await pump(1000);
    for (let i = 41; i <= 60; i++) send(live(i));
    await settle();
    expect(view().cutOff).toBe(false);
  });

  it("points: 240 a second is fine, 241 cuts off", async () => {
    const { send, view } = await guestAlone();
    send(live(1, 120));
    send(live(2, 120));
    await settle();
    expect(view().cutOff).toBe(false);
    send(live(3, 1));
    await settle();
    expect(view().cutOff).toBe(true);
  });

  it("malformed messages count: 41 in a second cut off", async () => {
    const { send, view } = await guestAlone();
    const junk = [
      "not json",
      JSON.stringify({ t: "nope", p: PAGE }),
      JSON.stringify({ ...live(1), colour: "red" }),
      JSON.stringify({ ...live(1), size: 81 }),
      JSON.stringify({ t: "pt", p: PAGE, x: -1, y: 0, colour: BLUE, tool: "brush" }),
    ];
    for (let i = 0; i < 40; i++) send(junk[i % junk.length]!);
    await settle();
    expect(view().cutOff).toBe(false);
    send("{");
    await settle();
    expect(view().cutOff).toBe(true);
  });

  it("numbers that change nothing: free in the catch-up's burst (its tail and 300 waiting: here 300), then 40 a second at most", async () => {
    const { send, view } = await guestAlone();
    const num = (id: number) => ({ t: "num", p: PAGE, id, seq: 1 });
    for (let i = 1; i <= 300 + 40; i++) send(num(i));
    await settle();
    expect(view().cutOff).toBe(false);
    send(num(99_999));
    await settle();
    expect(view().cutOff).toBe(true);
  });

  it("actions: free in the catch-up's burst (here 300: nothing missed, 300 waiting), then 41 in a second cut off", async () => {
    const { send, view } = await guestAlone();
    const act = (seq: number) => ({
      t: "act",
      p: PAGE,
      id: seq,
      by: "host",
      seq,
      a: {
        k: "stroke",
        tool: "brush",
        colour: BLUE,
        size: 6,
        pts: encodePoints([[seq / 2000, 0.5]]),
      },
    });
    for (let seq = 1; seq <= 300 + 40; seq++) send(act(seq));
    await settle();
    expect(view().cutOff).toBe(false);
    send(act(341));
    await settle();
    expect(view().cutOff).toBe(true);
  });

  it("a new connection listens again", async () => {
    const { w, send, view } = await guestAlone();
    for (let i = 1; i <= 41; i++) send(live(i));
    await settle();
    expect(view().cutOff).toBe(true);
    w.guest.conn.set({ status: "connecting", channel: null });
    const [, g2] = fakeChannelPair();
    w.guest.conn.set({ status: "connected", channel: g2 as unknown as RTCDataChannel });
    await settle();
    expect(view().cutOff).toBe(false);
  });

  it("a second hello on the same connection is ignored (no second catch-up)", async () => {
    const w = world();
    const [, g] = w.open();
    await pump();
    for (let i = 0; i < 3; i++) await tap(w.host, i / 10);
    await pump();
    const acts = ofType(w.host.ch, "act").length;
    g.send(JSON.stringify({ t: "hello", p: PAGE, have: 0, caught: true }));
    await pump();
    expect(ofType(w.host.ch, "act").length).toBe(acts);
  });
});

describe("#80 P10: a whole page that isn't right is refused", () => {
  async function catchingGuest() {
    const w = world();
    const [h, g] = fakeChannelPair();
    w.guest.conn.set({ status: "connected", channel: g as unknown as RTCDataChannel });
    await pump();
    h.send(JSON.stringify({ t: "hello", p: PAGE, have: 300, caught: true }));
    await pump();
    const sendPage = async (png: Blob, size = png.size) => {
      h.send(
        JSON.stringify({
          t: "page",
          p: PAGE,
          seq: 300,
          size,
          paper: { tone: "white", pattern: "blank" },
        }),
      );
      const bytes = new Uint8Array(await png.arrayBuffer());
      for (let at = 0; at < bytes.length; at += 16 * KIB)
        h.send(bytes.slice(at, at + 16 * KIB).buffer);
      await pump();
    };
    return { w, h, sendPage, view: () => w.guest.sync.getView() };
  }

  it("a real 1600 × 1200 PNG of the stated size is taken", async () => {
    const { sendPage, view, w } = await catchingGuest();
    await sendPage(fakePng(JSON.stringify(["ok"])));
    expect(view().base).not.toBeNull();
    expect(await w.guest.engine.drawn()).toEqual(["ok"]);
  });

  it("not a PNG: refused", async () => {
    const { sendPage, view } = await catchingGuest();
    await sendPage(fakePng("[]", { signature: false }));
    expect(view().base).toBeNull();
  });

  it("the wrong size inside (1599 × 1200): refused", async () => {
    const { sendPage, view } = await catchingGuest();
    await sendPage(fakePng("[]", { width: 1599 }));
    expect(view().base).toBeNull();
  });

  it("the wrong size inside (1600 × 1201): refused", async () => {
    const { sendPage, view } = await catchingGuest();
    await sendPage(fakePng("[]", { height: 1201 }));
    expect(view().base).toBeNull();
  });

  it("one whole page each time the channel opens: a second one (even a good one) is ignored", async () => {
    const { sendPage, view } = await catchingGuest();
    await sendPage(fakePng("[]", { signature: false }));
    await sendPage(fakePng(JSON.stringify(["second"])));
    expect(view().base).toBeNull();
  });

  it("a page for another page number: ignored", async () => {
    const { h, view } = await catchingGuest();
    const png = fakePng(JSON.stringify(["other"]));
    h.send(
      JSON.stringify({
        t: "page",
        p: PAGE + 1,
        seq: 300,
        size: png.size,
        paper: { tone: "white", pattern: "blank" },
      }),
    );
    h.send(await png.arrayBuffer());
    await pump();
    expect(view().base).toBeNull();
  });

  it("more bytes than it said: refused", async () => {
    const { sendPage, view } = await catchingGuest();
    const png = fakePng(JSON.stringify(["x"]));
    await sendPage(png, png.size - 1);
    expect(view().base).toBeNull();
  });

  it("over 8 MiB: refused before a byte is read", async () => {
    const { h, view } = await catchingGuest();
    h.send(
      JSON.stringify({
        t: "page",
        p: PAGE,
        seq: 300,
        size: 8 * MIB + 1,
        paper: { tone: "white", pattern: "blank" },
      }),
    );
    h.send(new Uint8Array(100).buffer);
    await pump();
    expect(view().base).toBeNull();
  });

  it("a page nobody asked for (not catching up): ignored", async () => {
    const w = world();
    const [h, g] = fakeChannelPair();
    w.guest.conn.set({ status: "connected", channel: g as unknown as RTCDataChannel });
    await pump();
    h.send(JSON.stringify({ t: "hello", p: PAGE, have: 0, caught: true }));
    await pump();
    const png = fakePng(JSON.stringify(["sneaky"]));
    h.send(
      JSON.stringify({
        t: "page",
        p: PAGE,
        seq: 5,
        size: png.size,
        paper: { tone: "white", pattern: "blank" },
      }),
    );
    h.send(await png.arrayBuffer());
    await pump();
    expect(w.guest.sync.getView().base).toBeNull();
  });
});

describe("the flattening handshake", () => {
  it("what the engine merged isn't in the entries any more; the picture still has it all", async () => {
    const w = world();
    w.open();
    await pump();
    for (let i = 0; i < 150; i++) await tap(w.host, i / 1000);
    await pump(8000); // (150 finished actions go 20 a second, P12: no free burst after the catch-up)
    const v = w.host.sync.getView();
    expect(v.flattenUpTo).toBe(50);
    expect(v.entries).toHaveLength(100);
    expect(await w.host.engine.drawn()).toHaveLength(150);
    expect(await w.guest.engine.drawn()).toEqual(await w.host.engine.drawn());
  });
});

describe("#80 P11 with the real connection: no camera, and drawing never touches the room", () => {
  it("both in Doodle: they connect by themselves and draw together; a drawn minute sends the room nothing", async () => {
    const hr = fakeDoodleRoom("host");
    const gr = fakeDoodleRoom("guest");
    relayRooms(hr, gr);
    let n = 0;
    const real = (room: FakeDoodleRoom, firstId: number) =>
      new DoodleSync(room, {
        connection: new DoodleConnection(room, {
          newSession: () => `real${String(++n).padStart(12, "0")}`,
          createLink: (o) =>
            new DoodleLink({
              ...o,
              createPeerConnection: (c) => new FakePc(c) as unknown as RTCPeerConnection,
            }),
        }),
        copies: new DoodleCopies({ store: memoryCopyStore() }),
        now: () => Date.now(),
        firstId,
        hasSeatKey: () => true,
      });
    const host = real(hr, 1000);
    const guest = real(gr, 5000);
    await pump(200);
    expect(host.getView().status).toBe("connected");
    expect(guest.getView().status).toBe("connected");
    const roomMessages = hr.sent.length + gr.sent.length;
    for (let s = 0; s < 60; s++) {
      const who = s % 2 ? guest : host;
      who.startStroke("brush", BLUE, 18, [s / 60, 0.1]);
      for (let k = 0; k < 10; k++) {
        who.addPoint([s / 60, 0.1 + k / 20]);
        (s % 2 ? host : guest).pointer([k / 10, 0.9], "#e8579c", "brush");
        await pump(100);
      }
      who.endStroke();
    }
    await pump(500);
    expect(hr.sent.length + gr.sent.length).toBe(roomMessages);
    expect(host.getView().entries).toHaveLength(60);
    expect(guest.getView().entries).toEqual(host.getView().entries);
    host.destroy();
    guest.destroy();
  });
});

describe("the screen's buttons", () => {
  it("status follows the connection; Try again and Draw with them go to it", async () => {
    const w = world();
    expect(w.host.sync.getView().status).toBe("idle");
    w.host.conn.set({ status: "failed", channel: null });
    expect(w.host.sync.getView().status).toBe("failed");
    w.host.sync.retry();
    w.host.sync.drawWithThem();
    expect(w.host.conn.retries).toBe(1);
    expect(w.host.conn.drawWith).toBe(1);
  });

  it("destroy closes the connection and stops listening", async () => {
    const w = world();
    w.host.sync.destroy();
    expect(w.host.conn.destroyed).toBe(true);
    expect(w.host.room.listeners()).toBe(0);
  });
});

// --- The review's findings (each test written before its fix, and seen failing) ---

const WHITE_PAPER = { tone: "white", pattern: "blank" } as const;
/** A one-stroke act from a hand-played host, with `points` points. */
const hostAct = (seq: number, points = 1, id = seq) => ({
  t: "act",
  p: PAGE,
  id,
  by: "host",
  seq,
  a: {
    k: "stroke",
    tool: "brush",
    colour: BLUE,
    size: 6,
    pts: encodePoints(Array.from({ length: points }, (_, i) => [seq / 5000, i / points] as Pt)),
  },
});

/** A guest side on its own; the test plays the host on the other end of the channel. */
async function lonelyGuest(w = world()) {
  const [h, g] = fakeChannelPair();
  w.guest.ch = g;
  w.guest.conn.set({ status: "connected", channel: g as unknown as RTCDataChannel });
  await pump();
  const send = (m: unknown) => h.send(typeof m === "string" ? m : JSON.stringify(m));
  return { w, h, g, send, view: () => w.guest.sync.getView() };
}

describe("#80 review: a whole-page catch-up is never skipped silently (P10)", () => {
  async function storeWithCopy(seq = 5) {
    const store = memoryCopyStore();
    await store.put({
      code: "ABCDEF",
      seat: "host",
      page: PAGE,
      seq,
      paper: WHITE_PAPER,
      png: fakePng("[]"),
      at: Date.now(),
    });
    return store;
  }
  /** A new connection to the host, the test playing a guest with nothing: how many pages came. */
  async function connectHost(w: ReturnType<typeof world>) {
    const [h, g] = fakeChannelPair();
    w.host.ch = h;
    w.host.conn.set({ status: "connected", channel: h as unknown as RTCDataChannel });
    await pump();
    g.send(JSON.stringify({ t: "hello", p: PAGE, have: 0, caught: true }));
    await pump(500);
    const pages = ofType(h, "page").length;
    w.host.conn.set({ status: "connecting", channel: null });
    h.close();
    await pump();
    return pages;
  }

  it("the 5th in an hour isn't sent, and the sender's page and undo stay as they were; after the hour it goes", async () => {
    const w = world({ hostStore: await storeWithCopy() });
    await pump();
    for (let i = 0; i < 4; i++) expect(await connectHost(w)).toBe(1);
    await tap(w.host, 0.4);
    await pump();
    const before = w.host.sync.getView();
    expect(before.canUndo).toBe(true);
    expect(await connectHost(w)).toBe(0);
    const after = w.host.sync.getView();
    expect(after.canUndo).toBe(true);
    expect(after.entries).toEqual(before.entries);
    expect(after.baseKey).toBe(before.baseKey);
    await pump(60 * 60 * 1000);
    expect(await connectHost(w)).toBe(1);
  });

  it("the partner stops waiting: 15 s with nothing arriving shows 'failed', and Try again starts a fresh connection", async () => {
    const { send, view, w } = await lonelyGuest();
    send({ t: "hello", p: PAGE, have: 300, caught: true });
    await pump(14_000);
    expect(view().status).toBe("connected");
    await pump(1_500);
    expect(view().status).toBe("failed");
    w.guest.sync.retry();
    expect(w.guest.conn.restarts).toBe(1);
    expect(w.guest.conn.retries).toBe(0);
    // A new connection: waiting again from the start.
    const [, g2] = fakeChannelPair();
    w.guest.conn.set({ status: "connecting", channel: null });
    w.guest.conn.set({ status: "connected", channel: g2 as unknown as RTCDataChannel });
    await pump();
    expect(view().status).toBe("connected");
  });

  it("a slow page that keeps arriving never times out; caught up, nothing times out either", async () => {
    const { h, send, view } = await lonelyGuest();
    send({ t: "hello", p: PAGE, have: 300, caught: true });
    const png = new Uint8Array(await fakePng(" ".repeat(10 * 16 * KIB)).arrayBuffer());
    send({ t: "page", p: PAGE, seq: 300, size: png.byteLength, paper: WHITE_PAPER });
    for (let at = 0; at < png.byteLength; at += 16 * KIB) {
      await pump(10_000);
      expect(view().status).toBe("connected");
      h.send(png.slice(at, at + 16 * KIB).buffer);
    }
    await pump();
    expect(view().base).not.toBeNull();
    await pump(60_000);
    expect(view().status).toBe("connected");
  });

  it("a picture that can't be made: the partner stops waiting (Try again); the next connection sends it", async () => {
    const w = world();
    w.open();
    await pump();
    await tap(w.guest, 0.999);
    await pump();
    w.close();
    for (let i = 0; i < 250; i++) await tap(w.host, i / 1000);
    await pump(1500);
    let fail = true;
    const real = w.host.engine.png.bind(w.host.engine);
    w.host.engine.png = async (e) => {
      if (fail) throw new Error("no canvas");
      return real(e);
    };
    w.open();
    await pump(500);
    expect(ofType(w.host.ch, "page")).toHaveLength(0);
    await pump(15_000);
    expect(w.guest.sync.getView().status).toBe("failed");
    fail = false;
    w.guest.sync.retry();
    expect(w.guest.conn.restarts).toBe(1);
    w.close();
    w.open();
    await pump(1000);
    expect(ofType(w.host.ch, "page")).toHaveLength(1);
    expect(w.guest.sync.getView().status).toBe("connected");
    expect(await w.guest.engine.drawn()).toEqual(await w.host.engine.drawn());
    expect(await w.guest.engine.drawn()).toHaveLength(251);
  });

  it("no picture maker yet: the page waits for one, then goes", async () => {
    const room = fakeDoodleRoom("host");
    const conn = new FakeConn();
    const sync = new DoodleSync(room, {
      connection: conn,
      copies: new DoodleCopies({ store: await storeWithCopy() }),
      now: () => Date.now(),
      firstId: 1000,
      hasSeatKey: () => true,
    });
    await pump();
    const [h, g] = fakeChannelPair();
    conn.set({ status: "connected", channel: h as unknown as RTCDataChannel });
    await pump();
    g.send(JSON.stringify({ t: "hello", p: PAGE, have: 0, caught: true }));
    await pump(500);
    expect(ofType(h, "page")).toHaveLength(0);
    sync.setPagePicture(async () => fakePng("[]"));
    await pump(500);
    expect(ofType(h, "page")).toHaveLength(1);
    sync.destroy();
  });
});

describe("#80 review: a resent action is never numbered twice after a host reload (P10)", () => {
  it("the guest's stroke numbered, its number lost, the host reloads from its copy: still once", async () => {
    const w = world();
    const [h] = w.open();
    await pump();
    h.held = true; // the host's messages wait in its buffer: the number never arrives
    await tap(w.guest, 0.3);
    await pump(1500); // numbered 1, and the host's copy written
    expect(w.host.sync.getView().entries.map((e) => e.seq)).toEqual([1]);
    w.close();
    w.reload("host");
    await pump();
    w.open();
    await pump(1000);
    expect(await w.host.engine.drawn()).toEqual([tapKey("guest", 0.3)]);
    expect(await w.guest.engine.drawn()).toEqual([tapKey("guest", 0.3)]);
    expect(w.guest.sync.getView().waitingFull).toBe(false);
    // And the next one is number 2.
    await tap(w.guest, 0.4);
    await pump();
    expect(await w.guest.engine.drawn()).toEqual(await w.host.engine.drawn());
    expect(await w.host.engine.drawn()).toHaveLength(2);
  });
});

describe("#80 review: drawing that hadn't been numbered survives a reload (P10)", () => {
  it("the waiting strokes are in the device copy, shown after the reload, and sent once connected", async () => {
    const guestStore = memoryCopyStore();
    const w = world({ guestStore });
    w.open();
    await pump();
    await tap(w.host, 0.05);
    await pump(1500);
    w.close();
    await tap(w.guest, 0.1);
    await tap(w.guest, 0.2);
    await pump(1500); // the copy is written: the page and the two waiting
    w.reload("guest");
    await pump();
    expect(await w.guest.engine.drawn()).toEqual([
      tapKey("host", 0.05),
      tapKey("guest", 0.1),
      tapKey("guest", 0.2),
    ]);
    w.open();
    await pump(1000);
    expect(await w.host.engine.drawn()).toEqual([
      tapKey("host", 0.05),
      tapKey("guest", 0.1),
      tapKey("guest", 0.2),
    ]);
    expect(await w.guest.engine.drawn()).toEqual(await w.host.engine.drawn());
    expect(w.guest.sync.getView().entries.every((e) => e.seq !== null)).toBe(true);
  });

  it("only into the same page: another page number starts blank, with nothing waiting", async () => {
    const guestStore = memoryCopyStore();
    const w = world({ guestStore });
    await tap(w.guest, 0.1);
    await pump(1500);
    const room = fakeDoodleRoom("guest", { page: 8 });
    const other = new DoodleSync(room, {
      connection: new FakeConn(),
      copies: new DoodleCopies({ store: guestStore }),
      now: () => Date.now(),
      firstId: 9000,
      hasSeatKey: () => true,
    });
    await pump();
    expect(other.getView().entries).toEqual([]);
    other.destroy();
  });
});

describe("#80 review: the points in finished actions are metered, and the free burst ends with the catch-up (P12)", () => {
  it("the free burst ends at the partner's first live message: then 41 actions in a second cut off", async () => {
    const { send, view } = await lonelyGuest();
    send({ t: "hello", p: PAGE, have: 0, caught: true });
    send(hostAct(1));
    send({ t: "pt", p: PAGE, away: true });
    for (let seq = 2; seq <= 41; seq++) send(hostAct(seq));
    await settle();
    expect(view().cutOff).toBe(false);
    send(hostAct(42));
    await settle();
    expect(view().cutOff).toBe(true);
  });

  it("points: 40,000 in finished strokes in 10 s are applied; one more point cuts off", async () => {
    const { send, view } = await lonelyGuest();
    send({ t: "hello", p: PAGE, have: 0, caught: true });
    send({ t: "pt", p: PAGE, away: true }); // (the burst is over)
    for (let seq = 1; seq <= 8; seq++) {
      send(hostAct(seq, 5000));
      await pump(1000);
    }
    expect(view().cutOff).toBe(false);
    expect(view().entries).toHaveLength(8);
    send(hostAct(9, 1));
    await settle();
    expect(view().cutOff).toBe(true);
  });

  it("an honest catch-up of 200 of the longest strokes (a million points) is never cut off", async () => {
    const { send, view } = await lonelyGuest();
    send({ t: "hello", p: PAGE, have: 200, caught: true });
    for (let seq = 1; seq <= 200; seq++) send(hostAct(seq, 5000));
    await pump();
    expect(view().cutOff).toBe(false);
    expect(view().entries.length).toBeGreaterThan(0);
    expect(w2Seq(view())).toBe(200);
  });

  it("a guest drawing while it catches up a page streams nothing live until it's caught up, so its 290 waiting don't cut it off", async () => {
    const w = world();
    w.open();
    await pump();
    w.close();
    for (let i = 0; i < 250; i++) await tap(w.host, i / 1000);
    for (let i = 0; i < 290; i++) await tap(w.guest, 0.5 + i / 1000);
    await pump(1500);
    const [h] = w.open();
    h.held = true; // the host's hello has gone; its page will wait in its buffer
    await settle(40); // (the hellos cross)
    expect(ofType(h, "page")).toHaveLength(1);
    expect(h.waiting).toBeGreaterThan(0);
    w.guest.sync.startStroke("brush", BLUE, 18, [0.9, 0.9]);
    for (let k = 0; k < 30; k++) {
      w.guest.sync.addPoint([0.9, 0.9 - k / 100]);
      await pump(50);
    }
    expect(ofType(w.guest.ch, "live")).toHaveLength(0);
    h.held = false;
    h.release();
    await pump(2000);
    w.guest.sync.endStroke();
    await pump(2000);
    expect(w.host.sync.getView().cutOff).toBe(false);
    expect(w.guest.sync.getView().cutOff).toBe(false);
    expect(await w.host.engine.drawn()).toHaveLength(250 + 290 + 1);
    expect(await w.guest.engine.drawn()).toEqual(await w.host.engine.drawn());
  });

  it("your own browser keeps to the points allowance: ten 5,000-point strokes drawn fast all arrive, never cut off", async () => {
    const w = world();
    const [h] = w.open();
    await pump();
    for (let s = 0; s < 10; s++) {
      w.host.sync.startStroke("brush", BLUE, 18, [0, 0]);
      for (let k = 1; k < 5000; k++) w.host.sync.addPoint([k / 5000, s / 10]);
      w.host.sync.endStroke();
      await pump(200);
    }
    await pump(60_000);
    expect(w.guest.sync.getView().cutOff).toBe(false);
    expect(await w.guest.engine.drawn()).toEqual(await w.host.engine.drawn());
    expect(await w.guest.engine.drawn()).toHaveLength(10);
    // In any 10 s, at most 20,000 points in finished strokes went.
    const acts = h.sent
      .map((d, i) => ({ d, at: h.sentAt[i]! }))
      .filter((x) => typeof x.d === "string" && (JSON.parse(x.d) as DoodleMessage).t === "act")
      .map((x) => {
        const m = JSON.parse(x.d as string) as Extract<DoodleMessage, { t: "act" }>;
        return { at: x.at, n: m.a.k === "stroke" ? atob(m.a.pts).length / 4 : 0 };
      });
    for (const a of acts) {
      const inWindow = acts.filter((b) => b.at >= a.at && b.at - a.at < 10_000);
      expect(inWindow.reduce((n, b) => n + b.n, 0)).toBeLessThanOrEqual(20_000);
    }
    // (A budget, not a check: the same 50,000 points everywhere. #84: 4.4 s on CI with the three packages' tests side by
    // side, near the 5 s default.)
  }, 30_000);
});

const w2Seq = (v: { entries: readonly Entry[]; flattenUpTo: number }) =>
  Math.max(v.flattenUpTo, ...v.entries.map((e) => e.seq ?? 0));

describe("#80 review: what arrives before the device copy has loaded is capped", () => {
  it("held until the copy loads, then used; past an honest catch-up's worth it's dropped and counted (cut off)", async () => {
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const inner = memoryCopyStore();
    const slow: DoodleCopyStore = {
      ...inner,
      get: async (c, s) => {
        await gate;
        return inner.get(c, s);
      },
    };
    const { h, send, view, w } = await lonelyGuest(world({ guestStore: slow }));
    send({ t: "hello", p: PAGE, have: 3, caught: true });
    for (let seq = 1; seq <= 3; seq++) send(hostAct(seq));
    await settle();
    expect(w.guest.sync.earlyQueued().messages).toBe(4);
    // 32 MiB in all (a whole page's worth and more), then 50 small ones over it: dropped.
    send("x".repeat(10)); // (one junk message kept: counted once)
    h.send(new ArrayBuffer(16 * MIB));
    await settle();
    h.send(new ArrayBuffer(32 * MIB - w.guest.sync.earlyQueued().bytes));
    for (let i = 0; i < 50; i++) send("x");
    await settle();
    const q = w.guest.sync.earlyQueued();
    expect(q.messages).toBe(7);
    expect(q.bytes).toBe(32 * MIB);
    open();
    await pump();
    expect(view().entries).toHaveLength(3);
    // The 51 dropped are counted (past 40 live a second): cut off.
    expect(view().cutOff).toBe(true);
    expect(w.guest.sync.earlyQueued().messages).toBe(0);
  });

  it("at most an honest catch-up's worth of messages wait (about 3,390 since #82: the pixels' 16 KiB pieces too)", async () => {
    const gate = new Promise<void>(() => {});
    const inner = memoryCopyStore();
    const slow: DoodleCopyStore = { ...inner, get: async () => (await gate, null) };
    const { send, w } = await lonelyGuest(world({ guestStore: slow }));
    for (let i = 0; i < 5000; i++) send("x");
    await settle();
    const q = w.guest.sync.earlyQueued();
    expect(q.messages).toBeGreaterThanOrEqual(3300);
    expect(q.messages).toBeLessThanOrEqual(3400);
  });

  it("an honest catch-up's burst that arrives before the copy loads is all used, never cut off", async () => {
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const inner = memoryCopyStore();
    const slow: DoodleCopyStore = {
      ...inner,
      get: async (c, s) => {
        await gate;
        return inner.get(c, s);
      },
    };
    const { send, view } = await lonelyGuest(world({ guestStore: slow }));
    send({ t: "hello", p: PAGE, have: 200, caught: true });
    for (let seq = 1; seq <= 500; seq++) send(hostAct(seq));
    await settle();
    open();
    await pump();
    expect(view().cutOff).toBe(false);
    expect(w2Seq(view())).toBe(500);
  });
});
