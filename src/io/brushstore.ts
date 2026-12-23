// The brush library on disk: brush sets kept in IndexedDB (a database of their own, apart from crash recovery's),
// which holds far more than the settings' localStorage. One record per set, its brushes' pixels inside it.
import { validSet, type BrushSet } from '../core/brushlib';

const DB_NAME = 'maginetic-brushes';
const SETS = 'sets';
const META = 'meta';
let dbPromise: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(SETS)) d.createObjectStore(SETS, { keyPath: 'id' });
        if (!d.objectStoreNames.contains(META)) d.createObjectStore(META, { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    // a failed open (storage blocked) is tried again next time
    dbPromise.catch(() => (dbPromise = null));
  }
  return dbPromise;
}

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(store, mode);
        const req = fn(t.objectStore(store));
        // a write counts once the transaction is done, not when its request is
        if (mode === 'readwrite') {
          t.oncomplete = () => resolve(req.result);
          t.onerror = () => reject(t.error ?? req.error);
          t.onabort = () => reject(t.error ?? new Error('The brush library could not be saved.'));
        } else {
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        }
      }),
  );
}

export const brushStore = {
  /** Every set, repaired where needed (damaged records are left out). */
  async all(): Promise<BrushSet[]> {
    const raw = await tx(SETS, 'readonly', (s) => s.getAll() as IDBRequest<unknown[]>);
    return raw.map(validSet).filter((s): s is BrushSet => !!s);
  },
  put(set: BrushSet): Promise<void> {
    return tx(SETS, 'readwrite', (s) => s.put(set)).then(() => undefined);
  },
  remove(id: string): Promise<void> {
    return tx(SETS, 'readwrite', (s) => s.delete(id)).then(() => undefined);
  },
  async meta<T>(key: string): Promise<T | undefined> {
    const r = await tx(META, 'readonly', (s) => s.get(key) as IDBRequest<{ key: string; value: T } | undefined>);
    return r?.value;
  },
  setMeta<T>(key: string, value: T): Promise<void> {
    return tx(META, 'readwrite', (s) => s.put({ key, value })).then(() => undefined);
  },
};
