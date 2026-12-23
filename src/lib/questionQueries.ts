import { supabase } from './supabase';
import type { QuestionRow } from './types';

/**
 * Explicit column projections (NO select('*')) to keep network payloads lean
 * and avoid pulling unused metadata columns into the browser / IndexedDB cache.
 */
export const STUDENT_QUESTION_COLUMNS =
  'id,subject_id,lesson_no,type,question,answer,correction,wrong_options,explanation,source_codes,is_trap,is_active,is_exam_only,is_reserve,data_json';

export const STAFF_BANK_QUESTION_COLUMNS =
  'id,subject_id,lesson_no,type,question,answer,correction,wrong_options,explanation,source_codes,is_trap,is_active,is_exam_only,is_reserve,data_json,added_by,source_meta';

export const STAFF_EXAM_POOL_COLUMNS =
  'id,subject_id,lesson_no,type,question,source_codes,is_trap,is_active,is_exam_only,is_reserve';

const SUPABASE_BATCH_SIZE = 1000;
export const STAFF_BANK_PAGE_SIZE = 30;

export type StaffBankFilter = 'primary' | 'reserve' | 'exam_only';

export interface StaffQuestionCounts {
  total: number;
  primary: number;
  studyPrimary: number;
  reserve: number;
  examOnly: number;
}

export interface StaffQuestionsPageResult {
  items: QuestionRow[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/**
 * Sanitizes user search text before interpolating into a PostgREST `.or()` filter.
 * Prevents syntax breaks on commas, parentheses, or wildcard characters.
 */
function sanitizeSearchTerm(raw: string): string {
  return raw.trim().replace(/[(),%*_\\]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Strict lesson-by-lesson gatekeeper:
 * Returns ONLY active, non-reserve, non-exam-only questions whose `lesson_no` belongs to
 * the currently unlocked lessons set. Guarantees locked/future lessons NEVER leak into
 * student study, daily review, custom practice, bookmarks, traps, or mock exams.
 */
export function filterQuestionsByUnlockedLessons(
  questions: QuestionRow[],
  unlockedLessonNos: Iterable<number>
): QuestionRow[] {
  const allowed = new Set<number>();
  for (const n of unlockedLessonNos) {
    if (typeof n === 'number' && Number.isFinite(n) && n > 0) {
      allowed.add(n);
    }
  }
  if (allowed.size === 0) return [];
  return questions.filter(
    (q) =>
      q &&
      q.is_active !== false &&
      !q.is_reserve &&
      !q.is_exam_only &&
      allowed.has(q.lesson_no)
  );
}

/**
 * Fetches active non-reserve, non-exam-only questions for a single subject
 * in deterministic 1,000-row batches via `.range(from, from + 999)` until exhausted.
 * When `unlockedLessonNos` is provided, strictly restricts the database query to those
 * unlocked lesson numbers (returning `[]` immediately if no lessons are unlocked yet).
 */
export async function fetchStudentSubjectQuestions(
  subjectId: string,
  unlockedLessonNos?: number[]
): Promise<QuestionRow[]> {
  if (!subjectId) return [];

  let scopedLessons: number[] | null = null;
  if (unlockedLessonNos !== undefined) {
    scopedLessons = Array.from(
      new Set(unlockedLessonNos.filter((n) => typeof n === 'number' && Number.isFinite(n) && n > 0))
    );
    if (scopedLessons.length === 0) return [];
  }

  const all: QuestionRow[] = [];
  let from = 0;

  while (true) {
    let query = supabase
      .from('questions')
      .select(STUDENT_QUESTION_COLUMNS)
      .eq('subject_id', subjectId)
      .eq('is_active', true)
      .eq('is_reserve', false)
      .eq('is_exam_only', false);

    if (scopedLessons) {
      query = query.in('lesson_no', scopedLessons);
    }

    const { data, error } = await query
      .order('lesson_no', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + SUPABASE_BATCH_SIZE - 1);

    if (error) throw error;
    const batch = (data || []) as unknown as QuestionRow[];
    all.push(...batch);
    if (batch.length < SUPABASE_BATCH_SIZE) break;
    from += SUPABASE_BATCH_SIZE;
  }

  return scopedLessons ? filterQuestionsByUnlockedLessons(all, scopedLessons) : all;
}

/**
 * Lightweight exact head counts for staff KPIs & bank filter badges
 * (downloads zero question rows).
 */
export async function fetchStaffQuestionCounts(subjectId: string): Promise<StaffQuestionCounts> {
  if (!subjectId) {
    return { total: 0, primary: 0, studyPrimary: 0, reserve: 0, examOnly: 0 };
  }

  const [totalRes, primaryRes, studyPrimaryRes, reserveRes, examOnlyRes] = await Promise.all([
    supabase
      .from('questions')
      .select('id', { count: 'exact', head: true })
      .eq('subject_id', subjectId),
    supabase
      .from('questions')
      .select('id', { count: 'exact', head: true })
      .eq('subject_id', subjectId)
      .eq('is_reserve', false),
    supabase
      .from('questions')
      .select('id', { count: 'exact', head: true })
      .eq('subject_id', subjectId)
      .eq('is_active', true)
      .eq('is_reserve', false)
      .eq('is_exam_only', false),
    supabase
      .from('questions')
      .select('id', { count: 'exact', head: true })
      .eq('subject_id', subjectId)
      .eq('is_reserve', true),
    supabase
      .from('questions')
      .select('id', { count: 'exact', head: true })
      .eq('subject_id', subjectId)
      .eq('is_exam_only', true),
  ]);

  return {
    total: totalRes.count || 0,
    primary: primaryRes.count || 0,
    studyPrimary: studyPrimaryRes.count || 0,
    reserve: reserveRes.count || 0,
    examOnly: examOnlyRes.count || 0,
  };
}

/**
 * True Server-Side Pagination (default 30 items/page) with server-side filters and search
 * for the Staff Question Bank (`BankAndExamsPanel`).
 */
export async function fetchStaffQuestionsPage(params: {
  subjectId: string;
  filter: StaffBankFilter;
  search?: string;
  page: number;
  pageSize?: number;
}): Promise<StaffQuestionsPageResult> {
  const pageSize = params.pageSize || STAFF_BANK_PAGE_SIZE;
  const safePage = Math.max(1, params.page);
  const from = (safePage - 1) * pageSize;
  const to = from + pageSize - 1;

  if (!params.subjectId) {
    return { items: [], totalCount: 0, page: 1, pageSize, totalPages: 1 };
  }

  let query = supabase
    .from('questions')
    .select(STAFF_BANK_QUESTION_COLUMNS, { count: 'exact' })
    .eq('subject_id', params.subjectId);

  if (params.filter === 'reserve') {
    query = query.eq('is_reserve', true);
  } else if (params.filter === 'exam_only') {
    query = query.eq('is_exam_only', true);
  } else {
    query = query.eq('is_reserve', false);
  }

  const term = sanitizeSearchTerm(params.search || '');
  if (term) {
    query = query.or(`question.ilike.%${term}%,id.ilike.%${term}%`);
  }

  const { data, count, error } = await query
    .order('lesson_no', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to);

  // Gracefully recover if requested offset exceeds current filtered row count (PostgREST PGRST103 / HTTP 416)
  if (error) {
    if (error.code === 'PGRST103' && safePage > 1) {
      return fetchStaffQuestionsPage({ ...params, page: 1 });
    }
    throw error;
  }

  const totalCount = count || 0;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  return {
    items: (data || []) as unknown as QuestionRow[],
    totalCount,
    page: Math.min(safePage, totalPages),
    pageSize,
    totalPages,
  };
}

/**
 * On-demand paginated pool loader for the Smart Exam Builder (`tf, mcq, multi, ord, dia`).
 * Loads all matching timed questions across 1,000-row batches ONLY when the teacher opens the exam builder.
 */
export async function fetchStaffExamPool(
  subjectId: string,
  includeReserve: boolean
): Promise<QuestionRow[]> {
  if (!subjectId) return [];
  const all: QuestionRow[] = [];
  let from = 0;

  while (true) {
    let q = supabase
      .from('questions')
      .select(STAFF_EXAM_POOL_COLUMNS)
      .eq('subject_id', subjectId)
      .eq('is_active', true)
      .in('type', ['tf', 'mcq', 'multi', 'ord', 'dia']);

    if (!includeReserve) {
      q = q.eq('is_reserve', false);
    }

    const { data, error } = await q
      .order('lesson_no', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + SUPABASE_BATCH_SIZE - 1);

    if (error) throw error;
    const batch = (data || []) as unknown as QuestionRow[];
    all.push(...batch);
    if (batch.length < SUPABASE_BATCH_SIZE) break;
    from += SUPABASE_BATCH_SIZE;
  }

  return all;
}

/**
 * Fetches minimal question text map for a specific list of question IDs (e.g. Exam Results Analytics).
 */
export async function fetchQuestionTextsByIds(ids: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const unique = Array.from(new Set(ids.filter(Boolean)));
  for (let i = 0; i < unique.length; i += 200) {
    const chunk = unique.slice(i, i + 200);
    const { data, error } = await supabase.from('questions').select('id,question').in('id', chunk);
    if (error) throw error;
    (data || []).forEach((r: { id: string; question: string }) => {
      map.set(r.id, r.question);
    });
  }
  return map;
}
