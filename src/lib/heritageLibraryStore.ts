/**
 * Offline-First Heritage Library Store (Dedicated IndexedDB: `ims_heritage_library_v1`)
 * - 3 cleanly separated stores: `books_meta`, `books_pages`, `reading_state`
 * - Strict 25 MB Hard OOM Cap (`MAX_OFFLINE_BOOK_BYTES = 26,214,400`) enforced BOTH
 *   before download AND mid-stream while reading `ReadableStream` chunks!
 * - Direct `files.turath.io` download with automatic `pages_batch` fallback & AbortController cancel
 * - Batched IndexedDB writes (100 pages per transaction) to keep mobile UI 60fps smooth
 * - ZERO impact on TimedExamRunner localStorage drafts or student SRS sync queue
 */
import { callLibrarySearch } from './supabase';
import type { CuratedLibraryBookRow } from './types';

export const HERITAGE_DB_NAME = 'ims_heritage_library_v1';
export const HERITAGE_DB_VERSION = 1;
export const MAX_OFFLINE_BOOK_BYTES = 26_214_400; // 25 MB strict mobile OOM ceiling
const IDB_WRITE_BATCH_SIZE = 100;
const FALLBACK_BATCH_SIZE = 20;
const READING_STATE_LS_KEY = 'ims_v433_heritage_reading_state';
const CURATED_CACHE_PREFIX = 'ims_v433_curated_books_';

export const TOO_LARGE_FOR_OFFLINE_MSG =
  'هذا الكتاب موسوعة ضخمة — يُقرأ أونلاين صفحةً بصفحة وتُحفظ كل صفحة تقرؤها تلقائياً للقراءة بدون إنترنت';

export interface TurathHeading {
  title: string;
  level: number;
  page: number;
}

export interface StoredBookMeta {
  book_id: string;
  title: string;
  author: string;
  info?: string;
  volumes: string[];
  headings: TurathHeading[];
  volume_bounds: Record<string, [number, number]>;
  total_pages: number;
  byte_size: number;
  downloaded_at: number | null;
  is_full_offline: boolean;
}

export interface StoredBookPage {
  book_id: string;
  pg: number;
  vol: string;
  page_num: number;
  text: string;
  headings: string[];
}

export interface BookBookmark {
  pg: number;
  vol: string;
  page_num: number;
  label: string;
  created_at: number;
}

export interface BookReadingState {
  book_id: string;
  title: string;
  author: string;
  last_pg: number;
  last_vol: string;
  last_page_num: number;
  scroll_ratio: number;
  updated_at: number;
  bookmarks: BookBookmark[];
}

export interface CuratedClassCache {
  books: CuratedLibraryBookRow[];
  allowFreeSearch: boolean;
  cachedAt: number;
}

export interface DownloadProgressInfo {
  percent: number;
  receivedBytes: number;
  totalBytes: number;
  stage: 'probing' | 'downloading' | 'saving';
}

export type OfflineEligibilityResult =
  | { allowed: true }
  | { allowed: false; reason: 'too_large'; msg: string };

/**
 * Pure hard-cap guard: rejects bulk full-book offline download for encyclopedias > 25 MB
 * to protect low-RAM Android devices from OOM crashes during JSON parsing.
 */
export function checkOfflineDownloadEligibility(estimatedBytes: number): OfflineEligibilityResult {
  if (Number.isFinite(estimatedBytes) && estimatedBytes > MAX_OFFLINE_BOOK_BYTES) {
    return {
      allowed: false,
      reason: 'too_large',
      msg: TOO_LARGE_FOR_OFFLINE_MSG,
    };
  }
  return { allowed: true };
}

// ============================================================================
// IndexedDB Core (`ims_heritage_library_v1`)
// ============================================================================

function openLibraryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(HERITAGE_DB_NAME, HERITAGE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('books_meta')) {
        db.createObjectStore('books_meta', { keyPath: 'book_id' });
      }
      if (!db.objectStoreNames.contains('books_pages')) {
        const store = db.createObjectStore('books_pages', { keyPath: ['book_id', 'pg'] });
        store.createIndex('by_book', 'book_id', { unique: false });
      }
      if (!db.objectStoreNames.contains('reading_state')) {
        db.createObjectStore('reading_state', { keyPath: 'book_id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getStoredBookMeta(bookId: string): Promise<StoredBookMeta | null> {
  try {
    const db = await openLibraryDb();
    return await new Promise((resolve) => {
      const tx = db.transaction('books_meta', 'readonly');
      const req = tx.objectStore('books_meta').get(bookId);
      req.onsuccess = () => resolve((req.result as StoredBookMeta) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function saveStoredBookMeta(meta: StoredBookMeta): Promise<void> {
  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction('books_meta', 'readwrite');
      tx.objectStore('books_meta').put(meta);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore quota errors
  }
}

export async function listDownloadedBooks(): Promise<StoredBookMeta[]> {
  try {
    const db = await openLibraryDb();
    const all = await new Promise<StoredBookMeta[]>((resolve) => {
      const tx = db.transaction('books_meta', 'readonly');
      const req = tx.objectStore('books_meta').getAll();
      req.onsuccess = () => resolve((req.result as StoredBookMeta[]) || []);
      req.onerror = () => resolve([]);
    });
    return all
      .filter((b) => b.is_full_offline)
      .sort((a, b) => (b.downloaded_at || 0) - (a.downloaded_at || 0));
  } catch {
    return [];
  }
}

export async function getStoredPage(bookId: string, pg: number): Promise<StoredBookPage | null> {
  try {
    const db = await openLibraryDb();
    return await new Promise((resolve) => {
      const tx = db.transaction('books_pages', 'readonly');
      const req = tx.objectStore('books_pages').get([bookId, pg]);
      req.onsuccess = () => resolve((req.result as StoredBookPage) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function saveStoredPage(page: StoredBookPage): Promise<void> {
  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction('books_pages', 'readwrite');
      tx.objectStore('books_pages').put(page);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore quota errors
  }
}

async function saveStoredPagesChunk(pages: StoredBookPage[]): Promise<void> {
  if (pages.length === 0) return;
  const db = await openLibraryDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('books_pages', 'readwrite');
    const store = tx.objectStore('books_pages');
    for (const p of pages) {
      store.put(p);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
  });
}

export async function deleteOfflineBook(bookId: string): Promise<void> {
  try {
    const db = await openLibraryDb();
    // Delete all pages belonging to this book via by_book index cursor
    await new Promise<void>((resolve) => {
      const tx = db.transaction(['books_pages', 'books_meta'], 'readwrite');
      const pageStore = tx.objectStore('books_pages');
      const idx = pageStore.index('by_book');
      const range = IDBKeyRange.only(bookId);
      const cursorReq = idx.openCursor(range);
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
        }
      };
      tx.objectStore('books_meta').delete(bookId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

/**
 * Clears all downloaded books and cached pages from the Heritage Library IndexedDB
 * WITHOUT touching reading bookmarks/recent list, exam localStorage drafts, or student SRS queue.
 */
export async function clearLibraryCache(): Promise<void> {
  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(['books_meta', 'books_pages'], 'readwrite');
      tx.objectStore('books_meta').clear();
      tx.objectStore('books_pages').clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

// ============================================================================
// Reading State, Recent Books (Top 5), & Bookmarks (100% Offline-Capable)
// ============================================================================

function readAllReadingStatesMirror(): Record<string, BookReadingState> {
  try {
    const raw = localStorage.getItem(READING_STATE_LS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, BookReadingState>) : {};
  } catch {
    return {};
  }
}

function writeAllReadingStatesMirror(map: Record<string, BookReadingState>): void {
  try {
    localStorage.setItem(READING_STATE_LS_KEY, JSON.stringify(map));
  } catch {
    // ignore quota
  }
}

export function getBookReadingState(bookId: string): BookReadingState | null {
  const map = readAllReadingStatesMirror();
  return map[bookId] || null;
}

export function getRecentBooks(limit = 5): BookReadingState[] {
  const map = readAllReadingStatesMirror();
  return Object.values(map)
    .filter((x) => x && x.book_id && x.title)
    .sort((a, b) => (b.updated_at || 0) - (a.updated_at || 0))
    .slice(0, limit);
}

export function upsertBookReadingProgress(input: {
  book_id: string;
  title: string;
  author: string;
  last_pg: number;
  last_vol: string;
  last_page_num: number;
  scroll_ratio?: number;
}): BookReadingState {
  const map = readAllReadingStatesMirror();
  const prev = map[input.book_id];
  const next: BookReadingState = {
    book_id: input.book_id,
    title: input.title || prev?.title || `كتاب #${input.book_id}`,
    author: input.author || prev?.author || '',
    last_pg: Math.max(1, input.last_pg),
    last_vol: String(input.last_vol || prev?.last_vol || '1'),
    last_page_num: Math.max(1, input.last_page_num || input.last_pg),
    scroll_ratio: input.scroll_ratio ?? prev?.scroll_ratio ?? 0,
    updated_at: Date.now(),
    bookmarks: prev?.bookmarks || [],
  };
  map[input.book_id] = next;
  writeAllReadingStatesMirror(map);

  // Mirror asynchronously into IndexedDB reading_state store
  void openLibraryDb()
    .then((db) => {
      const tx = db.transaction('reading_state', 'readwrite');
      tx.objectStore('reading_state').put(next);
    })
    .catch(() => undefined);

  return next;
}

export function toggleBookBookmark(input: {
  book_id: string;
  title: string;
  author: string;
  pg: number;
  vol: string;
  page_num: number;
  label?: string;
}): { added: boolean; state: BookReadingState } {
  const map = readAllReadingStatesMirror();
  const prev = map[input.book_id] || {
    book_id: input.book_id,
    title: input.title,
    author: input.author,
    last_pg: input.pg,
    last_vol: input.vol,
    last_page_num: input.page_num,
    scroll_ratio: 0,
    updated_at: Date.now(),
    bookmarks: [],
  };

  const exists = prev.bookmarks.some((b) => b.pg === input.pg);
  const nextBookmarks = exists
    ? prev.bookmarks.filter((b) => b.pg !== input.pg)
    : [
        {
          pg: input.pg,
          vol: input.vol || '1',
          page_num: input.page_num || input.pg,
          label: (input.label || `ج ${input.vol || '1'} / ص ${input.page_num || input.pg}`).slice(0, 80),
          created_at: Date.now(),
        },
        ...prev.bookmarks,
      ].slice(0, 50);

  const next: BookReadingState = {
    ...prev,
    title: input.title || prev.title,
    author: input.author || prev.author,
    updated_at: Date.now(),
    bookmarks: nextBookmarks,
  };
  map[input.book_id] = next;
  writeAllReadingStatesMirror(map);

  void openLibraryDb()
    .then((db) => {
      const tx = db.transaction('reading_state', 'readwrite');
      tx.objectStore('reading_state').put(next);
    })
    .catch(() => undefined);

  return { added: !exists, state: next };
}

// ============================================================================
// Curated Books Class Cache (for Cold Offline Boot)
// ============================================================================

export function getCachedCuratedClass(classId: string): CuratedClassCache | null {
  if (!classId) return null;
  try {
    const raw = localStorage.getItem(`${CURATED_CACHE_PREFIX}${classId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CuratedClassCache>;
    if (!Array.isArray(parsed.books)) return null;
    return {
      books: parsed.books,
      allowFreeSearch: parsed.allowFreeSearch !== false,
      cachedAt: Number(parsed.cachedAt || Date.now()),
    };
  } catch {
    return null;
  }
}

export function setCachedCuratedClass(classId: string, data: Omit<CuratedClassCache, 'cachedAt'>): void {
  if (!classId) return;
  try {
    localStorage.setItem(
      `${CURATED_CACHE_PREFIX}${classId}`,
      JSON.stringify({ ...data, cachedAt: Date.now() })
    );
  } catch {
    // ignore
  }
}

// ============================================================================
// Full-Book Offline Downloader (Direct Stream + OOM Hard Cap + Batch Fallback)
// ============================================================================

interface DownloadInfoApiResponse {
  meta?: {
    id: string;
    name: string;
    author_name: string;
    info?: string;
  };
  indexes?: {
    volumes: string[];
    headings: TurathHeading[];
    volume_bounds: Record<string, [number, number]>;
    total_pages: number;
  };
  direct_file_url?: string;
  estimated_bytes?: number;
  supports_direct_download?: boolean;
  max_offline_bytes?: number;
  offline_allowed?: boolean;
  upstream_unavailable?: boolean;
  fallback_url?: string;
}

export interface DownloadBookResult {
  ok: boolean;
  cancelled?: boolean;
  tooLarge?: boolean;
  upstreamUnavailable?: boolean;
  fallbackUrl?: string;
  meta?: StoredBookMeta;
  msg?: string;
}

async function yieldToUi(): Promise<void> {
  await new Promise((r) => setTimeout(r, 0));
}

export async function downloadBookForOffline({
  bookId,
  signal,
  onProgress,
}: {
  bookId: string;
  signal?: AbortSignal;
  onProgress?: (info: DownloadProgressInfo) => void;
}): Promise<DownloadBookResult> {
  onProgress?.({ percent: 2, receivedBytes: 0, totalBytes: 0, stage: 'probing' });

  const infoRes = await callLibrarySearch<DownloadInfoApiResponse>({
    action: 'download_info',
    book_id: bookId,
  });

  if (signal?.aborted) {
    return { ok: false, cancelled: true, msg: 'تم إلغاء التنزيل' };
  }

  if (!infoRes.ok || !infoRes.meta || !infoRes.indexes) {
    return {
      ok: false,
      upstreamUnavailable: Boolean(infoRes.upstream_unavailable),
      fallbackUrl: infoRes.fallback_url || `https://app.turath.io/book/${bookId}`,
      msg: infoRes.msg || 'تعذّر تجهيز بيانات الكتاب للتنزيل',
    };
  }

  const estimatedBytes = Number(infoRes.estimated_bytes || 0);
  const eligibility = checkOfflineDownloadEligibility(estimatedBytes);
  if (!eligibility.allowed || infoRes.offline_allowed === false) {
    return {
      ok: false,
      tooLarge: true,
      msg: TOO_LARGE_FOR_OFFLINE_MSG,
    };
  }

  // Check device available storage quota when StorageManager API is available
  if (typeof navigator !== 'undefined' && navigator.storage && typeof navigator.storage.estimate === 'function') {
    try {
      const est = await navigator.storage.estimate();
      if (est.quota && est.usage !== undefined) {
        const freeBytes = est.quota - est.usage;
        if (estimatedBytes > 0 && freeBytes < estimatedBytes * 1.4) {
          return {
            ok: false,
            msg: 'المساحة المتاحة على الجهاز غير كافية لحفظ هذا الكتاب — احذف كتاباً قديماً ثم أعد المحاولة',
          };
        }
      }
    } catch {
      // Proceed if estimate() is unsupported
    }
  }

  const baseMeta: StoredBookMeta = {
    book_id: bookId,
    title: infoRes.meta.name || `كتاب #${bookId}`,
    author: infoRes.meta.author_name || '',
    info: infoRes.meta.info || '',
    volumes: infoRes.indexes.volumes || ['1'],
    headings: infoRes.indexes.headings || [],
    volume_bounds: infoRes.indexes.volume_bounds || {},
    total_pages: Math.max(1, infoRes.indexes.total_pages || 1),
    byte_size: estimatedBytes,
    downloaded_at: null,
    is_full_offline: false,
  };

  // Strategy 1: Direct ReadableStream download from files.turath.io (zero Edge Function bandwidth!)
  if (infoRes.supports_direct_download && infoRes.direct_file_url) {
    try {
      const directRes = await fetch(infoRes.direct_file_url, { signal });
      if (directRes.ok) {
        const headerLen = Number(directRes.headers.get('content-length') || 0);
        const totalBytes = headerLen > 0 ? headerLen : estimatedBytes;
        if (headerLen > MAX_OFFLINE_BOOK_BYTES) {
          return { ok: false, tooLarge: true, msg: TOO_LARGE_FOR_OFFLINE_MSG };
        }

        let rawText = '';
        let actualBytes = 0;

        if (directRes.body) {
          const reader = directRes.body.getReader();
          const chunks: Uint8Array[] = [];
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (signal?.aborted) {
              await reader.cancel().catch(() => undefined);
              return { ok: false, cancelled: true, msg: 'تم إلغاء التنزيل' };
            }
            if (value) {
              actualBytes += value.byteLength;
              // Mid-stream Hard OOM Guard: abort BEFORE accumulating > 25 MB in memory!
              if (actualBytes > MAX_OFFLINE_BOOK_BYTES) {
                await reader.cancel().catch(() => undefined);
                return { ok: false, tooLarge: true, msg: TOO_LARGE_FOR_OFFLINE_MSG };
              }
              chunks.push(value);
              const pct = totalBytes > 0 ? Math.min(82, Math.round((actualBytes / totalBytes) * 82)) : 45;
              onProgress?.({
                percent: Math.max(5, pct),
                receivedBytes: actualBytes,
                totalBytes,
                stage: 'downloading',
              });
            }
          }

          const merged = new Uint8Array(actualBytes);
          let offset = 0;
          for (const c of chunks) {
            merged.set(c, offset);
            offset += c.byteLength;
          }
          rawText = new TextDecoder('utf-8').decode(merged);
        } else {
          rawText = await directRes.text();
          actualBytes = new Blob([rawText]).size;
          if (actualBytes > MAX_OFFLINE_BOOK_BYTES) {
            return { ok: false, tooLarge: true, msg: TOO_LARGE_FOR_OFFLINE_MSG };
          }
        }

        const parsed = JSON.parse(rawText) as {
          pages?: Array<{ text?: string; vol?: string | number; page?: number }>;
        };
        const rawPages = Array.isArray(parsed?.pages) ? parsed.pages : [];
        if (rawPages.length > 0) {
          const storedPages: StoredBookPage[] = rawPages.map((p, idx) => ({
            book_id: bookId,
            pg: idx + 1,
            vol: String(p?.vol ?? '1'),
            page_num: Number(p?.page ?? idx + 1) || idx + 1,
            text: String(p?.text ?? ''),
            headings: [],
          }));

          // Write into IndexedDB in smooth batches of 100 pages
          for (let i = 0; i < storedPages.length; i += IDB_WRITE_BATCH_SIZE) {
            if (signal?.aborted) {
              await deleteOfflineBook(bookId);
              return { ok: false, cancelled: true, msg: 'تم إلغاء التنزيل' };
            }
            const slice = storedPages.slice(i, i + IDB_WRITE_BATCH_SIZE);
            await saveStoredPagesChunk(slice);
            const savePct = 82 + Math.round(((i + slice.length) / storedPages.length) * 18);
            onProgress?.({
              percent: Math.min(100, savePct),
              receivedBytes: actualBytes,
              totalBytes: actualBytes,
              stage: 'saving',
            });
            await yieldToUi();
          }

          const finalMeta: StoredBookMeta = {
            ...baseMeta,
            total_pages: Math.max(baseMeta.total_pages, storedPages.length),
            byte_size: actualBytes,
            downloaded_at: Date.now(),
            is_full_offline: true,
          };
          await saveStoredBookMeta(finalMeta);
          onProgress?.({ percent: 100, receivedBytes: actualBytes, totalBytes: actualBytes, stage: 'saving' });
          return { ok: true, meta: finalMeta };
        }
      }
    } catch (err) {
      if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        return { ok: false, cancelled: true, msg: 'تم إلغاء التنزيل' };
      }
      // Fall through cleanly to Strategy 2 (pages_batch fallback)
    }
  }

  // Strategy 2: Automatic Fallback via `pages_batch` (20 pages per request)
  const totalPages = baseMeta.total_pages;
  let totalBytesSaved = 0;
  for (let start = 1; start <= totalPages; start += FALLBACK_BATCH_SIZE) {
    if (signal?.aborted) {
      await deleteOfflineBook(bookId);
      return { ok: false, cancelled: true, msg: 'تم إلغاء التنزيل' };
    }
    const end = Math.min(totalPages, start + FALLBACK_BATCH_SIZE - 1);
    const batchRes = await callLibrarySearch<{
      pages?: Array<{ pg: number; vol: string; page_num: number; text: string; headings: string[] }>;
      too_large_for_offline?: boolean;
      upstream_unavailable?: boolean;
      fallback_url?: string;
    }>({
      action: 'pages_batch',
      book_id: bookId,
      from_pg: start,
      to_pg: end,
    });

    if (batchRes.too_large_for_offline) {
      await deleteOfflineBook(bookId);
      return { ok: false, tooLarge: true, msg: TOO_LARGE_FOR_OFFLINE_MSG };
    }
    if (!batchRes.ok || !Array.isArray(batchRes.pages)) {
      await deleteOfflineBook(bookId);
      return {
        ok: false,
        upstreamUnavailable: Boolean(batchRes.upstream_unavailable),
        fallbackUrl: batchRes.fallback_url || `https://app.turath.io/book/${bookId}`,
        msg: batchRes.msg || 'تعذّر تنزيل صفحات الكتاب حالياً',
      };
    }

    const toStore: StoredBookPage[] = batchRes.pages.map((p) => {
      totalBytesSaved += (p.text?.length || 0) * 2;
      return {
        book_id: bookId,
        pg: p.pg,
        vol: String(p.vol || '1'),
        page_num: Number(p.page_num || p.pg),
        text: String(p.text || ''),
        headings: Array.isArray(p.headings) ? p.headings : [],
      };
    });

    if (totalBytesSaved > MAX_OFFLINE_BOOK_BYTES) {
      await deleteOfflineBook(bookId);
      return { ok: false, tooLarge: true, msg: TOO_LARGE_FOR_OFFLINE_MSG };
    }

    await saveStoredPagesChunk(toStore);
    const pct = Math.min(99, Math.round((end / totalPages) * 100));
    onProgress?.({
      percent: Math.max(5, pct),
      receivedBytes: totalBytesSaved,
      totalBytes: Math.max(estimatedBytes, totalBytesSaved),
      stage: 'downloading',
    });
    await yieldToUi();
  }

  const finalMeta: StoredBookMeta = {
    ...baseMeta,
    byte_size: Math.max(totalBytesSaved, 1024),
    downloaded_at: Date.now(),
    is_full_offline: true,
  };
  await saveStoredBookMeta(finalMeta);
  onProgress?.({ percent: 100, receivedBytes: finalMeta.byte_size, totalBytes: finalMeta.byte_size, stage: 'saving' });
  return { ok: true, meta: finalMeta };
}
