import { encodePoints, type DoodleMessage, type Entry, type Role } from "@magnolia/shared";
import { vi } from "vitest";
import { DoodleCopies, memoryCopyStore, type DoodleCopyStore } from "@/features/doodle/copy";
import type {
  DoodleConnectionLike,
  DoodleConnectionState,
} from "@/features/doodle/doodleConnection";
import { DoodleSync } from "@/features/doodle/sync";
import {
  fakeChannelPair,
  fakeDoodleRoom,
  fakePng,
  readFakePng,
  settle,
  type FakeChannel,
  type FakeDoodleRoom,
} from "./fakeDoodle";

// (The #80 sync tests' two-browser world, shared by the #82 ones: two DoodleSyncs over an in-memory channel pair, each
// with a pretend engine.)
export class FakeConn implements DoodleConnectionLike {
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
export const key = (e: Entry) => (e.action.k === "stroke" ? `${e.by}:${e.action.pts}` : e.action.k);

/** A pretend page engine: merges what `flattenUpTo` allows, says so, and makes pictures listing what's in them. */
export class FakeEngine {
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

export interface Side {
  role: Role;
  room: FakeDoodleRoom;
  conn: FakeConn;
  store: DoodleCopyStore;
  sync: DoodleSync;
  engine: FakeEngine;
  ch: FakeChannel | null;
}

export const keys = new Set<string>(["ABCDEF"]);
export const BLUE = "#2f62d6";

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

export function world({ hostStore = memoryCopyStore(), guestStore = memoryCopyStore() } = {}) {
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

export async function pump(ms = 100) {
  await vi.advanceTimersByTimeAsync(ms);
  for (let i = 0; i < 3; i++) {
    await settle(40);
    await new Promise<void>((r) => setImmediate(r)); // (a picture's bytes may take a real moment)
  }
}

/** A one-point stroke at x (easy to tell apart). */
export function tap(s: Side, x: number) {
  s.sync.startStroke("brush", BLUE, 18, [x, 0.5]);
  s.sync.endStroke();
}
export const tapKey = (by: Role, x: number) => `${by}:${encodePoints([[x, 0.5]])}`;

export const texts = (ch: FakeChannel | null) => (ch?.texts ?? []) as unknown as DoodleMessage[];
