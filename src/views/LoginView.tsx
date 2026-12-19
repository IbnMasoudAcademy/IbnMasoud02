import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  GraduationCap,
  HelpCircle,
  KeyRound,
  Loader2,
  MailCheck,
  Moon,
  ShieldCheck,
  Sun,
  UserPlus,
} from 'lucide-react';
import { toast } from 'sonner';
import { callAuthLogin, supabase } from '@/lib/supabase';
import { copyToClipboard } from '@/lib/clipboard';
import type { AuthProfile, ClassRow, StaffAssignment } from '@/lib/types';
import { FONT_LABEL_AR, type FontSizeKey, type ThemeMode } from '@/lib/theme';
import { isValidOptionalEmail, isValidPhone, nd, normalizeEmail, normalizePhone } from '@/lib/utils';
import { setCachedPublicAppUrl, waLink, waShare } from '@/lib/whatsapp';
import { openExternalUrl } from '@/lib/nativeLinks';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Input, SelectNative, Textarea } from '@/components/ui/input';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { BlurFade } from '@/components/magicui/BlurFade';
import { BorderBeam } from '@/components/magicui/BorderBeam';

interface LoginViewProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  fontSize: FontSizeKey;
  onCycleFontSize: () => void;
  onAuthenticated: (profile: AuthProfile, assignments: StaffAssignment[]) => void;
}

export function LoginView({
  theme,
  onToggleTheme,
  fontSize,
  onCycleFontSize,
  onAuthenticated,
}: LoginViewProps) {
  const [mode, setMode] = useState<'student' | 'staff'>('student');
  const [seat, setSeat] = useState('');
  const [staffId, setStaffId] = useState('');
  const [pin, setPin] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ id?: string; pin?: string; server?: string }>({});
  const [loading, setLoading] = useState(false);

  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [adminWaPhone, setAdminWaPhone] = useState('');
  const [regOpen, setRegOpen] = useState(false);
  const [regType, setRegType] = useState<'student' | 'teacher'>('student');
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regClassId, setRegClassId] = useState('prep');
  const [regSubject, setRegSubject] = useState('');
  const [regNotes, setRegNotes] = useState('');
  const [regErrors, setRegErrors] = useState<{ name?: string; phone?: string; email?: string }>({});
  const [regLoading, setRegLoading] = useState(false);
  const [regSubmitted, setRegSubmitted] = useState<{
    type: 'student' | 'teacher';
    name: string;
    phone: string;
    email?: string;
    emailSent?: boolean;
    autoApproved: boolean;
    seat?: number;
    plainPin?: string;
  } | null>(null);
  const [regCopied, setRegCopied] = useState(false);

  useEffect(() => {
    supabase
      .from('classes')
      .select('class_id, name, is_active, sort_order')
      .eq('is_active', true)
      .order('sort_order')
      .then(({ data }) => {
        if (data && data.length) {
          setClasses(data as ClassRow[]);
          setRegClassId(data[0].class_id);
        }
      });

    supabase
      .from('app_settings')
      .select('key, value')
      .in('key', ['admin_wa_phone', 'app_url'])
      .then(({ data }) => {
        const wa = data?.find((r) => r.key === 'admin_wa_phone')?.value || '';
        const appUrl = data?.find((r) => r.key === 'app_url')?.value || '';
        setAdminWaPhone(wa);
        if (appUrl) setCachedPublicAppUrl(appUrl);
      });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: { id?: string; pin?: string } = {};
    const cleanStudentPin = nd(pin).replace(/\D/g, '');
    const cleanStaffPin = nd(pin).trim();
    if (mode === 'student') {
      const cleanSeat = nd(seat).replace(/\D/g, '');
      if (!/^\d{1,8}$/.test(cleanSeat)) errs.id = 'أدخل رقم جلوس صحيح بالأرقام (مثال: 6611)';
      if (!/^\d{4,8}$/.test(cleanStudentPin)) {
        errs.pin = 'الرقم السري للطالب يتكوّن من 4 إلى 8 أرقام فقط';
      }
    } else {
      if (!nd(staffId).trim()) errs.id = 'أدخل كود المعلم (مثال: OWNER) أو رقم هاتفك المسجّل';
      if (cleanStaffPin.length < 4 || cleanStaffPin.length > 32) {
        errs.pin = 'أدخل كلمة المرور أو الرقم السري (4 أحرف أو أرقام على الأقل)';
      }
    }
    if (errs.id || errs.pin) {
      setFieldErrors(errs);
      return;
    }

    setFieldErrors({});
    setLoading(true);
    try {
      const res =
        mode === 'student'
          ? await callAuthLogin<{
              session: { access_token: string; refresh_token: string };
              profile: AuthProfile;
              assignments?: StaffAssignment[];
            }>({ action: 'student_login', seat: nd(seat), pin: cleanStudentPin })
          : await callAuthLogin<{
              session: { access_token: string; refresh_token: string };
              profile: AuthProfile;
              assignments?: StaffAssignment[];
            }>({ action: 'staff_login', identifier: nd(staffId), pin: cleanStaffPin });

      if (!res.ok || !res.session) {
        const msg = res.msg || 'تعذّر تسجيل الدخول — تأكد من رقم الجلوس/الكود والرقم السري';
        setFieldErrors({ server: msg });
        toast.error(msg);
        return;
      }

      const { error: setErr } = await supabase.auth.setSession({
        access_token: res.session.access_token,
        refresh_token: res.session.refresh_token,
      });
      if (setErr) {
        setFieldErrors({ server: 'فشل حفظ جلسة الدخول، حاول مرة أخرى' });
        return;
      }

      toast.success(`أهلاً بك يا ${res.profile.name}`);
      onAuthenticated(res.profile, res.assignments || []);
    } catch {
      setFieldErrors({ server: 'تعذّر الاتصال بالخادم — تحقق من اتصال الإنترنت ثم أعد المحاولة' });
    } finally {
      setLoading(false);
    }
  };

  const handleRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: { name?: string; phone?: string; email?: string } = {};
    if (regName.trim().split(/\s+/).length < 2) {
      errs.name = 'يرجى كتابة الاسم ثنائياً أو ثلاثياً على الأقل';
    }
    if (!isValidPhone(regPhone)) {
      errs.phone = 'أدخل رقم هاتف مصري صحيح (مثل 010... أو +2010...) أو رقم دولي يبدأ بـ + أو 00';
    }
    if (!isValidOptionalEmail(regEmail)) {
      errs.email = 'يرجى إدخال بريد إلكتروني صحيح (مثل name@example.com) أو تركه فارغاً';
    }
    if (errs.name || errs.phone || errs.email) {
      setRegErrors(errs);
      return;
    }

    setRegErrors({});
    setRegLoading(true);
    try {
      const cleanRegPhone = normalizePhone(regPhone);
      const cleanRegEmail = normalizeEmail(regEmail);
      const res = await callAuthLogin<{
        id?: string;
        auto_approved?: boolean;
        seat?: number;
        plain_pin?: string;
        name?: string;
        phone?: string;
        email?: string;
        email_sent?: boolean;
        email_address?: string | null;
      }>({
        action: 'submit_registration',
        request_type: regType,
        name: regName,
        phone: cleanRegPhone,
        email: cleanRegEmail,
        class_id: regType === 'student' ? regClassId : null,
        subject_note: regSubject,
        notes: regNotes,
      });
      if (!res.ok) {
        toast.error(res.msg || 'تعذّر إرسال الطلب');
        return;
      }
      setRegCopied(false);
      setRegSubmitted({
        type: regType,
        name: res.name || regName.trim(),
        phone: res.phone || cleanRegPhone,
        email: res.email_address || res.email || cleanRegEmail || undefined,
        emailSent: Boolean(res.email_sent),
        autoApproved: Boolean(res.auto_approved && res.seat && res.plain_pin),
        seat: res.seat,
        plainPin: res.plain_pin,
      });
      setRegName('');
      setRegPhone('');
      setRegEmail('');
      setRegSubject('');
      setRegNotes('');
    } finally {
      setRegLoading(false);
    }
  };

  const closeRegModal = () => {
    setRegOpen(false);
    setRegSubmitted(null);
    setRegCopied(false);
  };

  const forgotUrl = adminWaPhone
    ? waLink(adminWaPhone, 'السلام عليكم، نسيت الرقم السري الخاص بي على منصة أكاديمية ابن مسعود وأرجو المساعدة.')
    : waShare('السلام عليكم، نسيت الرقم السري الخاص بي على منصة أكاديمية ابن مسعود وأرجو المساعدة.');

  return (
    <div className="min-h-dvh flex flex-col bg-background safe-top">
      {/* Top utility bar with >= 44x44px tap targets */}
      <div className="mx-auto flex w-full max-w-md items-center justify-end gap-2 px-4 pt-4">
        <button
          type="button"
          onClick={onCycleFontSize}
          className="inline-flex h-11 min-w-11 items-center justify-center rounded-xl border border-border bg-card px-3 text-sm font-bold text-foreground hover:bg-muted cursor-pointer"
          aria-label="تغيير حجم الخط"
          title="حجم الخط (ع- / ع / ع+)"
        >
          <span>{FONT_LABEL_AR[fontSize]}</span>
        </button>
        <button
          type="button"
          onClick={onToggleTheme}
          className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-card text-foreground hover:bg-muted cursor-pointer"
          aria-label={theme === 'dark' ? 'الوضع النهاري' : 'الوضع الليلي'}
        >
          {theme === 'dark' ? <Sun className="h-5 w-5 text-[var(--gold)]" strokeWidth={1.9} /> : <Moon className="h-5 w-5" strokeWidth={1.9} />}
        </button>
      </div>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-6">
        <BlurFade>
          {/* Academy Header */}
          <div className="mb-6 flex flex-col items-center text-center">
            <div className="relative mb-3 flex h-20 w-20 items-center justify-center rounded-3xl border border-border bg-white p-2 shadow-md">
              <img
                src="./icons/icon-192.png"
                alt="شعار أكاديمية ابن مسعود"
                width={64}
                height={64}
                className="h-16 w-16 object-contain"
              />
            </div>
            <h1 className="font-heading text-xl font-bold text-foreground">
              أكاديمية ابن مسعود للعلوم الشرعية
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              منصة المذاكرة الذكية والمشجّرات والامتحانات ومتابعة الحلقات
            </p>
          </div>

          {/* Login Card */}
          <Card className="relative overflow-hidden">
            <BorderBeam duration={12} />
            <CardContent className="p-5 space-y-5">
              {/* Role Mode Tabs */}
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('student');
                    setFieldErrors({});
                  }}
                  className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg text-sm font-bold transition-all cursor-pointer ${
                    mode === 'student'
                      ? 'bg-[var(--g)] text-[var(--onG)] shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <GraduationCap className="h-4 w-4" strokeWidth={1.9} />
                  <span>دخول الطالب</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('staff');
                    setFieldErrors({});
                  }}
                  className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg text-sm font-bold transition-all cursor-pointer ${
                    mode === 'staff'
                      ? 'bg-[var(--g)] text-[var(--onG)] shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <ShieldCheck className="h-4 w-4" strokeWidth={1.9} />
                  <span>المعلم / المشرف</span>
                </button>
              </div>

              {fieldErrors.server && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-[var(--no)]/40 bg-[var(--nobg)] p-3 text-sm font-semibold text-[var(--no)]"
                >
                  <AlertCircle className="h-5 w-5 shrink-0 mt-0.5" strokeWidth={1.9} />
                  <span>{fieldErrors.server}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                {mode === 'student' ? (
                  <div className="space-y-1.5">
                    <label className="flex items-center justify-between text-sm font-semibold text-foreground" htmlFor="seat-input">
                      <span>رقم الجلوس</span>
                      <span className="text-xs font-medium text-[var(--no)]">* مطلوب</span>
                    </label>
                    <Input
                      id="seat-input"
                      type="tel"
                      inputMode="numeric"
                      dir="ltr"
                      className="text-right tabular-nums"
                      placeholder="مثال: 6611"
                      value={seat}
                      onChange={(e) => {
                        setSeat(e.target.value);
                        if (fieldErrors.id) setFieldErrors((p) => ({ ...p, id: undefined }));
                      }}
                      aria-invalid={Boolean(fieldErrors.id)}
                      autoComplete="username"
                    />
                    {fieldErrors.id && (
                      <p className="flex items-center gap-1.5 text-sm font-medium text-[var(--no)]">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>{fieldErrors.id}</span>
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <label className="flex items-center justify-between text-sm font-semibold text-foreground" htmlFor="staff-input">
                      <span>كود المعلم أو رقم الهاتف</span>
                      <span className="text-xs font-medium text-[var(--no)]">* مطلوب</span>
                    </label>
                    <Input
                      id="staff-input"
                      type="text"
                      dir="ltr"
                      className="text-right tabular-nums"
                      placeholder="مثال: T01 أو OWNER أو 010..."
                      value={staffId}
                      onChange={(e) => {
                        setStaffId(e.target.value);
                        if (fieldErrors.id) setFieldErrors((p) => ({ ...p, id: undefined }));
                      }}
                      aria-invalid={Boolean(fieldErrors.id)}
                      autoComplete="username"
                    />
                    {fieldErrors.id && (
                      <p className="flex items-center gap-1.5 text-sm font-medium text-[var(--no)]">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>{fieldErrors.id}</span>
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="flex items-center justify-between text-sm font-semibold text-foreground" htmlFor="pin-input">
                    <span>{mode === 'student' ? 'الرقم السري' : 'كلمة المرور / الرقم السري'}</span>
                    <span className="text-xs font-medium text-[var(--no)]">* مطلوب</span>
                  </label>
                  <Input
                    id="pin-input"
                    type="password"
                    inputMode={mode === 'student' ? 'numeric' : 'text'}
                    dir="ltr"
                    className="text-right tabular-nums"
                    placeholder={mode === 'student' ? '4 أرقام' : 'كلمة المرور أو الرقم السري'}
                    value={pin}
                    onChange={(e) => {
                      setPin(e.target.value);
                      if (fieldErrors.pin) setFieldErrors((p) => ({ ...p, pin: undefined }));
                    }}
                    aria-invalid={Boolean(fieldErrors.pin)}
                    autoComplete="current-password"
                  />
                  {fieldErrors.pin && (
                    <p className="flex items-center gap-1.5 text-sm font-medium text-[var(--no)]">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>{fieldErrors.pin}</span>
                    </p>
                  )}
                </div>

                <Button type="submit" size="lg" className="w-full" disabled={loading}>
                  {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <BookOpen className="h-5 w-5" strokeWidth={1.9} />}
                  <span>{loading ? 'جارٍ التحقق...' : 'دخول إلى المنصة'}</span>
                </Button>
              </form>

              {/* Self Registration & Forgot PIN */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => {
                    setRegType(mode === 'staff' ? 'teacher' : 'student');
                    setRegErrors({});
                    setRegOpen(true);
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-[var(--g)] hover:underline cursor-pointer"
                >
                  <UserPlus className="h-4 w-4" strokeWidth={1.9} />
                  <span>{mode === 'student' ? 'تسجيل طالب جديد' : 'طلب تسجيل معلم'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void openExternalUrl(forgotUrl)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <HelpCircle className="h-4 w-4" strokeWidth={1.9} />
                  <span>نسيت الرقم السري؟</span>
                </button>
              </div>
            </CardContent>
          </Card>
        </BlurFade>
      </main>

      {/* Self-Registration Modal */}
      <Dialog
        open={regOpen}
        onOpenChange={(nextOpen) => {
          // Never auto-dismiss when showing newly generated auto-approved credentials
          if (!nextOpen && regSubmitted?.autoApproved) return;
          if (!nextOpen) closeRegModal();
          else setRegOpen(true);
        }}
      >
        <DialogContent
          sheet
          preventOutsideClose={Boolean(regSubmitted)}
          hideClose={Boolean(regSubmitted?.autoApproved)}
          title={
            regSubmitted
              ? regSubmitted.autoApproved
                ? 'تم تفعيل حسابك بنجاح!'
                : 'تم استلام طلب التسجيل بنجاح'
              : regType === 'student'
              ? 'تسجيل طالب جديد'
              : 'طلب انضمام معلم'
          }
          description={
            regSubmitted
              ? undefined
              : 'أدخل بياناتك بدقة، وستقوم إدارة الأكاديمية بمراجعتها وإرسال بيانات الدخول على واتساب'
          }
        >
          {regSubmitted ? (
            regSubmitted.autoApproved && regSubmitted.seat && regSubmitted.plainPin ? (
              <div className="space-y-4 text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--okbg)] text-[var(--ok)]">
                  <KeyRound className="h-7 w-7" strokeWidth={1.9} />
                </div>
                <div className="space-y-1">
                  <Badge variant="success">تم التفعيل الفوري</Badge>
                  <p className="text-sm text-muted-foreground leading-relaxed">
                    أهلاً بك يا <strong className="text-foreground">{regSubmitted.name}</strong>، احتفظ ببيانات دخولك التالية لأن الرقم السري لن يُعرض مرة أخرى:
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-3 rounded-2xl border border-border bg-muted/60 p-4">
                  <div>
                    <div className="text-xs font-semibold text-muted-foreground">رقم الجلوس</div>
                    <div dir="ltr" className="text-2xl font-extrabold text-[var(--g)] tabular-nums select-all">
                      {regSubmitted.seat}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-muted-foreground">الرقم السري</div>
                    <div dir="ltr" className="text-2xl font-extrabold text-[var(--part)] tabular-nums select-all">
                      {regSubmitted.plainPin}
                    </div>
                  </div>
                </div>

                {regSubmitted.emailSent && regSubmitted.email && (
                  <div className="flex items-center justify-center gap-2 rounded-xl border border-[var(--ok)]/40 bg-[var(--okbg)] p-3 text-xs font-semibold text-[var(--ok)]">
                    <MailCheck className="h-4 w-4 shrink-0" />
                    <span>
                      تم الإرسال تلقائياً إلى بريدك: <strong dir="ltr">{regSubmitted.email}</strong>
                    </span>
                  </div>
                )}

                <div className="space-y-2">
                  <Button
                    type="button"
                    size="lg"
                    variant="outline"
                    className="w-full"
                    onClick={async () => {
                      const ok = await copyToClipboard(
                        `بيانات دخولي على منصة أكاديمية ابن مسعود:\nرقم الجلوس: ${regSubmitted.seat}\nالرقم السري: ${regSubmitted.plainPin}`
                      );
                      if (ok) {
                        setRegCopied(true);
                        toast.success('تم نسخ رقم الجلوس والرقم السري');
                      }
                    }}
                  >
                    {regCopied ? <Check className="h-4 w-4 text-[var(--ok)]" /> : <Copy className="h-4 w-4" />}
                    <span>{regCopied ? 'تم النسخ ✓' : 'نسخ بيانات الدخول'}</span>
                  </Button>
                  <Button
                    type="button"
                    size="lg"
                    className="w-full"
                    onClick={() => {
                      setMode('student');
                      setSeat(String(regSubmitted.seat));
                      setPin(regSubmitted.plainPin || '');
                      setFieldErrors({});
                      closeRegModal();
                    }}
                  >
                    الدخول الآن ببياناتي
                  </Button>
                  <Button type="button" variant="ghost" className="w-full" onClick={closeRegModal}>
                    حسناً، فهمت
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-4 text-center">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--okbg)] text-[var(--ok)]">
                  <CheckCircle2 className="h-8 w-8" strokeWidth={1.9} />
                </div>

                <div className="space-y-2">
                  <Badge variant="gold">طلبك قيد المراجعة</Badge>
                  <p className="text-sm leading-relaxed text-foreground">
                    شكراً لك يا <strong>{regSubmitted.name}</strong>، تم إرسال طلبك بنجاح إلى إدارة أكاديمية ابن مسعود.
                  </p>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    بمجرد مراجعة الطلب واعتماده، سيصلك{' '}
                    <strong className="text-foreground">
                      {regSubmitted.type === 'teacher' ? 'كود المعلم والرقم السري' : 'رقم الجلوس والرقم السري'}
                    </strong>{' '}
                    {regSubmitted.email
                      ? 'تلقائياً على بريدك الإلكتروني أو عبر واتساب:'
                      : 'عبر واتساب على الرقم الذي أدخلته:'}
                  </p>
                  <div className="flex flex-col items-center gap-1.5">
                    <div
                      dir="ltr"
                      className="inline-flex items-center rounded-xl border border-border bg-muted px-4 py-2 text-base font-extrabold text-[var(--g)] tabular-nums"
                    >
                      {regSubmitted.phone}
                    </div>
                    {regSubmitted.email && (
                      <div
                        dir="ltr"
                        className="inline-flex items-center rounded-xl border border-[var(--ok)]/35 bg-[var(--okbg)] px-3.5 py-1.5 text-sm font-bold text-[var(--ok)]"
                      >
                        {regSubmitted.email}
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-2 pt-1">
                  {adminWaPhone && (
                    <Button
                      type="button"
                      size="lg"
                      variant="outline"
                      className="w-full"
                      onClick={() =>
                        void openExternalUrl(
                          waLink(
                            adminWaPhone,
                            `السلام عليكم، سجّلت طلباً جديداً على منصة أكاديمية ابن مسعود:\nالاسم: ${regSubmitted.name}\nالهاتف: ${regSubmitted.phone}`
                          )
                        )
                      }
                    >
                      <ExternalLink className="h-4 w-4" />
                      <span>مراسلة الإدارة عبر واتساب (اختياري)</span>
                    </Button>
                  )}
                  <Button type="button" size="lg" className="w-full" onClick={closeRegModal}>
                    حسناً، فهمت
                  </Button>
                </div>
              </div>
            )
          ) : (
            <form onSubmit={handleRegistration} className="space-y-4" noValidate>
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted p-1">
              <button
                type="button"
                onClick={() => setRegType('student')}
                className={`min-h-[44px] rounded-lg text-sm font-bold cursor-pointer ${
                  regType === 'student' ? 'bg-[var(--g)] text-[var(--onG)]' : 'text-muted-foreground'
                }`}
              >
                طالب جديد
              </button>
              <button
                type="button"
                onClick={() => setRegType('teacher')}
                className={`min-h-[44px] rounded-lg text-sm font-bold cursor-pointer ${
                  regType === 'teacher' ? 'bg-[var(--g)] text-[var(--onG)]' : 'text-muted-foreground'
                }`}
              >
                معلم جديد
              </button>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="reg-name" className="flex items-center justify-between text-sm font-semibold">
                <span>الاسم الكامل (ثنائي أو ثلاثي)</span>
                <span className="text-xs text-[var(--no)]">* مطلوب</span>
              </label>
              <Input
                id="reg-name"
                required
                value={regName}
                onChange={(e) => {
                  setRegName(e.target.value);
                  if (regErrors.name) setRegErrors((p) => ({ ...p, name: undefined }));
                }}
                placeholder="مثال: أحمد محمد عبدالله"
              />
              {regErrors.name && <p className="text-sm font-medium text-[var(--no)]">{regErrors.name}</p>}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="reg-phone" className="flex items-center justify-between text-sm font-semibold">
                <span>رقم الهاتف (واتساب)</span>
                <span className="text-xs text-[var(--no)]">* مطلوب</span>
              </label>
              <Input
                id="reg-phone"
                required
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                dir="ltr"
                className="text-right tabular-nums"
                value={regPhone}
                onChange={(e) => {
                  setRegPhone(e.target.value);
                  if (regErrors.phone) setRegErrors((p) => ({ ...p, phone: undefined }));
                }}
                placeholder="010xxxxxxxx أو +9665xxxxxxx"
              />
              <p className="text-xs text-muted-foreground">
                يدعم الأرقام المصرية (010 / 011 / 012 / 015) والأرقام الدولية مع رمز الدولة (+966 / +971 / 00...).
              </p>
              {regErrors.phone && <p className="text-sm font-medium text-[var(--no)]">{regErrors.phone}</p>}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="reg-email" className="flex items-center justify-between gap-2 text-sm font-semibold">
                <span>البريد الإلكتروني</span>
                <span className="text-xs text-muted-foreground">(اختياري — لاستلام بيانات الدخول تلقائياً)</span>
              </label>
              <Input
                id="reg-email"
                type="email"
                dir="ltr"
                className="text-right"
                autoComplete="email"
                value={regEmail}
                onChange={(e) => {
                  setRegEmail(e.target.value);
                  if (regErrors.email) setRegErrors((p) => ({ ...p, email: undefined }));
                }}
                onBlur={() => {
                  if (regEmail.trim() && !isValidOptionalEmail(regEmail)) {
                    setRegErrors((p) => ({
                      ...p,
                      email: 'يرجى إدخال بريد إلكتروني صحيح (مثل name@example.com) أو تركه فارغاً',
                    }));
                  }
                }}
                aria-invalid={Boolean(regErrors.email)}
                placeholder="name@example.com"
              />
              {regErrors.email && <p className="text-sm font-medium text-[var(--no)]">{regErrors.email}</p>}
            </div>

            {regType === 'student' ? (
              <div className="space-y-1.5">
                <label htmlFor="reg-class" className="flex items-center justify-between text-sm font-semibold">
                  <span>الفرقة الدراسية</span>
                  <span className="text-xs text-[var(--no)]">* مطلوب</span>
                </label>
                <SelectNative id="reg-class" value={regClassId} onChange={(e) => setRegClassId(e.target.value)}>
                  {classes.map((c) => (
                    <option key={c.class_id} value={c.class_id}>
                      {c.name}
                    </option>
                  ))}
                </SelectNative>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label htmlFor="reg-subject" className="flex items-center justify-between text-sm font-semibold">
                  <span>المادة / التخصص</span>
                  <span className="text-xs text-muted-foreground">(اختياري)</span>
                </label>
                <Input
                  id="reg-subject"
                  value={regSubject}
                  onChange={(e) => setRegSubject(e.target.value)}
                  placeholder="مثال: الفقه الميسر / حلقة التلاوة"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="reg-notes" className="flex items-center justify-between text-sm font-semibold">
                <span>ملاحظات إضافية</span>
                <span className="text-xs text-muted-foreground">(اختياري)</span>
              </label>
              <Textarea id="reg-notes" value={regNotes} onChange={(e) => setRegNotes(e.target.value)} placeholder="أي تفاصيل إضافية للإدارة..." />
            </div>

              <Button type="submit" size="lg" className="w-full" disabled={regLoading}>
                {regLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : <UserPlus className="h-5 w-5" strokeWidth={1.9} />}
                <span>إرسال طلب التسجيل</span>
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
