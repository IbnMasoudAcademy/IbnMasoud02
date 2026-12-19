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

/**
 * Canonical YYYY-MM-DD date string in Cairo timezone (`Africa/Cairo`).
 * Avoids midnight UTC rollover bugs (e.g., 22:30 UTC == 00:30 next day in Cairo).
 */
export function cairoTodayIso(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function todayDayNum(date: Date = new Date()): number {
  const [y, m, d] = cairoTodayIso(date).split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 864e5);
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

/**
 * Normalizes Egyptian local/international phones (`010...`, `10...`, `+2010...`, `002010...`, `2010...`)
 * to canonical 11-digit Egyptian format (`01XXXXXXXXX`) and international E.164 phones
 * starting with `+` or `00` (8–15 digits) to `+<country><number>`.
 */
export function normalizePhone(raw: unknown): string {
  const ascii = nd(raw);
  if (!ascii) return '';
  const stripped = ascii.replace(/[\s\-().\u200E\u200F\u202A-\u202E]/g, '');
  const hasPlus = stripped.startsWith('+');
  const has00 = !hasPlus && stripped.startsWith('00');
  const digits = stripped.replace(/\D/g, '');
  if (!digits) return '';

  // All Egyptian mobile variants -> canonical 11-digit 01[0125]XXXXXXXX
  if (/^01[0125]\d{8}$/.test(digits)) return digits;
  if (/^1[0125]\d{8}$/.test(digits)) return '0' + digits;
  if (/^201[0125]\d{8}$/.test(digits)) return '0' + digits.slice(2);
  if (/^00201[0125]\d{8}$/.test(digits)) return '0' + digits.slice(4);
  if (/^2001[0125]\d{8}$/.test(digits)) return digits.slice(2);
  if (/^002001[0125]\d{8}$/.test(digits)) return digits.slice(4);

  // International E.164 (must explicitly begin with + or 00, length 8..15 digits, non-zero country code)
  if (hasPlus || has00) {
    const e164 = has00 ? digits.slice(2) : digits;
    if (/^[1-9]\d{7,14}$/.test(e164)) {
      return '+' + e164;
    }
  }

  return digits;
}

export function isValidPhone(raw: unknown): boolean {
  const norm = normalizePhone(raw);
  return /^01[0125]\d{8}$/.test(norm) || /^\+[1-9]\d{7,14}$/.test(norm);
}

/** Backwards-compatible alias for `isValidPhone` */
export const phoneOk = isValidPhone;

export function normalizeEmail(raw: unknown): string {
  return String(raw ?? '').trim().toLowerCase();
}

/** Optional email validator: empty is valid; non-empty must match standard email format */
export function isValidOptionalEmail(raw: unknown): boolean {
  const clean = normalizeEmail(raw);
  if (!clean) return true;
  if (clean.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean);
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
    timeZone: 'Africa/Cairo',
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
    timeZone: 'Africa/Cairo',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export const QUESTION_TYPE_AR: Record<QuestionType, string> = {
  card: 'بطاقة',
  tf: 'صح وخطأ',
  mcq: 'اختيار',
  multi: 'اختيار متعدد',
  cmp: 'مقارنة',
  ord: 'ترتيب',
  dia: 'رسم',
  sc: 'مقالي',
};

export const QUESTION_TYPE_FROM_AR: Record<string, QuestionType> = {
  'بطاقة': 'card',
  'صح وخطأ': 'tf',
  'اختيار': 'mcq',
  'اختيار متعدد': 'multi',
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
