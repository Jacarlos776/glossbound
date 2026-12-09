const DB_NAME = 'xianxia-translator';
const STORE_NAME = 'translations';
const DB_VERSION = 1;
const MAX_ENTRIES = 5000;

interface CacheEntry {
  hash: string;
  originalText: string;
  translatedText: string;
  model: string;
  timestamp: number;
  chapterUrl: string;
  novelTitle: string;
}

let db: IDBDatabase | null = null;

async function getDb(): Promise<IDBDatabase> {
  if (db) return db;

  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore(STORE_NAME, { keyPath: 'hash' });
      store.createIndex('timestamp', 'timestamp', { unique: false });
    };
    req.onsuccess = () => {
      db = req.result;
      resolve(db!);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function getCachedTranslation(hash: string): Promise<CacheEntry | null> {
  try {
    const database = await getDb();
    return new Promise((resolve, reject) => {
      const tx = database.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(hash);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function cacheTranslation(entry: CacheEntry): Promise<void> {
  try {
    const database = await getDb();
    return new Promise((resolve, reject) => {
      const tx = database.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Silently fail — cache is optional
  }
}

export async function evictOldEntries(): Promise<void> {
  try {
    const database = await getDb();
    return new Promise((resolve, reject) => {
      const tx = database.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const index = store.index('timestamp');
      const countReq = index.count();
      countReq.onsuccess = () => {
        const count = countReq.result;
        if (count <= MAX_ENTRIES) {
          resolve();
          return;
        }
        const deleteCount = count - MAX_ENTRIES + 500;
        const cursorReq = index.openCursor(null, 'next');
        let deleted = 0;
        cursorReq.onsuccess = (event) => {
          const cursor = (event.target as IDBRequest<IDBCursorWithValue>).result;
          if (cursor && deleted < deleteCount) {
            cursor.delete();
            deleted++;
            cursor.continue();
          } else {
            resolve();
          }
        };
        cursorReq.onerror = () => reject(cursorReq.error);
      };
      countReq.onerror = () => reject(countReq.error);
    });
  } catch {
    // Silently fail
  }
}
