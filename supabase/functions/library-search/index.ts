import { createClient } from 'jsr:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const TURATH_API_BASE = 'https://api.turath.io';
const TURATH_FILES_BASE = 'https://files.turath.io/books-v3';
const TURATH_APP_BASE = 'https://app.turath.io/book';

const UPSTREAM_TIMEOUT_MS = 8000;
const HEAD_TIMEOUT_MS = 6000;
const MAX_OFFLINE_BYTES = 26_214_400; // 25 MB strict OOM cap
const ESTIMATED_BYTES_PER_PAGE = 3200; // Conservative fallback when HEAD omits Content-Length
const MAX_BATCH_PAGES = 20;

const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const BOOK_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_CACHE_ENTRIES = 300;

const RATE_WINDOW_MS = 60 * 1000;
const MAX_SEARCH_PER_MIN = 30;
const MAX_PAGE_PER_MIN = 120;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const memCache = new Map<string, CacheEntry<unknown>>();
const rateBuckets = new Map<string, number[]>();

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function cacheGet<T>(key: string): T | null {
  const entry = memCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memCache.delete(key);
    return null;
  }
  // LRU bump
  memCache.delete(key);
  memCache.set(key, entry);
  return entry.value as T;
}

function cacheSet<T>(key: string, value: T, ttlMs: number): void {
  if (memCache.has(key)) memCache.delete(key);
  while (memCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = memCache.keys().next().value;
    if (oldest !== undefined) memCache.delete(oldest);
    else break;
  }
  memCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

function checkRateLimit(bucketKey: string, maxRequests: number): boolean {
  const now = Date.now();
  const prev = rateBuckets.get(bucketKey) || [];
  const recent = prev.filter((ts) => now - ts < RATE_WINDOW_MS);
  if (recent.length >= maxRequests) {
    rateBuckets.set(bucketKey, recent);
    return false;
  }
  recent.push(now);
  rateBuckets.set(bucketKey, recent);
  if (rateBuckets.size > 2000) {
    // Periodic cleanup of stale buckets
    for (const [k, v] of rateBuckets) {
      if (v.length === 0 || now - v[v.length - 1] >= RATE_WINDOW_MS) {
        rateBuckets.delete(k);
      }
    }
  }
  return true;
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (raw && typeof raw === 'object') return raw as T;
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function isValidBookId(raw: unknown): string | null {
  const s = String(raw ?? '').trim();
  return /^\d{1,12}$/.test(s) ? s : null;
}

function buildFallbackUrl(bookId?: string | null): string {
  return bookId ? `${TURATH_APP_BASE}/${bookId}` : 'https://app.turath.io';
}

async function fetchTurathJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'IbnMasoudAcademy/4.3.3' },
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`UPSTREAM_${res.status}`);
  }
  return (await res.json()) as T;
}

interface TurathAuthorRes {
  id?: number;
  name?: string;
}

async function fetchAuthorName(authorId: unknown): Promise<string> {
  const idStr = String(authorId ?? '').trim();
  if (!/^\d+$/.test(idStr)) return '';
  const cacheKey = `author:${idStr}`;
  const cached = cacheGet<string>(cacheKey);
  if (cached !== null) return cached;
  try {
    const data = await fetchTurathJson<TurathAuthorRes>(`${TURATH_API_BASE}/author?id=${idStr}&ver=3`);
    const name = String(data?.name || '').trim();
    cacheSet(cacheKey, name, BOOK_CACHE_TTL_MS);
    return name;
  } catch {
    return '';
  }
}

interface TurathHeading {
  title: string;
  level: number;
  page: number;
}

interface NormalizedBookPayload {
  meta: {
    id: string;
    name: string;
    author_id: string;
    author_name: string;
    info: string;
    cat_id: string;
  };
  indexes: {
    volumes: string[];
    headings: TurathHeading[];
    volume_bounds: Record<string, [number, number]>;
    total_pages: number;
  };
}

async function fetchBookWithIndexes(bookId: string): Promise<NormalizedBookPayload> {
  const cacheKey = `book:${bookId}`;
  const cached = cacheGet<NormalizedBookPayload>(cacheKey);
  if (cached) return cached;

  const raw = await fetchTurathJson<{
    meta?: Record<string, unknown>;
    indexes?: {
      volumes?: unknown[];
      headings?: Array<{ title?: unknown; level?: unknown; page?: unknown }>;
      volume_bounds?: Record<string, [number, number]>;
      page_map?: unknown[];
    };
  }>(`${TURATH_API_BASE}/book?id=${bookId}&include=indexes&ver=3`);

  const rawMeta = raw?.meta || {};
  const authorId = rawMeta.author_id != null ? String(rawMeta.author_id) : '';
  let authorName = String(rawMeta.author_name || '').trim();
  if (!authorName && authorId) {
    authorName = await fetchAuthorName(authorId);
  }
  // Fallback extract from info string ("المؤلف: ...") if author lookup failed
  if (!authorName && typeof rawMeta.info === 'string') {
    const m = rawMeta.info.match(/المؤلف\s*:\s*([^\n\r]+)/);
    if (m?.[1]) authorName = m[1].trim();
  }

  const rawIndexes = raw?.indexes || {};
  const volumes = Array.isArray(rawIndexes.volumes) ? rawIndexes.volumes.map((v) => String(v)) : ['1'];
  const volumeBounds: Record<string, [number, number]> = {};
  let maxPage = 0;

  if (rawIndexes.volume_bounds && typeof rawIndexes.volume_bounds === 'object') {
    for (const [vol, bounds] of Object.entries(rawIndexes.volume_bounds)) {
      if (Array.isArray(bounds) && bounds.length >= 2) {
        const start = Number(bounds[0]) || 1;
        const end = Number(bounds[1]) || start;
        volumeBounds[String(vol)] = [start, end];
        if (end > maxPage) maxPage = end;
      }
    }
  }
  if (maxPage <= 0 && Array.isArray(rawIndexes.page_map)) {
    maxPage = rawIndexes.page_map.length;
  }

  const headings: TurathHeading[] = Array.isArray(rawIndexes.headings)
    ? rawIndexes.headings
        .filter((h) => h && typeof h.title === 'string' && h.title.trim().length > 0)
        .map((h) => ({
          title: String(h.title).trim(),
          level: Number(h.level) || 1,
          page: Math.max(1, Number(h.page) || 1),
        }))
    : [];

  if (maxPage <= 0 && headings.length > 0) {
    maxPage = headings.reduce((acc, h) => Math.max(acc, h.page), 1);
  }

  const normalized: NormalizedBookPayload = {
    meta: {
      id: bookId,
      name: String(rawMeta.name || `كتاب #${bookId}`).trim(),
      author_id: authorId,
      author_name: authorName,
      info: String(rawMeta.info || '').trim(),
      cat_id: rawMeta.cat_id != null ? String(rawMeta.cat_id) : '',
    },
    indexes: {
      volumes,
      headings,
      volume_bounds: volumeBounds,
      total_pages: Math.max(1, maxPage),
    },
  };

  cacheSet(cacheKey, normalized, BOOK_CACHE_TTL_MS);
  return normalized;
}

interface NormalizedPagePayload {
  book_id: string;
  pg: number;
  vol: string;
  page_num: number;
  book_name: string;
  author_name: string;
  headings: string[];
  text: string;
}

async function fetchSinglePage(bookId: string, pg: number): Promise<NormalizedPagePayload> {
  const cacheKey = `page:${bookId}:${pg}`;
  const cached = cacheGet<NormalizedPagePayload>(cacheKey);
  if (cached) return cached;

  const raw = await fetchTurathJson<{ meta?: unknown; text?: unknown }>(
    `${TURATH_API_BASE}/page?book_id=${bookId}&pg=${pg}&ver=3`
  );
  const parsedMeta = safeParseJson<Record<string, unknown>>(raw?.meta, {});
  const pagePayload: NormalizedPagePayload = {
    book_id: bookId,
    pg,
    vol: String(parsedMeta.vol ?? '1'),
    page_num: Number(parsedMeta.page ?? parsedMeta.page_id ?? pg) || pg,
    book_name: String(parsedMeta.book_name || '').trim(),
    author_name: String(parsedMeta.author_name || '').trim(),
    headings: Array.isArray(parsedMeta.headings) ? parsedMeta.headings.map((h) => String(h)) : [],
    text: String(raw?.text ?? ''),
  };

  cacheSet(cacheKey, pagePayload, BOOK_CACHE_TTL_MS);
  return pagePayload;
}

interface DownloadProbeInfo {
  direct_file_url: string;
  estimated_bytes: number;
  content_length_exact: boolean;
  supports_direct_download: boolean;
  max_offline_bytes: number;
  offline_allowed: boolean;
}

async function probeDirectDownload(bookId: string, totalPages: number): Promise<DownloadProbeInfo> {
  const directUrl = `${TURATH_FILES_BASE}/${bookId}.json`;
  const cacheKey = `dlprobe:${bookId}`;
  const cached = cacheGet<DownloadProbeInfo>(cacheKey);
  if (cached) return cached;

  let supportsDirect = false;
  let exactBytes: number | null = null;
  try {
    const headRes = await fetch(directUrl, {
      method: 'HEAD',
      headers: { 'User-Agent': 'IbnMasoudAcademy/4.3.3' },
      signal: AbortSignal.timeout(HEAD_TIMEOUT_MS),
    });
    if (headRes.ok) {
      supportsDirect = true;
      const cl = headRes.headers.get('content-length');
      if (cl && /^\d+$/.test(cl) && Number(cl) > 0) {
        exactBytes = Number(cl);
      }
    }
  } catch {
    supportsDirect = false;
  }

  const estimatedBytes = exactBytes ?? Math.max(1, totalPages) * ESTIMATED_BYTES_PER_PAGE;
  const info: DownloadProbeInfo = {
    direct_file_url: directUrl,
    estimated_bytes: estimatedBytes,
    content_length_exact: exactBytes !== null,
    supports_direct_download: supportsDirect,
    max_offline_bytes: MAX_OFFLINE_BYTES,
    offline_allowed: estimatedBytes <= MAX_OFFLINE_BYTES,
  };
  cacheSet(cacheKey, info, BOOK_CACHE_TTL_MS);
  return info;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return json({ ok: false, msg: 'الطريقة غير مدعومة' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 1) Strict JWT & Live Active Account Verification (Zero unauthenticated access)
    const authHeader = req.headers.get('Authorization') || '';
    const jwt = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!jwt) {
      return json({ ok: false, auth: true, msg: 'جلسة الدخول غير صالحة، أعد تسجيل الدخول' }, 401);
    }

    const { data: userData, error: userErr } = await admin.auth.getUser(jwt);
    if (userErr || !userData?.user) {
      return json({ ok: false, auth: true, msg: 'انتهت جلسة الدخول، أعد تسجيل الدخول' }, 401);
    }

    const meta = (userData.user.app_metadata || {}) as Record<string, string>;
    const role = String(meta.role || '').trim();
    let actorKey = '';
    let studentClassId = '';
    let isStudent = false;

    if (role === 'student') {
      const seat = Number(meta.seat);
      if (!Number.isInteger(seat) || seat <= 0) {
        return json({ ok: false, auth: true, msg: 'بيانات حساب الطالب غير صالحة' }, 403);
      }
      const { data: stRow } = await admin
        .from('students')
        .select('seat, class_id, is_active')
        .eq('seat', seat)
        .maybeSingle();
      if (!stRow || !stRow.is_active) {
        return json(
          { ok: false, auth: true, code: 'account_disabled', msg: 'حسابك موقوف حالياً، تواصل مع إدارة الأكاديمية' },
          403
        );
      }
      isStudent = true;
      studentClassId = String(stRow.class_id || meta.class_id || '');
      actorKey = `student:${seat}`;
    } else if (['owner', 'general_supervisor', 'class_supervisor', 'teacher', 'assistant'].includes(role)) {
      const teacherId = String(meta.teacher_id || '').trim();
      const { data: staffRow } = await admin
        .from('staff_users')
        .select('teacher_id, is_active')
        .eq('teacher_id', teacherId)
        .maybeSingle();
      if (!staffRow || !staffRow.is_active) {
        return json(
          { ok: false, auth: true, code: 'account_disabled', msg: 'حسابك موقوف حالياً، تواصل مع الإدارة' },
          403
        );
      }
      actorKey = `staff:${teacherId}`;
    } else {
      return json({ ok: false, auth: true, msg: 'صلاحية غير معرّفة' }, 403);
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(body.action || '').trim();

    // 2) Server-side `allow_free_search` enforcement for Students (Zero Client-Only Trust!)
    let allowFreeSearch = true;
    if (isStudent && studentClassId) {
      const { data: clsRow } = await admin
        .from('classes')
        .select('allow_free_search')
        .eq('class_id', studentClassId)
        .maybeSingle();
      allowFreeSearch = clsRow?.allow_free_search !== false;
    }

    const assertBookAllowedForStudent = async (bookId: string): Promise<boolean> => {
      if (!isStudent || allowFreeSearch) return true;
      const { data: curated } = await admin
        .from('curated_library_books')
        .select('id')
        .eq('class_id', studentClassId)
        .eq('turath_book_id', bookId)
        .maybeSingle();
      return Boolean(curated);
    };

    // -------------------------------------------------------------------------
    // ACTION 1: SEARCH (Global or Within a Book)
    // -------------------------------------------------------------------------
    if (action === 'search') {
      if (!checkRateLimit(`search:${actorKey}`, MAX_SEARCH_PER_MIN)) {
        return json({ ok: false, msg: 'تجاوزت الحد المسموح للبحث في الدقيقة — انتظر لحظة ثم حاول مجدداً' }, 429);
      }

      const q = String(body.q || '').trim().slice(0, 160);
      const page = Math.max(1, Math.min(50, Number(body.page || 1) || 1));
      const mode = body.mode === 'books' ? 'books' : 'all';
      const bookIdRaw = body.book_id != null && String(body.book_id).trim() !== '' ? isValidBookId(body.book_id) : null;

      if (body.book_id != null && String(body.book_id).trim() !== '' && !bookIdRaw) {
        return json({ ok: false, msg: 'معرّف الكتاب غير صالح' }, 400);
      }
      if (q.length < 2) {
        return json({ ok: false, msg: 'اكتب كلمتين أو حرفين على الأقل للبحث' }, 400);
      }

      if (isStudent && !allowFreeSearch) {
        if (!bookIdRaw) {
          return json(
            {
              ok: false,
              free_search_disabled: true,
              msg: 'البحث الحر مغلق لفرقتك حالياً — يمكنك تصفح الكتب المعتمدة فقط',
            },
            403
          );
        }
        if (!(await assertBookAllowedForStudent(bookIdRaw))) {
          return json(
            {
              ok: false,
              free_search_disabled: true,
              msg: 'البحث الحر مغلق لفرقتك حالياً — هذا الكتاب غير ضمن الكتب المعتمدة لدفعتك',
            },
            403
          );
        }
      }

      const cacheKey = `search:${q}:${page}:${bookIdRaw || ''}:${mode}`;
      const cached = cacheGet<Record<string, unknown>>(cacheKey);
      if (cached) return json(cached);

      try {
        const params = new URLSearchParams({ q, ver: '3', page: String(page) });
        if (bookIdRaw) params.set('book_id', bookIdRaw);
        const raw = await fetchTurathJson<{ count?: number; data?: Array<Record<string, unknown>> }>(
          `${TURATH_API_BASE}/search?${params.toString()}`
        );

        const hits: Array<{
          book_id: string;
          book_name: string;
          author_name: string;
          vol: string;
          page: number;
          page_id: number;
          headings: string[];
          snip: string;
        }> = [];
        const uniqueBooksMap = new Map<
          string,
          { book_id: string; book_name: string; author_name: string; hits_count: number; first_page_id: number }
        >();

        for (const item of raw?.data || []) {
          const parsedMeta = safeParseJson<Record<string, unknown>>(item?.meta, {});
          const bid = String(item?.book_id ?? parsedMeta.book_id ?? '').trim();
          if (!/^\d+$/.test(bid)) continue;
          const bookName = String(parsedMeta.book_name || `كتاب #${bid}`).trim();
          const authorName = String(parsedMeta.author_name || '').trim();
          const vol = String(parsedMeta.vol ?? '1');
          const pageId = Math.max(1, Number(parsedMeta.page_id ?? parsedMeta.page ?? 1) || 1);
          const pageNum = Math.max(1, Number(parsedMeta.page ?? pageId) || pageId);
          const headings = Array.isArray(parsedMeta.headings) ? parsedMeta.headings.map((h) => String(h)) : [];
          const snip = String(item?.snip || item?.text || '').slice(0, 600);

          hits.push({
            book_id: bid,
            book_name: bookName,
            author_name: authorName,
            vol,
            page: pageNum,
            page_id: pageId,
            headings,
            snip,
          });

          const prevBook = uniqueBooksMap.get(bid);
          if (prevBook) {
            prevBook.hits_count += 1;
          } else {
            uniqueBooksMap.set(bid, {
              book_id: bid,
              book_name: bookName,
              author_name: authorName,
              hits_count: 1,
              first_page_id: pageId,
            });
          }
        }

        const payload = {
          ok: true,
          count: Number(raw?.count || hits.length),
          page,
          mode,
          hits: mode === 'books' ? [] : hits,
          books: Array.from(uniqueBooksMap.values()),
        };
        cacheSet(cacheKey, payload, SEARCH_CACHE_TTL_MS);
        return json(payload);
      } catch {
        return json(
          {
            ok: false,
            upstream_unavailable: true,
            fallback_url: buildFallbackUrl(bookIdRaw),
            msg: 'تعذّر الاتصال بالمكتبة التراثية حالياً — حاول مجدداً أو افتح المكتبة مباشرة',
          },
          502
        );
      }
    }

    // -------------------------------------------------------------------------
    // ACTION 2: BOOK METADATA & INDEXES
    // -------------------------------------------------------------------------
    if (action === 'book') {
      if (!checkRateLimit(`page:${actorKey}`, MAX_PAGE_PER_MIN)) {
        return json({ ok: false, msg: 'طلبات كثيرة متتالية — انتظر لحظة ثم حاول مجدداً' }, 429);
      }
      const bookId = isValidBookId(body.book_id);
      if (!bookId) return json({ ok: false, msg: 'معرّف الكتاب الرقمي غير صالح' }, 400);
      if (!(await assertBookAllowedForStudent(bookId))) {
        return json(
          {
            ok: false,
            free_search_disabled: true,
            msg: 'البحث الحر مغلق لفرقتك حالياً — يمكنك تصفح الكتب المعتمدة فقط',
          },
          403
        );
      }

      try {
        const bookData = await fetchBookWithIndexes(bookId);
        return json({ ok: true, ...bookData });
      } catch {
        return json(
          {
            ok: false,
            upstream_unavailable: true,
            fallback_url: buildFallbackUrl(bookId),
            msg: 'تعذّر تحميل بيانات الكتاب حالياً',
          },
          502
        );
      }
    }

    // -------------------------------------------------------------------------
    // ACTION 3: SINGLE PAGE FETCH
    // -------------------------------------------------------------------------
    if (action === 'page') {
      if (!checkRateLimit(`page:${actorKey}`, MAX_PAGE_PER_MIN)) {
        return json({ ok: false, msg: 'طلبات كثيرة متتالية — انتظر لحظة ثم حاول مجدداً' }, 429);
      }
      const bookId = isValidBookId(body.book_id);
      const pg = Math.max(1, Number(body.pg || 1) || 1);
      if (!bookId) return json({ ok: false, msg: 'معرّف الكتاب غير صالح' }, 400);
      if (!(await assertBookAllowedForStudent(bookId))) {
        return json(
          {
            ok: false,
            free_search_disabled: true,
            msg: 'البحث الحر مغلق لفرقتك حالياً — يمكنك تصفح الكتب المعتمدة فقط',
          },
          403
        );
      }

      try {
        const pageData = await fetchSinglePage(bookId, pg);
        return json({ ok: true, ...pageData });
      } catch {
        return json(
          {
            ok: false,
            upstream_unavailable: true,
            fallback_url: buildFallbackUrl(bookId),
            msg: 'تعذّر تحميل الصفحة المطلوبة من المكتبة التراثية',
          },
          502
        );
      }
    }

    // -------------------------------------------------------------------------
    // ACTION 4: DOWNLOAD INFO (Direct files.turath.io probe + 25 MB OOM Cap)
    // -------------------------------------------------------------------------
    if (action === 'download_info') {
      if (!checkRateLimit(`page:${actorKey}`, MAX_PAGE_PER_MIN)) {
        return json({ ok: false, msg: 'طلبات كثيرة متتالية — انتظر لحظة ثم حاول مجدداً' }, 429);
      }
      const bookId = isValidBookId(body.book_id);
      if (!bookId) return json({ ok: false, msg: 'معرّف الكتاب غير صالح' }, 400);
      if (!(await assertBookAllowedForStudent(bookId))) {
        return json(
          {
            ok: false,
            free_search_disabled: true,
            msg: 'البحث الحر مغلق لفرقتك حالياً — يمكنك تنزيل الكتب المعتمدة فقط',
          },
          403
        );
      }

      try {
        const bookData = await fetchBookWithIndexes(bookId);
        const probe = await probeDirectDownload(bookId, bookData.indexes.total_pages);
        return json({
          ok: true,
          meta: bookData.meta,
          indexes: bookData.indexes,
          ...probe,
        });
      } catch {
        return json(
          {
            ok: false,
            upstream_unavailable: true,
            fallback_url: buildFallbackUrl(bookId),
            msg: 'تعذّر فحص ملف الكتاب للتنزيل حالياً',
          },
          502
        );
      }
    }

    // -------------------------------------------------------------------------
    // ACTION 5: PAGES BATCH (Fallback when direct files.turath.io fails; <= 20 pgs, <= 25 MB)
    // -------------------------------------------------------------------------
    if (action === 'pages_batch') {
      if (!checkRateLimit(`page:${actorKey}`, MAX_PAGE_PER_MIN)) {
        return json({ ok: false, msg: 'طلبات كثيرة متتالية — انتظر لحظة ثم حاول مجدداً' }, 429);
      }
      const bookId = isValidBookId(body.book_id);
      const fromPg = Math.max(1, Number(body.from_pg || 1) || 1);
      const requestedTo = Math.max(fromPg, Number(body.to_pg || fromPg) || fromPg);
      const toPg = Math.min(requestedTo, fromPg + MAX_BATCH_PAGES - 1);

      if (!bookId) return json({ ok: false, msg: 'معرّف الكتاب غير صالح' }, 400);
      if (!(await assertBookAllowedForStudent(bookId))) {
        return json(
          {
            ok: false,
            free_search_disabled: true,
            msg: 'البحث الحر مغلق لفرقتك حالياً — يمكنك تصفح الكتب المعتمدة فقط',
          },
          403
        );
      }

      try {
        const bookData = await fetchBookWithIndexes(bookId);
        const probe = await probeDirectDownload(bookId, bookData.indexes.total_pages);
        if (!probe.offline_allowed) {
          return json(
            {
              ok: false,
              too_large_for_offline: true,
              estimated_bytes: probe.estimated_bytes,
              max_offline_bytes: MAX_OFFLINE_BYTES,
              msg: 'هذا الكتاب موسوعة ضخمة تتجاوز 25 ميجابايت — يُقرأ صفحةً بصفحة لحماية ذاكرة الهاتف',
            },
            413
          );
        }

        const clampedEnd = Math.min(toPg, bookData.indexes.total_pages);
        const pageNumbers: number[] = [];
        for (let p = fromPg; p <= clampedEnd; p++) pageNumbers.push(p);

        const pages = await Promise.all(pageNumbers.map((pg) => fetchSinglePage(bookId, pg)));
        return json({
          ok: true,
          book_id: bookId,
          from_pg: fromPg,
          to_pg: clampedEnd,
          total_pages: bookData.indexes.total_pages,
          pages,
        });
      } catch {
        return json(
          {
            ok: false,
            upstream_unavailable: true,
            fallback_url: buildFallbackUrl(bookId),
            msg: 'تعذّر تحميل دفعة الصفحات من المكتبة التراثية',
          },
          502
        );
      }
    }

    return json({ ok: false, msg: 'إجراء غير معروف' }, 400);
  } catch (err) {
    console.error('library-search error:', err);
    return json({ ok: false, msg: 'حدث خطأ غير متوقع في خدمة المكتبة التراثية' }, 500);
  }
});
