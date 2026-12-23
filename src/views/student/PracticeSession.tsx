import { useMemo, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  Check,
  CheckCircle2,
  ChevronLeft,
  MessageCircle,
  RotateCcw,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import type { QuestionRow } from '@/lib/types';
import { scoreDiagram, scoreMulti, scoreOrder } from '@/lib/scoring';
import { QUESTION_TYPE_AR, shuffle, splitPipes } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { DiagramImage } from '@/components/shared/DiagramImage';

interface PracticeSessionProps {
  title: string;
  initialQueue: QuestionRow[];
  bookmarkedIds: Set<string>;
  onToggleBookmark: (q: QuestionRow) => void;
  onGradeItem: (q: QuestionRow, score: number) => void;
  onAskTeacher?: (q: QuestionRow) => void;
  onClose: () => void;
  onRestart?: () => void;
}

export function PracticeSession({
  title,
  initialQueue,
  bookmarkedIds,
  onToggleBookmark,
  onGradeItem,
  onAskTeacher,
  onClose,
  onRestart,
}: PracticeSessionProps) {
  const [queue, setQueue] = useState<QuestionRow[]>(initialQueue);
  const [idx, setIdx] = useState(0);
  const [gradedFirstIds, setGradedFirstIds] = useState<Set<string>>(() => new Set());
  const [results, setResults] = useState<{ q: QuestionRow; score: number }[]>([]);

  // Per-question interaction states
  const [revealed, setRevealed] = useState(false);
  const [lastScore, setLastScore] = useState<number | null>(null);
  const [tfNeedFix, setTfNeedFix] = useState(false);
  const [selectedMcq, setSelectedMcq] = useState<string>('');
  const [selectedMulti, setSelectedMulti] = useState<Set<string>>(() => new Set());
  const [pickedOrd, setPickedOrd] = useState<string[]>([]);
  const [pickedPts, setPickedPts] = useState<Set<number>>(() => new Set());
  const [diaSpots, setDiaSpots] = useState<Record<string, string>>({});
  const [diaName, setDiaName] = useState('');
  const [activeSpotNo, setActiveSpotNo] = useState<number | null>(null);

  const item = queue[idx];
  const isDone = idx >= queue.length;

  const shuffledOptions = useMemo(() => {
    if (!item) return [];
    if (item.type === 'mcq') {
      return shuffle(Array.from(new Set([item.answer, ...splitPipes(item.wrong_options)].filter(Boolean))));
    }
    if (item.type === 'multi') {
      return shuffle(Array.from(new Set([...splitPipes(item.answer), ...splitPipes(item.wrong_options)].filter(Boolean))));
    }
    if (item.type === 'ord') {
      return shuffle(Array.from(new Set(splitPipes(item.answer))));
    }
    if (item.type === 'tf' && item.answer === 'خطأ') {
      return shuffle(Array.from(new Set([item.correction, ...splitPipes(item.wrong_options).slice(0, 2)].filter(Boolean))));
    }
    return [];
  }, [item]);

  const diaMeta = useMemo(() => {
    if (!item || item.type !== 'dia') return null;
    const d = item.data_json || {};
    const spots = Array.isArray(d.spots) ? (d.spots as { n: number; x: number; y: number; lab: string }[]) : [];
    const name = String(d.name || item.answer || '');
    const nameD = Array.isArray(d.name_d) ? (d.name_d as string[]) : [];
    return {
      img: String(d.img || ''),
      spots,
      labels: shuffle([...new Set(spots.map((s) => s.lab))]),
      name,
      nameChoices: shuffle([...new Set([name, ...nameD].filter(Boolean))]),
    };
  }, [item]);

  const resetInputs = () => {
    setRevealed(false);
    setLastScore(null);
    setTfNeedFix(false);
    setSelectedMcq('');
    setSelectedMulti(new Set());
    setPickedOrd([]);
    setPickedPts(new Set());
    setDiaSpots({});
    setDiaName('');
    setActiveSpotNo(null);
  };

  const commitScore = (score: number) => {
    if (!item) return;
    setLastScore(score);
    setRevealed(true);
    if (!gradedFirstIds.has(item.id)) {
      const nextSet = new Set(gradedFirstIds);
      nextSet.add(item.id);
      setGradedFirstIds(nextSet);
      setResults((prev) => [...prev, { q: item, score }]);
      try {
        void Promise.resolve(onGradeItem(item, score)).catch(() => undefined);
      } catch {
        // Storage/network failure must never freeze the practice UI
      }
      if (score < 0.5 && queue.length < 60) {
        setQueue((prev) => [...prev, item]);
      }
    }
  };

  const handleNext = () => {
    resetInputs();
    setIdx((i) => i + 1);
  };

  if (isDone) {
    const meanPct = results.length
      ? Math.round((results.reduce((a, r) => a + r.score, 0) / results.length) * 100)
      : 0;
    const wrongItems = results.filter((r) => r.score < 0.8);

    return (
      <div className="space-y-4 py-2">
        <Card className="overflow-hidden border-[var(--g)]/30">
          <div className="bg-[var(--gfield)] p-6 text-center text-white islamic-hero-pattern">
            <Sparkles className="mx-auto mb-2 h-8 w-8 text-[var(--gold)]" />
            <h2 className="font-heading text-lg font-bold">أحسنت! أنهيت جلسة التدريب</h2>
            <p className="mt-1 text-xs opacity-90">{title}</p>
            <div className="mt-4 text-4xl font-extrabold tabular-nums text-[var(--gold)]">{meanPct}%</div>
            <p className="mt-1 text-xs opacity-85">
              إجابات متقنة: {results.filter((r) => r.score >= 0.8).length} من {results.length}
            </p>
          </div>
          <CardContent className="p-4 space-y-3">
            {wrongItems.length > 0 && (
              <div className="space-y-2">
                <h3 className="font-heading text-sm font-bold text-foreground">
                  مراجعة سريعة للأخطاء ({wrongItems.length})
                </h3>
                {wrongItems.map(({ q }) => (
                  <div key={q.id} className="rounded-xl border border-border bg-muted/50 p-3 text-xs space-y-1">
                    <div className="font-bold text-foreground">{q.question}</div>
                    <div className="text-[var(--ok)] font-semibold">
                      الإجابة الصحيحة: {q.correction || q.answer}
                    </div>
                    {q.explanation && <div className="text-muted-foreground">{q.explanation}</div>}
                  </div>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2 pt-2">
              {onRestart && (
                <Button variant="outline" onClick={onRestart}>
                  <RotateCcw className="h-4 w-4" />
                  <span>جلسة أخرى</span>
                </Button>
              )}
              <Button onClick={onClose} className={onRestart ? '' : 'col-span-2'}>
                <span>العودة للرئيسية</span>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const isBookmarked = bookmarkedIds.has(item.id);
  const progressPct = Math.round(((idx + (revealed ? 1 : 0)) / Math.max(1, queue.length)) * 100);
  const cmpData = item.type === 'cmp' ? (item.data_json as { h?: [string, string]; rows?: [string, string, string][] }) : null;
  const scPoints = item.type === 'sc' ? splitPipes(item.answer) : [];

  return (
    <div className="space-y-3 pb-32">
      {/* Focus Mode Slim Top Progress Bar (TopAppBar & BottomNav hidden during practice) */}
      <div className="sticky top-0 z-30 -mx-3.5 sm:-mx-5 bg-background/95 backdrop-blur-md px-3.5 sm:px-5 pt-2 pb-2.5 border-b border-border/70 safe-top">
        <div className="flex items-center gap-2.5">
          <Button size="sm" variant="outline" onClick={onClose}>
            <X className="h-4 w-4" />
            <span>إنهاء</span>
          </Button>
          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs font-bold text-muted-foreground">
              <span className="truncate">{title}</span>
              <span dir="ltr" className="shrink-0 tabular-nums">
                {idx + 1} / {queue.length}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-[var(--g)] transition-all duration-300" style={{ width: `${progressPct}%` }} />
            </div>
          </div>
          <Button
            size="icon"
            variant={isBookmarked ? 'gold' : 'outline'}
            onClick={() => onToggleBookmark(item)}
            aria-label={isBookmarked ? 'إزالة من المفضلة' : 'حفظ في المفضلة'}
            title={isBookmarked ? 'إزالة من المفضلة' : 'حفظ في المفضلة'}
          >
            {isBookmarked ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
          </Button>
        </div>
      </div>

      {/* Question Card */}
      <Card>
        <CardContent className="p-4 space-y-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge>{QUESTION_TYPE_AR[item.type]}</Badge>
            <Badge variant="muted">الدرس {item.lesson_no}</Badge>
            {item.is_trap && <Badge variant="gold">فخ متكرر</Badge>}
          </div>

          <h2 className="font-heading text-lg font-bold arabic-reading text-foreground">{item.question}</h2>

          {/* Optional MCQ diagram */}
          {item.type === 'mcq' && Boolean(item.data_json?.img) && (
            <DiagramImage diagramKey={String(item.data_json.img)} />
          )}

          {/* TYPE: CARD & CMP */}
          {(item.type === 'card' || item.type === 'cmp') && (
            <div className="space-y-3">
              {!revealed ? (
                <Button variant="outline" className="w-full" onClick={() => setRevealed(true)}>
                  إظهار الإجابة النموذجية
                </Button>
              ) : (
                <div className="space-y-3">
                  {item.type === 'card' && (
                    <div className="rounded-xl border border-[var(--g)]/25 bg-[var(--okbg)]/50 p-3.5 text-sm leading-relaxed text-foreground">
                      {item.answer}
                    </div>
                  )}
                  {item.type === 'cmp' && cmpData?.rows && (
                    <div className="overflow-x-auto rounded-xl border border-border">
                      <table className="w-full text-xs">
                        <thead className="bg-muted">
                          <tr>
                            <th className="p-2.5 text-right font-bold">وجه المقارنة</th>
                            <th className="p-2.5 text-right font-bold">{cmpData.h?.[0] || 'الأول'}</th>
                            <th className="p-2.5 text-right font-bold">{cmpData.h?.[1] || 'الثاني'}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {cmpData.rows.map((r, i) => (
                            <tr key={i}>
                              <td className="p-2.5 font-semibold bg-muted/30">{r[0]}</td>
                              <td className="p-2.5">{r[1]}</td>
                              <td className="p-2.5">{r[2]}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {lastScore === null && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold text-muted-foreground text-center">قيّم معرفتك بالإجابة:</p>
                      <div className="grid grid-cols-3 gap-2">
                        <Button variant="default" onClick={() => commitScore(1)}>
                          عرفتها
                        </Button>
                        <Button variant="gold" onClick={() => commitScore(0.5)}>
                          جزئياً
                        </Button>
                        <Button variant="destructive" onClick={() => commitScore(0)}>
                          لم أعرفها
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TYPE: TF */}
          {item.type === 'tf' && !revealed && (
            <div className="space-y-3">
              {!tfNeedFix ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <Button
                    size="lg"
                    variant="outline"
                    className="border-[var(--ok)]/40 hover:bg-[var(--okbg)]"
                    onClick={() => commitScore(item.answer === 'صح' ? 1 : 0)}
                  >
                    <CheckCircle2 className="h-5 w-5 text-[var(--ok)]" />
                    <span>صح</span>
                  </Button>
                  <Button
                    size="lg"
                    variant="outline"
                    className="border-[var(--no)]/40 hover:bg-[var(--nobg)]"
                    onClick={() => {
                      if (item.answer === 'خطأ') {
                        if (shuffledOptions.length >= 2) setTfNeedFix(true);
                        else commitScore(1);
                      } else {
                        commitScore(0);
                      }
                    }}
                  >
                    <XCircle className="h-5 w-5 text-[var(--no)]" />
                    <span>خطأ</span>
                  </Button>
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-[var(--g)]">إصابة موفقة! اختر التصويب الصحيح للعبارة:</p>
                  {shuffledOptions.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => commitScore(opt === item.correction ? 1 : 0.5)}
                      className="w-full rounded-xl border border-border bg-card p-3 text-right text-sm hover:border-[var(--g)] hover:bg-muted/50 cursor-pointer"
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TYPE: MCQ */}
          {item.type === 'mcq' && (
            <div className="space-y-2">
              {shuffledOptions.map((opt) => {
                const isCorrect = opt === item.answer;
                const isPicked = selectedMcq === opt;
                let cls = 'border-border bg-card hover:bg-muted/60';
                if (revealed) {
                  if (isCorrect) cls = 'border-[var(--ok)] bg-[var(--okbg)] font-bold';
                  else if (isPicked) cls = 'border-[var(--no)] bg-[var(--nobg)]';
                }
                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={revealed}
                    onClick={() => {
                      setSelectedMcq(opt);
                      commitScore(isCorrect ? 1 : 0);
                    }}
                    className={`w-full rounded-xl border p-3.5 text-right text-sm transition-colors cursor-pointer disabled:cursor-default ${cls}`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          )}

          {/* TYPE: MULTI (اختيار متعدد) */}
          {item.type === 'multi' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>اختر جميع الإجابات الصحيحة ثم اضغط «تحقق من الإجابة»:</span>
                {!revealed && selectedMulti.size > 0 && (
                  <Badge variant="default" className="tabular-nums shrink-0">
                    تم اختيار {selectedMulti.size}
                  </Badge>
                )}
              </div>
              <div className="space-y-2">
                {shuffledOptions.map((opt, optIdx) => {
                  const expected = splitPipes(item.answer);
                  const checked = selectedMulti.has(opt);
                  let cls = checked
                    ? 'border-[var(--g)] bg-[var(--g)]/10 font-semibold'
                    : 'border-border bg-card hover:bg-muted/50';
                  let boxCls = checked
                    ? 'border-[var(--g)] bg-[var(--g)] text-[var(--onG)]'
                    : 'border-muted-foreground/45 bg-background text-transparent';
                  if (revealed) {
                    if (expected.includes(opt)) {
                      cls = 'border-[var(--ok)] bg-[var(--okbg)] font-bold';
                      boxCls = 'border-[var(--ok)] bg-[var(--ok)] text-white';
                    } else if (checked) {
                      cls = 'border-[var(--no)] bg-[var(--nobg)]';
                      boxCls = 'border-[var(--no)] bg-[var(--no)] text-white';
                    }
                  }
                  return (
                    <button
                      key={`${item.id}-${optIdx}`}
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      disabled={revealed}
                      onClick={() => {
                        setSelectedMulti((prev) => {
                          const next = new Set(prev);
                          if (next.has(opt)) next.delete(opt);
                          else next.add(opt);
                          return next;
                        });
                      }}
                      className={`flex min-h-[48px] w-full items-start gap-3 rounded-xl border p-3.5 text-right text-sm leading-relaxed transition-colors cursor-pointer disabled:cursor-default ${cls}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 transition-colors ${boxCls}`}
                      >
                        <Check className="h-3.5 w-3.5" strokeWidth={3} />
                      </span>
                      <span className="flex-1 arabic-reading">{opt}</span>
                    </button>
                  );
                })}
              </div>
              {!revealed && (
                <Button
                  type="button"
                  size="lg"
                  className="w-full"
                  disabled={selectedMulti.size === 0}
                  onClick={() => commitScore(scoreMulti(item, selectedMulti))}
                >
                  {selectedMulti.size > 0
                    ? `تحقق من الإجابة (تم اختيار ${selectedMulti.size})`
                    : 'اختر إجابة واحدة على الأقل'}
                </Button>
              )}
            </div>
          )}

          {/* TYPE: ORD */}
          {item.type === 'ord' && (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">اضغط على العناصر بالترتيب الصحيح:</p>
              {pickedOrd.length > 0 && (
                <div className="space-y-1.5 rounded-xl border border-dashed border-[var(--g)]/40 bg-muted/40 p-2.5">
                  {pickedOrd.map((p, i) => (
                    <button
                      key={p}
                      type="button"
                      disabled={revealed}
                      onClick={() => setPickedOrd(pickedOrd.filter((x) => x !== p))}
                      className="flex w-full items-center gap-2 rounded-lg bg-card px-3 py-2 text-right text-xs font-semibold shadow-xs cursor-pointer"
                    >
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--g)] text-[10px] text-white">
                        {i + 1}
                      </span>
                      <span>{p}</span>
                    </button>
                  ))}
                </div>
              )}
              {!revealed && (
                <div className="flex flex-wrap gap-2">
                  {shuffledOptions
                    .filter((o) => !pickedOrd.includes(o))
                    .map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setPickedOrd([...pickedOrd, opt])}
                        className="rounded-xl border border-border bg-card px-3 py-2 text-xs font-medium hover:border-[var(--g)] cursor-pointer"
                      >
                        {opt}
                      </button>
                    ))}
                </div>
              )}
              {!revealed && (
                <Button
                  className="w-full"
                  disabled={pickedOrd.length < 2}
                  onClick={() => commitScore(scoreOrder(item, pickedOrd))}
                >
                  تحقق من الترتيب
                </Button>
              )}
            </div>
          )}

          {/* TYPE: DIA */}
          {item.type === 'dia' && diaMeta && (
            <div className="space-y-3">
              <DiagramImage
                diagramKey={diaMeta.img}
                spots={diaMeta.spots}
                selectedSpots={diaSpots}
                showLabels={revealed}
                onSpotClick={revealed ? undefined : (n) => setActiveSpotNo(n)}
              />
              {!revealed && (
                <div className="space-y-3">
                  {diaMeta.spots.length > 0 && (
                    <div className="space-y-2 rounded-xl border border-border bg-muted/40 p-3">
                      <p className="text-xs font-bold">
                        {activeSpotNo
                          ? `اختر التسمية المناسبة للنقطة (${activeSpotNo}):`
                          : 'اضغط على رقم على الرسم أو اختر النقطة لتسميتها:'}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {diaMeta.spots.map((s) => (
                          <button
                            key={s.n}
                            type="button"
                            onClick={() => setActiveSpotNo(s.n)}
                            className={`rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer ${
                              activeSpotNo === s.n
                                ? 'bg-[var(--g)] text-white'
                                : diaSpots[String(s.n)]
                                ? 'bg-[var(--okbg)] text-[var(--ok)]'
                                : 'bg-card border border-border'
                            }`}
                          >
                            {s.n}: {diaSpots[String(s.n)] || '؟'}
                          </button>
                        ))}
                      </div>
                      {activeSpotNo !== null && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {diaMeta.labels.map((lab) => (
                            <button
                              key={lab}
                              type="button"
                              onClick={() => {
                                setDiaSpots((prev) => ({ ...prev, [String(activeSpotNo)]: lab }));
                                const nextUnfilled = diaMeta.spots.find(
                                  (s) => s.n !== activeSpotNo && !diaSpots[String(s.n)]
                                );
                                setActiveSpotNo(nextUnfilled ? nextUnfilled.n : null);
                              }}
                              className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs hover:border-[var(--g)] cursor-pointer"
                            >
                              {lab}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {diaMeta.nameChoices.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-bold">اسم الشكل / المخطط:</p>
                      <div className="grid grid-cols-1 gap-1.5">
                        {diaMeta.nameChoices.map((ch) => (
                          <button
                            key={ch}
                            type="button"
                            onClick={() => setDiaName(ch)}
                            className={`rounded-xl border p-2.5 text-right text-xs cursor-pointer ${
                              diaName === ch ? 'border-[var(--g)] bg-[var(--g)]/12 font-bold' : 'border-border bg-card'
                            }`}
                          >
                            {ch}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <Button
                    className="w-full"
                    onClick={() => commitScore(scoreDiagram(item, { spots: diaSpots, name: diaName }))}
                  >
                    تحقق من بيانات الرسم
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* TYPE: SC (Essay) */}
          {item.type === 'sc' && (
            <div className="space-y-3">
              {!revealed ? (
                <Button variant="outline" className="w-full" onClick={() => setRevealed(true)}>
                  إظهار عناصر الإجابة النموذجية للتقييم الذاتي
                </Button>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-muted-foreground">حدّد العناصر التي ذكرتها في إجابتك:</p>
                  {scPoints.map((pt, i) => (
                    <label
                      key={i}
                      className="flex items-start gap-2.5 rounded-xl border border-border bg-card p-3 text-xs cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={pickedPts.has(i)}
                        disabled={lastScore !== null}
                        onChange={(e) => {
                          const next = new Set(pickedPts);
                          if (e.target.checked) next.add(i);
                          else next.delete(i);
                          setPickedPts(next);
                        }}
                        className="mt-0.5 h-4 w-4 accent-[var(--g)]"
                      />
                      <span className="leading-relaxed">{pt}</span>
                    </label>
                  ))}
                  {lastScore === null && (
                    <Button
                      className="w-full"
                      onClick={() => commitScore(scPoints.length ? pickedPts.size / scPoints.length : 1)}
                    >
                      اعتماد التقييم ({pickedPts.size} / {scPoints.length})
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Instant Feedback Panel */}
          {lastScore !== null && (
            <div
              className={`rounded-2xl border p-3.5 text-xs space-y-1.5 ${
                lastScore >= 0.99
                  ? 'border-[var(--ok)]/40 bg-[var(--okbg)] text-foreground'
                  : lastScore >= 0.5
                  ? 'border-[var(--gold)]/40 bg-[var(--partbg)] text-foreground'
                  : 'border-[var(--no)]/40 bg-[var(--nobg)] text-foreground'
              }`}
            >
              <div className="font-heading text-sm font-bold">
                {lastScore >= 0.99
                  ? 'إجابة صحيحة وموفقة'
                  : lastScore >= 0.5
                  ? `إجابة صحيحة جزئياً (${Math.round(lastScore * 100)}%)`
                  : 'إجابة خاطئة — راجع التصويب'}
              </div>
              {item.correction && (
                <div>
                  <span className="font-bold">التصويب: </span>
                  {item.correction}
                </div>
              )}
              {item.type === 'ord' && (
                <div>
                  <span className="font-bold">الترتيب الصحيح: </span>
                  {splitPipes(item.answer).join(' ← ')}
                </div>
              )}
              {item.explanation && (
                <div className="arabic-reading opacity-95">
                  <span className="font-bold">الشرح الموثق: </span>
                  {item.explanation}
                </div>
              )}
              {onAskTeacher && (
                <div className="pt-2">
                  <Button size="sm" variant="outline" onClick={() => onAskTeacher(item)}>
                    <MessageCircle className="h-4 w-4 text-[var(--g)]" />
                    <span>اسأل الأستاذ عن هذا السؤال</span>
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Sticky Next Button (BottomNav is hidden during practice, so zero overlap!) */}
      {lastScore !== null && (
        <div className="fixed inset-x-0 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 mx-auto max-w-3xl px-4">
          <Button size="lg" className="w-full shadow-lg" onClick={handleNext}>
            <span>{idx + 1 >= queue.length ? 'عرض نتيجة الجلسة' : 'السؤال التالي'}</span>
            <ChevronLeft className="h-5 w-5" />
          </Button>
        </div>
      )}
    </div>
  );
}
