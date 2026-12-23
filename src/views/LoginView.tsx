import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  Eye,
  EyeOff,
  ExternalLink,
  GraduationCap,
  HelpCircle,
  KeyRound,
  Loader2,
  Mail,
  MailCheck,
  Moon,
  Settings,
  ShieldCheck,
  Sun,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { callAuthLogin, supabase } from '@/lib/supabase';
import { copyToClipboard } from '@/lib/clipboard';
import {
  listSavedAccounts,
  removeSavedAccount,
  type SavedAccountEntry,
} from '@/lib/offlineSession';
import type { AuthProfile, ClassRow, StaffAssignment } from '@/lib/types';
import { FONT_LABEL_AR, type FontSizeKey, type ThemeMode } from '@/lib/theme';
import {
  formatArDate,
  isValidOptionalEmail,
  isValidPhone,
  nd,
  normalizeEmail,
  normalizePhone,
} from '@/lib/utils';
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
  onOpenSettings?: () => void;
  onAuthenticated: (profile: AuthProfile, assignments: StaffAssignment[]) => void;
}

interface TrackStatusItem {
  request_type: 'student' | 'teacher';
  class_id: string | null;
  status: 'pending' | 'approved' | 'rejected';
  assigned_seat: number | null;
  created_at: string;
}

export function LoginView({
  theme,
  onToggleTheme,
  fontSize,
  onCycleFontSize,
  onOpenSettings,
  onAuthenticated,
}: LoginViewProps) {
  const [mode, setMode] = useState<'student' | 'staff'>('student');
  const [seat, setSeat] = useState('');
  const [staffId, setStaffId] = useState('');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ id?: string; pin?: string; server?: string }>({});
  const [loading, setLoading] = useState(false);
  const [savedAccounts, setSavedAccounts] = useState<SavedAccountEntry[]>(() => listSavedAccounts());

  const pinInputRef = useRef<HTMLInputElement | null>(null);
  const pendingRegisterClassRef = useRef<string | null>(null);

  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [adminWaPhone, setAdminWaPhone] = useState('');

  // Self-registration modal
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

  // Track My Request Status modal (Rate-limited, zero PII)
  const [trackOpen, setTrackOpen] = useState(false);
  const [trackPhone, setTrackPhone] = useState('');
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackResults, setTrackResults] = useState<TrackStatusItem[] | null>(null);
  const [trackMsg, setTrackMsg] = useState('');

  // Forgot PIN / Email OTP Reset modal
  const [forgotOpen, setForgotOpen] = useState(false);
  const [resetStep, setResetStep] = useState<'request' | 'confirm' | 'done'>('request');
  const [resetEmail, setResetEmail] = useState('');
  const [resetAccountKey, setResetAccountKey] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [resetNewPin, setResetNewPin] = useState('');
  const [resetConfirmPin, setResetConfirmPin] = useState('');
  const [showResetPin, setShowResetPin] = useState(false);
  const [resetLoading, setResetLoading] = useState(false);
  const [resetNotice, setResetNotice] = useState('');
  const [resetError, setResetError] = useState('');

  // Parse safe URL query params on mount: ?seat=..., ?code=..., ?register=<class_id>
  // SECURITY: NEVER read or accept PIN/password from URL parameters!
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const seatParam = params.get('seat')?.trim();
      const codeParam = params.get('code')?.trim();
      const registerParam = params.get('register')?.trim();

      if (seatParam) {
        setMode('student');
        setSeat(nd(seatParam));
      } else if (codeParam) {
        setMode('staff');
        setStaffId(nd(codeParam));
      }

      if (registerParam) {
        pendingRegisterClassRef.current = registerParam;
        setRegType(registerParam === 'teacher' ? 'teacher' : 'student');
        if (registerParam !== 'teacher') {
          setRegClassId(registerParam);
        }
        setRegOpen(true);
      }
    } catch {
      // ignore invalid URLs
    }
  }, []);

  useEffect(() => {
    supabase
      .from('classes')
      .select('class_id, name, is_active, sort_order')
      .eq('is_active', true)
      .order('sort_order')
      .then(({ data }) => {
        if (data && data.length) {
          const list = data as ClassRow[];
          setClasses(list);
          const requestedClass = pendingRegisterClassRef.current;
          if (requestedClass && list.some((c) => c.class_id === requestedClass)) {
            setRegClassId(requestedClass);
          } else {
            setRegClassId(list[0].class_id);
          }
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

  const handleSelectSavedAccount = (acc: SavedAccountEntry) => {
    setMode(acc.mode);
    if (acc.mode === 'student') {
      setSeat(acc.identifier);
    } else {
      setStaffId(acc.identifier);
    }
    setPin('');
    setFieldErrors({});
    window.setTimeout(() => pinInputRef.current?.focus(), 60);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: { id?: string; pin?: string } = {};
    const cleanStudentPin = nd(pin).replace(/\D/g, '');
    const cleanStaffPin = nd(pin).trim();

    if (mode === 'student') {
      const rawStudentId = nd(seat).trim();
      const digitsOnly = rawStudentId.replace(/\D/g, '');
      const validSeat = /^\d{1,8}$/.test(rawStudentId) || (/^\d{1,8}$/.test(digitsOnly) && !rawStudentId.startsWith('+'));
      const validPhone = isValidPhone(rawStudentId);
      if (!validSeat && !validPhone) {
        errs.id = 'أدخل رقم جلوس صحيح (مثال: 6611) أو رقم هاتفك المسجّل';
      }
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
            }>({ action: 'student_login', seat: nd(seat).trim(), pin: cleanStudentPin })
          : await callAuthLogin<{
              session: { access_token: string; refresh_token: string };
              profile: AuthProfile;
              assignments?: StaffAssignment[];
            }>({ action: 'staff_login', identifier: nd(staffId).trim(), pin: cleanStaffPin });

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

  const handleTrackStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidPhone(trackPhone)) {
      toast.error('يرجى إدخال رقم الهاتف الذي سجّلت به بشكل صحيح');
      return;
    }
    setTrackLoading(true);
    setTrackMsg('');
    setTrackResults(null);
    try {
      const res = await callAuthLogin<{ requests?: TrackStatusItem[] }>({
        action: 'check_registration_status',
        phone: normalizePhone(trackPhone),
      });
      if (!res.ok) {
        setTrackMsg(res.msg || 'تعذّر التحقق من حالة الطلب');
        return;
      }
      const list = Array.isArray(res.requests) ? res.requests : [];
      setTrackResults(list);
      if (list.length === 0) {
        setTrackMsg('لم يتم العثور على طلب تسجيل مسجّل بهذا الرقم.');
      }
    } catch {
      setTrackMsg('تعذّر الاتصال بالخادم — تحقق من اتصال الإنترنت');
    } finally {
      setTrackLoading(false);
    }
  };

  const handleRequestEmailReset = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normalizeEmail(resetEmail);
    if (!clean || !isValidOptionalEmail(clean)) {
      setResetError('يرجى إدخال بريد إلكتروني صحيح');
      return;
    }
    setResetError('');
    setResetLoading(true);
    try {
      const res = await callAuthLogin({
        action: 'request_email_pin_reset',
        email: clean,
        account_key: nd(resetAccountKey).trim() || undefined,
      });
      if (!res.ok) {
        setResetError(res.msg || 'تعذّر إرسال رمز التحقق الآن');
        return;
      }
      setResetNotice(
        res.msg || 'إذا كان هذا البريد مسجّلاً على حساب نشط، فسيصلك رمز تحقق صالح لمدة 15 دقيقة.'
      );
      setResetStep('confirm');
    } catch {
      setResetError('تعذّر الاتصال بالخادم — تحقق من اتصال الإنترنت');
    } finally {
      setResetLoading(false);
    }
  };

  const handleConfirmEmailReset = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOtp = nd(resetOtp).replace(/\D/g, '');
    const cleanNew = nd(resetNewPin).trim();
    const cleanConf = nd(resetConfirmPin).trim();

    if (!/^\d{6}$/.test(cleanOtp)) {
      setResetError('أدخل رمز التحقق المكوّن من 6 أرقام');
      return;
    }
    if (cleanNew.length < 4 || cleanNew.length > 32) {
      setResetError('أدخل الرقم السري الجديد (4 أرقام أو أحرف على الأقل)');
      return;
    }
    if (cleanNew !== cleanConf) {
      setResetError('الرقم السري الجديد وتأكيده غير متطابقين');
      return;
    }

    setResetError('');
    setResetLoading(true);
    try {
      const res = await callAuthLogin({
        action: 'confirm_email_pin_reset',
        email: normalizeEmail(resetEmail),
        otp: cleanOtp,
        new_pin: cleanNew,
        account_key: nd(resetAccountKey).trim() || undefined,
      });
      if (!res.ok) {
        setResetError(res.msg || 'رمز التحقق غير صحيح أو منتهي الصلاحية');
        return;
      }
      toast.success('تم تحديث الرقم السري بنجاح ✓');
      setResetStep('done');
    } catch {
      setResetError('تعذّر الاتصال بالخادم — تحقق من اتصال الإنترنت');
    } finally {
      setResetLoading(false);
    }
  };

  const closeRegModal = () => {
    setRegOpen(false);
    setRegSubmitted(null);
    setRegCopied(false);
  };

  const openForgotModal = () => {
    setResetStep('request');
    setResetOtp('');
    setResetNewPin('');
    setResetConfirmPin('');
    setResetError('');
    setResetNotice('');
    setForgotOpen(true);
  };

  const forgotUrl = adminWaPhone
    ? waLink(adminWaPhone, 'السلام عليكم، نسيت الرقم السري الخاص بي على منصة أكاديمية ابن مسعود وأرجو المساعدة.')
    : waShare('السلام عليكم، نسيت الرقم السري الخاص بي على منصة أكاديمية ابن مسعود وأرجو المساعدة.');

  const getClassName = (cid: string | null) =>
    classes.find((c) => c.class_id === cid)?.name || (cid ? cid : '');

  return (
    <div className="min-h-dvh flex flex-col bg-background safe-top">
      {/* Top utility bar with >= 44x44px tap targets */}
      <div className="mx-auto flex w-full max-w-md items-center justify-end gap-2 px-4 pt-4">
        <button
          type="button"
          onClick={onCycleFontSize}
          className="inline-flex h-11 min-w-11 items-center justify-center rounded-xl border border-border bg-card px-3 text-sm font-bold text-foreground hover:bg-muted cursor-pointer"
          aria-label="تغيير حجم الخط"
          title="حجم الخط"
        >
          <span>{FONT_LABEL_AR[fontSize]}</span>
        </button>
        <button
          type="button"
          onClick={onToggleTheme}
          className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-card text-foreground hover:bg-muted cursor-pointer"
          aria-label={theme === 'dark' ? 'الوضع النهاري' : 'الوضع الليلي'}
        >
          {theme === 'dark' ? (
            <Sun className="h-5 w-5 text-[var(--gold)]" strokeWidth={1.9} />
          ) : (
            <Moon className="h-5 w-5" strokeWidth={1.9} />
          )}
        </button>
        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-border bg-card text-foreground hover:bg-muted cursor-pointer"
            aria-label="الإعدادات والمظهر"
            title="الإعدادات والثيمات والخطوط"
          >
            <Settings className="h-5 w-5" strokeWidth={1.9} />
          </button>
        )}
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

          {/* Saved Quick Accounts Strip (ZERO passwords stored) */}
          {savedAccounts.length > 0 && (
            <div className="mb-3 rounded-2xl border border-border bg-card p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-muted-foreground">
                <span className="flex items-center gap-1.5">
                  <UserCheck className="h-3.5 w-3.5 text-[var(--g)]" />
                  <span>دخول سريع (الحسابات المحفوظة)</span>
                </span>
                <span className="text-[10px] font-normal">بلا كلمات مرور مخزّنة</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {savedAccounts.map((acc) => (
                  <div
                    key={`${acc.mode}:${acc.identifier}`}
                    className="inline-flex items-center rounded-xl border border-border bg-muted/50 text-xs overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectSavedAccount(acc)}
                      className="flex min-h-[38px] items-center gap-1.5 px-2.5 py-1 hover:bg-muted transition-colors cursor-pointer"
                    >
                      <span className="font-bold text-foreground max-w-[120px] truncate">{acc.name}</span>
                      <span dir="ltr" className="text-[11px] font-bold text-[var(--g)] tabular-nums">
                        {acc.identifier}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSavedAccounts(removeSavedAccount(acc.mode, acc.identifier))}
                      aria-label={`إزالة ${acc.name}`}
                      className="inline-flex h-[38px] w-8 items-center justify-center text-muted-foreground hover:bg-[var(--nobg)] hover:text-[var(--no)] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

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
                    <label
                      className="flex items-center justify-between text-sm font-semibold text-foreground"
                      htmlFor="seat-input"
                    >
                      <span>رقم الجلوس أو رقم الهاتف</span>
                      <span className="text-xs font-medium text-[var(--no)]">* مطلوب</span>
                    </label>
                    <div className="relative">
                      <Input
                        id="seat-input"
                        name="username"
                        type="tel"
                        inputMode="tel"
                        dir="ltr"
                        className="pl-11 text-right tabular-nums"
                        placeholder="6611 أو 01012345678"
                        value={seat}
                        onChange={(e) => {
                          setSeat(e.target.value);
                          if (fieldErrors.id) setFieldErrors((p) => ({ ...p, id: undefined }));
                        }}
                        aria-invalid={Boolean(fieldErrors.id)}
                        autoComplete="username"
                      />
                      {seat && (
                        <button
                          type="button"
                          onClick={() => setSeat('')}
                          aria-label="مسح رقم الجلوس أو الهاتف"
                          className="absolute inset-y-0 left-0 inline-flex w-11 items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    {fieldErrors.id && (
                      <p className="flex items-center gap-1.5 text-sm font-medium text-[var(--no)]">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>{fieldErrors.id}</span>
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <label
                      className="flex items-center justify-between text-sm font-semibold text-foreground"
                      htmlFor="staff-input"
                    >
                      <span>كود المعلم أو رقم الهاتف</span>
                      <span className="text-xs font-medium text-[var(--no)]">* مطلوب</span>
                    </label>
                    <div className="relative">
                      <Input
                        id="staff-input"
                        name="username"
                        type="text"
                        dir="ltr"
                        className="pl-11 text-right tabular-nums"
                        placeholder="مثال: T01 أو OWNER أو 010..."
                        value={staffId}
                        onChange={(e) => {
                          setStaffId(e.target.value);
                          if (fieldErrors.id) setFieldErrors((p) => ({ ...p, id: undefined }));
                        }}
                        aria-invalid={Boolean(fieldErrors.id)}
                        autoComplete="username"
                      />
                      {staffId && (
                        <button
                          type="button"
                          onClick={() => setStaffId('')}
                          aria-label="مسح الكود"
                          className="absolute inset-y-0 left-0 inline-flex w-11 items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    {fieldErrors.id && (
                      <p className="flex items-center gap-1.5 text-sm font-medium text-[var(--no)]">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>{fieldErrors.id}</span>
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label
                    className="flex items-center justify-between text-sm font-semibold text-foreground"
                    htmlFor="pin-input"
                  >
                    <span>{mode === 'student' ? 'الرقم السري' : 'كلمة المرور / الرقم السري'}</span>
                    <span className="text-xs font-medium text-[var(--no)]">* مطلوب</span>
                  </label>
                  <div className="relative">
                    <Input
                      ref={pinInputRef}
                      id="pin-input"
                      name="password"
                      type={showPin ? 'text' : 'password'}
                      inputMode={mode === 'student' ? 'numeric' : 'text'}
                      dir="ltr"
                      className="pl-12 text-right tabular-nums"
                      placeholder={mode === 'student' ? '4 أرقام' : 'كلمة المرور أو الرقم السري'}
                      value={pin}
                      onChange={(e) => {
                        setPin(e.target.value);
                        if (fieldErrors.pin) setFieldErrors((p) => ({ ...p, pin: undefined }));
                      }}
                      aria-invalid={Boolean(fieldErrors.pin)}
                      autoComplete="current-password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPin((v) => !v)}
                      aria-label={showPin ? 'إخفاء الرقم السري' : 'عرض الرقم السري'}
                      title={showPin ? 'إخفاء الرقم السري' : 'عرض الرقم السري'}
                      className="absolute inset-y-0 left-0 inline-flex h-full min-h-[44px] w-11 items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      {showPin ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                    </button>
                  </div>
                  {fieldErrors.pin && (
                    <p className="flex items-center gap-1.5 text-sm font-medium text-[var(--no)]">
                      <AlertCircle className="h-4 w-4 shrink-0" />
                      <span>{fieldErrors.pin}</span>
                    </p>
                  )}
                </div>

                <Button type="submit" size="lg" className="w-full" disabled={loading}>
                  {loading ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <BookOpen className="h-5 w-5" strokeWidth={1.9} />
                  )}
                  <span>{loading ? 'جارٍ التحقق...' : 'دخول إلى المنصة'}</span>
                </Button>

                <p className="text-center text-[11px] text-muted-foreground">
                  ستبقى مسجّلاً تلقائياً داخل التطبيق حتى تضغط «تسجيل الخروج» بنفسك.
                </p>
              </form>

              {/* Self Registration, Track Status & Forgot PIN */}
              <div className="space-y-1.5 pt-3 border-t border-border">
                <div className="flex flex-wrap items-center justify-between gap-2">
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
                    onClick={openForgotModal}
                    className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    <HelpCircle className="h-4 w-4" strokeWidth={1.9} />
                    <span>نسيت الرقم السري؟</span>
                  </button>
                </div>

                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => {
                      setTrackResults(null);
                      setTrackMsg('');
                      setTrackOpen(true);
                    }}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
                  >
                    <ClipboardList className="h-3.5 w-3.5 text-[var(--g)]" />
                    <span>تتبّع حالة طلب التسجيل السابق</span>
                  </button>
                </div>
              </div>
            </CardContent>
          </Card>
        </BlurFade>
      </main>

      {/* ==================== 1) TRACK REGISTRATION STATUS MODAL ==================== */}
      <Dialog open={trackOpen} onOpenChange={setTrackOpen}>
        <DialogContent
          sheet
          title="تتبّع حالة طلبي"
          description="أدخل رقم الهاتف الذي سجّلت به لمعرفة حالة طلبك (حمايةً للخصوصية لا تُعرض بيانات شخصية)"
        >
          <form onSubmit={handleTrackStatus} className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="track-phone-input" className="text-sm font-semibold">
                رقم الهاتف المسجّل بالطلب
              </label>
              <Input
                id="track-phone-input"
                type="tel"
                inputMode="tel"
                dir="ltr"
                className="text-right tabular-nums"
                placeholder="01012345678 / +9665..."
                value={trackPhone}
                onChange={(e) => setTrackPhone(e.target.value)}
                required
              />
            </div>
            <Button type="submit" className="w-full" disabled={trackLoading}>
              {trackLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ClipboardList className="h-4 w-4" />}
              <span>تحقق من حالة الطلب</span>
            </Button>
          </form>

          {trackMsg && (
            <div className="mt-3 rounded-xl border border-border bg-muted/50 p-3 text-center text-xs font-semibold text-muted-foreground">
              {trackMsg}
            </div>
          )}

          {trackResults && trackResults.length > 0 && (
            <div className="mt-3 space-y-2">
              {trackResults.map((item, idx) => (
                <div
                  key={`${item.created_at}-${idx}`}
                  className="rounded-xl border border-border bg-muted/30 p-3 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="muted">
                        {item.request_type === 'teacher' ? 'طلب معلم' : 'طلب طالب'}
                      </Badge>
                      {item.class_id && (
                        <span className="font-semibold text-foreground">{getClassName(item.class_id)}</span>
                      )}
                    </div>
                    {item.status === 'approved' ? (
                      <Badge variant="success">تم القبول ✓</Badge>
                    ) : item.status === 'rejected' ? (
                      <Badge variant="danger">مرفوض</Badge>
                    ) : (
                      <Badge variant="gold">قيد المراجعة</Badge>
                    )}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    تاريخ الطلب: {formatArDate(item.created_at)}
                  </div>
                  {item.status === 'approved' && item.assigned_seat && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-[var(--ok)]/35 bg-[var(--okbg)] px-3 py-2">
                      <div>
                        <span className="text-[11px] text-[var(--ok)]">رقم الجلوس المعتمد: </span>
                        <strong dir="ltr" className="text-sm font-extrabold text-[var(--ok)] tabular-nums">
                          {item.assigned_seat}
                        </strong>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          setMode('student');
                          setSeat(String(item.assigned_seat));
                          setTrackOpen(false);
                          window.setTimeout(() => pinInputRef.current?.focus(), 80);
                        }}
                      >
                        الدخول به
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ==================== 2) FORGOT PIN / EMAIL OTP RESET MODAL ==================== */}
      <Dialog open={forgotOpen} onOpenChange={setForgotOpen}>
        <DialogContent
          sheet
          title="استعادة الرقم السري"
          description="يمكنك استعادة الرقم السري تلقائياً عبر البريد الإلكتروني المسجّل أو التواصل مع الإدارة عبر واتساب"
        >
          <div className="space-y-4">
            {resetStep === 'request' && (
              <form onSubmit={handleRequestEmailReset} className="space-y-3">
                <div className="rounded-xl border border-[var(--g)]/30 bg-[var(--g)]/5 p-3 text-xs leading-relaxed text-foreground">
                  <div className="flex items-center gap-1.5 font-heading font-bold text-[var(--g)] mb-1">
                    <Mail className="h-4 w-4" />
                    <span>الاستعادة التلقائية بالبريد الإلكتروني (رمز OTP مؤقت)</span>
                  </div>
                  أدخل بريدك الإلكتروني المسجّل في الأكاديمية وسنرسل لك رمز تحقق مؤقتاً صالحاً لمدة 15 دقيقة.
                </div>

                {resetError && (
                  <div className="rounded-xl border border-[var(--no)]/40 bg-[var(--nobg)] p-2.5 text-xs font-semibold text-[var(--no)]">
                    {resetError}
                  </div>
                )}

                <div className="space-y-1">
                  <label htmlFor="reset-email-input" className="text-xs font-semibold">
                    البريد الإلكتروني المسجّل *
                  </label>
                  <Input
                    id="reset-email-input"
                    type="email"
                    dir="ltr"
                    className="text-right"
                    placeholder="name@example.com"
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="reset-key-input" className="text-xs font-semibold">
                    رقم الجلوس أو كود المعلم (اختياري — مفيد إن اشترك أكثر من طالب في نفس البريد)
                  </label>
                  <Input
                    id="reset-key-input"
                    type="text"
                    dir="ltr"
                    className="text-right tabular-nums"
                    placeholder="مثال: 1047 أو T01"
                    value={resetAccountKey}
                    onChange={(e) => setResetAccountKey(e.target.value)}
                  />
                </div>

                <Button type="submit" className="w-full" disabled={resetLoading}>
                  {resetLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                  <span>إرسال رمز التحقق المؤقت</span>
                </Button>
              </form>
            )}

            {resetStep === 'confirm' && (
              <form onSubmit={handleConfirmEmailReset} className="space-y-3">
                {resetNotice && (
                  <div className="rounded-xl border border-[var(--ok)]/35 bg-[var(--okbg)] p-3 text-xs font-semibold text-[var(--ok)] leading-relaxed">
                    {resetNotice}
                  </div>
                )}
                {resetError && (
                  <div className="rounded-xl border border-[var(--no)]/40 bg-[var(--nobg)] p-2.5 text-xs font-semibold text-[var(--no)]">
                    {resetError}
                  </div>
                )}

                <div className="space-y-1">
                  <label htmlFor="reset-otp-input" className="text-xs font-semibold">
                    رمز التحقق (6 أرقام من البريد الإلكتروني)
                  </label>
                  <Input
                    id="reset-otp-input"
                    type="tel"
                    inputMode="numeric"
                    dir="ltr"
                    className="text-center text-lg font-extrabold tracking-widest tabular-nums"
                    placeholder="000000"
                    maxLength={6}
                    value={resetOtp}
                    onChange={(e) => setResetOtp(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="reset-new-pin" className="text-xs font-semibold">
                    الرقم السري الجديد
                  </label>
                  <div className="relative">
                    <Input
                      id="reset-new-pin"
                      type={showResetPin ? 'text' : 'password'}
                      dir="ltr"
                      className="pl-12 text-right tabular-nums"
                      placeholder="4 إلى 8 أرقام للطالب"
                      value={resetNewPin}
                      onChange={(e) => setResetNewPin(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowResetPin((v) => !v)}
                      aria-label={showResetPin ? 'إخفاء الرقم السري' : 'عرض الرقم السري'}
                      className="absolute inset-y-0 left-0 inline-flex w-11 items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      {showResetPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="reset-confirm-pin" className="text-xs font-semibold">
                    تأكيد الرقم السري الجديد
                  </label>
                  <Input
                    id="reset-confirm-pin"
                    type={showResetPin ? 'text' : 'password'}
                    dir="ltr"
                    className="text-right tabular-nums"
                    value={resetConfirmPin}
                    onChange={(e) => setResetConfirmPin(e.target.value)}
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" variant="outline" onClick={() => setResetStep('request')}>
                    رجوع
                  </Button>
                  <Button type="submit" disabled={resetLoading}>
                    {resetLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                    <span>تأكيد التحديث</span>
                  </Button>
                </div>
              </form>
            )}

            {resetStep === 'done' && (
              <div className="space-y-3 text-center py-2">
                <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--okbg)] text-[var(--ok)]">
                  <CheckCircle2 className="h-8 w-8" />
                </div>
                <div className="font-heading text-sm font-bold">تم تحديث الرقم السري بنجاح!</div>
                <p className="text-xs text-muted-foreground">
                  يمكنك الآن تسجيل الدخول فوراً باستخدام رقمك السري الجديد.
                </p>
                <Button type="button" className="w-full" onClick={() => setForgotOpen(false)}>
                  العودة لشاشة الدخول
                </Button>
              </div>
            )}

            {/* Always-available WhatsApp admin fallback */}
            <div className="border-t border-border pt-3 space-y-2">
              <div className="text-xs text-muted-foreground text-center">
                لم تسجّل بريداً إلكترونياً أو تحتاج مساعدة مباشرة؟
              </div>
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => void openExternalUrl(forgotUrl)}
              >
                <ExternalLink className="h-4 w-4" />
                <span>تواصل مع إدارة الأكاديمية عبر واتساب</span>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* ==================== 3) SELF-REGISTRATION MODAL ==================== */}
      <Dialog
        open={regOpen}
        onOpenChange={(nextOpen) => {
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
              : 'أدخل بياناتك بدقة، وستقوم إدارة الأكاديمية بمراجعتها وإرسال بيانات الدخول على واتساب أو البريد الإلكتروني'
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

              {regType === 'teacher' && (
                <div className="rounded-xl border border-[var(--gold)]/40 bg-[var(--partbg)]/40 px-3 py-2 text-[11px] font-medium text-[var(--part)] leading-relaxed">
                  ملاحظة: التسجيل الذاتي متاح للطلاب والمعلمين فقط؛ أما أدوار الإشراف فيُعيِّنها مدير الأكاديمية من لوحة الإدارة.
                </div>
              )}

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
                  placeholder="01012345678 / +9665..."
                />
                <p className="text-xs text-muted-foreground">
                  يدعم الأرقام المصرية (010 / 011 / 012 / 015) والأرقام الدولية مع رمز الدولة (+966 / +971 / 00...).
                </p>
                {regErrors.phone && <p className="text-sm font-medium text-[var(--no)]">{regErrors.phone}</p>}
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reg-email" className="flex items-center justify-between gap-2 text-sm font-semibold">
                  <span>البريد الإلكتروني</span>
                  <span className="text-xs text-muted-foreground">(اختياري — لاستلام البيانات واستعادة الرقم السري)</span>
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
                <Textarea
                  id="reg-notes"
                  value={regNotes}
                  onChange={(e) => setRegNotes(e.target.value)}
                  placeholder="أي تفاصيل إضافية للإدارة..."
                />
              </div>

              <Button type="submit" size="lg" className="w-full" disabled={regLoading}>
                {regLoading ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <UserPlus className="h-5 w-5" strokeWidth={1.9} />
                )}
                <span>إرسال طلب التسجيل</span>
              </Button>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
