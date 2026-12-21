// Autosave and crash recovery: unsaved documents are written to IndexedDB every few minutes.
// Records left over from a previous session (after a crash) are offered for recovery at start.

export interface RecoveryRecord {
  id: string;
  name: string;
  path: string | null;
  time: number;
  width: number;
  height: number;
  data: Uint8Array;
}

const DB_NAME = 'maginetic';
const STORE = 'recovery';
let dbPromise: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(STORE, mode);
        const req = fn(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

export const recovery = {
  put(rec: RecoveryRecord) {
    return tx('readwrite', (s) => s.put(rec)).then(() => undefined);
  },
  list(): Promise<RecoveryRecord[]> {
    return tx('readonly', (s) => s.getAll() as IDBRequest<RecoveryRecord[]>).catch(() => []);
  },
  remove(id: string) {
    return tx('readwrite', (s) => s.delete(id))
      .then(() => undefined)
      .catch(() => undefined);
  },
  clear() {
    return tx('readwrite', (s) => s.clear())
      .then(() => undefined)
      .catch(() => undefined);
  },
};
