import { firstName, nd } from './utils';

export function waNum(phone: string): string {
  let d = nd(phone).replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 11 && d[0] === '0') d = '20' + d.slice(1);
  else if (d.length === 10 && d[0] === '1') d = '20' + d;
  return /^20\d{10}$/.test(d) ? d : '';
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
  const appUrl = ctx.appUrl || (typeof window !== 'undefined' ? window.location.origin + window.location.pathname : '');
  const sign = ctx.signature || 'إدارة أكاديمية ابن مسعود للعلوم الشرعية';
  const appTitle = ctx.appTitle || 'أكاديمية ابن مسعود';
  const course = ctx.courseName || 'أكاديمية ابن مسعود';

  switch (key) {
    case 'login':
      return `السلام عليكم يا ${first}،\nهذه بيانات دخولك على تطبيق ${appTitle}:\nالرابط: ${appUrl}\nرقم الجلوس: ${ctx.seat}\nالرقم السري: ${ctx.pin}\nاحتفظ بالرقم السري لنفسك ولا تعطه لأحد.\n\n${sign}`;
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
