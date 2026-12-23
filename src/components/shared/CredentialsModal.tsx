import { useEffect, useState } from 'react';
import { AlertTriangle, Check, Copy, ExternalLink, KeyRound, Mail, MailCheck, MailWarning } from 'lucide-react';
import { toast } from 'sonner';
import { copyToClipboard } from '@/lib/clipboard';
import { buildPreFilledLoginUrl, buildWaMessage, waLink } from '@/lib/whatsapp';
import { openExternalUrl } from '@/lib/nativeLinks';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

export interface CredentialsPayload {
  title?: string;
  accountType: 'student' | 'staff';
  name: string;
  phone?: string;
  email?: string | null;
  emailSent?: boolean;
  emailReason?: string | null;
  code: string;
  pin: string;
}

interface CredentialsModalProps {
  credentials: CredentialsPayload | null;
  onClose: () => void;
  secondaryActionLabel?: string;
  onSecondaryAction?: () => void;
}

export function CredentialsModal({
  credentials,
  onClose,
  secondaryActionLabel,
  onSecondaryAction,
}: CredentialsModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [credentials]);

  if (!credentials) return null;

  const codeLabel = credentials.accountType === 'student' ? 'رقم الجلوس' : 'كود المعلم / المشرف';
  const waMessage = buildWaMessage('login', {
    name: credentials.name,
    seat: credentials.code,
    codeLabel,
    pin: credentials.pin,
  });
  const waHref = credentials.phone ? waLink(credentials.phone, waMessage) : '';

  const directLoginUrl = buildPreFilledLoginUrl(credentials.accountType, credentials.code);
  const copySummary = [
    `بيانات الدخول — منصة أكاديمية ابن مسعود للعلوم الشرعية`,
    `الاسم: ${credentials.name}`,
    `${codeLabel}: ${credentials.code}`,
    `الرقم السري: ${credentials.pin}`,
    `رابط الدخول السريع: ${directLoginUrl}`,
  ].join('\n');

  const handleCopy = async () => {
    const ok = await copyToClipboard(copySummary);
    if (ok) {
      setCopied(true);
      toast.success('تم نسخ بيانات الدخول بنجاح');
    } else {
      toast.error('تعذّر النسخ تلقائياً — يرجى نسخ الأرقام يدوياً');
    }
  };

  return (
    <Dialog open={Boolean(credentials)} onOpenChange={() => undefined}>
      <DialogContent
        preventOutsideClose
        hideClose
        title={credentials.title || 'بيانات الدخول الجديدة'}
        description="احفظ هذه البيانات أو أرسلها الآن — الرقم السري لا يُعرض مرة أخرى بعد الإغلاق"
      >
        <div className="space-y-4">
          <div className="flex flex-col items-center gap-1.5 text-center">
            <Badge variant="success">
              <KeyRound className="h-3.5 w-3.5" />
              <span>{credentials.accountType === 'student' ? 'حساب طالب مفعّل' : 'حساب كادر مفعّل'}</span>
            </Badge>
            <div className="font-heading text-base font-bold text-foreground">{credentials.name}</div>
            {credentials.phone && (
              <div dir="ltr" className="text-sm text-muted-foreground tabular-nums">
                {credentials.phone}
              </div>
            )}
            {credentials.email && (
              <div dir="ltr" className="text-xs text-muted-foreground">
                {credentials.email}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-2xl border border-border bg-muted/60 p-4 text-center">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-muted-foreground">{codeLabel}</div>
              <div dir="ltr" className="text-2xl font-extrabold text-[var(--g)] tabular-nums select-all">
                {credentials.code}
              </div>
            </div>
            <div className="space-y-1">
              <div className="text-xs font-semibold text-muted-foreground">الرقم السري</div>
              <div dir="ltr" className="text-2xl font-extrabold text-[var(--part)] tabular-nums select-all">
                {credentials.pin}
              </div>
            </div>
          </div>

          {credentials.emailSent && credentials.email ? (
            <div className="flex items-start gap-2 rounded-xl border border-[var(--ok)]/40 bg-[var(--okbg)] p-3 text-xs font-semibold text-[var(--ok)]">
              <MailCheck className="h-4 w-4 shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <span>تم الإرسال تلقائياً إلى البريد: </span>
                <span dir="ltr" className="inline-block font-bold underline">
                  {credentials.email}
                </span>
              </div>
            </div>
          ) : credentials.email && credentials.emailSent === false ? (
            <div className="flex items-start gap-2 rounded-xl border border-[var(--gold)]/45 bg-[var(--partbg)] p-3 text-xs font-semibold text-[var(--part)]">
              <MailWarning className="h-4 w-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">
                {credentials.emailReason === 'relay_not_configured'
                  ? 'خدمة البريد التلقائي غير مُفعّلة بعد على الخادم — يرجى إرسال البيانات عبر واتساب أو نسخها أدناه.'
                  : 'تعذّر إرسال البريد التلقائي — يرجى إرسال البيانات عبر واتساب أو نسخها أدناه.'}
              </span>
            </div>
          ) : credentials.emailSent === false ? (
            <div className="flex items-start gap-2 rounded-xl border border-border bg-muted/40 p-3 text-xs font-medium text-muted-foreground">
              <Mail className="h-4 w-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">
                لم يُسجَّل بريد إلكتروني لهذا الحساب — استخدم زر واتساب أو النسخ أدناه لإرسال بيانات الدخول.
              </span>
            </div>
          ) : null}

          <div className="flex items-start gap-2 rounded-xl border border-[var(--gold)]/45 bg-[var(--partbg)] p-3 text-xs font-semibold text-[var(--part)]">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>هذه النافذة محمية ضد الإغلاق العرضي؛ تأكد من النسخ أو الإرسال عبر واتساب قبل إغلاقها.</span>
          </div>

          <div className="space-y-2">
            <Button type="button" size="lg" variant="outline" className="w-full" onClick={() => void handleCopy()}>
              {copied ? <Check className="h-4 w-4 text-[var(--ok)]" /> : <Copy className="h-4 w-4" />}
              <span>{copied ? 'تم نسخ بيانات الدخول ✓' : 'نسخ بيانات الدخول'}</span>
            </Button>

            {waHref && (
              <Button
                type="button"
                size="lg"
                className="w-full"
                onClick={() => void openExternalUrl(waHref)}
              >
                <ExternalLink className="h-4 w-4" />
                <span>إرسال عبر واتساب</span>
              </Button>
            )}

            <div className={`grid gap-2 pt-1 ${secondaryActionLabel && onSecondaryAction ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {secondaryActionLabel && onSecondaryAction && (
                <Button type="button" variant="secondary" onClick={onSecondaryAction}>
                  {secondaryActionLabel}
                </Button>
              )}
              <Button type="button" variant="ghost" onClick={onClose}>
                تم الحفظ — إغلاق
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
