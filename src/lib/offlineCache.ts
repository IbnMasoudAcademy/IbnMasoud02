/**
 * Offline-First Browser Cache (IndexedDB) for Ibn Masoud Academy V4
 * - Caches per-subject questions, mind maps, lessons, and lazy-loaded SVG diagrams.
 * - Queues SRS progress & personal lesson notes offline and flushes automatically when online.
 */
import type { DiagramRow, LessonRow, MindMapRow, QuestionRow, StudentProgressRow } from './types';

const DB_NAME = 'ims_academy_v4_cache';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('diagrams')) db.createObjectStore('diagrams');
      if (!db.objectStoreNames.contains('sync_queue')) db.createObjectStore('sync_queue', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function idbPut(storeName: string, value: unknown, key?: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(storeName, 'readwrite');
      if (key !== undefined) tx.objectStore(storeName).put(value, key);
      else tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore quota / private browsing errors
  }
}

export interface SubjectBundleCache {
  subjectId: string;
  cachedAt: number;
  lessons: LessonRow[];
  questions: QuestionRow[];
  mindMaps: MindMapRow[];
}

export async function getCachedSubjectBundle(subjectId: string): Promise<SubjectBundleCache | null> {
  return idbGet<SubjectBundleCache>('kv', `subject:${subjectId}`);
}

export async function setCachedSubjectBundle(bundle: SubjectBundleCache): Promise<void> {
  await idbPut('kv', bundle, `subject:${bundle.subjectId}`);
}

export interface InteractivePackCache {
  subjectId: string;
  version: number;
  cachedAt: number;
  pack: unknown;
}

export async function getCachedInteractivePack(subjectId: string): Promise<InteractivePackCache | null> {
  return idbGet<InteractivePackCache>('kv', `interactive_pack:${subjectId}`);
}

export async function setCachedInteractivePack(entry: InteractivePackCache): Promise<void> {
  await idbPut('kv', entry, `interactive_pack:${entry.subjectId}`);
}

export async function getCachedDiagram(key: string): Promise<DiagramRow | null> {
  return idbGet<DiagramRow>('diagrams', key);
}

export async function setCachedDiagram(row: DiagramRow): Promise<void> {
  await idbPut('diagrams', row, row.key);
}

export interface OfflineSyncItem {
  id: string;
  kind: 'progress' | 'study_day' | 'note';
  payload: Record<string, unknown>;
  ts: number;
}

export async function enqueueOfflineSync(item: Omit<OfflineSyncItem, 'ts'>): Promise<void> {
  await idbPut('sync_queue', { ...item, ts: Date.now() });
}

export async function listOfflineSyncQueue(): Promise<OfflineSyncItem[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve) => {
      const tx = db.transaction('sync_queue', 'readonly');
      const req = tx.objectStore('sync_queue').getAll();
      req.onsuccess = () => resolve((req.result as OfflineSyncItem[]) || []);
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function removeOfflineSyncItems(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction('sync_queue', 'readwrite');
      const store = tx.objectStore('sync_queue');
      ids.forEach((id) => store.delete(id));
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export function buildProgressSyncId(row: StudentProgressRow): string {
  return `prog:${row.seat}:${row.question_id}`;
}

async function idbClearStore(storeName: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

/**
 * Clears cached lessons/questions/diagrams safely WITHOUT touching the pending offline sync queue
 * or active exam local drafts.
 */
export async function clearLessonOfflineCache(): Promise<void> {
  await Promise.all([idbClearStore('kv'), idbClearStore('diagrams')]);
}

/**
 * Wipes all cached offline data (including pending sync queue) — used ONLY when the server
 * explicitly disables/bans the account.
 */
export async function clearAllOfflineCache(): Promise<void> {
  await Promise.all([idbClearStore('kv'), idbClearStore('diagrams'), idbClearStore('sync_queue')]);
}
