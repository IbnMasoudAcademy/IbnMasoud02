import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookMarked,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { callLibrarySearch, callStaffAction, supabase } from '@/lib/supabase';
import { extractTurathBookIdFromInput } from '@/lib/turathParser';
import type {
  ClassRow,
  CuratedBookTier,
  CuratedLibraryBookRow,
  SubjectRow,
} from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input, SelectNative, Textarea } from '@/components/ui/input';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';

interface Props {
  classes: ClassRow[];
  subjects: SubjectRow[];
  onRefreshAll: () => void;
}

interface SearchBookOption {
  book_id: string;
  book_name: string;
  author_name: string;
}

interface AssignFormState {
  id?: string;
  turath_book_id: string;
  title: string;
  author: string;
  class_id: string;
  subject_id: string;
  tier: CuratedBookTier;
  director_note: string;
  sort_order: number;
}

export function HeritageLibraryAdminPanel({ classes, subjects, onRefreshAll }: Props) {
  const [selectedClassId, setSelectedClassId] = useState<string>(classes[0]?.class_id || 'prep');
  const [freeSearchMap, setFreeSearchMap] = useState<Record<string, boolean>>(() => {
    const m: Record<string, boolean> = {};
    classes.forEach((c) => {
      m[c.class_id] = c.allow_free_search !== false;
    });
    return m;
  });
  const [savingFreeSearch, setSavingFreeSearch] = useState(false);

  const [curatedBooks, setCuratedBooks] = useState<CuratedLibraryBookRow[]>([]);
  const [loadingCurated, setLoadingCurated] = useState(true);

  // Live search or direct turath.io URL / numeric ID lookup
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchBookOption[]>([]);
  const [searchHint, setSearchHint] = useState('');

  // Assign / Edit Modal
  const [formState, setFormState] = useState<AssignFormState | null>(null);
  const [savingBook, setSavingBook] = useState(false);

  // Explicit delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<CuratedLibraryBookRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [reorderingId, setReorderingId] = useState<string | null>(null);

  useEffect(() => {
    setFreeSearchMap((prev) => {
      const next = { ...prev };
      classes.forEach((c) => {
        if (c.allow_free_search !== undefined) next[c.class_id] = c.allow_free_search !== false;
        else if (next[c.class_id] === undefined) next[c.class_id] = true;
      });
      return next;
    });
  }, [classes]);

  useEffect(() => {
    if (classes.length > 0 && !classes.some((c) => c.class_id === selectedClassId)) {
      setSelectedClassId(classes[0].class_id);
    }
  }, [classes, selectedClassId]);

  const loadCuratedForClass = useCallback(async () => {
    if (!selectedClassId) return;
    setLoadingCurated(true);
    try {
      const { data, error } = await supabase
        .from('curated_library_books')
        .select('*')
        .eq('class_id', selectedClassId)
        .order('tier', { ascending: true })
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true });
      if (error) throw error;
      setCuratedBooks((data || []) as CuratedLibraryBookRow[]);
    } catch {
      toast.error('تعذّر تحميل الكتب المعتمدة لهذه الفرقة');
    } finally {
      setLoadingCurated(false);
    }
  }, [selectedClassId]);

  useEffect(() => {
    void loadCuratedForClass();
  }, [loadCuratedForClass]);

  // Debounced search (400ms) supporting BOTH book title search AND pasted turath.io URL / numeric ID
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setSearchResults([]);
      setSearchHint('');
      setSearching(false);
      return;
    }

    const extractedId = extractTurathBookIdFromInput(trimmed);
    if (!extractedId && trimmed.length < 2) {
      setSearchResults([]);
      setSearchHint('');
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchHint('');
      try {
        if (extractedId) {
          const res = await callLibrarySearch<{
            meta?: { id: string; name: string; author_name: string };
          }>({ action: 'book', book_id: extractedId });
          if (cancelled) return;
          if (!res.ok || !res.meta) {
            setSearchResults([]);
            setSearchHint(res.msg || 'لم يُعثر على كتاب بهذا المعرّف');
            return;
          }
          setSearchResults([
            {
              book_id: res.meta.id,
              book_name: res.meta.name,
              author_name: res.meta.author_name || '',
            },
          ]);
        } else {
          const res = await callLibrarySearch<{
            books?: SearchBookOption[];
          }>({ action: 'search', q: trimmed, mode: 'books', page: 1 });
          if (cancelled) return;
          if (!res.ok) {
            setSearchResults([]);
            setSearchHint(res.msg || 'تعذّر البحث في المكتبة التراثية حالياً');
            return;
          }
          const list = Array.isArray(res.books) ? res.books : [];
          setSearchResults(list);
          if (list.length === 0) setSearchHint('لا توجد نتائج مطابقة لهذا البحث');
        }
      } catch {
        if (!cancelled) {
          setSearchResults([]);
          setSearchHint('تعذّر الاتصال بالمكتبة التراثية حالياً');
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 400);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const classSubjects = useMemo(
    () => subjects.filter((s) => s.class_id === (formState?.class_id || selectedClassId)),
    [formState?.class_id, selectedClassId, subjects]
  );

  const primaryBooks = useMemo(
    () => curatedBooks.filter((b) => b.tier === 'primary').sort((a, b) => a.sort_order - b.sort_order),
    [curatedBooks]
  );

  const supplementaryBooks = useMemo(
    () => curatedBooks.filter((b) => b.tier === 'supplementary').sort((a, b) => a.sort_order - b.sort_order),
    [curatedBooks]
  );

  const allowFreeSearch = freeSearchMap[selectedClassId] !== false;

  const handleToggleFreeSearch = async () => {
    const nextVal = !allowFreeSearch;
    setSavingFreeSearch(true);
    try {
      const res = await callStaffAction({
        action: 'set_class_free_search',
        class_id: selectedClassId,
        allow_free_search: nextVal,
      });
      if (!res.ok) {
        toast.error(res.msg || 'تعذّر تحديث إعداد البحث الحر');
        return;
      }
      setFreeSearchMap((prev) => ({ ...prev, [selectedClassId]: nextVal }));
      toast.success(
        nextVal
          ? 'تم إتاحة البحث والقراءة الحرة لطلاب هذه الفرقة'
          : 'تم قصر المكتبة على الكتب المعتمدة فقط لهذه الفرقة'
      );
      onRefreshAll();
    } catch {
      toast.error('تعذّر الاتصال بالخادم');
    } finally {
      setSavingFreeSearch(false);
    }
  };

  const openAssignNew = (book: SearchBookOption) => {
    const existing = curatedBooks.find((b) => b.turath_book_id === book.book_id);
    if (existing) {
      openEditBook(existing);
      return;
    }
    const nextSort =
      curatedBooks.length > 0 ? Math.max(...curatedBooks.map((b) => b.sort_order)) + 1 : 1;
    setFormState({
      turath_book_id: book.book_id,
      title: book.book_name,
      author: book.author_name,
      class_id: selectedClassId,
      subject_id: '',
      tier: 'primary',
      director_note: '',
      sort_order: nextSort,
    });
  };

  const openEditBook = (row: CuratedLibraryBookRow) => {
    setFormState({
      id: row.id,
      turath_book_id: row.turath_book_id,
      title: row.title,
      author: row.author,
      class_id: row.class_id,
      subject_id: row.subject_id || '',
      tier: row.tier,
      director_note: row.director_note || '',
      sort_order: row.sort_order,
    });
  };

  const handleSaveBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState) return;
    setSavingBook(true);
    try {
      const res = await callStaffAction<{ book?: CuratedLibraryBookRow }>({
        action: 'upsert_curated_book',
        book: {
          id: formState.id,
          turath_book_id: formState.turath_book_id,
          title: formState.title.trim(),
          author: formState.author.trim(),
          class_id: formState.class_id,
          subject_id: formState.subject_id || null,
          tier: formState.tier,
          director_note: formState.director_note.trim(),
          sort_order: formState.sort_order,
        },
      });
      if (!res.ok) {
        toast.error(res.msg || 'تعذّر حفظ الكتاب');
        return;
      }
      toast.success(formState.id ? 'تم تحديث بيانات الكتاب بنجاح' : 'تم تعيين الكتاب للفرقة بنجاح');
      setFormState(null);
      await loadCuratedForClass();
    } catch {
      toast.error('تعذّر الاتصال بالخادم');
    } finally {
      setSavingBook(false);
    }
  };

  const handleMoveOrder = async (tierList: CuratedLibraryBookRow[], idx: number, dir: -1 | 1) => {
    const swapIdx = idx + dir;
    if (swapIdx < 0 || swapIdx >= tierList.length) return;
    const current = tierList[idx];
    const neighbor = tierList[swapIdx];
    const curOrder = current.sort_order === neighbor.sort_order ? idx : current.sort_order;
    const nebOrder = current.sort_order === neighbor.sort_order ? swapIdx : neighbor.sort_order;

    setReorderingId(current.id);
    try {
      const [r1, r2] = await Promise.all([
        callStaffAction({
          action: 'upsert_curated_book',
          book: { ...current, sort_order: nebOrder },
        }),
        callStaffAction({
          action: 'upsert_curated_book',
          book: { ...neighbor, sort_order: curOrder },
        }),
      ]);
      if (!r1.ok || !r2.ok) {
        toast.error('تعذّر تحديث الترتيب');
        return;
      }
      await loadCuratedForClass();
    } catch {
      toast.error('تعذّر الاتصال بالخادم');
    } finally {
      setReorderingId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await callStaffAction({
        action: 'delete_curated_book',
        id: deleteTarget.id,
      });
      if (!res.ok) {
        toast.error(res.msg || 'تعذّرت إزالة الكتاب');
        return;
      }
      toast.success(`تمت إزالة «${deleteTarget.title}» من الفرقة`);
      setDeleteTarget(null);
      await loadCuratedForClass();
    } catch {
      toast.error('تعذّر الاتصال بالخادم');
    } finally {
      setDeleting(false);
    }
  };

  const subjectNameById = useMemo(
    () => new Map(subjects.map((s) => [s.subject_id, s.short_name || s.name])),
    [subjects]
  );

  const renderBookGroup = (title: string, tierList: CuratedLibraryBookRow[], isPrimary: boolean) => (
    <div className="space-y-2">
      <div className="flex items-center justify-between px-1">
        <span className="font-heading text-xs font-bold text-foreground">
          {title} ({tierList.length})
        </span>
      </div>

      {tierList.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/20 px-3 py-4 text-center text-xs text-muted-foreground">
          لا توجد كتب مضافة في هذا القسم لهذه الفرقة بعد.
        </div>
      ) : (
        <div className="space-y-2">
          {tierList.map((book, idx) => {
            const subName = book.subject_id ? subjectNameById.get(book.subject_id) : null;
            return (
              <div
                key={book.id}
                className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-border bg-card p-3"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-heading text-sm font-bold text-foreground leading-snug">
                      {book.title}
                    </span>
                    <Badge variant={isPrimary ? 'default' : 'gold'}>
                      {isPrimary ? 'كتاب رئيسي' : 'مرجع إثرائي'}
                    </Badge>
                    {subName && <Badge variant="muted">{subName}</Badge>}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {book.author || 'مؤلف غير محدد'} • <span dir="ltr" className="tabular-nums">#{book.turath_book_id}</span>
                  </div>
                  {book.director_note && (
                    <p className="text-xs text-[var(--g)] leading-relaxed">{book.director_note}</p>
                  )}
                </div>

                {/* WCAG 2.5.7 Touch-friendly reorder + edit + delete (>= 44x44px) */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={idx === 0 || reorderingId !== null}
                    onClick={() => void handleMoveOrder(tierList, idx, -1)}
                    aria-label={`رفع ترتيب ${book.title}`}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-muted/40 text-foreground hover:bg-muted disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === tierList.length - 1 || reorderingId !== null}
                    onClick={() => void handleMoveOrder(tierList, idx, 1)}
                    aria-label={`خفض ترتيب ${book.title}`}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-muted/40 text-foreground hover:bg-muted disabled:opacity-40 cursor-pointer"
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditBook(book)}
                    aria-label={`تعديل ${book.title}`}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-card text-foreground hover:border-[var(--g)] cursor-pointer"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(book)}
                    aria-label={`إزالة ${book.title}`}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-card text-[var(--no)] hover:bg-[var(--nobg)] cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      {/* 1) Class Selector + Free Search Toggle */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <BookMarked className="h-4 w-4 text-[var(--g)]" />
            <span>المكتبة التراثية للدفعات</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {classes.map((c) => (
              <Button
                key={c.class_id}
                type="button"
                size="sm"
                variant={selectedClassId === c.class_id ? 'default' : 'outline'}
                onClick={() => setSelectedClassId(c.class_id)}
              >
                {c.name}
              </Button>
            ))}
          </div>

          <div className="flex min-h-[54px] items-center justify-between gap-3 rounded-2xl border border-border bg-muted/30 px-3.5 py-2.5">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="font-heading text-sm font-bold text-foreground">
                إتاحة البحث والقراءة الحرة للطلاب
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {allowFreeSearch
                  ? 'مفعّل: يقرأ الطلاب الكتب المعتمدة ويمكنهم البحث الحر في المكتبة التراثية.'
                  : 'مغلق: يقتصر الوصول في هذه الفرقة على الكتب المعتمدة فقط.'}
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={allowFreeSearch}
              aria-label="إتاحة البحث والقراءة الحرة للطلاب"
              disabled={savingFreeSearch}
              onClick={() => void handleToggleFreeSearch()}
              className={`relative inline-flex h-8 w-14 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
                allowFreeSearch ? 'border-[var(--g)] bg-[var(--g)]' : 'border-border bg-muted'
              }`}
            >
              <span
                className={`inline-block h-6 w-6 rounded-full bg-white shadow-xs transition-transform ${
                  allowFreeSearch ? '-translate-x-1' : '-translate-x-7'
                }`}
              />
            </button>
          </div>
        </CardContent>
      </Card>

      {/* 2) Search Heritage Library OR Paste Direct turath.io Link / Book ID */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">إضافة كتاب من المكتبة التراثية</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pr-9"
              placeholder="ابحث باسم الكتاب أو الصق رابط app.turath.io/book/... أو رقم الكتاب"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Link2 className="h-3.5 w-3.5 shrink-0 text-[var(--g)]" />
            <span>يدعم البحث بالاسم أو لصق رابط كتاب من تراث أو معرّفه الرقمي مباشرة.</span>
          </div>

          {searching && (
            <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--g)]" />
              <span>جارٍ البحث في المكتبة التراثية...</span>
            </div>
          )}

          {!searching && searchHint && (
            <p className="text-xs text-muted-foreground py-1">{searchHint}</p>
          )}

          {!searching && searchResults.length > 0 && (
            <div className="space-y-2 max-h-72 overflow-y-auto pt-1">
              {searchResults.map((item) => {
                const alreadyAssigned = curatedBooks.some((c) => c.turath_book_id === item.book_id);
                return (
                  <div
                    key={item.book_id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-muted/25 p-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-heading text-sm font-bold text-foreground leading-snug">
                        {item.book_name}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {item.author_name || 'مؤلف غير محدد'} •{' '}
                        <span dir="ltr" className="tabular-nums">#{item.book_id}</span>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={alreadyAssigned ? 'outline' : 'default'}
                      onClick={() => openAssignNew(item)}
                    >
                      <Plus className="h-4 w-4" />
                      <span>{alreadyAssigned ? 'تعديل التعيين' : 'تعيين للدفعة'}</span>
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 3) Current Curated Books for Selected Class */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">
            الكتب المعتمدة حالياً ({curatedBooks.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {loadingCurated ? (
            <div className="space-y-2">
              <Skeleton className="h-16 w-full rounded-2xl" />
              <Skeleton className="h-16 w-full rounded-2xl" />
            </div>
          ) : (
            <>
              {renderBookGroup('الكتب الرئيسية', primaryBooks, true)}
              {renderBookGroup('المراجع الإثرائية', supplementaryBooks, false)}
            </>
          )}
        </CardContent>
      </Card>

      {/* Compact Assign / Edit Modal */}
      <Dialog open={Boolean(formState)} onOpenChange={(v) => !v && !savingBook && setFormState(null)}>
        <DialogContent
          sheet
          title={formState?.id ? 'تعديل كتاب معتمد' : 'تعيين كتاب للدفعة'}
        >
          {formState && (
            <form onSubmit={handleSaveBook} className="space-y-3">
              <div className="rounded-xl bg-muted/40 px-3 py-2 text-xs">
                <div className="font-heading font-bold text-foreground">{formState.title}</div>
                <div className="text-muted-foreground">
                  {formState.author || 'مؤلف غير محدد'} •{' '}
                  <span dir="ltr" className="tabular-nums">#{formState.turath_book_id}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-semibold">الفرقة الدراسية</label>
                  <SelectNative
                    value={formState.class_id}
                    onChange={(e) =>
                      setFormState((prev) =>
                        prev ? { ...prev, class_id: e.target.value, subject_id: '' } : prev
                      )
                    }
                  >
                    {classes.map((c) => (
                      <option key={c.class_id} value={c.class_id}>
                        {c.name}
                      </option>
                    ))}
                  </SelectNative>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold">المادة (اختياري)</label>
                  <SelectNative
                    value={formState.subject_id}
                    onChange={(e) =>
                      setFormState((prev) => (prev ? { ...prev, subject_id: e.target.value } : prev))
                    }
                  >
                    <option value="">عام للفرقة</option>
                    {classSubjects.map((s) => (
                      <option key={s.subject_id} value={s.subject_id}>
                        {s.short_name || s.name}
                      </option>
                    ))}
                  </SelectNative>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-xs font-semibold">التصنيف</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        ['primary', 'كتاب رئيسي'],
                        ['supplementary', 'مرجع إثرائي'],
                      ] as const
                    ).map(([tierVal, label]) => (
                      <button
                        key={tierVal}
                        type="button"
                        onClick={() =>
                          setFormState((prev) => (prev ? { ...prev, tier: tierVal } : prev))
                        }
                        className={`min-h-[44px] rounded-xl border px-2 text-xs font-bold cursor-pointer ${
                          formState.tier === tierVal
                            ? 'border-[var(--g)] bg-[var(--g)] text-[var(--onG)]'
                            : 'border-border bg-card text-foreground'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold">ترتيب العرض</label>
                  <Input
                    type="number"
                    dir="ltr"
                    className="text-right tabular-nums"
                    value={String(formState.sort_order)}
                    onChange={(e) =>
                      setFormState((prev) =>
                        prev ? { ...prev, sort_order: Number(e.target.value) || 0 } : prev
                      )
                    }
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold">ملاحظة قصيرة للطلاب (اختياري)</label>
                <Textarea
                  rows={2}
                  maxLength={300}
                  value={formState.director_note}
                  onChange={(e) =>
                    setFormState((prev) => (prev ? { ...prev, director_note: e.target.value } : prev))
                  }
                  placeholder="مثال: الكتاب المعتمد لشرح الفصل الأول"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  disabled={savingBook}
                  onClick={() => setFormState(null)}
                >
                  إلغاء
                </Button>
                <Button type="submit" disabled={savingBook}>
                  {savingBook ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  <span>حفظ التعيين</span>
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Explicit Delete Confirmation Dialog (names the book) */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(v) => !v && !deleting && setDeleteTarget(null)}>
        <DialogContent title="تأكيد إزالة الكتاب من الفرقة">
          {deleteTarget && (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground leading-relaxed">
                هل تريد إزالة كتاب «<strong className="text-foreground">{deleteTarget.title}</strong>» من قائمة الكتب المعتمدة لهذه الفرقة؟
              </p>
              <div className="grid grid-cols-2 gap-3">
                <Button
                  type="button"
                  variant="outline"
                  disabled={deleting}
                  onClick={() => setDeleteTarget(null)}
                >
                  إلغاء
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={deleting}
                  onClick={() => void confirmDelete()}
                >
                  {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                  <span>إزالة الكتاب</span>
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
