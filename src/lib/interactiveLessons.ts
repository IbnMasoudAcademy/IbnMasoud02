/**
 * Interactive Lesson Book Packs (V4.3.2)
 * - Strict runtime JSON schema validation (5 MB max, pure data only — ZERO eval / raw HTML)
 * - Strict unlocked-lesson gatekeeper (`filterInteractiveUnitsByUnlockedLessons`)
 * - Lazy per-subject IndexedDB caching for 100% offline reading
 * - Local scroll position, unit completion, step progress, and Tasmee self-rating helpers
 */
import { supabase } from './supabase';
import { getCachedInteractivePack, setCachedInteractivePack } from './offlineCache';
import type { SubjectRow, TreeNode } from './types';

export const MAX_INTERACTIVE_PACK_BYTES = 5 * 1024 * 1024; // 5 MB

export interface RichBlockItem {
  lead?: string;
  text: string;
}

export interface RichBlock {
  kind: 'p' | 'list';
  items: RichBlockItem[];
}

export type ParagraphBlock =
  | { kind: 'br' }
  | { kind: 'm' | 's' | 'h'; text: string }
  | { kind: 't'; treeId: string }
  | { kind: 'v'; first: string; second: string }
  | { kind: 'd'; title: string; chips: { label: string; explain: string }[] }
  | { kind: 'r'; hadith: string; grade: string; gradeText: string };

export interface InteractiveSegment {
  id: string;
  heading: string;
  pages: string;
  blocks: ParagraphBlock[];
  footnotes: string[];
  simplifyBlocks: RichBlock[];
  teacherNote?: string;
}

export interface InteractiveUnit {
  id: string;
  lesson_no: number;
  kind: string;
  title: string;
  pages: string;
  ijmali?: string;
  segs: InteractiveSegment[];
}

export interface InteractiveGharib {
  k: string;
  w: string;
  m: string;
  src?: string;
  unit?: string;
  lesson_no?: number;
}

export interface InteractiveTerm {
  id: string;
  group?: string;
  t: string;
  d: string;
  ex?: string;
  op?: string;
  lesson_no?: number;
}

export interface InteractiveAlam {
  id: string;
  name: string;
  bio: string;
  pages?: string;
  dabt?: string;
  dont?: string;
}

export interface InteractiveMasalah {
  id: string;
  title: string;
  pages?: string;
  q: string;
  ops: { o: string; who?: string; dl?: string }[];
  unit?: string;
  lesson_no?: number;
}

export interface InteractiveFawaid {
  t: string;
  items: string[];
}

export interface InteractiveBookTree {
  id: string;
  unit?: string;
  lesson_no?: number;
  title: string;
  root: TreeNode;
}

export interface InteractiveTasmeeItem {
  id: string;
  title: string;
  text: string;
  unit?: string;
  lesson_no?: number;
}

export interface InteractiveNazmItem {
  id: string;
  title: string;
  verses: [string, string][];
  note?: string;
  unit?: string;
  lesson_no?: number;
}

export interface InteractiveMemoCard {
  id: string;
  unit?: string;
  lesson_no?: number;
  q: string;
  a: string;
}

export interface InteractiveLessonPack {
  schemaVersion: 1;
  subjectId: string;
  generatedAt?: string;
  meta: {
    id: string;
    title: string;
    subtitle: string;
    book: string;
    pages: string;
    source: string;
  };
  labels?: {
    masail?: string;
    gharib?: string;
    fawaid?: string;
  };
  intro: { id: string; title: string; blocks: RichBlock[] }[];
  units: InteractiveUnit[];
  gharib: InteractiveGharib[];
  terms: InteractiveTerm[];
  alam: InteractiveAlam[];
  masail: InteractiveMasalah[];
  fawaid: InteractiveFawaid[];
  trees: InteractiveBookTree[];
  memo: {
    tasmee: InteractiveTasmeeItem[];
    nazm: InteractiveNazmItem[];
    cards: InteractiveMemoCard[];
  };
}

/**
 * Runtime schema validator for uploaded or downloaded interactive JSON packs.
 */
export function validateInteractivePack(raw: unknown): { ok: true; pack: InteractiveLessonPack } | { ok: false; msg: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, msg: 'ملف JSON غير صالح — يجب أن يكون كائناً منظّماً' };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.schemaVersion !== 1) {
    return { ok: false, msg: 'إصدار الحزمة غير مدعوم — استخدم أداة التحويل الرسمية' };
  }
  if (typeof obj.subjectId !== 'string' || !obj.subjectId.trim()) {
    return { ok: false, msg: 'معرّف المادة مفقود في الحزمة' };
  }
  if (!Array.isArray(obj.units) || obj.units.length === 0) {
    return { ok: false, msg: 'الحزمة لا تحتوي على وحدات دراسية' };
  }
  for (const u of obj.units) {
    if (!u || typeof u !== 'object') {
      return { ok: false, msg: 'بنية إحدى الوحدات غير صالحة' };
    }
    const unit = u as Record<string, unknown>;
    if (typeof unit.id !== 'string' || typeof unit.title !== 'string' || !Number.isInteger(unit.lesson_no) || Number(unit.lesson_no) < 1) {
      return { ok: false, msg: 'يجب أن ترتبط كل وحدة برقم درس صحيح (lesson_no)' };
    }
    if (!Array.isArray(unit.segs)) {
      return { ok: false, msg: `الوحدة ${String(unit.id)} تفتقد مصفوفة المقاطع` };
    }
  }

  return { ok: true, pack: obj as unknown as InteractiveLessonPack };
}

/**
 * Strict lesson-by-lesson gatekeeper for interactive book units:
 * Guarantees units of locked lessons NEVER render in the reader or tasmee panel.
 */
export function filterInteractiveUnitsByUnlockedLessons(
  pack: InteractiveLessonPack | null | undefined,
  unlockedLessonNos: Iterable<number>
): InteractiveUnit[] {
  if (!pack || !Array.isArray(pack.units)) return [];
  const allowed = new Set<number>();
  for (const n of unlockedLessonNos) {
    if (typeof n === 'number' && Number.isFinite(n) && n > 0) allowed.add(n);
  }
  if (allowed.size === 0) return [];
  return pack.units.filter((u) => allowed.has(u.lesson_no));
}

/**
 * Strips Arabic tashkeel / diacritics cleanly without modifying base letters.
 */
export function stripArabicTashkeel(text: string): string {
  return String(text || '').replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, '');
}

/**
 * Lazy-loads a subject's interactive book pack with IndexedDB offline-first caching.
 */
export async function fetchInteractivePack(
  subject: Pick<SubjectRow, 'subject_id' | 'interactive_pack_path' | 'interactive_pack_version'> | null | undefined
): Promise<InteractiveLessonPack | null> {
  if (!subject || !subject.subject_id) return null;
  const packPath = (subject.interactive_pack_path || '').trim();
  const packVersion = Number(subject.interactive_pack_version || 0);

  const cached = await getCachedInteractivePack(subject.subject_id);
  if (cached && (!packPath || (cached.version === packVersion && cached.pack))) {
    const v = validateInteractivePack(cached.pack);
    if (v.ok) return v.pack;
  }

  if (!packPath) return null;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    if (cached?.pack) {
      const v = validateInteractivePack(cached.pack);
      if (v.ok) return v.pack;
    }
    return null;
  }

  try {
    const { data, error } = await supabase.storage.from('course-assets').download(packPath);
    if (error || !data) {
      if (cached?.pack) {
        const v = validateInteractivePack(cached.pack);
        if (v.ok) return v.pack;
      }
      return null;
    }
    if (data.size > MAX_INTERACTIVE_PACK_BYTES) return null;
    const rawText = await data.text();
    const parsed = JSON.parse(rawText);
    const validated = validateInteractivePack(parsed);
    if (!validated.ok) return null;

    await setCachedInteractivePack({
      subjectId: subject.subject_id,
      version: packVersion,
      cachedAt: Date.now(),
      pack: validated.pack,
    });
    return validated.pack;
  } catch {
    if (cached?.pack) {
      const v = validateInteractivePack(cached.pack);
      if (v.ok) return v.pack;
    }
    return null;
  }
}

// ============================================================================
// Local Reading Progress, Scroll Position, Completed Units & Tasmee Ratings
// ============================================================================

export function saveReaderScrollPos(subjectId: string, unitId: string, scrollTop: number): void {
  if (!subjectId || !unitId) return;
  try {
    localStorage.setItem(`ims_v432_scroll_${subjectId}_${unitId}`, String(Math.max(0, Math.round(scrollTop))));
  } catch {
    // ignore
  }
}

export function getReaderScrollPos(subjectId: string, unitId: string): number {
  if (!subjectId || !unitId) return 0;
  try {
    const n = Number(localStorage.getItem(`ims_v432_scroll_${subjectId}_${unitId}`));
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function getCompletedUnits(subjectId: string): Set<string> {
  try {
    const raw = localStorage.getItem(`ims_v432_done_units_${subjectId}`);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

export function toggleCompletedUnit(subjectId: string, unitId: string): Set<string> {
  const set = getCompletedUnits(subjectId);
  if (set.has(unitId)) set.delete(unitId);
  else set.add(unitId);
  try {
    localStorage.setItem(`ims_v432_done_units_${subjectId}`, JSON.stringify([...set]));
  } catch {
    // ignore
  }
  return set;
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

export type TasmeeGrade = 'mastered' | 'hint' | 'again';

export interface TasmeeRatingEntry {
  grade: TasmeeGrade;
  dueAt: number;
  updatedAt: number;
}

export function getTasmeeRatings(subjectId: string): Record<string, TasmeeRatingEntry> {
  try {
    const raw = localStorage.getItem(`ims_v432_tasmee_${subjectId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, TasmeeRatingEntry>) : {};
  } catch {
    return {};
  }
}

export function saveTasmeeRating(
  subjectId: string,
  itemId: string,
  grade: TasmeeGrade
): Record<string, TasmeeRatingEntry> {
  const now = Date.now();
  const delayMs =
    grade === 'again'
      ? 10 * 60 * 1000 // review again in 10 min
      : grade === 'hint'
      ? 24 * 60 * 60 * 1000 // tomorrow
      : 4 * 24 * 60 * 60 * 1000; // 4 days later
  const map = getTasmeeRatings(subjectId);
  map[itemId] = { grade, dueAt: now + delayMs, updatedAt: now };
  try {
    localStorage.setItem(`ims_v432_tasmee_${subjectId}`, JSON.stringify(map));
  } catch {
    // ignore
  }
  return map;
}
