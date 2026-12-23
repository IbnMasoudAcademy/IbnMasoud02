/**
 * Local Daily Study Goal & Weekly Grace-Day Streak Protection (V4.3.2)
 * Stored strictly in localStorage — ZERO database schema modifications required.
 */
import { todayDayNum } from './utils';

const DAILY_GOAL_KEY = 'ims_v432_daily_goal';
export const DEFAULT_DAILY_GOAL = 10;
export const DAILY_GOAL_OPTIONS = [5, 10, 15, 20] as const;

export function getDailyGoal(): number {
  try {
    const n = Number(localStorage.getItem(DAILY_GOAL_KEY));
    if (Number.isInteger(n) && n >= 5 && n <= 50) return n;
  } catch {
    // ignore
  }
  return DEFAULT_DAILY_GOAL;
}

export function setDailyGoal(goal: number): number {
  const safe = Math.min(50, Math.max(5, Math.round(goal)));
  try {
    localStorage.setItem(DAILY_GOAL_KEY, String(safe));
  } catch {
    // ignore
  }
  return safe;
}

export interface StreakWithGraceResult {
  streak: number;
  graceUsedThisWeek: boolean;
}

/**
 * Computes consecutive study streak allowing ONE weekly grace day
 * (at most 1 single missed day per 7-day window) so a single busy day never
 * abruptly resets a student's hard-earned study streak.
 */
export function computeStreakWithGrace(studyDays: Map<number, number>): StreakWithGraceResult {
  const t = todayDayNum();
  const hasToday = (studyDays.get(t) || 0) > 0;
  const hasYesterday = (studyDays.get(t - 1) || 0) > 0;
  const hasTwoDaysAgo = (studyDays.get(t - 2) || 0) > 0;

  let cursor = -1;
  let graceUsedInRecent7 = false;

  if (hasToday) {
    cursor = t;
  } else if (hasYesterday) {
    cursor = t - 1;
  } else if (hasTwoDaysAgo) {
    // Yesterday was missed, protected by 1 weekly grace day
    cursor = t - 2;
    graceUsedInRecent7 = true;
  } else {
    return { streak: 0, graceUsedThisWeek: false };
  }

  let streak = 0;
  let lastGraceDay: number | null = graceUsedInRecent7 ? t - 1 : null;

  while (cursor > 0 && streak < 3650) {
    if ((studyDays.get(cursor) || 0) > 0) {
      streak += 1;
      cursor -= 1;
    } else {
      // Allow bridging a single missed day ONLY if no grace day was used within 7 days AND previous day has study
      const canUseGrace =
        (studyDays.get(cursor - 1) || 0) > 0 &&
        (lastGraceDay === null || lastGraceDay - cursor >= 7);
      if (canUseGrace) {
        lastGraceDay = cursor;
        if (t - cursor < 7) graceUsedInRecent7 = true;
        cursor -= 1;
      } else {
        break;
      }
    }
  }

  return { streak, graceUsedThisWeek: graceUsedInRecent7 };
}

/**
 * Maps a lesson's mastery percentage (0..100) into 4 calm visual levels.
 */
export function getLessonMasteryLevel(pct: number): {
  label: string;
  variant: 'muted' | 'gold' | 'default' | 'success';
} {
  if (pct <= 0) return { label: 'لم يبدأ', variant: 'muted' };
  if (pct < 60) return { label: 'قيد التعلّم', variant: 'gold' };
  if (pct < 85) return { label: 'متقن', variant: 'default' };
  return { label: 'متقن بامتياز', variant: 'success' };
}

export type LessonStepKey = 'book' | 'map' | 'practice';

export function getLessonCompletedSteps(seat: number, subjectId: string, lessonNo: number): Set<LessonStepKey> {
  try {
    const raw = localStorage.getItem(`ims_v432_steps_${seat}_${subjectId}_${lessonNo}`);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr as LessonStepKey[]) : new Set();
  } catch {
    return new Set();
  }
}

export function markLessonStepDone(
  seat: number,
  subjectId: string,
  lessonNo: number,
  step: LessonStepKey
): Set<LessonStepKey> {
  const set = getLessonCompletedSteps(seat, subjectId, lessonNo);
  set.add(step);
  try {
    localStorage.setItem(`ims_v432_steps_${seat}_${subjectId}_${lessonNo}`, JSON.stringify([...set]));
  } catch {
    // ignore
  }
  return set;
}
