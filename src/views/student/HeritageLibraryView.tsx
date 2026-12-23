import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Bookmark,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Library,
  ListTree,
  Loader2,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  RefreshCw,
  Search,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { callLibrarySearch, supabase } from '@/lib/supabase';
import { openExternalUrl } from '@/lib/nativeLinks';
import { useAndroidBackHandler } from '@/lib/nativeAndroid';
import { copyToClipboard } from '@/lib/clipboard';
import {
  formatByteSize,
  formatVerifiedCitation,
  parseTurathSnippet,
  parseTurathText,
  stripTashkeel,
  type AstNode,
  type InlineNode,
} from '@/lib/turathParser';
import {
  deleteOfflineBook,
  downloadBookForOffline,
  getBookReadingState,
  getCachedCuratedClass,
  getRecentBooks,
  getStoredBookMeta,
  getStoredPage,
  listDownloadedBooks,
  saveStoredBookMeta,
  saveStoredPage,
  setCachedCuratedClass,
  toggleBookBookmark,
  upsertBookReadingProgress,
  type BookReadingState,
  type DownloadProgressInfo,
  type StoredBookMeta,
  type StoredBookPage,
  type TurathHeading,
} from '@/lib/heritageLibraryStore';
import type { CuratedLibraryBookRow, SubjectRow } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input, SelectNative } from '@/components/ui/input';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';

interface HeritageLibraryViewProps {
  classId: string;
  classNameAr: string;
  subjects: SubjectRow[];
  initialShowTashkeel?: boolean;
  onExitLibrary: () => void;
  onReaderActiveChange?: (active: boolean) => void;
}

interface SearchHit {
  book_id: string;
  book_name: string;
  author_name: string;
  vol: string;
  page: number;
  page_id: number;
  headings: string[];
  snip: string;
}

interface SearchBookItem {
  book_id: string;
  book_name: string;
  author_name: string;
  hits_count: number;
  first_page_id: number;
}

interface ActiveBookContext {
  bookId: string;
  title: string;
  author: string;
  isCurated: boolean;
  meta: StoredBookMeta | null;
}

function renderInlineNodes(nodes: InlineNode[], hideTashkeel: boolean) {
  return nodes.map((node, idx) => {
    const content = hideTashkeel ? stripTashkeel(node.text) : node.text;
    if (node.kind === 'mark') {
      return (
        <mark
          key={idx}
          className="rounded-sm bg-[var(--partbg)] px-1 text-foreground font-semibold"
        >
          {content}
        </mark>
      );
    }
    return <span key={idx}>{content}</span>;
  });
}

function renderAstNodes(nodes: AstNode[], hideTashkeel: boolean) {
  return nodes.map((node, idx) => {
    if (node.kind === 'heading') {
      const text = hideTashkeel ? stripTashkeel(node.text) : node.text;
      if (node.level === 1) {
        return (
          <h2
            key={idx}
            className="mt-5 mb-2.5 border-r-4 border-[var(--g)] pr-3 font-heading text-lg font-bold text-[var(--g)] leading-snug"
          >
            {text}
          </h2>
        );
      }
      if (node.level === 2) {
        return (
          <h3
            key={idx}
            className="mt-4 mb-2 border-r-3 border-[var(--gold)] pr-2.5 font-heading text-base font-bold text-foreground leading-snug"
          >
            {text}
          </h3>
        );
      }
      return (
        <h4
          key={idx}
          className="mt-3 mb-1.5 font-heading text-sm font-bold text-foreground/90 leading-snug"
        >
          {text}
        </h4>
      );
    }

    return (
      <p
        key={idx}
        className="mb-3.5 text-foreground leading-[1.85] text-base"
        style={{ fontFamily: 'var(--font-reading)' }}
      >
        {renderInlineNodes(node.children, hideTashkeel)}
      </p>
    );
  });
}

export function HeritageLibraryView({
  classId,
  classNameAr,
  subjects,
  initialShowTashkeel = true,
  onExitLibrary,
  onReaderActiveChange,
}: HeritageLibraryViewProps) {
  // Home Library State
  const [loadingHome, setLoadingHome] = useState(true);
  const [curatedBooks, setCuratedBooks] = useState<CuratedLibraryBookRow[]>([]);
  const [allowFreeSearch, setAllowFreeSearch] = useState(true);
  const [downloadedBooks, setDownloadedBooks] = useState<StoredBookMeta[]>([]);
  const [recentBooks, setRecentBooks] = useState<BookReadingState[]>([]);

  // Delete offline book confirmation
  const [deleteOfflineTarget, setDeleteOfflineTarget] = useState<StoredBookMeta | null>(null);
  const [deletingOffline, setDeletingOffline] = useState(false);

  // Free Search State (Section 3)
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'books' | 'all'>('books');
  const [searching, setSearching] = useState(false);
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searchBooks, setSearchBooks] = useState<SearchBookItem[]>([]);
  const [searchError, setSearchError] = useState<{ msg: string; fallbackUrl?: string } | null>(null);

  // Unified Reader State
  const [activeBook, setActiveBook] = useState<ActiveBookContext | null>(null);
  const [currentPg, setCurrentPg] = useState(1);
  const [pageData, setPageData] = useState<StoredBookPage | null>(null);
  const [loadingPage, setLoadingPage] = useState(false);
  const [pageError, setPageError] = useState<{ msg: string; fallbackUrl: string } | null>(null);
  const [readingState, setReadingState] = useState<BookReadingState | null>(null);

  // Reader Controls & Bottom Sheets
  const [showTashkeel, setShowTashkeel] = useState(initialShowTashkeel);
  const [pureReading, setPureReading] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);
  const [tocFilter, setTocFilter] = useState('');
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [jumpPageInput, setJumpPageInput] = useState('');
  const [jumpVolume, setJumpVolume] = useState('');

  // Full-Book Offline Download State
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgressInfo | null>(null);
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);
  const downloadAbortRef = useRef<AbortController | null>(null);
  const readerScrollRef = useRef<HTMLDivElement | null>(null);
  const pendingScrollRatioRef = useRef<number>(0);

  const subjectNameById = useMemo(
    () => new Map(subjects.map((s) => [s.subject_id, s.short_name || s.name])),
    [subjects]
  );

  const downloadedMap = useMemo(
    () => new Map(downloadedBooks.map((b) => [b.book_id, b])),
    [downloadedBooks]
  );

  const curatedIdSet = useMemo(
    () => new Set(curatedBooks.map((b) => b.turath_book_id)),
    [curatedBooks]
  );

  const refreshLocalLibraryLists = useCallback(async () => {
    const dl = await listDownloadedBooks();
    setDownloadedBooks(dl);
    setRecentBooks(getRecentBooks(5));
  }, []);

  // Load curated books + class free_search flag (with Cold Offline cache fallback!)
  const loadLibraryHome = useCallback(async () => {
    setLoadingHome(true);
    const cached = getCachedCuratedClass(classId);
    if (cached) {
      setCuratedBooks(cached.books);
      setAllowFreeSearch(cached.allowFreeSearch);
    }
    await refreshLocalLibraryLists();

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setLoadingHome(false);
      return;
    }

    try {
      const [clsRes, curRes] = await Promise.all([
        supabase.from('classes').select('allow_free_search').eq('class_id', classId).maybeSingle(),
        supabase
          .from('curated_library_books')
          .select('*')
          .eq('class_id', classId)
          .order('tier', { ascending: true })
          .order('sort_order', { ascending: true }),
      ]);

      const nextAllow = clsRes.data ? clsRes.data.allow_free_search !== false : cached?.allowFreeSearch ?? true;
      const nextBooks = !curRes.error && Array.isArray(curRes.data)
        ? (curRes.data as CuratedLibraryBookRow[])
        : cached?.books || [];

      setAllowFreeSearch(nextAllow);
      setCuratedBooks(nextBooks);
      setCachedCuratedClass(classId, { books: nextBooks, allowFreeSearch: nextAllow });
    } catch {
      // Remain smoothly on cached curated list
    } finally {
      setLoadingHome(false);
    }
  }, [classId, refreshLocalLibraryLists]);

  useEffect(() => {
    void loadLibraryHome();
  }, [loadLibraryHome]);

  // Notify StudentApp when Reader is open so StudentApp hides TopAppBar & BottomNav cleanly
  useEffect(() => {
    const readerOpen = Boolean(activeBook);
    onReaderActiveChange?.(readerOpen);
    return () => {
      onReaderActiveChange?.(false);
    };
  }, [activeBook, onReaderActiveChange]);

  // Android Hardware Back Button integration (Pure Reading -> Close Sheet -> Exit Reader -> Exit Library)
  useAndroidBackHandler(
    useCallback(() => {
      if (pureReading) {
        setPureReading(false);
        return true;
      }
      if (tocOpen) {
        setTocOpen(false);
        return true;
      }
      if (bookmarksOpen) {
        setBookmarksOpen(false);
        return true;
      }
      if (toolsOpen) {
        setToolsOpen(false);
        return true;
      }
      if (activeBook) {
        downloadAbortRef.current?.abort();
        setActiveBook(null);
        void refreshLocalLibraryLists();
        return true;
      }
      return false;
    }, [activeBook, bookmarksOpen, pureReading, refreshLocalLibraryLists, tocOpen, toolsOpen]),
    true
  );

  // Free Search (Debounced 400ms, only when allowFreeSearch is enabled)
  useEffect(() => {
    if (!allowFreeSearch) {
      setSearchHits([]);
      setSearchBooks([]);
      setSearchError(null);
      return;
    }
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchHits([]);
      setSearchBooks([]);
      setSearchError(null);
      setSearching(false);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSearchError({ msg: 'أنت غير متصل — يمكنك قراءة كتبك المحفوظة أعلاه بدون إنترنت' });
        return;
      }
      setSearching(true);
      setSearchError(null);
      try {
        const res = await callLibrarySearch<{
          hits?: SearchHit[];
          books?: SearchBookItem[];
          upstream_unavailable?: boolean;
          fallback_url?: string;
          free_search_disabled?: boolean;
        }>({
          action: 'search',
          q,
          mode: searchMode,
          page: 1,
        });
        if (cancelled) return;
        if (!res.ok) {
          if (res.free_search_disabled) {
            setAllowFreeSearch(false);
          }
          setSearchHits([]);
          setSearchBooks([]);
          setSearchError({
            msg: res.msg || 'تعذّر إتمام البحث في المكتبة التراثية حالياً',
            fallbackUrl: res.fallback_url || (res.upstream_unavailable ? 'https://app.turath.io' : undefined),
          });
          return;
        }
        setSearchHits(Array.isArray(res.hits) ? res.hits : []);
        setSearchBooks(Array.isArray(res.books) ? res.books : []);
      } catch {
        if (!cancelled) {
          setSearchError({
            msg: 'تعذّر الاتصال بالمكتبة التراثية حالياً',
            fallbackUrl: 'https://app.turath.io',
          });
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 400);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [allowFreeSearch, searchMode, searchQuery]);

  // Load book metadata/indexes (IndexedDB first, then online)
  const ensureBookMeta = useCallback(async (bookId: string, fallbackTitle: string, fallbackAuthor: string) => {
    const stored = await getStoredBookMeta(bookId);
    if (stored && (stored.is_full_offline || stored.headings.length > 0 || (typeof navigator !== 'undefined' && !navigator.onLine))) {
      return stored;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return stored;
    }

    try {
      const res = await callLibrarySearch<{
        meta?: { id: string; name: string; author_name: string; info?: string };
        indexes?: {
          volumes: string[];
          headings: TurathHeading[];
          volume_bounds: Record<string, [number, number]>;
          total_pages: number;
        };
      }>({ action: 'book', book_id: bookId });

      if (res.ok && res.meta && res.indexes) {
        const merged: StoredBookMeta = {
          book_id: bookId,
          title: res.meta.name || fallbackTitle || `كتاب #${bookId}`,
          author: res.meta.author_name || fallbackAuthor || '',
          info: res.meta.info || '',
          volumes: res.indexes.volumes || ['1'],
          headings: res.indexes.headings || [],
          volume_bounds: res.indexes.volume_bounds || {},
          total_pages: Math.max(1, res.indexes.total_pages || 1),
          byte_size: stored?.byte_size || 0,
          downloaded_at: stored?.downloaded_at ?? null,
          is_full_offline: Boolean(stored?.is_full_offline),
        };
        await saveStoredBookMeta(merged);
        return merged;
      }
    } catch {
      // fall through to stored
    }
    return stored;
  }, []);

  // Load a page (IndexedDB FIRST -> instant offline -> online fetch & auto-cache!)
  const loadReaderPage = useCallback(
    async (bookId: string, pg: number, titleHint: string, authorHint: string) => {
      const safePg = Math.max(1, pg);
      setLoadingPage(true);
      setPageError(null);

      try {
        const cachedPage = await getStoredPage(bookId, safePg);
        if (cachedPage) {
          setPageData(cachedPage);
          const nextState = upsertBookReadingProgress({
            book_id: bookId,
            title: titleHint,
            author: authorHint,
            last_pg: safePg,
            last_vol: cachedPage.vol || '1',
            last_page_num: cachedPage.page_num || safePg,
          });
          setReadingState(nextState);
          setLoadingPage(false);
          readerScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
          return;
        }

        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setPageData(null);
          setPageError({
            msg: 'أنت غير متصل وهذه الصفحة غير محفوظة محلياً بعد — نزّل الكتاب أوفلاين عند عودة الإنترنت لقراءة جميع صفحاته.',
            fallbackUrl: `https://app.turath.io/book/${bookId}`,
          });
          return;
        }

        const res = await callLibrarySearch<{
          book_id?: string;
          pg?: number;
          vol?: string;
          page_num?: number;
          book_name?: string;
          author_name?: string;
          headings?: string[];
          text?: string;
          upstream_unavailable?: boolean;
          fallback_url?: string;
        }>({ action: 'page', book_id: bookId, pg: safePg });

        if (!res.ok || res.text === undefined) {
          setPageData(null);
          setPageError({
            msg: res.msg || 'تعذّر تحميل هذه الصفحة من المكتبة التراثية حالياً',
            fallbackUrl: res.fallback_url || `https://app.turath.io/book/${bookId}`,
          });
          return;
        }

        const storedPage: StoredBookPage = {
          book_id: bookId,
          pg: safePg,
          vol: String(res.vol || '1'),
          page_num: Number(res.page_num || safePg),
          text: String(res.text || ''),
          headings: Array.isArray(res.headings) ? res.headings : [],
        };
        // Auto-cache every read page in IndexedDB (even for encyclopedias > 25 MB!)
        await saveStoredPage(storedPage);
        setPageData(storedPage);

        const resolvedTitle = res.book_name || titleHint;
        const resolvedAuthor = res.author_name || authorHint;
        const nextState = upsertBookReadingProgress({
          book_id: bookId,
          title: resolvedTitle,
          author: resolvedAuthor,
          last_pg: safePg,
          last_vol: storedPage.vol,
          last_page_num: storedPage.page_num,
        });
        setReadingState(nextState);
        readerScrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
      } catch {
        setPageData(null);
        setPageError({
          msg: 'تعذّر الاتصال بالمكتبة التراثية — تحقق من الإنترنت ثم حاول مجدداً',
          fallbackUrl: `https://app.turath.io/book/${bookId}`,
        });
      } finally {
        setLoadingPage(false);
      }
    },
    []
  );

  // Open any book (from Curated, Downloaded, Recent, or Search)
  const openBook = useCallback(
    async (opts: { bookId: string; title: string; author?: string; startPg?: number }) => {
      downloadAbortRef.current?.abort();
      setDownloadProgress(null);
      setDownloadNotice(null);
      setPureReading(false);
      setTocOpen(false);
      setBookmarksOpen(false);
      setToolsOpen(false);

      const savedState = getBookReadingState(opts.bookId);
      const targetPg = Math.max(1, opts.startPg ?? savedState?.last_pg ?? 1);
      pendingScrollRatioRef.current =
        savedState && savedState.last_pg === targetPg ? savedState.scroll_ratio || 0 : 0;
      const storedMeta = await getStoredBookMeta(opts.bookId);

      const initialCtx: ActiveBookContext = {
        bookId: opts.bookId,
        title: storedMeta?.title || opts.title,
        author: storedMeta?.author || opts.author || '',
        isCurated: curatedIdSet.has(opts.bookId),
        meta: storedMeta,
      };
      setActiveBook(initialCtx);
      setReadingState(savedState);
      setCurrentPg(targetPg);
      setJumpPageInput(String(targetPg));

      // Load page + metadata in parallel
      const [freshMeta] = await Promise.all([
        ensureBookMeta(opts.bookId, initialCtx.title, initialCtx.author),
        loadReaderPage(opts.bookId, targetPg, initialCtx.title, initialCtx.author),
      ]);

      if (freshMeta) {
        setActiveBook((prev) =>
          prev && prev.bookId === opts.bookId
            ? {
                ...prev,
                title: freshMeta.title || prev.title,
                author: freshMeta.author || prev.author,
                meta: freshMeta,
              }
            : prev
        );
        if (freshMeta.volumes[0]) setJumpVolume(freshMeta.volumes[0]);
      }
    },
    [curatedIdSet, ensureBookMeta, loadReaderPage]
  );

  const navigateToPage = useCallback(
    (nextPg: number) => {
      if (!activeBook) return;
      const total = activeBook.meta?.total_pages || Number.MAX_SAFE_INTEGER;
      const clamped = Math.max(1, Math.min(total, Math.round(nextPg)));
      setCurrentPg(clamped);
      setJumpPageInput(String(clamped));
      void loadReaderPage(activeBook.bookId, clamped, activeBook.title, activeBook.author);
    },
    [activeBook, loadReaderPage]
  );

  // Full-book Offline Download Handler (with AbortController + 25 MB Hard Cap!)
  const handleStartOfflineDownload = async () => {
    if (!activeBook) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      toast.info('يرجى الاتصال بالإنترنت أولاً لتنزيل الكتاب بالكامل');
      return;
    }
    const controller = new AbortController();
    downloadAbortRef.current = controller;
    setDownloadNotice(null);
    setDownloadProgress({ percent: 2, receivedBytes: 0, totalBytes: 0, stage: 'probing' });

    const res = await downloadBookForOffline({
      bookId: activeBook.bookId,
      signal: controller.signal,
      onProgress: (info) => setDownloadProgress(info),
    });

    downloadAbortRef.current = null;
    setDownloadProgress(null);

    if (res.cancelled) {
      toast.info('تم إلغاء التنزيل');
      return;
    }
    if (res.tooLarge) {
      setDownloadNotice(res.msg || 'هذا الكتاب موسوعة ضخمة — يُقرأ صفحةً بصفحة');
      toast.info('هذا الكتاب موسوعة ضخمة — يُقرأ أونلاين وتُحفظ صفحاته المقروءة تلقائياً');
      return;
    }
    if (!res.ok || !res.meta) {
      toast.error(res.msg || 'تعذّر تنزيل الكتاب حالياً');
      return;
    }

    setActiveBook((prev) => (prev && prev.bookId === activeBook.bookId ? { ...prev, meta: res.meta! } : prev));
    await refreshLocalLibraryLists();
    toast.success(`تم حفظ «${res.meta.title}» للقراءة بدون إنترنت`);
  };

  const handleCancelDownload = () => {
    downloadAbortRef.current?.abort();
  };

  const handleConfirmDeleteOffline = async () => {
    if (!deleteOfflineTarget) return;
    setDeletingOffline(true);
    try {
      await deleteOfflineBook(deleteOfflineTarget.book_id);
      if (activeBook?.bookId === deleteOfflineTarget.book_id) {
        setActiveBook((prev) =>
          prev && prev.meta ? { ...prev, meta: { ...prev.meta, is_full_offline: false, downloaded_at: null } } : prev
        );
      }
      await refreshLocalLibraryLists();
      toast.success(`تم حذف «${deleteOfflineTarget.title}» من ذاكرة الجهاز`);
      setDeleteOfflineTarget(null);
    } finally {
      setDeletingOffline(false);
    }
  };

  const handleCopyVerifiedCitation = async () => {
    if (!activeBook || !pageData) return;
    const rawExcerpt = pageData.text.replace(/\s+/g, ' ').trim().slice(0, 320);
    const citation = formatVerifiedCitation({
      bookName: activeBook.title,
      authorName: activeBook.author,
      vol: pageData.vol,
      pageNum: pageData.page_num,
      excerpt: rawExcerpt,
    });
    const ok = await copyToClipboard(citation);
    if (ok) toast.success('تم نسخ الاقتباس الموثّق مع الكتاب والجزء والصفحة');
    else toast.error('تعذّر النسخ إلى الحافظة');
  };

  const handleToggleCurrentBookmark = () => {
    if (!activeBook) return;
    const vol = pageData?.vol || '1';
    const pageNum = pageData?.page_num || currentPg;
    const headingLabel = pageData?.headings?.[0] || `ج ${vol} / ص ${pageNum}`;
    const res = toggleBookBookmark({
      book_id: activeBook.bookId,
      title: activeBook.title,
      author: activeBook.author,
      pg: currentPg,
      vol,
      page_num: pageNum,
      label: headingLabel,
    });
    setReadingState(res.state);
    toast.success(res.added ? 'تم حفظ العلامة المرجعية' : 'تمت إزالة العلامة المرجعية');
  };

  const parsedAst = useMemo(() => parseTurathText(pageData?.text || ''), [pageData?.text]);

  // Restore saved scroll_ratio once a resumed page renders, and persist scroll_ratio debounced
  useEffect(() => {
    if (!activeBook || !pageData || loadingPage) return;
    if (pendingScrollRatioRef.current > 0.02) {
      const ratio = pendingScrollRatioRef.current;
      pendingScrollRatioRef.current = 0;
      window.setTimeout(() => {
        const maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        if (maxScroll > 0) {
          window.scrollTo({ top: Math.round(maxScroll * ratio), behavior: 'auto' });
        }
      }, 60);
    }

    let timer: number | null = null;
    const onScroll = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        const ratio = Math.min(1, Math.max(0, window.scrollY / maxScroll));
        upsertBookReadingProgress({
          book_id: activeBook.bookId,
          title: activeBook.title,
          author: activeBook.author,
          last_pg: currentPg,
          last_vol: pageData.vol || '1',
          last_page_num: pageData.page_num || currentPg,
          scroll_ratio: Number(ratio.toFixed(3)),
        });
      }, 300);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener('scroll', onScroll);
    };
  }, [activeBook, currentPg, loadingPage, pageData]);
  const isCurrentBookmarked = Boolean(readingState?.bookmarks?.some((b) => b.pg === currentPg));
  const totalPages = activeBook?.meta?.total_pages || 0;
  const isBookFullOffline = Boolean(activeBook?.meta?.is_full_offline || (activeBook && downloadedMap.has(activeBook.bookId)));

  const filteredHeadings = useMemo(() => {
    const list = activeBook?.meta?.headings || [];
    const q = tocFilter.trim();
    if (!q) return list;
    const normQ = stripTashkeel(q).toLowerCase();
    return list.filter((h) => stripTashkeel(h.title).toLowerCase().includes(normQ));
  }, [activeBook?.meta?.headings, tocFilter]);

  // ===========================================================================
  // VIEW 2: UNIFIED CALM HERITAGE READER
  // ===========================================================================
  if (activeBook) {
    return (
      <div className="flex min-h-dvh flex-col bg-background text-foreground">
        {/* Slim Reader Top Bar (Hidden in Pure Reading Mode) */}
        {!pureReading && (
          <header className="sticky top-0 z-30 border-b border-border bg-card/95 backdrop-blur-md safe-top no-print">
            <div className="mx-auto flex min-h-[54px] max-w-3xl items-center justify-between gap-2 px-2.5 sm:px-4">
              <button
                type="button"
                onClick={() => {
                  downloadAbortRef.current?.abort();
                  setActiveBook(null);
                  void refreshLocalLibraryLists();
                }}
                aria-label="العودة للمكتبة"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-foreground hover:bg-muted cursor-pointer"
              >
                <ArrowRight className="h-5 w-5" />
              </button>

              <div className="min-w-0 flex-1 text-center">
                <h1 className="truncate font-heading text-sm font-bold text-foreground">
                  {activeBook.title}
                </h1>
                <div className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
                  <span dir="ltr" className="tabular-nums font-semibold">
                    ج {pageData?.vol || '1'} / ص {pageData?.page_num || currentPg}
                  </span>
                  {totalPages > 0 && (
                    <span dir="ltr" className="tabular-nums">
                      ({currentPg} / {totalPages})
                    </span>
                  )}
                  {isBookFullOffline && (
                    <span className="inline-flex items-center gap-0.5 text-[var(--ok)] font-bold">
                      <CheckCircle2 className="h-3 w-3" />
                      أوفلاين
                    </span>
                  )}
                </div>
              </div>

              <div className="w-11 shrink-0" aria-hidden="true" />
            </div>
          </header>
        )}

        {/* Pure Reading Mode Floating Exit Button */}
        {pureReading && (
          <button
            type="button"
            onClick={() => setPureReading(false)}
            aria-label="إنهاء وضع القراءة الصافية"
            className="fixed left-3 top-[calc(0.75rem+env(safe-area-inset-top))] z-40 inline-flex h-11 items-center gap-1.5 rounded-full border border-border bg-card/90 px-3.5 text-xs font-bold text-foreground shadow-md backdrop-blur-md cursor-pointer"
          >
            <Minimize2 className="h-4 w-4 text-[var(--g)]" />
            <span>إظهار الأشرطة</span>
          </button>
        )}

        {/* Calm Book Page Area */}
        <div
          ref={readerScrollRef}
          className={`mx-auto w-full max-w-3xl flex-1 px-4 sm:px-7 ${
            pureReading ? 'py-8' : 'pt-4 pb-24'
          }`}
        >
          {/* Single Calm General-Library Notice when book is NOT curated for class */}
          {!pureReading && !activeBook.isCurated && (
            <div className="mb-3 rounded-xl border border-border/80 bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              كتاب من المكتبة التراثية العامة — يُنصح بالرجوع لمعلمك في المسائل الخلافية.
            </div>
          )}

          {/* Active Download Progress Banner */}
          {downloadProgress && (
            <div className="mb-3 rounded-2xl border border-[var(--g)]/35 bg-card p-3 space-y-2 shadow-xs">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-foreground">
                  {downloadProgress.stage === 'saving'
                    ? 'جارٍ الحفظ للقراءة أوفلاين...'
                    : 'جارٍ تنزيل الكتاب...'}
                </span>
                <div className="flex items-center gap-2">
                  <span dir="ltr" className="font-bold tabular-nums text-[var(--g)]">
                    {downloadProgress.percent}%
                  </span>
                  <button
                    type="button"
                    onClick={handleCancelDownload}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-border px-2 text-xs font-bold text-[var(--no)] hover:bg-[var(--nobg)] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>إلغاء</span>
                  </button>
                </div>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-[var(--g)] transition-all duration-200"
                  style={{ width: `${downloadProgress.percent}%` }}
                />
              </div>
            </div>
          )}

          {loadingPage ? (
            <div className="space-y-3 py-4">
              <Skeleton className="h-6 w-2/3 rounded-xl" />
              <Skeleton className="h-4 w-full rounded-lg" />
              <Skeleton className="h-4 w-11/12 rounded-lg" />
              <Skeleton className="h-4 w-full rounded-lg" />
              <Skeleton className="h-4 w-4/5 rounded-lg" />
            </div>
          ) : pageError ? (
            <Card className="mt-4 border-border bg-card">
              <CardContent className="flex flex-col items-center justify-center gap-3 py-10 px-4 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--partbg)] text-[var(--part)]">
                  {typeof navigator !== 'undefined' && !navigator.onLine ? (
                    <WifiOff className="h-6 w-6" />
                  ) : (
                    <AlertCircle className="h-6 w-6" />
                  )}
                </div>
                <p className="max-w-sm text-sm font-semibold text-foreground leading-relaxed">
                  {pageError.msg}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() =>
                      void loadReaderPage(activeBook.bookId, currentPg, activeBook.title, activeBook.author)
                    }
                  >
                    <RefreshCw className="h-4 w-4" />
                    <span>إعادة المحاولة</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void openExternalUrl(pageError.fallbackUrl)}
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>فتح الكتاب على turath.io</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : (
            <article className="rounded-2xl border border-border/70 bg-card px-4 py-5 sm:px-7 sm:py-7 shadow-xs">
              {pageData?.headings && pageData.headings.length > 0 && (
                <div className="mb-3 border-b border-border/60 pb-2 text-xs font-semibold text-muted-foreground">
                  {pageData.headings.join(' › ')}
                </div>
              )}

              {parsedAst.length > 0 ? (
                <div>{renderAstNodes(parsedAst, !showTashkeel)}</div>
              ) : (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  لا يوجد نص في هذه الصفحة.
                </p>
              )}

              <div className="mt-6 flex items-center justify-between border-t border-border/60 pt-3 text-xs text-muted-foreground">
                <span className="truncate">{activeBook.author || activeBook.title}</span>
                <span dir="ltr" className="shrink-0 tabular-nums font-bold">
                  ج {pageData?.vol || '1'} / ص {pageData?.page_num || currentPg}
                </span>
              </div>
            </article>
          )}
        </div>

        {/* Slim 5-Item Bottom Reader Dock (>= 44x44px per item, comfortable on 390px) */}
        {!pureReading && (
          <nav
            aria-label="شريط أدوات القارئ"
            className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur-md safe-bottom no-print"
          >
            <div className="mx-auto grid max-w-3xl grid-cols-5 gap-1 px-1.5 py-1.5">
              {/* 1) السابقة */}
              <button
                type="button"
                disabled={currentPg <= 1 || loadingPage}
                onClick={() => navigateToPage(currentPg - 1)}
                className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-bold text-foreground hover:bg-muted disabled:opacity-35 cursor-pointer"
              >
                <ChevronRight className="h-5 w-5 text-[var(--g)]" />
                <span>السابقة</span>
              </button>

              {/* 2) الفهرس */}
              <button
                type="button"
                onClick={() => setTocOpen(true)}
                className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-bold text-foreground hover:bg-muted cursor-pointer"
              >
                <ListTree className="h-5 w-5 text-[var(--g)]" />
                <span>الفهرس</span>
              </button>

              {/* 3) العلامة المرجعية */}
              <button
                type="button"
                onClick={() => setBookmarksOpen(true)}
                className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-bold text-foreground hover:bg-muted cursor-pointer"
              >
                <Bookmark
                  className={`h-5 w-5 ${
                    isCurrentBookmarked ? 'fill-[var(--gold)] text-[var(--gold)]' : 'text-[var(--g)]'
                  }`}
                />
                <span>العلامة</span>
              </button>

              {/* 4) أدوات القراءة ⋯ */}
              <button
                type="button"
                onClick={() => setToolsOpen(true)}
                className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-bold text-foreground hover:bg-muted cursor-pointer"
              >
                <MoreHorizontal className="h-5 w-5 text-[var(--g)]" />
                <span>أدوات</span>
              </button>

              {/* 5) التالية */}
              <button
                type="button"
                disabled={(totalPages > 0 && currentPg >= totalPages) || loadingPage}
                onClick={() => navigateToPage(currentPg + 1)}
                className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-bold text-foreground hover:bg-muted disabled:opacity-35 cursor-pointer"
              >
                <ChevronLeft className="h-5 w-5 text-[var(--g)]" />
                <span>التالية</span>
              </button>
            </div>
          </nav>
        )}

        {/* TOC Bottom Sheet (الفهرس) */}
        <Dialog open={tocOpen} onOpenChange={setTocOpen}>
          <DialogContent sheet title="فهرس الكتاب">
            <div className="space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  className="pr-9"
                  placeholder="ابحث في عناوين الفهرس..."
                  value={tocFilter}
                  onChange={(e) => setTocFilter(e.target.value)}
                />
              </div>

              {filteredHeadings.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  لا توجد عناوين فهرس مطابقة.
                </p>
              ) : (
                <div className="max-h-[55dvh] space-y-1 overflow-y-auto">
                  {filteredHeadings.slice(0, 250).map((h, idx) => (
                    <button
                      key={`${h.page}-${idx}`}
                      type="button"
                      onClick={() => {
                        setTocOpen(false);
                        navigateToPage(h.page);
                      }}
                      className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-right text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
                      style={{ paddingRight: `${12 + Math.min(3, Math.max(0, h.level - 1)) * 12}px` }}
                    >
                      <span className="truncate">{h.title}</span>
                      <span dir="ltr" className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                        ص {h.page}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>

        {/* Bookmarks Bottom Sheet (العلامة المرجعية) */}
        <Dialog open={bookmarksOpen} onOpenChange={setBookmarksOpen}>
          <DialogContent sheet title="العلامات المرجعية">
            <div className="space-y-3">
              <Button
                type="button"
                variant={isCurrentBookmarked ? 'outline' : 'default'}
                className="w-full"
                onClick={handleToggleCurrentBookmark}
              >
                <Bookmark className={`h-4 w-4 ${isCurrentBookmarked ? 'fill-[var(--gold)] text-[var(--gold)]' : ''}`} />
                <span>
                  {isCurrentBookmarked
                    ? 'إزالة العلامة عن الصفحة الحالية'
                    : `حفظ علامة للصفحة الحالية (ج ${pageData?.vol || '1'} / ص ${pageData?.page_num || currentPg})`}
                </span>
              </Button>

              {!readingState?.bookmarks || readingState.bookmarks.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted-foreground">
                  لم تحفظ علامات مرجعية لهذا الكتاب بعد.
                </p>
              ) : (
                <div className="max-h-[45dvh] divide-y divide-border overflow-y-auto rounded-2xl border border-border bg-card px-3">
                  {readingState.bookmarks.map((bm) => (
                    <button
                      key={bm.pg}
                      type="button"
                      onClick={() => {
                        setBookmarksOpen(false);
                        navigateToPage(bm.pg);
                      }}
                      className="flex min-h-[48px] w-full items-center justify-between gap-2 text-right text-xs font-semibold text-foreground cursor-pointer"
                    >
                      <span className="truncate">{bm.label}</span>
                      <span dir="ltr" className="shrink-0 tabular-nums text-muted-foreground">
                        ج {bm.vol} / ص {bm.page_num}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>

        {/* Reading Tools Bottom Sheet (أدوات القراءة ⋯) */}
        <Dialog open={toolsOpen} onOpenChange={setToolsOpen}>
          <DialogContent sheet title="أدوات القراءة">
            <div className="space-y-3">
              {/* Quick Jump to Page / Volume */}
              <div className="rounded-2xl border border-border bg-card p-3 space-y-2">
                <div className="text-xs font-bold text-foreground">الانتقال السريع</div>
                <div className="flex items-center gap-2">
                  {activeBook.meta && activeBook.meta.volumes.length > 1 && (
                    <SelectNative
                      aria-label="اختر الجزء"
                      className="w-28"
                      value={jumpVolume}
                      onChange={(e) => {
                        const v = e.target.value;
                        setJumpVolume(v);
                        const bounds = activeBook.meta?.volume_bounds?.[v];
                        if (bounds?.[0]) {
                          setToolsOpen(false);
                          navigateToPage(bounds[0]);
                        }
                      }}
                    >
                      {activeBook.meta.volumes.map((v) => (
                        <option key={v} value={v}>
                          الجزء {v}
                        </option>
                      ))}
                    </SelectNative>
                  )}
                  <Input
                    type="number"
                    min={1}
                    max={totalPages || undefined}
                    dir="ltr"
                    className="flex-1 text-right tabular-nums"
                    placeholder="رقم الصفحة"
                    value={jumpPageInput}
                    onChange={(e) => setJumpPageInput(e.target.value)}
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      const n = Number(jumpPageInput);
                      if (!Number.isInteger(n) || n < 1) {
                        toast.error('أدخل رقم صفحة صحيحاً');
                        return;
                      }
                      setToolsOpen(false);
                      navigateToPage(n);
                    }}
                  >
                    انتقال
                  </Button>
                </div>
              </div>

              {/* Compact Reader Tool Rows */}
              <div className="divide-y divide-border/80 rounded-2xl border border-border bg-card px-3">
                {/* Toggle Tashkeel */}
                <div className="flex min-h-[50px] items-center justify-between gap-2">
                  <span className="text-sm font-bold text-foreground">إظهار التشكيل</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={showTashkeel}
                    aria-label="إظهار التشكيل"
                    onClick={() => setShowTashkeel((v) => !v)}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                      showTashkeel ? 'border-[var(--g)] bg-[var(--g)]' : 'border-border bg-muted'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
                        showTashkeel ? '-translate-x-1' : '-translate-x-6'
                      }`}
                    />
                  </button>
                </div>

                {/* Copy Verified Citation */}
                <button
                  type="button"
                  disabled={!pageData}
                  onClick={() => {
                    setToolsOpen(false);
                    void handleCopyVerifiedCitation();
                  }}
                  className="flex min-h-[50px] w-full items-center justify-between gap-2 text-right text-sm font-bold text-foreground disabled:opacity-45 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Copy className="h-4.5 w-4.5 text-[var(--g)]" />
                    <span>نسخ اقتباس موثّق</span>
                  </span>
                </button>

                {/* Pure Reading Mode */}
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    setPureReading(true);
                  }}
                  className="flex min-h-[50px] w-full items-center justify-between gap-2 text-right text-sm font-bold text-foreground cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Maximize2 className="h-4.5 w-4.5 text-[var(--g)]" />
                    <span>وضع القراءة الصافية</span>
                  </span>
                </button>

                {/* Offline Download / Saved Status */}
                {isBookFullOffline ? (
                  <div className="flex min-h-[52px] items-center justify-between gap-2 py-1">
                    <span className="inline-flex items-center gap-2 text-sm font-bold text-[var(--ok)]">
                      <CheckCircle2 className="h-4.5 w-4.5" />
                      <span>محفوظ أوفلاين</span>
                      {activeBook.meta?.byte_size ? (
                        <span dir="ltr" className="text-xs text-muted-foreground tabular-nums">
                          ({formatByteSize(activeBook.meta.byte_size)})
                        </span>
                      ) : null}
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-[var(--no)]"
                      onClick={() => {
                        setToolsOpen(false);
                        if (activeBook.meta) setDeleteOfflineTarget(activeBook.meta);
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                      <span>حذف</span>
                    </Button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={Boolean(downloadProgress)}
                    onClick={() => {
                      setToolsOpen(false);
                      void handleStartOfflineDownload();
                    }}
                    className="flex min-h-[50px] w-full items-center justify-between gap-2 text-right text-sm font-bold text-foreground disabled:opacity-45 cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Download className="h-4.5 w-4.5 text-[var(--g)]" />
                      <span>تنزيل للقراءة أوفلاين</span>
                    </span>
                  </button>
                )}

                {/* Fallback Open on turath.io */}
                <button
                  type="button"
                  onClick={() => {
                    setToolsOpen(false);
                    void openExternalUrl(`https://app.turath.io/book/${activeBook.bookId}`);
                  }}
                  className="flex min-h-[50px] w-full items-center justify-between gap-2 text-right text-sm font-semibold text-muted-foreground cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <ExternalLink className="h-4.5 w-4.5" />
                    <span>فتح الكتاب على turath.io</span>
                  </span>
                </button>
              </div>

              {downloadNotice && (
                <div className="rounded-xl border border-[var(--gold)]/45 bg-[var(--partbg)]/50 px-3 py-2 text-xs text-foreground leading-relaxed">
                  {downloadNotice}
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>

        {/* Confirm Delete Offline Book Modal */}
        <Dialog
          open={Boolean(deleteOfflineTarget)}
          onOpenChange={(v) => !v && !deletingOffline && setDeleteOfflineTarget(null)}
        >
          <DialogContent title="حذف النسخة المحفوظة أوفلاين">
            {deleteOfflineTarget && (
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground leading-relaxed">
                  هل تريد حذف كتاب «<strong className="text-foreground">{deleteOfflineTarget.title}</strong>» من ذاكرة الجهاز لتحرير المساحة؟
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={deletingOffline}
                    onClick={() => setDeleteOfflineTarget(null)}
                  >
                    إلغاء
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={deletingOffline}
                    onClick={() => void handleConfirmDeleteOffline()}
                  >
                    {deletingOffline ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                    <span>حذف</span>
                  </Button>
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  // ===========================================================================
  // VIEW 1: CALM 3-SECTION HERITAGE LIBRARY HOME
  // ===========================================================================
  const primaryCurated = curatedBooks.filter((b) => b.tier === 'primary');
  const supplementaryCurated = curatedBooks.filter((b) => b.tier === 'supplementary');

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <Button type="button" size="sm" variant="outline" onClick={onExitLibrary}>
          <ArrowRight className="h-4 w-4" />
          <span>رجوع</span>
        </Button>
        <div className="flex items-center gap-1.5 font-heading text-sm font-bold text-foreground">
          <Library className="h-4 w-4 text-[var(--g)]" />
          <span>المكتبة التراثية</span>
        </div>
      </div>

      {/* SECTION 1: الكتب المعتمدة لدفعتك */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center justify-between gap-2 text-sm">
            <span>الكتب المعتمدة لدفعتك</span>
            <span className="text-xs font-normal text-muted-foreground">{classNameAr}</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {loadingHome ? (
            <div className="space-y-2">
              <Skeleton className="h-16 w-full rounded-2xl" />
              <Skeleton className="h-16 w-full rounded-2xl" />
            </div>
          ) : curatedBooks.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">
              لم تُعيّن كتب معتمدة لهذه الفرقة بعد.
            </p>
          ) : (
            <div className="space-y-2.5">
              {[...primaryCurated, ...supplementaryCurated].map((book) => {
                const subName = book.subject_id ? subjectNameById.get(book.subject_id) : null;
                const isDl = downloadedMap.has(book.turath_book_id);
                return (
                  <button
                    key={book.id}
                    type="button"
                    onClick={() =>
                      void openBook({
                        bookId: book.turath_book_id,
                        title: book.title,
                        author: book.author,
                      })
                    }
                    className="w-full rounded-2xl border border-border bg-muted/20 p-3.5 text-right hover:border-[var(--g)] transition-colors cursor-pointer space-y-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="font-heading text-sm font-bold text-foreground leading-snug">
                          {book.title}
                        </div>
                        {book.author && (
                          <div className="text-xs text-muted-foreground">{book.author}</div>
                        )}
                      </div>
                      <Badge variant={book.tier === 'primary' ? 'default' : 'gold'} className="shrink-0">
                        {book.tier === 'primary' ? 'رئيسي' : 'إثرائي'}
                      </Badge>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {subName && <Badge variant="muted">{subName}</Badge>}
                      {isDl && (
                        <Badge variant="success">
                          <CheckCircle2 className="h-3 w-3" />
                          <span>محفوظ أوفلاين</span>
                        </Badge>
                      )}
                    </div>

                    {book.director_note && (
                      <p className="text-xs text-[var(--g)] leading-relaxed">{book.director_note}</p>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* SECTION 2: قراءاتي وكتبي المحفوظة (Works 100% Cold Offline) */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">قراءاتي وكتبي المحفوظة</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {/* Downloaded Offline Books */}
          {downloadedBooks.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold text-muted-foreground">
                الكتب المحفوظة بدون إنترنت ({downloadedBooks.length})
              </div>
              {downloadedBooks.map((dl) => (
                <div
                  key={dl.book_id}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-border bg-card p-3"
                >
                  <button
                    type="button"
                    onClick={() =>
                      void openBook({ bookId: dl.book_id, title: dl.title, author: dl.author })
                    }
                    className="min-w-0 flex-1 text-right cursor-pointer"
                  >
                    <div className="truncate font-heading text-sm font-bold text-foreground">
                      {dl.title}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                      {dl.author && <span className="truncate">{dl.author}</span>}
                      <span dir="ltr" className="shrink-0 tabular-nums font-semibold text-[var(--ok)]">
                        {formatByteSize(dl.byte_size)}
                      </span>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteOfflineTarget(dl)}
                    aria-label={`حذف ${dl.title}`}
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[var(--no)] hover:bg-[var(--nobg)] cursor-pointer"
                  >
                    <Trash2 className="h-4.5 w-4.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Recent Books */}
          {recentBooks.length > 0 ? (
            <div className="space-y-2">
              <div className="text-xs font-bold text-muted-foreground">آخر ما قرأت</div>
              <div className="divide-y divide-border/80 rounded-2xl border border-border bg-card px-3">
                {recentBooks.map((rec) => (
                  <button
                    key={rec.book_id}
                    type="button"
                    onClick={() =>
                      void openBook({
                        bookId: rec.book_id,
                        title: rec.title,
                        author: rec.author,
                        startPg: rec.last_pg,
                      })
                    }
                    className="flex min-h-[54px] w-full items-center justify-between gap-2 py-2 text-right cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-heading text-xs font-bold text-foreground">
                        {rec.title}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        <span dir="ltr" className="tabular-nums">
                          ج {rec.last_vol} / ص {rec.last_page_num}
                        </span>
                        {rec.bookmarks.length > 0 && ` • ${rec.bookmarks.length} علامة`}
                      </div>
                    </div>
                    <BookOpen className="h-4 w-4 shrink-0 text-[var(--g)]" />
                  </button>
                ))}
              </div>
            </div>
          ) : downloadedBooks.length === 0 ? (
            <p className="py-3 text-center text-xs text-muted-foreground">
              افتح أي كتاب لحفظ موضع قراءتك أو تنزيله للقراءة بدون إنترنت.
            </p>
          ) : null}
        </CardContent>
      </Card>

      {/* SECTION 3: البحث والقراءة الحرة (Visible ONLY when allow_free_search is enabled) */}
      {allowFreeSearch && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">البحث والقراءة الحرة</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  className="pr-9"
                  placeholder="ابحث في الكتب أو النصوص التراثية..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setSearchMode('books')}
                  className={`min-h-[38px] rounded-lg px-3 text-xs font-bold cursor-pointer ${
                    searchMode === 'books' ? 'bg-[var(--g)] text-[var(--onG)]' : 'text-muted-foreground'
                  }`}
                >
                  في الكتب
                </button>
                <button
                  type="button"
                  onClick={() => setSearchMode('all')}
                  className={`min-h-[38px] rounded-lg px-3 text-xs font-bold cursor-pointer ${
                    searchMode === 'all' ? 'bg-[var(--g)] text-[var(--onG)]' : 'text-muted-foreground'
                  }`}
                >
                  في النصوص
                </button>
              </div>
            </div>

            {searching && (
              <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--g)]" />
                <span>جارٍ البحث...</span>
              </div>
            )}

            {!searching && searchError && (
              <div className="rounded-2xl border border-border bg-muted/30 p-3.5 text-center space-y-2">
                <p className="text-xs font-semibold text-foreground">{searchError.msg}</p>
                {searchError.fallbackUrl && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void openExternalUrl(searchError.fallbackUrl!)}
                  >
                    <ExternalLink className="h-4 w-4" />
                    <span>فتح المكتبة على turath.io</span>
                  </Button>
                )}
              </div>
            )}

            {!searching && !searchError && searchMode === 'books' && searchBooks.length > 0 && (
              <div className="space-y-2">
                {searchBooks.map((bk) => (
                  <button
                    key={bk.book_id}
                    type="button"
                    onClick={() =>
                      void openBook({
                        bookId: bk.book_id,
                        title: bk.book_name,
                        author: bk.author_name,
                        startPg: 1,
                      })
                    }
                    className="flex w-full items-center justify-between gap-2 rounded-2xl border border-border bg-muted/20 p-3 text-right hover:border-[var(--g)] cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-heading text-sm font-bold text-foreground leading-snug">
                        {bk.book_name}
                      </div>
                      <div className="text-xs text-muted-foreground">{bk.author_name || 'مؤلف غير محدد'}</div>
                    </div>
                    <BookOpen className="h-4 w-4 shrink-0 text-[var(--g)]" />
                  </button>
                ))}
              </div>
            )}

            {!searching && !searchError && searchMode === 'all' && searchHits.length > 0 && (
              <div className="space-y-2">
                {searchHits.map((hit, idx) => (
                  <button
                    key={`${hit.book_id}-${hit.page_id}-${idx}`}
                    type="button"
                    onClick={() =>
                      void openBook({
                        bookId: hit.book_id,
                        title: hit.book_name,
                        author: hit.author_name,
                        startPg: hit.page_id,
                      })
                    }
                    className="w-full rounded-2xl border border-border bg-muted/20 p-3 text-right hover:border-[var(--g)] cursor-pointer space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-heading font-bold text-[var(--g)]">{hit.book_name}</span>
                      <span dir="ltr" className="shrink-0 tabular-nums text-muted-foreground">
                        ج {hit.vol} / ص {hit.page}
                      </span>
                    </div>
                    <p
                      className="text-xs text-foreground leading-[1.8] line-clamp-3"
                      style={{ fontFamily: 'var(--font-reading)' }}
                    >
                      {renderInlineNodes(parseTurathSnippet(hit.snip), !showTashkeel)}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Confirm Delete Offline Book Modal (from Home Library list) */}
      <Dialog
        open={Boolean(deleteOfflineTarget)}
        onOpenChange={(v) => !v && !deletingOffline && setDeleteOfflineTarget(null)}
      >
        <DialogContent title="حذف النسخة المحفوظة أوفلاين">
          {deleteOfflineTarget && (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground leading-relaxed">
                هل تريد حذف كتاب «<strong className="text-foreground">{deleteOfflineTarget.title}</strong>» من ذاكرة الجهاز لتحرير المساحة؟
              </p>
              <div className="grid grid-cols-2 gap-3">
                <Button
                  type="button"
                  variant="outline"
                  disabled={deletingOffline}
                  onClick={() => setDeleteOfflineTarget(null)}
                >
                  إلغاء
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={deletingOffline}
                  onClick={() => void handleConfirmDeleteOffline()}
                >
                  {deletingOffline ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                  <span>حذف</span>
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
