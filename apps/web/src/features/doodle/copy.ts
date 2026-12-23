import { LIMITS, type Paper, type Role, type SavedWaiting } from "@magnolia/shared";
import { getSeatKey } from "@/features/rooms/storage";

/**
 * A copy of the page on each device (#80 P10, D6): in the browser's own storage (IndexedDB), never on our servers.
 * One per room and seat: the drawing as one PNG, its number, the paper and the page number, at most 8 MB, written at
 * most once a second (the latest always written). Restored only into the same room, seat and page; cleared when you
 * leave, when the room ends, and on any visit for copies over 8 hours old or whose room this browser has no seat key
 * for any more.
 */

export interface DoodleCopy {
  code: string;
  seat: Role;
  page: number;
  /** The highest number in the picture. */
  seq: number;
  paper: Paper;
  /** The drawing (no paper), 1600 × 1200. */
  png: Blob;
  /** When it was made (ms). */
  at: number;
  /** My own actions still waiting for a number (sent again after a reload, P10). Older copies don't have it. */
  waiting?: SavedWaiting[];
  /** Host: the guest ids it numbered last, with their numbers (a resent copy gets its number back, P10). */
  numbered?: Array<[number, number]>;
}

/** The storage underneath: one copy per room and seat. */
export interface DoodleCopyStore {
  get(code: string, seat: Role): Promise<DoodleCopy | null>;
  put(copy: DoodleCopy): Promise<void>;
  delete(code: string, seat: Role): Promise<void>;
  list(): Promise<Array<{ code: string; seat: Role; at: number }>>;
}

/** In memory (tests; and a browser without IndexedDB, where nothing outlives the page anyway). */
export function memoryCopyStore(): DoodleCopyStore {
  const rows = new Map<string, DoodleCopy>();
  const k = (code: string, seat: Role) => `${code}:${seat}`;
  return {
    get: async (code, seat) => rows.get(k(code, seat)) ?? null,
    put: async (c) => {
      rows.set(k(c.code, c.seat), c);
    },
    delete: async (code, seat) => {
      rows.delete(k(code, seat));
    },
    list: async () => [...rows.values()].map(({ code, seat, at }) => ({ code, seat, at })),
  };
}

const DB = "magnolia-doodle";
const STORE = "copies";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: ["code", "seat"] });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        tx.onerror = tx.onabort = () => {
          db.close();
          reject(tx.error);
        };
      }),
  );
}

/** The browser's own (IndexedDB). Any failure (private mode, storage full) just means nothing is kept. */
export const browserCopyStore: DoodleCopyStore = {
  get: async (code, seat) =>
    ((await run("readonly", (s) => s.get([code, seat]))) as DoodleCopy) ?? null,
  put: async (c) => {
    await run("readwrite", (s) => s.put(c));
  },
  delete: async (code, seat) => {
    await run("readwrite", (s) => s.delete([code, seat]));
  },
  list: async () =>
    ((await run("readonly", (s) => s.getAll())) as DoodleCopy[]).map(({ code, seat, at }) => ({
      code,
      seat,
      at,
    })),
};

const key = (code: string, seat: Role) => `${code}:${seat}`;

export class DoodleCopies {
  private readonly store: DoodleCopyStore;
  private readonly now: () => number;
  /** Per room and seat: when it was last written, and the copy waiting to be (the latest). */
  private readonly lastWrite = new Map<string, number>();
  private readonly waiting = new Map<string, DoodleCopy>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** One write at a time, in order (so a clear can't be overtaken by a write started before it). */
  private chain: Promise<void> = Promise.resolve();

  constructor({ store, now }: { store?: DoodleCopyStore; now?: () => number } = {}) {
    this.store = store ?? defaultStore();
    this.now = now ?? (() => Date.now());
  }

  /**
   * Keeps this copy: written now if the last write was a second ago or more, else when the second is up (only the
   * latest). False (and nothing kept) when the picture is over 8 MB.
   */
  save(copy: DoodleCopy): boolean {
    if (copy.png.size > LIMITS.doodleCatchUpBytes) return false;
    copy = fitted(copy);
    const k = key(copy.code, copy.seat);
    this.waiting.set(k, copy);
    if (this.timers.has(k)) return true;
    const wait = Math.max(
      0,
      (this.lastWrite.get(k) ?? -Infinity) + LIMITS.doodleCopyWriteGapMs - this.now(),
    );
    if (wait === 0) this.write(k);
    else
      this.timers.set(
        k,
        setTimeout(() => this.write(k), wait),
      );
    return true;
  }

  /** Writes whatever is waiting now (and waits for every write so far). */
  async flush(): Promise<void> {
    for (const k of [...this.waiting.keys()]) this.write(k);
    await this.chain;
  }

  /** This room and seat's copy, only if it's of this page. */
  async load(code: string, seat: Role, page: number): Promise<DoodleCopy | null> {
    await this.chain;
    try {
      const c = await this.store.get(code, seat);
      return c && c.code === code && c.seat === seat && c.page === page ? c : null;
    } catch {
      return null;
    }
  }

  /** Forgets this room and seat's copy (and any write still waiting). */
  clear(code: string, seat: Role): Promise<void> {
    const k = key(code, seat);
    this.cancel(k);
    return this.queue(() => this.store.delete(code, seat));
  }

  /** Every copy over 8 hours old, or whose room has no seat key on this browser, is deleted. */
  sweep(now: number, hasSeatKey: (code: string) => boolean): Promise<void> {
    return this.queue(async () => {
      for (const r of await this.store.list()) {
        if (now - r.at > LIMITS.doodleCopyMaxAgeMs || !hasSeatKey(r.code)) {
          this.cancel(key(r.code, r.seat));
          await this.store.delete(r.code, r.seat);
        }
      }
    });
  }

  private write(k: string) {
    const c = this.waiting.get(k);
    this.cancel(k);
    if (!c) return;
    this.lastWrite.set(k, this.now());
    void this.queue(() => this.store.put(c));
  }

  private cancel(k: string) {
    const t = this.timers.get(k);
    if (t) clearTimeout(t);
    this.timers.delete(k);
    this.waiting.delete(k);
  }

  private queue(fn: () => Promise<void>): Promise<void> {
    this.chain = this.chain.then(fn).catch(() => {});
    return this.chain;
  }
}

function defaultStore(): DoodleCopyStore {
  return typeof indexedDB === "undefined" ? memoryCopyStore() : browserCopyStore;
}

/**
 * On every visit to Magnolia (#80 P10): deletes the device copies that are over 8 hours old or whose room this
 * browser has no (unexpired) seat key for. The app calls this once as it starts.
 */
export function sweepDoodleCopiesOnVisit({
  store,
  now = Date.now(),
  hasSeatKey = (code: string) => getSeatKey(code, now) !== null,
}: { store?: DoodleCopyStore; now?: number; hasSeatKey?: (code: string) => boolean } = {}) {
  return new DoodleCopies({ store }).sweep(now, hasSeatKey);
}

/**
 * The whole copy stays within 8 MB. The picture always fits (it's a catch-up's size); the numbered ids next (small);
 * then my waiting actions, oldest first, as many as fit (#82: a pixel action's bytes count as bytes, never turned into
 * text). Once a pixel action doesn't fit, it and every newer pixel action are left out (never a newer one kept in an
 * older one's place); the small ones (strokes, undos) are kept while they fit, but not an undo of one left out. A
 * reload then loses only what was left out, never the page.
 */
function fitted(copy: DoodleCopy): DoodleCopy {
  const noBin = (k: string, v: unknown) => (k === "bin" ? undefined : v);
  const room = LIMITS.doodleCatchUpBytes - copy.png.size;
  // (The two lists' brackets and the numbered ids; each waiting one adds itself and a comma.)
  let used = JSON.stringify([[], copy.numbered ?? []]).length;
  if (used > room) {
    copy = { ...copy };
    delete copy.waiting;
    delete copy.numbered;
    return copy;
  }
  const waiting = copy.waiting ?? [];
  const kept: SavedWaiting[] = [];
  const left = new Set<number>();
  let pixelsFull = false;
  for (const w of waiting) {
    const size = JSON.stringify(w, noBin).length + 1 + binBytes(w.action);
    const heavy = binBytes(w.action) > 0;
    const gone = w.targetIds?.some((t) => left.has(t)) ?? false;
    if (gone || (heavy && pixelsFull) || used + size > room) {
      left.add(w.id);
      if (heavy) pixelsFull = true;
      continue;
    }
    kept.push(w);
    used += size;
  }
  return kept.length === waiting.length ? copy : { ...copy, waiting: kept };
}

/** A waiting pixel action's bytes (#82). */
function binBytes(a: SavedWaiting["action"]): number {
  return "bin" in a && a.bin instanceof Uint8Array ? a.bin.byteLength : 0;
}
