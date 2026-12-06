import { LIMITS, type Role } from "@magnolia/shared";

/**
 * Your shoot's photos, saved in this browser only (IndexedDB, the browser's own storage: never uploaded), so
 * leaving the booth and coming back, a reload or a new tab keep them (#17 P23). One entry per photo: your half,
 * your partner's (the preview from their video, then their real one once it arrives: #18), and who was on the
 * left. Cleared when you start over, and forgotten after the
 * booth's 8 hours.
 */
export interface StoredPhoto {
  index: number;
  left: Role;
  you?: Blob;
  partner?: Blob;
  /** `partner` is their real half, sent by their browser (not the preview). */
  partnerFull?: boolean;
}

export interface PhotoStore {
  load(code: string): Promise<StoredPhoto[]>;
  /** Adds to what's saved for this photo (your half and your partner's preview arrive separately). */
  save(code: string, index: number, part: Omit<StoredPhoto, "index">): Promise<void>;
  remove(code: string, index: number): Promise<void>;
  clear(code: string): Promise<void>;
}

const DB = "magnolia-photos";
const STORE = "photos";
type Row = StoredPhoto & { code: string; savedAt: number };

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: ["code", "index"] });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      }),
  );
}

/** The real one. Every failure (private mode, storage full, no IndexedDB) just means nothing is kept. */
export const browserPhotoStore: PhotoStore = {
  async load(code) {
    try {
      const rows = (await run("readonly", (s) => s.getAll())) as Row[];
      const fresh = Date.now() - LIMITS.maxSessionMs;
      // Forget anything older than a booth can last (any booth's, not just this one).
      for (const row of rows) if (row.savedAt < fresh) await this.remove(row.code, row.index);
      return rows
        .filter((r) => r.code === code && r.savedAt >= fresh)
        .map(({ index, left, you, partner, partnerFull }) => ({
          index,
          left,
          you,
          partner,
          partnerFull,
        }));
    } catch {
      return [];
    }
  },
  async save(code, index, part) {
    try {
      // Read and write in ONE transaction: your half and your partner's preview are saved at the same moment, and
      // two separate read-then-writes would each write back without the other's part (found by the e2e test).
      const db = await open();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        const store = tx.objectStore(STORE);
        const get = store.get([code, index]);
        get.onsuccess = () => {
          const old = get.result as Row | undefined;
          // A late preview never replaces your partner's real half (#18).
          const keepFull = old?.partnerFull && part.partner && !part.partnerFull;
          store.put({
            ...old,
            ...part,
            ...(keepFull ? { partner: old.partner, partnerFull: true } : {}),
            code,
            index,
            savedAt: Date.now(),
          });
        };
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      });
    } catch {
      // not kept: only a reload would lose it
    }
  },
  async remove(code, index) {
    try {
      await run("readwrite", (s) => s.delete([code, index]));
    } catch {
      // nothing to do
    }
  },
  async clear(code) {
    try {
      await run("readwrite", (s) =>
        s.delete(IDBKeyRange.bound([code, -Infinity], [code, Infinity])),
      );
    } catch {
      // nothing to do
    }
  },
};
