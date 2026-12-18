import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { QuestionType, StaffRole } from './types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Normalize Arabic-Indic (٠-٩) and Persian (۰-۹) digits to ASCII */
export function nd(s: unknown): string {
  return String(s ?? '')
    .trim()
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

export function todayDayNum(): number {
  const d = new Date();
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
}

export function splitPipes(val: unknown): string[] {
  return String(val ?? '')
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function firstName(name: string): string {
  return String(name || '').trim().split(/\s+/)[0] || '';
}

export function phoneOk(p: string): boolean {
  return /^01[0125]\d{8}$/.test(nd(p).replace(/\D/g, ''));
}

export function relDays(isoOrMs: string | number | null | undefined): string {
  if (!isoOrMs) return 'لم يبدأ';
  const ms = typeof isoOrMs === 'number' ? isoOrMs : new Date(isoOrMs).getTime();
  if (Number.isNaN(ms)) return 'لم يبدأ';
  const diffDays = Math.floor((Date.now() - ms) / 86400000);
  if (diffDays <= 0) return 'اليوم';
  if (diffDays === 1) return 'أمس';
  if (diffDays === 2) return 'منذ يومين';
  if (diffDays <= 10) return `منذ ${diffDays} أيام`;
  return `منذ ${diffDays} يوماً`;
}

export function formatArDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('ar-EG', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatArDateShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('ar-EG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export const QUESTION_TYPE_AR: Record<QuestionType, string> = {
  card: 'بطاقة',
  tf: 'صح وخطأ',
  mcq: 'اختيار',
  multi: 'أكمل',
  cmp: 'مقارنة',
  ord: 'ترتيب',
  dia: 'رسم',
  sc: 'مقالي',
};

export const QUESTION_TYPE_FROM_AR: Record<string, QuestionType> = {
  'بطاقة': 'card',
  'صح وخطأ': 'tf',
  'اختيار': 'mcq',
  'أكمل': 'multi',
  'مقارنة': 'cmp',
  'ترتيب': 'ord',
  'رسم': 'dia',
  'مقالي': 'sc',
};

export const ROLE_LABEL_AR: Record<StaffRole | 'student', string> = {
  student: 'طالب',
  teacher: 'معلم',
  assistant: 'مساعد معلم',
  class_supervisor: 'مشرف فرقة',
  general_supervisor: 'مشرف عام',
  owner: 'مدير النظام',
};

export function isLessonUnlockedNow(lesson: { is_unlocked: boolean; unlock_at?: string | null }): boolean {
  if (lesson.is_unlocked) return true;
  if (lesson.unlock_at && new Date(lesson.unlock_at).getTime() <= Date.now()) return true;
  return false;
}

export function shuffle<T>(arr: T[]): T[] {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
