import { useMemo, useState } from 'react';
import { BookOpenCheck, CheckCircle2, Eye, EyeOff, HelpCircle, RotateCcw, Sparkles } from 'lucide-react';
import {
  filterInteractiveUnitsByUnlockedLessons,
  getTasmeeRatings,
  saveTasmeeRating,
  stripArabicTashkeel,
  type InteractiveLessonPack,
  type TasmeeGrade,
  type TasmeeRatingEntry,
} from '@/lib/interactiveLessons';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';

type HideLevel = 'full' | 'first' | '25' | '50' | '75' | 'all';

const HIDE_LEVELS: { key: HideLevel; label: string }[] = [
  { key: 'full', label: 'كامل' },
  { key: 'first', label: 'أوائل الكلمات' },
  { key: '25', label: '25%' },
  { key: '50', label: '50%' },
  { key: '75', label: '75%' },
  { key: 'all', label: 'إخفاء الكل' },
];

type UnifiedTasmeeItem =
  | { id: string; kind: 'text'; title: string; text: string; badge: string }
  | { id: string; kind: 'nazm'; title: string; verses: [string, string][]; note?: string; badge: string }
  | { id: string; kind: 'card'; title: string; question: string; answer: string; badge: string };

function shouldMaskWord(idx: number, level: HideLevel): boolean {
  if (level === 'full') return false;
  if (level === 'all') return true;
  if (level === 'first') return true;
  if (level === '25') return idx % 4 === 2;
  if (level === '50') return idx % 2 === 1;
  if (level === '75') return idx % 4 !== 0;
  return false;
}

function getWordHint(word: string): string {
  const clean = stripArabicTashkeel(word);
  if (clean.length <= 2) return `${clean[0] || ''}ـ`;
  return `${clean.slice(0, 2)}…`;
}

function extractVersesFromText(text: string): string[] {
  const out: string[] = [];
  const regex = /﴿([^﴿﴾]{8,})﴾/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const v = m[1].trim();
    if (v) out.push(`﴿${v}﴾`);
  }
  return out;
}

interface TasmeePanelProps {
  pack: InteractiveLessonPack;
  subjectId: string;
  unlockedLessonNos: Iterable<number>;
  lessonNo?: number;
  initialShowTashkeel?: boolean;
}

export function TasmeePanel({
  pack,
  subjectId,
  unlockedLessonNos,
  lessonNo,
  initialShowTashkeel = true,
}: TasmeePanelProps) {
  const [hideLevel, setHideLevel] = useState<HideLevel>('50');
  const [showTashkeel, setShowTashkeel] = useState<boolean>(initialShowTashkeel);
  const [filterMode, setFilterMode] = useState<'all' | 'due'>('all');
  const [peekedWords, setPeekedWords] = useState<Set<string>>(() => new Set());
  const [revealedCards, setRevealedCards] = useState<Set<string>>(() => new Set());
  const [ratings, setRatings] = useState<Record<string, TasmeeRatingEntry>>(() =>
    getTasmeeRatings(subjectId)
  );

  const items = useMemo<UnifiedTasmeeItem[]>(() => {
    const unlockedUnits = filterInteractiveUnitsByUnlockedLessons(pack, unlockedLessonNos).filter((u) =>
      lessonNo ? u.lesson_no === lessonNo : true
    );
    const allowedUnitIds = new Set(unlockedUnits.map((u) => u.id));
    const allowedLessons = new Set(unlockedUnits.map((u) => u.lesson_no));

    const matchScope = (itemUnit?: string, itemLesson?: number): boolean => {
      if (itemUnit && allowedUnitIds.has(itemUnit)) return true;
      if (itemLesson && allowedLessons.has(itemLesson)) return true;
      if (!itemUnit && !itemLesson && unlockedUnits.length > 0) return true;
      return false;
    };

    const list: UnifiedTasmeeItem[] = [];

    for (const t of pack.memo?.tasmee || []) {
      if (!matchScope(t.unit, t.lesson_no)) continue;
      list.push({ id: `t:${t.id}`, kind: 'text', title: t.title, text: t.text, badge: 'متن للحفظ' });
    }

    for (const n of pack.memo?.nazm || []) {
      if (!matchScope(n.unit, n.lesson_no)) continue;
      if (!n.verses || n.verses.length === 0) continue;
      list.push({
        id: `n:${n.id}`,
        kind: 'nazm',
        title: n.title,
        verses: n.verses,
        note: n.note,
        badge: 'نظم',
      });
    }

    for (const c of pack.memo?.cards || []) {
      if (!matchScope(c.unit, c.lesson_no)) continue;
      list.push({
        id: `c:${c.id}`,
        kind: 'card',
        title: c.q,
        question: c.q,
        answer: c.a,
        badge: 'استذكار',
      });
    }

    // Also include Quranic verses found inside unlocked lesson segments
    const seenVerses = new Set<string>();
    for (const u of unlockedUnits) {
      for (const seg of u.segs) {
        for (const blk of seg.blocks) {
          if (blk.kind !== 'm' && blk.kind !== 's') continue;
          const verses = extractVersesFromText(blk.text);
          for (const v of verses) {
            const key = stripArabicTashkeel(v);
            if (seenVerses.has(key)) continue;
            seenVerses.add(key);
            list.push({
              id: `q:${u.id}:${seenVerses.size}`,
              kind: 'text',
              title: seg.heading || u.title,
              text: v,
              badge: 'آية من الدرس',
            });
          }
        }
      }
    }

    return list;
  }, [pack, unlockedLessonNos, lessonNo]);

  const now = Date.now();
  const dueCount = useMemo(
    () =>
      items.filter((it) => {
        const r = ratings[it.id];
        if (!r) return false;
        return r.grade !== 'mastered' || r.dueAt <= now;
      }).length,
    [items, ratings, now]
  );

  const visibleItems = useMemo(() => {
    const filtered =
      filterMode === 'due'
        ? items.filter((it) => {
            const r = ratings[it.id];
            return !r || r.grade !== 'mastered' || r.dueAt <= now;
          })
        : items;

    // Prioritize items needing review ("again" -> "hint" -> unrated -> "mastered")
    const score = (id: string) => {
      const r = ratings[id];
      if (!r) return 2;
      if (r.grade === 'again') return 0;
      if (r.grade === 'hint') return 1;
      return r.dueAt <= now ? 1 : 3;
    };
    return [...filtered].sort((a, b) => score(a.id) - score(b.id));
  }, [items, filterMode, ratings, now]);

  const toggleWordPeek = (key: string) => {
    setPeekedWords((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleCardReveal = (id: string) => {
    setRevealedCards((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleRate = (itemId: string, grade: TasmeeGrade) => {
    const updated = saveTasmeeRating(subjectId, itemId, grade);
    setRatings(updated);
  };

  const formatText = (raw: string) => (showTashkeel ? raw : stripArabicTashkeel(raw));

  if (items.length === 0) {
    return (
      <Card>
        <CardContent className="p-6 text-center space-y-2">
          <BookOpenCheck className="mx-auto h-7 w-7 text-muted-foreground" />
          <p className="text-sm font-bold text-foreground">لا توجد مقاطع تسميع مضافة لهذا الدرس بعد</p>
          <p className="text-xs text-muted-foreground">
            يمكنك الاستفادة من القارئ ووضع الاسترجاع في المشجّرة لحفظ هذا الدرس.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      {/* Compact Controls Strip */}
      <div className="rounded-2xl border border-border bg-card p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`min-h-[36px] rounded-xl px-3 text-xs font-bold cursor-pointer transition-colors ${
                filterMode === 'all'
                  ? 'bg-[var(--g)] text-[var(--onG)]'
                  : 'bg-muted text-foreground hover:bg-muted/80'
              }`}
            >
              الكل ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('due')}
              className={`min-h-[36px] rounded-xl px-3 text-xs font-bold cursor-pointer transition-colors ${
                filterMode === 'due'
                  ? 'bg-[var(--gold)] text-[#1D1500]'
                  : 'bg-muted text-foreground hover:bg-muted/80'
              }`}
            >
              للمراجعة ({dueCount})
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowTashkeel((v) => !v)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-border bg-muted/40 px-2.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
          >
            {showTashkeel ? <Eye className="h-3.5 w-3.5 text-[var(--g)]" /> : <EyeOff className="h-3.5 w-3.5" />}
            <span>{showTashkeel ? 'التشكيل ظاهر' : 'بدون تشكيل'}</span>
          </button>
        </div>

        {/* Progressive Hiding Level Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          {HIDE_LEVELS.map((lvl) => (
            <button
              key={lvl.key}
              type="button"
              onClick={() => {
                setHideLevel(lvl.key);
                setPeekedWords(new Set());
              }}
              className={`min-h-[34px] rounded-lg border px-2.5 text-xs font-bold cursor-pointer transition-colors ${
                hideLevel === lvl.key
                  ? 'border-[var(--g)] bg-[var(--g)]/12 text-[var(--g)]'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground'
              }`}
            >
              {lvl.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tasmee Items */}
      <div className="space-y-3">
        {visibleItems.map((item) => {
          const rating = ratings[item.id];
          return (
            <Card key={item.id} className="overflow-hidden">
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="font-heading text-sm font-bold text-foreground leading-snug">
                      {formatText(item.title)}
                    </h4>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <Badge variant="muted">{item.badge}</Badge>
                    {rating && (
                      <Badge
                        variant={
                          rating.grade === 'mastered'
                            ? 'success'
                            : rating.grade === 'hint'
                            ? 'gold'
                            : 'danger'
                        }
                      >
                        {rating.grade === 'mastered'
                          ? 'متقن'
                          : rating.grade === 'hint'
                          ? 'بتلميح'
                          : 'إعادة'}
                      </Badge>
                    )}
                  </div>
                </div>

                {/* Kind 1: Progressive Word-Masking Text */}
                {item.kind === 'text' && (
                  <div className="arabic-reading rounded-xl border border-border/80 bg-muted/30 p-3.5 leading-loose text-foreground flex flex-wrap gap-x-1.5 gap-y-2">
                    {formatText(item.text)
                      .split(/\s+/)
                      .filter(Boolean)
                      .map((word, idx) => {
                        const wKey = `${item.id}:${idx}`;
                        const masked = shouldMaskWord(idx, hideLevel) && !peekedWords.has(wKey);
                        if (!masked) {
                          return (
                            <span
                              key={idx}
                              onClick={() => hideLevel !== 'full' && toggleWordPeek(wKey)}
                              className={hideLevel !== 'full' ? 'cursor-pointer' : undefined}
                            >
                              {word}
                            </span>
                          );
                        }
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => toggleWordPeek(wKey)}
                            className="inline-flex min-h-[28px] min-w-[36px] items-center justify-center rounded-lg border border-dashed border-[var(--g)]/50 bg-[var(--g)]/10 px-2 text-xs font-bold text-[var(--g)] hover:bg-[var(--g)]/20 cursor-pointer"
                            title="اضغط لكشف الكلمة"
                          >
                            {hideLevel === 'first' ? getWordHint(word) : '•••'}
                          </button>
                        );
                      })}
                  </div>
                )}

                {/* Kind 2: Nazm Verses (Hide 2nd Hemistich) */}
                {item.kind === 'nazm' && (
                  <div className="space-y-2 rounded-xl border border-border/80 bg-muted/30 p-3.5">
                    {item.verses.map(([first, second], idx) => {
                      const vKey = `${item.id}:v:${idx}`;
                      const hiddenSecond = hideLevel !== 'full' && !peekedWords.has(vKey);
                      return (
                        <div
                          key={idx}
                          className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 border-b border-border/50 pb-2 last:border-b-0 last:pb-0 arabic-reading"
                        >
                          <div className="font-semibold text-foreground">{formatText(first)}</div>
                          <div>
                            {hiddenSecond ? (
                              <button
                                type="button"
                                onClick={() => toggleWordPeek(vKey)}
                                className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-dashed border-[var(--g)]/50 bg-[var(--g)]/10 px-3 text-xs font-bold text-[var(--g)] hover:bg-[var(--g)]/20 cursor-pointer"
                              >
                                <span>؟</span>
                                <span>كشف الشطر الثاني</span>
                              </button>
                            ) : (
                              <span
                                onClick={() => hideLevel !== 'full' && toggleWordPeek(vKey)}
                                className="font-semibold text-[var(--g)] cursor-pointer"
                              >
                                {formatText(second)}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {item.note && (
                      <p className="pt-1 text-xs text-muted-foreground">{formatText(item.note)}</p>
                    )}
                  </div>
                )}

                {/* Kind 3: Recall Q/A Card */}
                {item.kind === 'card' && (
                  <div className="space-y-2">
                    {revealedCards.has(item.id) ? (
                      <div
                        onClick={() => toggleCardReveal(item.id)}
                        className="arabic-reading rounded-xl border border-[var(--g)]/35 bg-[var(--g)]/8 p-3.5 text-foreground cursor-pointer"
                      >
                        {formatText(item.answer)}
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="w-full"
                        onClick={() => toggleCardReveal(item.id)}
                      >
                        <Sparkles className="h-4 w-4 text-[var(--g)]" />
                        <span>اضغط لكشف الإجابة</span>
                      </Button>
                    )}
                  </div>
                )}

                {/* Calm 3-Tap Self-Assessment */}
                <div className="grid grid-cols-3 gap-1.5 border-t border-border/60 pt-2.5">
                  <button
                    type="button"
                    onClick={() => handleRate(item.id, 'mastered')}
                    className={`flex min-h-[40px] items-center justify-center gap-1 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                      rating?.grade === 'mastered'
                        ? 'border-[var(--ok)] bg-[var(--okbg)] text-[var(--ok)]'
                        : 'border-border bg-card text-foreground hover:bg-muted'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>أتقنته</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRate(item.id, 'hint')}
                    className={`flex min-h-[40px] items-center justify-center gap-1 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                      rating?.grade === 'hint'
                        ? 'border-[var(--gold)] bg-[var(--partbg)] text-[var(--part)]'
                        : 'border-border bg-card text-foreground hover:bg-muted'
                    }`}
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                    <span>احتجت تلميحاً</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRate(item.id, 'again')}
                    className={`flex min-h-[40px] items-center justify-center gap-1 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${
                      rating?.grade === 'again'
                        ? 'border-[var(--no)] bg-[var(--nobg)] text-[var(--no)]'
                        : 'border-border bg-card text-foreground hover:bg-muted'
                    }`}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>أعده لي</span>
                  </button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
