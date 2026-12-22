import type { GapAnalysisReport, Item, OutfitWithItems, WearLog, WearStats } from './types';

export interface WardrobeSnapshot {
  userId: number;
  items: Item[];
  archivedItems: Item[];
  outfits: OutfitWithItems[];
  wearLogs: WearLog[];
  wearStats: WearStats | null;
  gaps: GapAnalysisReport | null;
  savedAt: string;
}

const DB_NAME = 'dolaby-offline-cache';
const STORE_NAME = 'snapshots';
const SNAPSHOT_KEY = 'latest-wardrobe';
const LS_FALLBACK_KEY = 'dolaby.cache.wardrobe';

function openCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

// Stores ONLY non-sensitive wardrobe read data (NEVER JWTs, refresh tokens, or passwords).
export async function saveWardrobeSnapshot(snapshot: WardrobeSnapshot): Promise<void> {
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(snapshot, SNAPSHOT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    try {
      localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(snapshot));
    } catch {
      // Quota exceeded or restricted storage
    }
  }
}

export async function loadWardrobeSnapshot(expectedUserId?: number): Promise<WardrobeSnapshot | null> {
  let snapshot: WardrobeSnapshot | null = null;
  try {
    const db = await openCacheDb();
    snapshot = await new Promise<WardrobeSnapshot | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(SNAPSHOT_KEY);
      req.onsuccess = () => resolve((req.result as WardrobeSnapshot | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
  } catch {
    try {
      const raw = localStorage.getItem(LS_FALLBACK_KEY);
      snapshot = raw ? (JSON.parse(raw) as WardrobeSnapshot) : null;
    } catch {
      snapshot = null;
    }
  }
  if (!snapshot) return null;
  if (expectedUserId !== undefined && snapshot.userId !== expectedUserId) return null;
  return snapshot;
}

export async function clearWardrobeSnapshot(): Promise<void> {
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(SNAPSHOT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore
  }
  try {
    localStorage.removeItem(LS_FALLBACK_KEY);
  } catch {
    // Ignore
  }
}
