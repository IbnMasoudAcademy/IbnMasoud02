import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Loader2, Send } from 'lucide-react';
import { toast } from 'sonner';
import { callSubmitExam } from '@/lib/supabase';
import type { ExamAttemptRow, ExamRow, QuestionRow } from '@/lib/types';
import { QUESTION_TYPE_AR } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { DiagramImage } from '@/components/shared/DiagramImage';

interface SanitizedExamQuestion {
  id: string;
  subject_id: string;
  lesson_no: number;
  type: QuestionRow['type'];
  question: string;
  options: string[];
  data_json: Record<string, unknown>;
  is_trap: boolean;
}

export function TimedExamRunner({
  exam,
  onFinished,
  onCancel,
}: {
  exam: ExamRow;
  onFinished: () => void;
  onCancel: () => void;
}) {
  const draftKey = `ims_v4_exam_draft_${exam.id}`;
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [questions, setQuestions] = useState<SanitizedExamQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, unknown>>(() => {
    try {
      return JSON.parse(localStorage.getItem(draftKey) || '{}');
    } catch {
      return {};
    }
  });
  const [activeIdx, setActiveIdx] = useState(0);
  const [endAtMs, setEndAtMs] = useState<number | null>(null);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [result, setResult] = useState<{
    attempt: ExamAttemptRow;
    reveal: boolean;
    reviewItems: QuestionRow[] | null;
  } | null>(null);
  const autoSubmittedRef = useRef(false);

  useEffect(() => {
    let mounted = true;
    callSubmitExam<{
      server_now: number;
      end_at: number | null;
      attempt: ExamAttemptRow;
      questions: SanitizedExamQuestion[];
    }>({ action: 'start', exam_id: exam.id }).then((res) => {
      if (!mounted) return;
      setLoading(false);
      if (!res.ok) {
        toast.error(res.msg || 'تعذّر بدء الامتحان');
        onCancel();
        return;
      }
      setClockOffsetMs(res.server_now - Date.now());
      setEndAtMs(res.end_at);
      setQuestions(res.questions || []);
    });
    return () => {
      mounted = false;
    };
  }, [exam.id, onCancel]);

  const setAnswer = (qId: string, value: unknown) => {
    setAnswers((prev) => {
      const next = { ...prev, [qId]: value };
      try {
        localStorage.setItem(draftKey, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleSubmit = useCallback(async () => {
    if (submitting || result) return;
    setSubmitting(true);
    try {
      const res = await callSubmitExam<{
        attempt: ExamAttemptRow;
        reveal: boolean;
        review_items: QuestionRow[] | null;
      }>({ action: 'submit', exam_id: exam.id, answers });

      if (!res.ok) {
        toast.error(res.msg || 'تعذّر تسليم الامتحان، حاول مرة أخرى');
        return;
      }
      try {
        localStorage.removeItem(draftKey);
      } catch {
        // ignore
      }
      setResult({
        attempt: res.attempt,
        reveal: res.reveal,
        reviewItems: res.review_items,
      });
      toast.success('تم تسليم الامتحان وتصحيحه بنجاح');
    } finally {
      setSubmitting(false);
    }
  }, [answers, draftKey, exam.id, result, submitting]);

  // Server-synchronized countdown timer
  useEffect(() => {
    if (!endAtMs || result) return;
    const tick = () => {
      const nowServer = Date.now() + clockOffsetMs;
      const rem = Math.max(0, Math.floor((endAtMs - nowServer) / 1000));
      setSecondsLeft(rem);
      if (rem === 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void handleSubmit();
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [clockOffsetMs, endAtMs, handleSubmit, result]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-16 gap-3 text-muted-foreground">
        <Loader2 className="h-8 w-8 animate-spin text-[var(--g)]" />
        <p className="text-sm font-medium">جارٍ تهيئة الامتحان ومزامنة ساعة الخادم...</p>
      </div>
    );
  }

  if (result) {
    return (
      <div className="space-y-4">
        <Card className="overflow-hidden border-[var(--g)]/30">
          <div className="bg-[var(--gfield)] p-6 text-center text-white islamic-hero-pattern">
            <CheckCircle2 className="mx-auto mb-2 h-10 w-10 text-[var(--gold)]" />
            <h2 className="font-heading text-lg font-bold">{exam.title}</h2>
            <div className="mt-3 text-4xl font-extrabold text-[var(--gold)] tabular-nums">
              {result.attempt.score} / {result.attempt.max_score}
            </div>
            <p className="mt-1 text-sm font-semibold">النسبة: {result.attempt.pct}% • المدة: {result.attempt.minutes} دقيقة</p>
            {result.attempt.is_late && (
              <Badge variant="danger" className="mt-2">
                سُلّم بعد انتهاء الوقت
              </Badge>
            )}
          </div>
          <CardContent className="p-4 space-y-3">
            {!result.reveal ? (
              <div className="rounded-xl border border-[var(--gold)]/40 bg-[var(--partbg)] p-3 text-xs text-center font-semibold">
                سيظهر التصحيح النموذجي بعد انتهاء موعد إغلاق الامتحان.
              </div>
            ) : (
              result.reviewItems && (
                <div className="space-y-2.5">
                  <h3 className="font-heading text-sm font-bold">التصحيح النموذجي</h3>
                  {result.reviewItems.map((q, i) => {
                    const sc = result.attempt.details_json?.[i] ?? 0;
                    return (
                      <div key={q.id} className="rounded-xl border border-border bg-muted/40 p-3 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold">س{i + 1}: {q.question}</span>
                          <Badge variant={sc >= 0.99 ? 'success' : sc >= 0.5 ? 'gold' : 'danger'}>
                            {sc} / 1
                          </Badge>
                        </div>
                        <div className="text-[var(--ok)] font-semibold">
                          الإجابة النموذجية: {q.correction || q.answer}
                        </div>
                        {q.explanation && <div className="text-muted-foreground">{q.explanation}</div>}
                      </div>
                    );
                  })}
                </div>
              )
            )}
            <Button className="w-full" onClick={onFinished}>
              العودة لقائمة الامتحانات
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const q = questions[activeIdx];
  if (!q) return null;

  const answeredCount = questions.filter((item) => {
    const v = answers[item.id];
    if (Array.isArray(v)) return v.length > 0;
    return v !== undefined && v !== null && v !== '';
  }).length;

  const isUrgent = secondsLeft !== null && secondsLeft <= 60;
  const timeText =
    secondsLeft !== null
      ? `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, '0')}`
      : 'مفتوح';

  return (
    <div className="space-y-3 pb-24">
      {/* Sticky Exam Header */}
      <Card className={isUrgent ? 'border-[var(--no)] bg-[var(--nobg)]/40' : ''}>
        <CardContent className="flex items-center justify-between gap-2 p-3">
          <div className="min-w-0">
            <div className="truncate font-heading text-sm font-bold">{exam.title}</div>
            <div className="text-[11px] text-muted-foreground">
              أجبت {answeredCount} من {questions.length}
            </div>
          </div>
          <div
            className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm font-extrabold tabular-nums ${
              isUrgent ? 'bg-[var(--no)] text-white animate-pulse' : 'bg-[var(--g)]/12 text-[var(--g)]'
            }`}
          >
            <Clock className="h-4 w-4" />
            <span>{timeText}</span>
          </div>
        </CardContent>
      </Card>

      {/* Question Palette */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        {questions.map((item, i) => {
          const hasAns = answers[item.id] !== undefined && answers[item.id] !== '';
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveIdx(i)}
              className={`h-9 min-w-9 shrink-0 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                i === activeIdx
                  ? 'bg-[var(--g)] text-white shadow-sm'
                  : hasAns
                  ? 'bg-[var(--okbg)] text-[var(--ok)] border border-[var(--ok)]/30'
                  : 'bg-card border border-border text-muted-foreground'
              }`}
            >
              {i + 1}
            </button>
          );
        })}
      </div>

      {/* Active Question */}
      <Card>
        <CardContent className="p-4 space-y-4">
          <div className="flex items-center justify-between">
            <Badge>{QUESTION_TYPE_AR[q.type]}</Badge>
            <span className="text-xs text-muted-foreground">السؤال {activeIdx + 1} من {questions.length}</span>
          </div>

          <h3 className="font-heading text-base font-bold leading-relaxed">{q.question}</h3>

          {q.type === 'tf' && (
            <div className="grid grid-cols-2 gap-2.5">
              {['صح', 'خطأ'].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setAnswer(q.id, val)}
                  className={`min-h-[48px] rounded-xl border text-sm font-bold cursor-pointer ${
                    answers[q.id] === val
                      ? 'border-[var(--g)] bg-[var(--g)] text-white'
                      : 'border-border bg-card hover:bg-muted'
                  }`}
                >
                  {val}
                </button>
              ))}
            </div>
          )}

          {q.type === 'mcq' && (
            <div className="space-y-2">
              {Boolean(q.data_json?.img) && <DiagramImage diagramKey={String(q.data_json.img)} />}
              {q.options.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setAnswer(q.id, opt)}
                  className={`w-full rounded-xl border p-3.5 text-right text-sm cursor-pointer ${
                    answers[q.id] === opt
                      ? 'border-[var(--g)] bg-[var(--g)]/12 font-bold'
                      : 'border-border bg-card hover:bg-muted/60'
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          )}

          {q.type === 'multi' && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">اختر جميع الإجابات الصحيحة:</p>
              {q.options.map((opt) => {
                const list = Array.isArray(answers[q.id]) ? (answers[q.id] as string[]) : [];
                const active = list.includes(opt);
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      const next = active ? list.filter((x) => x !== opt) : [...list, opt];
                      setAnswer(q.id, next);
                    }}
                    className={`w-full rounded-xl border p-3 text-right text-sm cursor-pointer ${
                      active ? 'border-[var(--g)] bg-[var(--g)]/12 font-bold' : 'border-border bg-card'
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          )}

          {q.type === 'ord' && (
            <div className="space-y-2.5">
              <p className="text-xs text-muted-foreground">اضغط العناصر بالترتيب الصحيح:</p>
              {Array.isArray(answers[q.id]) && (answers[q.id] as string[]).length > 0 && (
                <div className="space-y-1 rounded-xl border border-dashed border-[var(--g)]/40 bg-muted/40 p-2">
                  {(answers[q.id] as string[]).map((p, i) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setAnswer(q.id, (answers[q.id] as string[]).filter((x) => x !== p))}
                      className="flex w-full items-center gap-2 rounded-lg bg-card px-2.5 py-2 text-right text-xs font-semibold cursor-pointer"
                    >
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--g)] text-[10px] text-white">
                        {i + 1}
                      </span>
                      <span>{p}</span>
                    </button>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {q.options
                  .filter((o) => !((answers[q.id] as string[]) || []).includes(o))
                  .map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setAnswer(q.id, [...((answers[q.id] as string[]) || []), opt])}
                      className="rounded-xl border border-border bg-card px-3 py-2 text-xs cursor-pointer"
                    >
                      {opt}
                    </button>
                  ))}
              </div>
            </div>
          )}

          {q.type === 'dia' && (
            <div className="space-y-3">
              <DiagramImage
                diagramKey={String(q.data_json?.img || '')}
                spots={((q.data_json?.spots as { n: number; x: number; y: number }[]) || [])}
                selectedSpots={((answers[q.id] as { spots?: Record<string, string> })?.spots) || {}}
              />
              {Array.isArray(q.data_json?.name_choices) && (
                <div className="space-y-1.5">
                  <p className="text-xs font-bold">اختر اسم الشكل:</p>
                  {(q.data_json.name_choices as string[]).map((ch) => {
                    const cur = (answers[q.id] as { spots?: Record<string, string>; name?: string }) || { spots: {} };
                    return (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => setAnswer(q.id, { ...cur, name: ch })}
                        className={`w-full rounded-xl border p-2.5 text-right text-xs cursor-pointer ${
                          cur.name === ch ? 'border-[var(--g)] bg-[var(--g)]/12 font-bold' : 'border-border bg-card'
                        }`}
                      >
                        {ch}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Navigation + Submit */}
          <div className="flex items-center justify-between gap-2 pt-3 border-t border-border">
            <Button
              variant="outline"
              disabled={activeIdx === 0}
              onClick={() => setActiveIdx((i) => Math.max(0, i - 1))}
            >
              السابق
            </Button>

            {activeIdx < questions.length - 1 ? (
              <Button onClick={() => setActiveIdx((i) => Math.min(questions.length - 1, i + 1))}>
                التالي
              </Button>
            ) : (
              <Button
                variant={confirmSubmit ? 'destructive' : 'default'}
                disabled={submitting}
                onClick={() => {
                  if (!confirmSubmit) {
                    setConfirmSubmit(true);
                    setTimeout(() => setConfirmSubmit(false), 4000);
                    return;
                  }
                  void handleSubmit();
                }}
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : confirmSubmit ? (
                  <AlertTriangle className="h-4 w-4" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                <span>{confirmSubmit ? 'اضغط مرة أخرى لتأكيد التسليم' : 'تسليم الامتحان'}</span>
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
