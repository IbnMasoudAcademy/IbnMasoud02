import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeftRight,
  BookOpen,
  BookText,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  EyeOff,
  ListTree,
  Maximize2,
  Minimize2,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  filterInteractiveUnitsByUnlockedLessons,
  getCompletedUnits,
  getReaderScrollPos,
  saveReaderScrollPos,
  stripArabicTashkeel,
  toggleCompletedUnit,
  type InteractiveAlam,
  type InteractiveGharib,
  type InteractiveLessonPack,
  type InteractiveTerm,
  type InteractiveUnit,
  type ParagraphBlock,
  type RichBlock,
} from '@/lib/interactiveLessons';
import { MindMapViewer } from '@/components/shared/MindMapViewer';
import { TasmeePanel } from '@/components/student/TasmeePanel';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

type EnrichmentKind = 'intro' | 'gharib' | 'terms' | 'masail' | 'alam' | 'fawaid';

type SheetPayload =
  | { kind: 'term'; term: InteractiveTerm }
  | { kind: 'alam'; alam: InteractiveAlam }
  | { kind: 'gharib'; item: InteractiveGharib }
  | { kind: 'footnote'; num: number; text: string };

interface InteractiveLessonReaderProps {
  pack: InteractiveLessonPack;
  subjectId: string;
  unlockedLessonNos: Iterable<number>;
  lessonNo?: number;
  showTashkeel?: boolean;
  isStaff?: boolean;
  onUnitCompleted?: (unitId: string) => void;
}

function normalizeArabicForSearch(raw: string): string {
  return stripArabicTashkeel(raw)
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function stripInlineMarkup(text: string): string {
  return text
    .replace(/\[\[(?:#|@)?[^\]|]+\|([^\]]+)\]\]/g, '$1')
    .replace(/\^\d+/g, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1');
}

function renderRichBlocks(blocks: RichBlock[], showTashkeel: boolean): ReactNode {
  const fmt = (s: string) => (showTashkeel ? s : stripArabicTashkeel(s));
  return (
    <div className="space-y-2 text-sm leading-relaxed text-foreground">
      {blocks.map((blk, i) =>
        blk.kind === 'list' ? (
          <ul key={i} className="space-y-1.5 pr-4 list-disc">
            {blk.items.map((item, j) => (
              <li key={j}>
                {item.lead && <strong className="font-bold text-[var(--g)]">{fmt(item.lead)} </strong>}
                <span>{fmt(item.text)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <div key={i} className="space-y-1">
            {blk.items.map((item, j) => (
              <p key={j}>
                {item.lead && <strong className="font-bold text-[var(--g)]">{fmt(item.lead)} </strong>}
                <span>{fmt(item.text)}</span>
              </p>
            ))}
          </div>
        )
      )}
    </div>
  );
}

export function InteractiveLessonReader({
  pack,
  subjectId,
  unlockedLessonNos,
  lessonNo,
  showTashkeel = true,
  isStaff = false,
  onUnitCompleted,
}: InteractiveLessonReaderProps) {
  const unlockedUnits = useMemo(() => {
    const allUnlocked = filterInteractiveUnitsByUnlockedLessons(pack, unlockedLessonNos);
    if (!lessonNo) return allUnlocked;
    return allUnlocked.filter((u) => u.lesson_no === lessonNo);
  }, [pack, unlockedLessonNos, lessonNo]);

  const [activeUnitId, setActiveUnitId] = useState<string>(() => unlockedUnits[0]?.id || '');
  const [matnOnly, setMatnOnly] = useState(false);
  const [blurPeek, setBlurPeek] = useState(false);
  const [pureReading, setPureReading] = useState(false);

  // Bottom Sheets (STRICT VISUAL CALM: never stacked above book text; open ONLY on explicit tap)
  const [tocOpen, setTocOpen] = useState(false);
  const [tasmeeOpen, setTasmeeOpen] = useState(false);
  const [enrichmentOpen, setEnrichmentOpen] = useState(false);
  const [enrichmentTab, setEnrichmentTab] = useState<EnrichmentKind>('terms');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [sheet, setSheet] = useState<SheetPayload | null>(null);

  const [peekedKeys, setPeekedKeys] = useState<Set<string>>(() => new Set());
  const [openSimplify, setOpenSimplify] = useState<Set<string>>(() => new Set());
  const [hideGharibMeanings, setHideGharibMeanings] = useState(false);
  const [revealedGharib, setRevealedGharib] = useState<Set<string>>(() => new Set());
  const [completedUnits, setCompletedUnits] = useState<Set<string>>(() => getCompletedUnits(subjectId));

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollSaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (unlockedUnits.length === 0) {
      setActiveUnitId('');
      return;
    }
    if (!unlockedUnits.some((u) => u.id === activeUnitId)) {
      setActiveUnitId(unlockedUnits[0].id);
    }
  }, [unlockedUnits, activeUnitId]);

  // Restore saved scroll position per unit
  useEffect(() => {
    if (!activeUnitId) return;
    const savedY = getReaderScrollPos(subjectId, activeUnitId);
    if (savedY <= 0) return;
    const id = window.setTimeout(() => {
      if (pureReading && scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop = savedY;
      } else {
        window.scrollTo({ top: savedY, behavior: 'auto' });
      }
    }, 60);
    return () => window.clearTimeout(id);
  }, [subjectId, activeUnitId, pureReading]);

  // Save scroll position smoothly
  useEffect(() => {
    if (!activeUnitId) return;
    const handleScroll = () => {
      if (scrollSaveTimerRef.current) window.clearTimeout(scrollSaveTimerRef.current);
      scrollSaveTimerRef.current = window.setTimeout(() => {
        const y =
          pureReading && scrollContainerRef.current
            ? scrollContainerRef.current.scrollTop
            : window.scrollY;
        saveReaderScrollPos(subjectId, activeUnitId, y);
      }, 250);
    };

    const target: EventTarget =
      pureReading && scrollContainerRef.current ? scrollContainerRef.current : window;
    target.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      target.removeEventListener('scroll', handleScroll);
      if (scrollSaveTimerRef.current) window.clearTimeout(scrollSaveTimerRef.current);
    };
  }, [subjectId, activeUnitId, pureReading]);

  const activeUnitIndex = useMemo(
    () => Math.max(0, unlockedUnits.findIndex((u) => u.id === activeUnitId)),
    [unlockedUnits, activeUnitId]
  );

  const activeUnit: InteractiveUnit | undefined = unlockedUnits[activeUnitIndex] || unlockedUnits[0];

  // O(1) Tap-Word lookup maps
  const termsById = useMemo(() => new Map(pack.terms.map((t) => [t.id, t])), [pack.terms]);
  const alamById = useMemo(() => new Map(pack.alam.map((a) => [a.id, a])), [pack.alam]);
  const gharibByKey = useMemo(() => new Map(pack.gharib.map((g) => [g.k, g])), [pack.gharib]);
  const treesById = useMemo(() => new Map(pack.trees.map((t) => [t.id, t])), [pack.trees]);

  // Scope enrichments strictly to unlocked units
  const unlockedUnitIds = useMemo(() => new Set(unlockedUnits.map((u) => u.id)), [unlockedUnits]);
  const unlockedLessonsSet = useMemo(() => new Set(unlockedUnits.map((u) => u.lesson_no)), [unlockedUnits]);

  const scopedGharib = useMemo(
    () =>
      pack.gharib.filter(
        (g) =>
          (!g.unit && !g.lesson_no) ||
          (g.unit && unlockedUnitIds.has(g.unit)) ||
          (g.lesson_no && unlockedLessonsSet.has(g.lesson_no))
      ),
    [pack.gharib, unlockedUnitIds, unlockedLessonsSet]
  );

  const scopedMasail = useMemo(
    () =>
      pack.masail.filter(
        (m) =>
          (!m.unit && !m.lesson_no) ||
          (m.unit && unlockedUnitIds.has(m.unit)) ||
          (m.lesson_no && unlockedLessonsSet.has(m.lesson_no))
      ),
    [pack.masail, unlockedUnitIds, unlockedLessonsSet]
  );

  const availableEnrichments = useMemo(() => {
    const list: { key: EnrichmentKind; label: string }[] = [];
    if (pack.intro.length > 0) list.push({ key: 'intro', label: 'مقدمة' });
    if (scopedGharib.length > 0) list.push({ key: 'gharib', label: pack.labels?.gharib || 'الغريب' });
    if (pack.terms.length > 0) list.push({ key: 'terms', label: 'المصطلحات' });
    if (scopedMasail.length > 0) list.push({ key: 'masail', label: pack.labels?.masail || 'المسائل' });
    if (pack.alam.length > 0) list.push({ key: 'alam', label: 'الأعلام' });
    if (pack.fawaid.length > 0) list.push({ key: 'fawaid', label: pack.labels?.fawaid || 'الفوائد' });
    return list;
  }, [pack, scopedGharib.length, scopedMasail.length]);

  // Ensure enrichmentTab always points to a non-empty tab
  useEffect(() => {
    if (availableEnrichments.length > 0 && !availableEnrichments.some((e) => e.key === enrichmentTab)) {
      setEnrichmentTab(availableEnrichments[0].key);
    }
  }, [availableEnrichments, enrichmentTab]);

  // Local within-lesson search (tashkeel-insensitive across unlocked units of this lesson ONLY)
  const searchResults = useMemo(() => {
    const q = normalizeArabicForSearch(searchQuery);
    if (q.length < 2) return [];
    const hits: { unitId: string; unitTitle: string; segId: string; heading: string; snippet: string }[] = [];
    for (const u of unlockedUnits) {
      for (const seg of u.segs) {
        const plainParts: string[] = [seg.heading];
        for (const blk of seg.blocks) {
          if (blk.kind === 'm' || blk.kind === 's' || blk.kind === 'h') {
            plainParts.push(stripInlineMarkup(blk.text));
          } else if (blk.kind === 'r') {
            plainParts.push(stripInlineMarkup(blk.hadith));
          } else if (blk.kind === 'd') {
            plainParts.push(blk.title, ...blk.chips.map((c) => `${c.label} ${c.explain}`));
          }
        }
        const combined = plainParts.filter(Boolean).join(' — ');
        const norm = normalizeArabicForSearch(combined);
        const pos = norm.indexOf(q);
        if (pos >= 0) {
          const start = Math.max(0, pos - 30);
          const snippet = combined.slice(start, start + 110).trim();
          hits.push({
            unitId: u.id,
            unitTitle: u.title,
            segId: seg.id,
            heading: seg.heading || u.title,
            snippet,
          });
          if (hits.length >= 25) return hits;
        }
      }
    }
    return hits;
  }, [searchQuery, unlockedUnits]);

  const fmt = (raw: string) => (showTashkeel ? raw : stripArabicTashkeel(raw));

  const togglePeek = (key: string) => {
    setPeekedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  /**
   * Pure React JSX inline parser (no raw HTML injection).
   */
  const renderInlineTokens = (text: string, footnotes: string[], scopeKey: string): ReactNode => {
    const display = fmt(text);
    const tokenRe =
      /(\[\[(?:#|@)?[^\]|]+\|[^\]]+\]\]|\^\d+|﴿[^﴿﴾]+﴾|«[^«»]+»|\*\*[^*]+\*\*)/g;
    const parts = display.split(tokenRe);

    return parts.map((part, idx) => {
      if (!part) return null;

      if (part.startsWith('[[') && part.endsWith(']]')) {
        const inner = part.slice(2, -2);
        const pipe = inner.indexOf('|');
        if (pipe > 0) {
          const rawKey = inner.slice(0, pipe).trim();
          const label = inner.slice(pipe + 1).trim();

          if (rawKey.startsWith('#')) {
            const term = termsById.get(rawKey.slice(1));
            if (term) {
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSheet({ kind: 'term', term })}
                  className="mx-0.5 inline rounded border-b border-dashed border-[var(--g)]/75 px-0.5 font-semibold text-[var(--g)] hover:bg-[var(--g)]/10 transition-colors cursor-pointer"
                >
                  {label}
                </button>
              );
            }
          } else if (rawKey.startsWith('@')) {
            const alam = alamById.get(rawKey.slice(1));
            if (alam) {
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSheet({ kind: 'alam', alam })}
                  className="mx-0.5 inline rounded border-b border-dashed border-[var(--gold)]/80 px-0.5 font-semibold text-[var(--part)] hover:bg-[var(--partbg)]/60 transition-colors cursor-pointer"
                >
                  {label}
                </button>
              );
            }
          } else {
            const gItem = gharibByKey.get(rawKey);
            if (gItem) {
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSheet({ kind: 'gharib', item: gItem })}
                  className="mx-0.5 inline rounded border-b border-dotted border-amber-600/70 px-0.5 font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-500/12 transition-colors cursor-pointer"
                >
                  {label}
                </button>
              );
            }
          }
          return <span key={idx}>{label}</span>;
        }
      }

      if (/^\^\d+$/.test(part)) {
        const num = Number(part.slice(1));
        const fnText = footnotes[num - 1];
        if (fnText) {
          return (
            <button
              key={idx}
              type="button"
              onClick={() => setSheet({ kind: 'footnote', num, text: fnText })}
              aria-label={`الحاشية ${num}`}
              className="mx-0.5 inline-flex h-4.5 min-w-[18px] -translate-y-1 items-center justify-center rounded-full bg-[var(--gold)]/20 px-1 text-[10px] font-bold text-[var(--part)] hover:bg-[var(--gold)]/35 cursor-pointer"
            >
              {num}
            </button>
          );
        }
        return null;
      }

      if (part.startsWith('﴿') && part.endsWith('﴾')) {
        const pKey = `${scopeKey}:q:${idx}`;
        const isBlurred = blurPeek && !peekedKeys.has(pKey);
        return (
          <span
            key={idx}
            onClick={() => blurPeek && togglePeek(pKey)}
            className={`mx-0.5 inline rounded px-0.5 font-semibold text-[var(--g)] ${
              isBlurred
                ? 'blur-[5px] select-none bg-[var(--g)]/12 cursor-pointer'
                : blurPeek
                ? 'bg-[var(--g)]/8 cursor-pointer'
                : ''
            }`}
            title={isBlurred ? 'اضغط للكشف' : undefined}
          >
            {part}
          </span>
        );
      }

      if (part.startsWith('«') && part.endsWith('»')) {
        const pKey = `${scopeKey}:h:${idx}`;
        const isBlurred = blurPeek && !peekedKeys.has(pKey);
        return (
          <span
            key={idx}
            onClick={() => blurPeek && togglePeek(pKey)}
            className={`mx-0.5 inline rounded px-0.5 font-semibold text-[var(--part)] ${
              isBlurred
                ? 'blur-[5px] select-none bg-[var(--partbg)] cursor-pointer'
                : blurPeek
                ? 'bg-[var(--partbg)]/55 cursor-pointer'
                : ''
            }`}
            title={isBlurred ? 'اضغط للكشف' : undefined}
          >
            {part}
          </span>
        );
      }

      if (part.startsWith('**') && part.endsWith('**')) {
        return (
          <strong key={idx} className="font-bold text-foreground">
            {part.slice(2, -2)}
          </strong>
        );
      }

      return <span key={idx}>{part}</span>;
    });
  };

  const renderBlock = (blk: ParagraphBlock, idx: number, segId: string, footnotes: string[]): ReactNode => {
    if (blk.kind === 'br') return <div key={idx} className="h-2" />;
    if (blk.kind === 's' && matnOnly) return null;

    if (blk.kind === 'h') {
      return (
        <h5 key={idx} className="pt-3 font-heading text-sm font-bold text-[var(--g)]">
          {renderInlineTokens(blk.text, footnotes, `${segId}:${idx}`)}
        </h5>
      );
    }

    if (blk.kind === 'm') {
      return (
        <div
          key={idx}
          className="arabic-reading rounded-xl border-r-3 border-r-[var(--g)] bg-[var(--g)]/5 px-3.5 py-2.5 font-semibold leading-loose text-foreground"
        >
          {renderInlineTokens(blk.text, footnotes, `${segId}:${idx}`)}
        </div>
      );
    }

    if (blk.kind === 's') {
      return (
        <p key={idx} className="arabic-reading leading-loose text-foreground/95">
          {renderInlineTokens(blk.text, footnotes, `${segId}:${idx}`)}
        </p>
      );
    }

    if (blk.kind === 'v') {
      return (
        <div
          key={idx}
          className="arabic-reading grid grid-cols-1 sm:grid-cols-2 gap-1.5 rounded-xl bg-muted/35 px-3.5 py-2.5 text-center font-semibold text-foreground"
        >
          <div>{fmt(blk.first)}</div>
          <div>{fmt(blk.second)}</div>
        </div>
      );
    }

    if (blk.kind === 'd') {
      return (
        <div key={idx} className="rounded-xl border border-[var(--gold)]/40 bg-[var(--partbg)]/30 p-3 space-y-2">
          <div className="font-heading text-xs font-bold text-[var(--part)]">{fmt(blk.title)}</div>
          <div className="space-y-1.5">
            {blk.chips.map((chip, cIdx) => {
              const cKey = `${segId}:d:${idx}:${cIdx}`;
              const blurred = blurPeek && !peekedKeys.has(cKey);
              return (
                <div key={cIdx} className="flex flex-wrap items-baseline gap-2 rounded-lg bg-card/85 px-2.5 py-1.5 text-xs">
                  <span className="rounded-md bg-[var(--g)]/12 px-2 py-0.5 font-bold text-[var(--g)]">
                    {fmt(chip.label)}
                  </span>
                  <span
                    onClick={() => blurPeek && togglePeek(cKey)}
                    className={`flex-1 leading-relaxed text-foreground ${
                      blurred ? 'blur-[5px] select-none cursor-pointer' : blurPeek ? 'cursor-pointer' : ''
                    }`}
                  >
                    {fmt(chip.explain)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    if (blk.kind === 'r') {
      const rKey = `${segId}:r:${idx}`;
      const blurred = blurPeek && !peekedKeys.has(rKey);
      const badgeVariant =
        blk.grade === 's' ? 'success' : blk.grade === 'h' ? 'gold' : blk.grade === 'd' ? 'danger' : 'muted';
      return (
        <div key={idx} className="rounded-xl border border-border/80 bg-muted/25 p-3 space-y-1.5">
          {blk.gradeText && (
            <div className="flex justify-end">
              <Badge variant={badgeVariant}>{fmt(blk.gradeText)}</Badge>
            </div>
          )}
          <p
            onClick={() => blurPeek && togglePeek(rKey)}
            className={`arabic-reading leading-loose text-foreground ${
              blurred ? 'blur-[5px] select-none cursor-pointer' : blurPeek ? 'cursor-pointer' : ''
            }`}
          >
            {renderInlineTokens(blk.hadith, footnotes, rKey)}
          </p>
        </div>
      );
    }

    if (blk.kind === 't') {
      const tree = treesById.get(blk.treeId);
      if (!tree) return null;
      return (
        <div key={idx} className="pt-1">
          <MindMapViewer tree={tree.root} title={tree.title} />
        </div>
      );
    }

    return null;
  };

  if (unlockedUnits.length === 0 || !activeUnit) {
    return (
      <Card>
        <CardContent className="p-6 text-center space-y-2">
          <BookOpen className="mx-auto h-7 w-7 text-muted-foreground" />
          <p className="text-sm font-bold text-foreground">لا تتوفر صفحات كتاب لهذا الدرس بعد</p>
        </CardContent>
      </Card>
    );
  }

  const isUnitDone = completedUnits.has(activeUnit.id);
  const hasPrevUnit = activeUnitIndex > 0;
  const hasNextUnit = activeUnitIndex < unlockedUnits.length - 1;

  // PURE BOOK PAGE (Zero stacked toolbars or enrichment tabs above the text!)
  const bookPageContent = (
    <article className="rounded-2xl border border-border/80 bg-card px-4 py-5 sm:px-6 sm:py-6 space-y-5 shadow-xs">
      {/* Quiet Book Header: Title + Page + Subtle Complete Icon + Explicit Pure Reading ⛶ Icon */}
      <header className="flex items-start justify-between gap-2 border-b border-border/60 pb-3.5">
        <div className="min-w-0 space-y-1">
          <h3 className="font-heading text-base sm:text-lg font-bold leading-snug text-foreground">
            {fmt(activeUnit.title)}
          </h3>
          {activeUnit.pages && (
            <div className="text-xs text-muted-foreground">ص {activeUnit.pages}</div>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              const updated = toggleCompletedUnit(subjectId, activeUnit.id);
              setCompletedUnits(updated);
              if (updated.has(activeUnit.id)) onUnitCompleted?.(activeUnit.id);
            }}
            aria-pressed={isUnitDone}
            aria-label={isUnitDone ? 'تمت قراءة الوحدة' : 'تحديد كمقروء'}
            title={isUnitDone ? 'أنهيت القراءة' : 'أتممت القراءة'}
            className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border transition-colors cursor-pointer ${
              isUnitDone
                ? 'border-[var(--ok)] bg-[var(--okbg)] text-[var(--ok)]'
                : 'border-border/80 bg-background text-muted-foreground hover:text-foreground'
            }`}
          >
            <CheckCircle2 className="h-4.5 w-4.5" />
          </button>

          {/* Explicit Icon Button for Pure Reading Mode ⛶ (NEVER accidental mid-screen tap) */}
          <button
            type="button"
            onClick={() => setPureReading((v) => !v)}
            aria-label={pureReading ? 'إنهاء القراءة الصافية' : 'وضع القراءة الصافية'}
            title={pureReading ? 'إنهاء القراءة الصافية' : 'وضع القراءة الصافية'}
            className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border transition-colors cursor-pointer ${
              pureReading
                ? 'border-[var(--g)] bg-[var(--g)] text-[var(--onG)]'
                : 'border-border/80 bg-background text-muted-foreground hover:text-foreground'
            }`}
          >
            {pureReading ? <Minimize2 className="h-4.5 w-4.5" /> : <Maximize2 className="h-4.5 w-4.5" />}
          </button>
        </div>
      </header>

      {/* Active Mode Micro-Indicator ONLY when Matn-Only or Blur-Peek is ON */}
      {(matnOnly || blurPeek) && (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {matnOnly && (
            <button
              type="button"
              onClick={() => setMatnOnly(false)}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--g)]/12 px-2.5 py-1 font-bold text-[var(--g)] cursor-pointer"
            >
              <span>المتن وحده ×</span>
            </button>
          )}
          {blurPeek && (
            <button
              type="button"
              onClick={() => {
                setBlurPeek(false);
                setPeekedKeys(new Set());
              }}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--partbg)] px-2.5 py-1 font-bold text-[var(--part)] cursor-pointer"
            >
              <span>إخفاء للتسميع (المس للكشف) ×</span>
            </button>
          )}
        </div>
      )}

      {/* Brief Summary (المعنى الإجمالي) */}
      {activeUnit.ijmali && (
        <div className="rounded-xl bg-[var(--partbg)]/40 px-3.5 py-3 text-xs leading-relaxed text-foreground">
          <span className="font-heading font-bold text-[var(--part)]">المعنى الإجمالي: </span>
          <span>{fmt(activeUnit.ijmali)}</span>
        </div>
      )}

      {/* Pure Book Segments */}
      <div className="space-y-6">
        {activeUnit.segs.map((seg) => {
          const simplifyOpen = openSimplify.has(seg.id);
          return (
            <section key={seg.id} id={`seg-${seg.id}`} className="space-y-3">
              {(seg.heading || seg.pages) && (
                <div className="flex items-baseline justify-between gap-2 pt-1">
                  <h4 className="font-heading text-sm font-bold text-[var(--g)]">
                    {fmt(seg.heading || activeUnit.title)}
                  </h4>
                  {seg.pages && <span className="shrink-0 text-[11px] text-muted-foreground">ص {seg.pages}</span>}
                </div>
              )}

              <div className="space-y-3">
                {seg.blocks.map((blk, bIdx) => renderBlock(blk, bIdx, seg.id, seg.footnotes))}
              </div>

              {seg.simplifyBlocks.length > 0 && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenSimplify((prev) => {
                        const next = new Set(prev);
                        if (next.has(seg.id)) next.delete(seg.id);
                        else next.add(seg.id);
                        return next;
                      })
                    }
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-muted/60 px-3 text-xs font-bold text-[var(--part)] hover:bg-muted cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>تبسيط المسألة</span>
                    {simplifyOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  </button>
                  {simplifyOpen && (
                    <div className="mt-2 rounded-xl border border-border bg-muted/30 p-3">
                      {renderRichBlocks(seg.simplifyBlocks, showTashkeel)}
                    </div>
                  )}
                </div>
              )}

              {isStaff && seg.teacherNote && (
                <div className="rounded-xl border border-[var(--g)]/30 bg-[var(--g)]/6 p-3 text-xs leading-relaxed text-foreground">
                  <div className="font-heading font-bold text-[var(--g)] mb-1">ملاحظة المعلم</div>
                  <p>{fmt(seg.teacherNote)}</p>
                </div>
              )}
            </section>
          );
        })}
      </div>

      {/* Subtle Prev/Next Unit Footer (when a lesson has multiple book units) */}
      {(hasPrevUnit || hasNextUnit) && (
        <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-4">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={!hasPrevUnit}
            onClick={() => hasPrevUnit && setActiveUnitId(unlockedUnits[activeUnitIndex - 1].id)}
          >
            <ChevronRight className="h-4 w-4" />
            <span>السابق</span>
          </Button>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {activeUnitIndex + 1} / {unlockedUnits.length}
          </span>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={!hasNextUnit}
            onClick={() => hasNextUnit && setActiveUnitId(unlockedUnits[activeUnitIndex + 1].id)}
          >
            <span>التالي</span>
            <ChevronLeft className="h-4 w-4" />
          </Button>
        </div>
      )}
    </article>
  );

  // ULTRA-SLIM 5-ITEM BOTTOM DOCK (الفهرس | المتن وحده | التسميع | الإثراءات | البحث)
  // Rendered via portal to document.body so CSS transforms (e.g. BlurFade) never trap fixed positioning!
  const slimBottomDock = (
    <div
      role="toolbar"
      aria-label="أدوات القارئ"
      dir="rtl"
      className="fixed inset-x-3 bottom-[calc(4.35rem+env(safe-area-inset-bottom))] z-30 mx-auto max-w-md no-print"
    >
      <div className="grid grid-cols-5 items-center rounded-2xl border border-border/90 bg-card/95 px-1 py-0.5 shadow-md backdrop-blur-md">
        <button
          type="button"
          onClick={() => setTocOpen(true)}
          className="flex min-h-[38px] flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-bold text-foreground hover:bg-muted transition-colors cursor-pointer"
        >
          <ListTree className="h-3.5 w-3.5 text-[var(--g)]" />
          <span>الفهرس</span>
        </button>

        <button
          type="button"
          onClick={() => setMatnOnly((v) => !v)}
          aria-pressed={matnOnly}
          className={`flex min-h-[38px] flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-bold transition-colors cursor-pointer ${
            matnOnly ? 'bg-[var(--g)] text-[var(--onG)]' : 'text-foreground hover:bg-muted'
          }`}
        >
          <BookText className="h-3.5 w-3.5" />
          <span>المتن وحده</span>
        </button>

        <button
          type="button"
          onClick={() => setTasmeeOpen(true)}
          className={`flex min-h-[38px] flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-bold transition-colors cursor-pointer ${
            blurPeek ? 'bg-[var(--partbg)] text-[var(--part)]' : 'text-foreground hover:bg-muted'
          }`}
        >
          <EyeOff className="h-3.5 w-3.5" />
          <span>التسميع</span>
        </button>

        <button
          type="button"
          disabled={availableEnrichments.length === 0}
          onClick={() => setEnrichmentOpen(true)}
          className="flex min-h-[38px] flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-bold text-foreground hover:bg-muted disabled:opacity-40 transition-colors cursor-pointer"
        >
          <Sparkles className="h-3.5 w-3.5 text-[var(--gold)]" />
          <span>الإثراءات</span>
        </button>

        <button
          type="button"
          onClick={() => setSearchOpen(true)}
          className="flex min-h-[38px] flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-bold text-foreground hover:bg-muted transition-colors cursor-pointer"
        >
          <Search className="h-3.5 w-3.5 text-[var(--g)]" />
          <span>البحث</span>
        </button>
      </div>
    </div>
  );

  // ALL BOTTOM SHEETS (Open ONLY when user explicitly taps dock item or Tap-Word!)
  const allSheets = (
    <>
      {/* 1) TOC / Chapter Index Sheet */}
      <Dialog open={tocOpen} onOpenChange={setTocOpen}>
        <DialogContent sheet title="الفهرس" description={pack.meta.book || pack.meta.title}>
          <div className="space-y-2">
            {unlockedUnits.map((u) => {
              const done = completedUnits.has(u.id);
              const selected = u.id === activeUnit.id;
              return (
                <div
                  key={u.id}
                  className={`rounded-xl border p-2.5 space-y-1.5 ${
                    selected ? 'border-[var(--g)] bg-[var(--g)]/6' : 'border-border bg-muted/20'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveUnitId(u.id);
                      setTocOpen(false);
                    }}
                    className="flex w-full items-center justify-between gap-2 text-right font-heading text-xs font-bold text-foreground hover:text-[var(--g)] cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      {done && <Check className="h-3.5 w-3.5 text-[var(--ok)]" />}
                      <span>{fmt(u.title)}</span>
                    </span>
                    {u.pages && <span className="text-[11px] text-muted-foreground">ص {u.pages}</span>}
                  </button>
                  {u.segs.length > 0 && (
                    <div className="flex flex-wrap gap-1 pr-2">
                      {u.segs.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => {
                            setActiveUnitId(u.id);
                            setTocOpen(false);
                            window.setTimeout(() => {
                              document.getElementById(`seg-${s.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            }, 120);
                          }}
                          className="rounded-lg bg-card border border-border px-2 py-1 text-[11px] text-muted-foreground hover:border-[var(--g)] hover:text-foreground cursor-pointer"
                        >
                          {fmt(s.heading || s.id)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* 2) Tasmee Sheet (Blur & Peek Toggle + Full Active Tasmee Panel) */}
      <Dialog open={tasmeeOpen} onOpenChange={setTasmeeOpen}>
        <DialogContent sheet title="التسميع">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-border bg-muted/30 px-3.5 py-2.5">
              <span className="text-xs font-bold text-foreground">إخفاء الآيات والتعريفات داخل النص</span>
              <Button
                type="button"
                size="sm"
                variant={blurPeek ? 'gold' : 'outline'}
                onClick={() => {
                  setBlurPeek((v) => !v);
                  setPeekedKeys(new Set());
                }}
              >
                {blurPeek ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                <span>{blurPeek ? 'مفعّل' : 'تفعيل'}</span>
              </Button>
            </div>

            <TasmeePanel
              pack={pack}
              subjectId={subjectId}
              unlockedLessonNos={unlockedLessonNos}
              lessonNo={lessonNo}
              initialShowTashkeel={showTashkeel}
            />
          </div>
        </DialogContent>
      </Dialog>

      {/* 3) Enrichments Sheet (مقدمة | الغريب | المصطلحات | المسائل | الأعلام | الفوائد) */}
      <Dialog open={enrichmentOpen} onOpenChange={setEnrichmentOpen}>
        <DialogContent sheet title="الإثراءات">
          <div className="space-y-3">
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {availableEnrichments.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setEnrichmentTab(item.key)}
                  className={`min-h-[36px] shrink-0 rounded-xl px-3 text-xs font-bold cursor-pointer transition-colors ${
                    enrichmentTab === item.key
                      ? 'bg-[var(--g)] text-[var(--onG)]'
                      : 'border border-border bg-card text-foreground hover:bg-muted'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {enrichmentTab === 'intro' && (
              <div className="space-y-3">
                {pack.intro.map((sec) => (
                  <div key={sec.id} className="rounded-xl border border-border bg-muted/20 p-3 space-y-1.5">
                    <h4 className="font-heading text-xs font-bold text-[var(--g)]">{fmt(sec.title)}</h4>
                    {renderRichBlocks(sec.blocks, showTashkeel)}
                  </div>
                ))}
              </div>
            )}

            {enrichmentTab === 'gharib' && (
              <div className="space-y-2">
                <div className="flex justify-end">
                  <Button
                    type="button"
                    size="sm"
                    variant={hideGharibMeanings ? 'gold' : 'outline'}
                    onClick={() => {
                      setHideGharibMeanings((v) => !v);
                      setRevealedGharib(new Set());
                    }}
                  >
                    {hideGharibMeanings ? 'إظهار المعاني' : 'إخفاء المعاني'}
                  </Button>
                </div>
                {scopedGharib.map((g) => {
                  const hidden = hideGharibMeanings && !revealedGharib.has(g.k);
                  return (
                    <div
                      key={g.k}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 rounded-xl border border-border bg-card p-3"
                    >
                      <span className="font-heading text-xs font-bold text-[var(--g)]">{fmt(g.w)}</span>
                      {hidden ? (
                        <button
                          type="button"
                          onClick={() => setRevealedGharib((prev) => new Set(prev).add(g.k))}
                          className="rounded-lg border border-dashed border-[var(--g)]/50 px-2.5 py-1 text-xs font-bold text-[var(--g)] cursor-pointer self-start"
                        >
                          ؟ كشف المعنى
                        </button>
                      ) : (
                        <span className="text-xs leading-relaxed text-foreground">
                          {fmt(g.m)} {g.src ? <span className="text-muted-foreground">({g.src})</span> : null}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {enrichmentTab === 'terms' && (
              <div className="space-y-2">
                {pack.terms.map((t) => (
                  <div key={t.id} className="rounded-xl border border-border bg-card p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-heading text-xs font-bold text-[var(--g)]">{fmt(t.t)}</span>
                      {t.op && termsById.has(t.op) && (
                        <button
                          type="button"
                          onClick={() => {
                            setEnrichmentOpen(false);
                            setSheet({ kind: 'term', term: termsById.get(t.op!)! });
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-0.5 text-[11px] font-bold text-foreground hover:border-[var(--g)] cursor-pointer"
                        >
                          <ArrowLeftRight className="h-3 w-3 text-[var(--g)]" />
                          <span>قارن بـ {termsById.get(t.op!)?.t}</span>
                        </button>
                      )}
                    </div>
                    <p className="text-xs leading-relaxed text-foreground">{fmt(t.d)}</p>
                    {t.ex && <p className="text-[11px] text-muted-foreground">مثال: {fmt(t.ex)}</p>}
                  </div>
                ))}
              </div>
            )}

            {enrichmentTab === 'masail' && (
              <div className="space-y-2.5">
                {scopedMasail.map((ms) => (
                  <div key={ms.id} className="rounded-xl border border-border bg-card p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="font-heading text-xs font-bold text-[var(--g)]">{fmt(ms.title)}</h4>
                      {ms.pages && <span className="text-[11px] text-muted-foreground">ص {ms.pages}</span>}
                    </div>
                    {ms.q && <p className="text-xs font-semibold text-foreground">{fmt(ms.q)}</p>}
                    <div className="space-y-1.5">
                      {ms.ops.map((op, i) => (
                        <div key={i} className="rounded-lg bg-muted/35 p-2 text-xs space-y-0.5">
                          <div className="font-bold text-foreground">
                            {fmt(op.o)} {op.who ? <span className="text-[var(--g)]">({fmt(op.who)})</span> : null}
                          </div>
                          {op.dl && <div className="text-muted-foreground">{fmt(op.dl)}</div>}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Alam: STRICTLY Diacritics (الضبط) + "لا تقل" ONLY — ZERO automated speech synthesis! */}
            {enrichmentTab === 'alam' && (
              <div className="space-y-2">
                {pack.alam.map((a) => (
                  <div key={a.id} className="rounded-xl border border-border bg-card p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-heading text-xs font-bold text-foreground">{fmt(a.name)}</span>
                      {a.pages && <span className="text-[11px] text-muted-foreground">ص {a.pages}</span>}
                    </div>
                    {a.dabt && <div className="text-xs font-semibold text-[var(--g)]">الضبط: {a.dabt}</div>}
                    {a.dont && <div className="text-xs font-semibold text-[var(--no)]">لا تقل: {a.dont}</div>}
                    <p className="text-xs leading-relaxed text-muted-foreground">{fmt(a.bio)}</p>
                  </div>
                ))}
              </div>
            )}

            {enrichmentTab === 'fawaid' && (
              <div className="space-y-2.5">
                {pack.fawaid.map((f, idx) => (
                  <div key={idx} className="rounded-xl border border-border bg-card p-3 space-y-1.5">
                    <h4 className="font-heading text-xs font-bold text-[var(--g)]">{fmt(f.t)}</h4>
                    <ul className="space-y-1 pr-4 list-disc text-xs leading-relaxed text-foreground">
                      {f.items.map((it, j) => (
                        <li key={j}>{fmt(it)}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* 4) Local Within-Lesson Search Sheet */}
      <Dialog open={searchOpen} onOpenChange={setSearchOpen}>
        <DialogContent sheet title="البحث في الدرس">
          <div className="space-y-3">
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث عن كلمة في هذا الدرس..."
              autoFocus
            />
            {searchQuery.trim().length < 2 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">اكتب حرفين على الأقل للبحث</p>
            ) : searchResults.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">لا توجد نتائج مطابقة في هذا الدرس</p>
            ) : (
              <div className="space-y-1.5">
                {searchResults.map((hit, idx) => (
                  <button
                    key={`${hit.segId}-${idx}`}
                    type="button"
                    onClick={() => {
                      setActiveUnitId(hit.unitId);
                      setSearchOpen(false);
                      window.setTimeout(() => {
                        document.getElementById(`seg-${hit.segId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }, 120);
                    }}
                    className="w-full rounded-xl border border-border bg-card p-2.5 text-right hover:border-[var(--g)] cursor-pointer space-y-0.5"
                  >
                    <div className="font-heading text-xs font-bold text-[var(--g)]">{fmt(hit.heading)}</div>
                    <p className="text-xs text-muted-foreground line-clamp-2">{fmt(hit.snippet)}</p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* 5) Tap-Word & Footnotes Sheet (Alam shows الضبط + لا تقل ONLY — ZERO speech API!) */}
      <Dialog open={Boolean(sheet)} onOpenChange={(v) => !v && setSheet(null)}>
        <DialogContent
          sheet
          title={
            sheet?.kind === 'term'
              ? fmt(sheet.term.t)
              : sheet?.kind === 'alam'
              ? fmt(sheet.alam.name)
              : sheet?.kind === 'gharib'
              ? fmt(sheet.item.w)
              : sheet?.kind === 'footnote'
              ? `الحاشية (${sheet.num})`
              : ''
          }
        >
          {sheet?.kind === 'term' && (
            <div className="space-y-3 text-sm">
              <p className="leading-relaxed text-foreground">{fmt(sheet.term.d)}</p>
              {sheet.term.ex && (
                <div className="rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground">
                  <strong className="text-foreground">مثال: </strong>
                  {fmt(sheet.term.ex)}
                </div>
              )}
              {sheet.term.op && termsById.has(sheet.term.op) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full"
                  onClick={() => setSheet({ kind: 'term', term: termsById.get(sheet.term.op!)! })}
                >
                  <ArrowLeftRight className="h-4 w-4 text-[var(--g)]" />
                  <span>قارنه بـ {fmt(termsById.get(sheet.term.op!)!.t)}</span>
                </Button>
              )}
            </div>
          )}

          {sheet?.kind === 'alam' && (
            <div className="space-y-2.5 text-sm">
              {sheet.alam.dabt && (
                <div className="rounded-xl bg-[var(--g)]/10 px-3 py-2 text-xs font-bold text-[var(--g)]">
                  الضبط: {sheet.alam.dabt}
                </div>
              )}
              {sheet.alam.dont && (
                <div className="rounded-xl bg-[var(--nobg)] px-3 py-2 text-xs font-bold text-[var(--no)]">
                  لا تقل: {sheet.alam.dont}
                </div>
              )}
              <p className="leading-relaxed text-foreground">{fmt(sheet.alam.bio)}</p>
              {sheet.alam.pages && (
                <div className="text-xs text-muted-foreground">موضعه في الكتاب: ص {sheet.alam.pages}</div>
              )}
            </div>
          )}

          {sheet?.kind === 'gharib' && (
            <div className="space-y-2 text-sm">
              <p className="leading-relaxed text-foreground">{fmt(sheet.item.m)}</p>
              {sheet.item.src && <div className="text-xs text-muted-foreground">المصدر: {sheet.item.src}</div>}
            </div>
          )}

          {sheet?.kind === 'footnote' && (
            <p className="text-sm leading-relaxed text-foreground">{fmt(sheet.text)}</p>
          )}
        </DialogContent>
      </Dialog>
    </>
  );

  const portalTarget = typeof document !== 'undefined' ? document.body : null;

  // Fullscreen Pure Reading Overlay (portaled to body so it covers TopAppBar & BottomNav cleanly!)
  if (pureReading && portalTarget) {
    return (
      <>
        {createPortal(
          <div
            ref={scrollContainerRef}
            dir="rtl"
            className="fixed inset-0 z-50 overflow-y-auto bg-background px-4 py-4 safe-top safe-bottom"
          >
            <div className="mx-auto max-w-2xl pb-8">{bookPageContent}</div>
          </div>,
          portalTarget
        )}
        {allSheets}
      </>
    );
  }

  return (
    <div className="pb-16">
      {bookPageContent}
      {portalTarget ? createPortal(slimBottomDock, portalTarget) : slimBottomDock}
      {allSheets}
    </div>
  );
}
