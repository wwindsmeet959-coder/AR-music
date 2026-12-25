/**
 * IndexedDB cache for downloaded songs.
 *
 * A downloaded song is stored as the original audio Blob (the best stream the
 * backend can resolve) so it can be played back inside AR MUSIC without any
 * network connection — including in the Android WebView where the Music
 * category downloads the highest available Opus/AAC stream.
 */

export interface OfflineAudioRecord {
  videoId: string;
  blob: Blob;
  mimeType: string;
  title: string;
  artist: string;
  quality: string;
  filename: string;
  size: number;
  savedAt: number;
}

const DB_NAME = 'ar-music-offline';
const DB_VERSION = 1;
const STORE = 'audio';

let dbPromise: Promise<IDBDatabase | null> | null = null;
let memoryFallback = new Map<string, OfflineAudioRecord>();
let useMemoryFallback = false;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'videoId' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Offline storage failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('Offline storage was aborted.'));
  });
}

export async function saveOfflineAudio(record: OfflineAudioRecord): Promise<void> {
  const db = await openDb();
  if (!db) {
    // Private browsing / storage disabled: keep it at least for this session.
    useMemoryFallback = true;
    memoryFallback.set(record.videoId, record);
    return;
  }
  try {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(record);
    await txDone(tx);
    memoryFallback.set(record.videoId, record);
  } catch (err) {
    console.warn('[AR MUSIC] Offline cache unavailable, using in-memory copy', err);
    useMemoryFallback = true;
    memoryFallback.set(record.videoId, record);
  }
}

export async function getOfflineAudio(videoId: string): Promise<OfflineAudioRecord | undefined> {
  if (memoryFallback.has(videoId)) return memoryFallback.get(videoId);
  if (useMemoryFallback) return undefined;
  const db = await openDb();
  if (!db) return undefined;
  try {
    return await new Promise<OfflineAudioRecord | undefined>((resolve) => {
      const tx = db.transaction(STORE, 'readonly');
      const request = tx.objectStore(STORE).get(videoId);
      request.onsuccess = () => {
        const rec = request.result as OfflineAudioRecord | undefined;
        if (rec?.blob) memoryFallback.set(videoId, rec);
        resolve(rec);
      };
      request.onerror = () => resolve(undefined);
    });
  } catch {
    return undefined;
  }
}

export async function deleteOfflineAudio(videoId: string): Promise<void> {
  const url = objectUrls.get(videoId);
  if (url) {
    URL.revokeObjectURL(url);
    objectUrls.delete(videoId);
  }
  memoryFallback.delete(videoId);
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(videoId);
    await txDone(tx);
  } catch {
    /* best-effort removal */
  }
}

export async function listOfflineAudioIds(): Promise<string[]> {
  const ids = new Set<string>(memoryFallback.keys());
  const db = await openDb();
  if (!db) return [...ids];
  try {
    const keys = await new Promise<IDBValidKey[]>((resolve) => {
      const tx = db.transaction(STORE, 'readonly');
      const request = tx.objectStore(STORE).getAllKeys();
      request.onsuccess = () => resolve(request.result ?? []);
      request.onerror = () => resolve([]);
    });
    for (const key of keys) if (typeof key === 'string') ids.add(key);
  } catch {
    /* ignore */
  }
  return [...ids];
}

const objectUrls = new Map<string, string>();

/** Every record currently kept for offline playback (newest first is not guaranteed). */
export async function listOfflineAudioRecords(): Promise<OfflineAudioRecord[]> {
  const map = new Map<string, OfflineAudioRecord>();
  for (const [key, rec] of memoryFallback) map.set(key, rec);
  const db = await openDb();
  if (db) {
    try {
      const all = await new Promise<OfflineAudioRecord[]>((resolve) => {
        const tx = db.transaction(STORE, 'readonly');
        const request = tx.objectStore(STORE).getAll();
        request.onsuccess = () => resolve((request.result as OfflineAudioRecord[]) ?? []);
        request.onerror = () => resolve([]);
      });
      for (const rec of all) if (rec?.videoId) map.set(rec.videoId, rec);
    } catch {
      /* fall back to the in-memory copies */
    }
  }
  return [...map.values()];
}

/** Stable blob: URL for an offline record (revoked when the download is removed). */
export function offlineObjectUrl(record: OfflineAudioRecord): string {
  const existing = objectUrls.get(record.videoId);
  if (existing) return existing;
  const url = URL.createObjectURL(record.blob);
  objectUrls.set(record.videoId, url);
  return url;
}
