import { firstName, normalizePhone } from './utils';

export const DEFAULT_PUBLIC_APP_URL =
  import.meta.env.VITE_PUBLIC_APP_URL || 'https://ibnmasoudacademy.github.io/IbnMasoud02/';

let cachedPublicAppUrl: string = DEFAULT_PUBLIC_APP_URL;

/**
 * Ensures WhatsApp messages NEVER emit `https://localhost`, `127.0.0.1`, or `capacitor://`
 * (which Android Capacitor WebView reports as `window.location.origin`).
 */
export function resolvePublicAppUrl(candidate?: string | null): string {
  const raw = String(candidate ?? '').trim();
  if (!raw) return DEFAULT_PUBLIC_APP_URL;
  const lower = raw.toLowerCase();
  if (
    lower.includes('localhost') ||
    lower.includes('127.0.0.1') ||
    lower.includes('0.0.0.0') ||
    lower.startsWith('capacitor://') ||
    lower.startsWith('ionic://') ||
    lower.startsWith('file://')
  ) {
    return DEFAULT_PUBLIC_APP_URL;
  }
  if (!/^https?:\/\/[^\s]+$/i.test(raw)) {
    return DEFAULT_PUBLIC_APP_URL;
  }
  return raw;
}

export function setCachedPublicAppUrl(url?: string | null): void {
  cachedPublicAppUrl = resolvePublicAppUrl(url);
}

export function getCachedPublicAppUrl(): string {
  return cachedPublicAppUrl;
}

/**
 * Builds a pre-filled login URL (`?seat=` or `?code=`) for frictionless entry.
 * SECURITY: NEVER includes PIN/password in query parameters.
 */
export function buildPreFilledLoginUrl(
  accountType: 'student' | 'staff',
  code: string | number,
  baseUrl?: string | null
): string {
  const base = resolvePublicAppUrl(baseUrl || cachedPublicAppUrl);
  const cleanCode = String(code ?? '').trim();
  if (!cleanCode) return base;
  const param = accountType === 'staff' ? 'code' : 'seat';
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}${param}=${encodeURIComponent(cleanCode)}`;
}

/**
 * Builds a direct class registration link (`?register=<class_id>`).
 */
export function buildDirectRegistrationUrl(classId: string, baseUrl?: string | null): string {
  const base = resolvePublicAppUrl(baseUrl || cachedPublicAppUrl);
  const cleanClass = String(classId ?? '').trim();
  if (!cleanClass) return base;
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}register=${encodeURIComponent(cleanClass)}`;
}

/**
 * Converts any valid Egyptian or international E.164 phone into bare digits for `https://wa.me/{digits}`.
 */
export function waNum(phone: string): string {
  const norm = normalizePhone(phone);
  if (/^01[0125]\d{8}$/.test(norm)) return '20' + norm.slice(1);
  if (/^\+[1-9]\d{7,14}$/.test(norm)) return norm.slice(1);
  return '';
}

export function waLink(phone: string, text: string): string {
  const num = waNum(phone);
  if (!num) return '';
  return `https://wa.me/${num}?text=${encodeURIComponent(text)}`;
}

export function waShare(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export type WaTemplateKey = 'login' | 'remind' | 'result' | 'notice' | 'examRes' | 'lessonOpen' | 'manualRes';

export function buildWaMessage(
  key: WaTemplateKey,
  ctx: {
    name?: string;
    seat?: number | string;
    codeLabel?: string;
    pin?: string;
    courseName?: string;
    appTitle?: string;
    appUrl?: string;
    signature?: string;
    title?: string;
    lessonNo?: number;
    n?: number;
    dur?: number;
    dl?: string;
    score?: number;
    max?: number;
    pct?: number;
    kind?: string;
    note?: string;
    overall?: number;
    att?: number;
  }
): string {
  const first = firstName(ctx.name || '');
  const browserFallback =
    typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '';
  const appUrl = resolvePublicAppUrl(ctx.appUrl || cachedPublicAppUrl || browserFallback);
  const sign = ctx.signature || 'إدارة أكاديمية ابن مسعود للعلوم الشرعية';
  const appTitle = ctx.appTitle || 'أكاديمية ابن مسعود';
  const course = ctx.courseName || 'أكاديمية ابن مسعود';

  switch (key) {
    case 'login': {
      const isStaffLogin = Boolean(ctx.codeLabel && ctx.codeLabel !== 'رقم الجلوس');
      const directLoginUrl = ctx.seat
        ? buildPreFilledLoginUrl(isStaffLogin ? 'staff' : 'student', ctx.seat, appUrl)
        : appUrl;
      return `السلام عليكم يا ${first}،\nهذه بيانات دخولك على تطبيق ${appTitle}:\nرابط الدخول السريع: ${directLoginUrl}\n${ctx.codeLabel || 'رقم الجلوس'}: ${ctx.seat}\nالرقم السري: ${ctx.pin}\nاحتفظ بالرقم السري لنفسك ولا تعطه لأحد.\n\n${sign}`;
    }
    case 'remind':
      return `السلام عليكم يا ${first}،\nتذكير بمراجعة مادة ${course} على تطبيق ${appTitle}.\nنسبة إتقانك الحالية: ${ctx.overall ?? 0}% — وتكفيك ربع ساعة يومياً للمداومة.\nرابط التطبيق: ${appUrl}\nرقم الجلوس: ${ctx.seat}\n\n${sign}`;
    case 'result':
      return `السلام عليكم يا ${first}،\nتقرير متابعتك في ${course}:\n- نسبة الحضور: ${ctx.att ?? 0}%\n- نسبة الإتقان: ${ctx.overall ?? 0}%\n\n${sign}`;
    case 'notice':
      return `السلام عليكم يا ${first || 'طلابنا الكرام'}،\nامتحان جديد في ${course}: «${ctx.title}»\nعدد الأسئلة: ${ctx.n ?? 0}${ctx.dur ? `\nالمدة: ${ctx.dur} دقيقة تبدأ من ضغطك على «ابدأ»` : ''}${ctx.dl ? `\nمتاح حتى: ${ctx.dl}` : ''}\nتجده في تبويب «امتحان» على التطبيق.\nالرابط: ${appUrl}\n\n${sign}`;
    case 'examRes':
      return `السلام عليكم يا ${first}،\nنتيجتك في امتحان «${ctx.title}»: ${ctx.score} من ${ctx.max} (${ctx.pct}%).\nتجد التصحيح في تبويب «امتحان» على التطبيق.\n\n${sign}`;
    case 'lessonOpen':
      return `السلام عليكم يا طلابنا الكرام،\nتم فتح الدرس ${ctx.lessonNo}: «${ctx.title}» في مادة ${course} على التطبيق.\nيمكنكم البدء في مذاكرته والتدرب عليه الآن.\nالرابط: ${appUrl}\n\n${sign}`;
    case 'manualRes':
      return `السلام عليكم يا ${first}،\nدرجتك في ${ctx.kind || 'التقييم'} «${ctx.title}» (${course}): ${ctx.score} من ${ctx.max} (${ctx.pct}%).${ctx.note ? `\nملاحظة الأستاذ: ${ctx.note}` : ''}\n\n${sign}`;
  }
}
