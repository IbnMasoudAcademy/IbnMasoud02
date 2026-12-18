import type { MockBlueprint, QuestionRow, StudentProgressRow } from './types';
import { shuffle, splitPipes, todayDayNum } from './utils';

export const SRS_INTERVALS = [0, 1, 2, 4, 7, 15];

/** Exact V3.9 Spaced Repetition step */
export function computeNextSrs(
  prev: StudentProgressRow | undefined,
  seat: number,
  q: QuestionRow,
  score: number
): StudentProgressRow {
  const t = todayDayNum();
  const base: StudentProgressRow = prev
    ? { ...prev }
    : {
        seat,
        question_id: q.id,
        subject_id: q.subject_id,
        lesson_no: q.lesson_no,
        box: 0,
        due_day: t,
        attempts: 0,
        score_sum: 0,
        last_day: 0,
        last_score: 0,
      };

  if (score >= 0.8) {
    base.box = base.attempts === 0 ? 2 : Math.min(5, base.box + 1);
  } else if (score >= 0.5) {
    base.box = Math.max(1, base.box);
  } else {
    base.box = 0;
  }

  base.due_day = t + (base.box === 0 ? 1 : SRS_INTERVALS[base.box]);
  base.attempts += 1;
  base.score_sum = Math.round((base.score_sum + score) * 100) / 100;
  base.last_day = t;
  base.last_score = Math.round(score * 100) / 100;
  return base;
}

export function questionFreq(q: QuestionRow): number {
  return (q.source_codes || []).filter((c) => /^[FY]/.test(c)).length;
}

export function lisLen(arr: number[]): number {
  const t: number[] = [];
  for (const x of arr) {
    let lo = 0;
    let hi = t.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (t[m] < x) lo = m + 1;
      else hi = m;
    }
    t[lo] = x;
  }
  return t.length;
}

export function scoreMulti(q: QuestionRow, picked: Set<string>): number {
  const expected = splitPipes(q.answer);
  const wrong = splitPipes(q.wrong_options);
  if (expected.length === 0) return 0;
  const ok = expected.filter((x) => picked.has(x)).length;
  const bad = [...picked].filter((x) => !expected.includes(x)).length;
  return Math.max(0, ok / expected.length - bad / Math.max(1, wrong.length));
}

export function scoreOrder(q: QuestionRow, picked: string[]): number {
  const expected = splitPipes(q.answer);
  if (expected.length === 0) return 0;
  const idx = [...new Set(picked)].map((x) => expected.indexOf(x)).filter((i) => i >= 0);
  return lisLen(idx) / expected.length;
}

export function scoreDiagram(
  q: QuestionRow,
  v: { spots?: Record<string, string>; name?: string }
): number {
  const data = q.data_json || {};
  const spots = Array.isArray(data.spots) ? (data.spots as { n: number; lab: string }[]) : [];
  const expectedName = String(data.name || q.answer || '');
  const matchedSpots = spots.filter((s) => v.spots?.[String(s.n)] === s.lab).length;
  const nameMatch = v.name === expectedName ? 1 : 0;
  return (matchedSpots + nameMatch) / (spots.length + 1);
}

/** Build daily review queue interleaving due items first and fresh items */
export function buildDailyQueue(
  items: QuestionRow[],
  progressMap: Map<string, StudentProgressRow>,
  limit = 15
): { queue: QuestionRow[]; dueCount: number; freshCount: number } {
  const t = todayDayNum();
  const due = items
    .filter((i) => {
      const p = progressMap.get(i.id);
      return p && p.due_day <= t;
    })
    .sort((a, b) => {
      const pa = progressMap.get(a.id)!;
      const pb = progressMap.get(b.id)!;
      return pa.due_day - pb.due_day || pa.box - pb.box;
    });

  const fresh = items
    .filter((i) => !progressMap.has(i.id) && i.type !== 'sc')
    .sort((a, b) => a.lesson_no - b.lesson_no || questionFreq(b) - questionFreq(a));

  const dSlice = due.slice(0, limit);
  const fSlice = fresh.slice(0, Math.max(0, limit - dSlice.length));
  const queue: QuestionRow[] = [];
  const dCopy = dSlice.slice();
  const fCopy = fSlice.slice();
  while (dCopy.length || fCopy.length) {
    if (dCopy.length) queue.push(dCopy.shift()!);
    if (fCopy.length) queue.push(fCopy.shift()!);
  }
  return { queue, dueCount: dSlice.length, freshCount: fSlice.length };
}

/** Weighted random pick favoring exam frequency & traps */
export function wpick<T extends QuestionRow>(arr: T[], n: number): T[] {
  return arr
    .map((x) => ({ x, k: Math.random() * (1 + questionFreq(x)) + (x.is_trap ? 0.4 : 0) }))
    .sort((a, b) => b.k - a.k)
    .slice(0, n)
    .map((o) => o.x);
}

/** Consecutive study days ending today or yesterday */
export function computeStreak(studyDays: Map<number, number>): number {
  const t = todayDayNum();
  let cursor = studyDays.has(t) ? t : studyDays.has(t - 1) ? t - 1 : -1;
  if (cursor === -1) return 0;
  let streak = 0;
  while (studyDays.has(cursor)) {
    streak += 1;
    cursor -= 1;
  }
  return streak;
}

export function roundQuarter(x: number): number {
  return Math.round(x * 4) / 4;
}

export interface AchievementBadge {
  id: string;
  title: string;
  desc: string;
  unlocked: boolean;
  icon: 'trophy' | 'flame' | 'shield' | 'calendar';
}

export function computeBadges(params: {
  lessonMasteries: number[];
  streak: number;
  masteredTraps: number;
  attendancePct: number | null;
}): AchievementBadge[] {
  return [
    {
      id: 'first_lesson',
      title: 'أول درس متقن',
      desc: 'إتقان درس كامل بنسبة 80% فأكثر',
      unlocked: params.lessonMasteries.some((m) => m >= 0.8),
      icon: 'trophy',
    },
    {
      id: 'streak_7',
      title: 'سلسلة 7 أيام',
      desc: 'المواظبة على المراجعة 7 أيام متتالية',
      unlocked: params.streak >= 7,
      icon: 'flame',
    },
    {
      id: 'trap_hunter',
      title: 'صياد الفخاخ',
      desc: 'إتقان 10 أسئلة من الفخاخ المتكررة',
      unlocked: params.masteredTraps >= 10,
      icon: 'shield',
    },
    {
      id: 'attendance_90',
      title: 'حضور منتظم',
      desc: 'نسبة حضور 90% فأكثر في المحاضرات',
      unlocked: params.attendancePct !== null && params.attendancePct >= 90,
      icon: 'calendar',
    },
  ];
}

export function buildMockExamQuestions(
  items: QuestionRow[],
  blueprint: MockBlueprint
): { sectionKey: string; title: string; marksPerItem: number; items: QuestionRow[] }[] {
  const used = new Set<string>();
  return blueprint.sections.map((sec) => {
    const picked: QuestionRow[] = [];
    let marksSum = 0;
    let countSum = 0;
    for (const part of sec.parts) {
      const pool = items.filter((i) => i.type === part.type && !used.has(i.id));
      const chosen = shuffle(wpick(pool, part.count));
      chosen.forEach((c) => {
        used.add(c.id);
        picked.push(c);
      });
      marksSum += part.marks;
      countSum += part.count;
    }
    const marksPerItem = countSum > 0 ? marksSum / countSum : 1;
    return {
      sectionKey: sec.key,
      title: sec.title,
      marksPerItem,
      items: picked,
    };
  });
}
