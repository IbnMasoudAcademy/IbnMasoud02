import { useEffect, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  GraduationCap,
  HelpCircle,
  Loader2,
  Moon,
  ShieldCheck,
  Sun,
  UserPlus,
} from 'lucide-react';
import { toast } from 'sonner';
import { callAuthLogin, supabase } from '@/lib/supabase';
import type { AuthProfile, ClassRow, StaffAssignment } from '@/lib/types';
import { FONT_LABEL_AR, type FontSizeKey, type ThemeMode } from '@/lib/theme';
import { nd, phoneOk } from '@/lib/utils';
import { waLink, waShare } from '@/lib/whatsapp';
import { Button } from '@/components/ui/button';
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
  const [regClassId, setRegClassId] = useState('prep');
  const [regSubject, setRegSubject] = useState('');
  const [regNotes, setRegNotes] = useState('');
  const [regErrors, setRegErrors] = useState<{ name?: string; phone?: string }>({});
  const [regLoading, setRegLoading] = useState(false);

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
      .in('key', ['admin_wa_phone'])
      .then(({ data }) => {
        const wa = data?.find((r) => r.key === 'admin_wa_phone')?.value || '';
        setAdminWaPhone(wa);
      });
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: { id?: string; pin?: string } = {};
    const cleanPin = nd(pin).replace(/\D/g, '');
    if (mode === 'student') {
      const cleanSeat = nd(seat).replace(/\D/g, '');
      if (!/^\d{1,8}$/.test(cleanSeat)) errs.id = 'أدخل رقم جلوس صحيح بالأرقام (مثال: 6611)';
    } else {
      if (!nd(staffId).trim()) errs.id = 'أدخل كود المعلم (مثال: T01) أو رقم هاتفك المسجّل';
    }
    if (!/^\d{4,8}$/.test(cleanPin)) {
      errs.pin = 'الرقم السري يتكوّن من 4 إلى 8 أرقام فقط';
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
            }>({ action: 'student_login', seat: nd(seat), pin: cleanPin })
          : await callAuthLogin<{
              session: { access_token: string; refresh_token: string };
              profile: AuthProfile;
              assignments?: StaffAssignment[];
            }>({ action: 'staff_login', identifier: nd(staffId), pin: cleanPin });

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
    const errs: { name?: string; phone?: string } = {};
    if (regName.trim().split(/\s+/).length < 2) {
      errs.name = 'يرجى كتابة الاسم ثنائياً أو ثلاثياً على الأقل';
    }
    if (!phoneOk(regPhone)) {
      errs.phone = 'أدخل رقم هاتف مصري صحيح من 11 رقماً يبدأ بـ 01';
    }
    if (errs.name || errs.phone) {
      setRegErrors(errs);
      return;
    }

    setRegErrors({});
    setRegLoading(true);
    try {
      const res = await callAuthLogin({
        action: 'submit_registration',
        request_type: regType,
        name: regName,
        phone: nd(regPhone),
        class_id: regType === 'student' ? regClassId : null,
        subject_note: regSubject,
        notes: regNotes,
      });
      if (!res.ok) {
        toast.error(res.msg || 'تعذّر إرسال الطلب');
        return;
      }
      toast.success(res.msg || 'تم إرسال طلب التسجيل بنجاح');
      setRegOpen(false);
      setRegName('');
      setRegPhone('');
      setRegSubject('');
      setRegNotes('');
    } finally {
      setRegLoading(false);
    }
  };

  const forgotUrl = adminWaPhone
    ? waLink(adminWaPhone, 'السلام عليكم، نسيت الرقم السري الخاص بي على منصة أكاديمية ابن مسعود وأرجو المساعدة.')
    : waShare('السلام عليكم، نسيت الرقم السري الخاص بي على منصة أكاديمية ابن مسعود وأرجو المساعدة.');

  return (
    <div className="min-h-dvh flex flex-col bg-background">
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
                    <span>الرقم السري</span>
                    <span className="text-xs font-medium text-[var(--no)]">* مطلوب</span>
                  </label>
                  <Input
                    id="pin-input"
                    type="password"
                    inputMode="numeric"
                    dir="ltr"
                    className="text-right tabular-nums"
                    placeholder={mode === 'student' ? '4 أرقام' : '6 أرقام'}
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

                <a
                  href={forgotUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
                >
                  <HelpCircle className="h-4 w-4" strokeWidth={1.9} />
                  <span>نسيت الرقم السري؟</span>
                </a>
              </div>
            </CardContent>
          </Card>

          {/* Quick Demo Accounts */}
          <details className="mt-4 rounded-2xl border border-border bg-card/70 px-4 py-3 text-sm">
            <summary className="cursor-pointer font-bold text-muted-foreground select-none min-h-[44px] flex items-center">
              حسابات التجربة السريعة (للاختبار والتطوير)
            </summary>
            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setMode('student');
                  setSeat('6611');
                  setPin('4829');
                  setFieldErrors({});
                }}
                className="min-h-[52px] rounded-xl border border-border bg-muted/60 p-2.5 text-right hover:bg-muted cursor-pointer"
              >
                <div className="font-bold text-foreground">طالب (تمهيدي)</div>
                <div dir="ltr" className="text-xs text-muted-foreground tabular-nums text-right">6611 / 4829</div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('staff');
                  setStaffId('T01');
                  setPin('111111');
                  setFieldErrors({});
                }}
                className="min-h-[52px] rounded-xl border border-border bg-muted/60 p-2.5 text-right hover:bg-muted cursor-pointer"
              >
                <div className="font-bold text-foreground">معلم (د. محمد)</div>
                <div dir="ltr" className="text-xs text-muted-foreground tabular-nums text-right">T01 / 111111</div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('staff');
                  setStaffId('SUPG');
                  setPin('555555');
                  setFieldErrors({});
                }}
                className="min-h-[52px] rounded-xl border border-border bg-muted/60 p-2.5 text-right hover:bg-muted cursor-pointer"
              >
                <div className="font-bold text-foreground">مشرف عام</div>
                <div dir="ltr" className="text-xs text-muted-foreground tabular-nums text-right">SUPG / 555555</div>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('staff');
                  setStaffId('OWNER');
                  setPin('123456');
                  setFieldErrors({});
                }}
                className="min-h-[52px] rounded-xl border border-border bg-muted/60 p-2.5 text-right hover:bg-muted cursor-pointer"
              >
                <div className="font-bold text-foreground">مدير النظام</div>
                <div dir="ltr" className="text-xs text-muted-foreground tabular-nums text-right">OWNER / 123456</div>
              </button>
            </div>
          </details>
        </BlurFade>
      </main>

      {/* Self-Registration Modal */}
      <Dialog open={regOpen} onOpenChange={setRegOpen}>
        <DialogContent
          sheet
          title={regType === 'student' ? 'تسجيل طالب جديد' : 'طلب انضمام معلم'}
          description="أدخل بياناتك بدقة، وستقوم إدارة الأكاديمية بمراجعتها وإرسال بيانات الدخول على واتساب"
        >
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
              <label className="flex items-center justify-between text-sm font-semibold">
                <span>الاسم الكامل (ثنائي أو ثلاثي)</span>
                <span className="text-xs text-[var(--no)]">* مطلوب</span>
              </label>
              <Input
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
              <label className="flex items-center justify-between text-sm font-semibold">
                <span>رقم الهاتف (واتساب)</span>
                <span className="text-xs text-[var(--no)]">* مطلوب</span>
              </label>
              <Input
                type="tel"
                inputMode="numeric"
                dir="ltr"
                className="text-right tabular-nums"
                value={regPhone}
                onChange={(e) => {
                  setRegPhone(e.target.value);
                  if (regErrors.phone) setRegErrors((p) => ({ ...p, phone: undefined }));
                }}
                placeholder="01xxxxxxxxx"
              />
              {regErrors.phone && <p className="text-sm font-medium text-[var(--no)]">{regErrors.phone}</p>}
            </div>

            {regType === 'student' ? (
              <div className="space-y-1.5">
                <label className="flex items-center justify-between text-sm font-semibold">
                  <span>الفرقة الدراسية</span>
                  <span className="text-xs text-[var(--no)]">* مطلوب</span>
                </label>
                <SelectNative value={regClassId} onChange={(e) => setRegClassId(e.target.value)}>
                  {classes.map((c) => (
                    <option key={c.class_id} value={c.class_id}>
                      {c.name}
                    </option>
                  ))}
                </SelectNative>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label className="flex items-center justify-between text-sm font-semibold">
                  <span>المادة / التخصص</span>
                  <span className="text-xs text-muted-foreground">(اختياري)</span>
                </label>
                <Input
                  value={regSubject}
                  onChange={(e) => setRegSubject(e.target.value)}
                  placeholder="مثال: الفقه الميسر / حلقة التلاوة"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label className="flex items-center justify-between text-sm font-semibold">
                <span>ملاحظات إضافية</span>
                <span className="text-xs text-muted-foreground">(اختياري)</span>
              </label>
              <Textarea value={regNotes} onChange={(e) => setRegNotes(e.target.value)} placeholder="أي تفاصيل إضافية للإدارة..." />
            </div>

            <Button type="submit" size="lg" className="w-full" disabled={regLoading}>
              {regLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : <UserPlus className="h-5 w-5" strokeWidth={1.9} />}
              <span>إرسال طلب التسجيل</span>
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
