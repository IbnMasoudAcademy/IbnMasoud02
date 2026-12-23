import { useEffect, useState } from 'react';
import {
  Bell,
  BellRing,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  MailCheck,
  MailWarning,
  Moon,
  Palette,
  RefreshCw,
  Shield,
  Smartphone,
  Sun,
  Trash2,
  Type,
  UserCheck,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { toast } from 'sonner';
import type { AuthProfile } from '@/lib/types';
import {
  FONT_NAME_AR,
  type FontSizeKey,
  type ReadingFontKey,
  type ThemeMode,
  type ThemeStyle,
} from '@/lib/theme';
import {
  getDailyStudyReminderHour,
  isDailyStudyReminderEnabled,
  toggleDailyStudyReminder,
} from '@/lib/nativeAndroid';
import {
  getWakeLockPreference,
  isWakeLockSupported,
  setWakeLockPreference,
} from '@/lib/wakeLock';
import {
  clearAllSavedAccounts,
  listSavedAccounts,
  removeSavedAccount,
  type SavedAccountEntry,
} from '@/lib/offlineSession';
import { clearLessonOfflineCache } from '@/lib/offlineCache';
import { getAppOtaVersion } from '@/lib/otaUpdater';
import { callAuthLoginAuthed, callStaffAction, supabase } from '@/lib/supabase';
import { isValidOptionalEmail, nd, ROLE_LABEL_AR } from '@/lib/utils';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input, SelectNative } from '@/components/ui/input';

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  profile: AuthProfile | null;
  themeMode: ThemeMode;
  themeStyle: ThemeStyle;
  onSelectTheme: (mode: ThemeMode, style: ThemeStyle) => void;
  readingFont: ReadingFontKey;
  onSelectReadingFont: (font: ReadingFontKey) => void;
  fontSize: FontSizeKey;
  onSelectFontSize: (size: FontSizeKey) => void;
  showTashkeel: boolean;
  onToggleShowTashkeel: (show: boolean) => void;
  teacherMode: boolean;
  onToggleTeacherMode: (enabled: boolean) => void;
  onManualOtaCheck?: () => Promise<void>;
  onLogout?: () => void;
}

const THEME_CARDS: {
  mode: ThemeMode;
  style: ThemeStyle;
  title: string;
  desc: string;
  bg: string;
  card: string;
  accent: string;
  gold: string;
  ink: string;
}[] = [
  {
    mode: 'light',
    style: 'heritage',
    title: 'التراثي الورقي النهاري',
    desc: 'ورق دافئ مريح للقراءة الطويلة',
    bg: '#F6F3EC',
    card: '#FFFDF8',
    accent: '#0F6B5C',
    gold: '#B07A1E',
    ink: '#1F1B14',
  },
  {
    mode: 'dark',
    style: 'heritage',
    title: 'التراثي الورقي الليلي',
    desc: 'مخطوط ليلي هادئ للعين',
    bg: '#121716',
    card: '#1B2221',
    accent: '#4FC3A8',
    gold: '#E0B25C',
    ink: '#EDE8DC',
  },
  {
    mode: 'light',
    style: 'classic',
    title: 'الأصلي الأخضر النهاري',
    desc: 'هوية الأكاديمية الخضراء الكلاسيكية',
    bg: '#FAFBF9',
    card: '#FFFFFF',
    accent: '#0F5132',
    gold: '#C89B3C',
    ink: '#13201A',
  },
  {
    mode: 'dark',
    style: 'classic',
    title: 'الأصلي الأخضر الليلي',
    desc: 'داكن زمردي عالي التباين',
    bg: '#0C1310',
    card: '#121D18',
    accent: '#3FCF95',
    gold: '#F6C935',
    ink: '#ECF4EF',
  },
];

const REMINDER_HOURS = [6, 7, 8, 9, 10, 12, 14, 16, 18, 19, 20, 21, 22, 23];

function formatHourAr(h: number): string {
  const h12 = h % 12 || 12;
  return `${h12}:00 ${h >= 12 ? 'مساءً' : 'صباحاً'}`;
}

export function SettingsDialog({
  open,
  onOpenChange,
  profile,
  themeMode,
  themeStyle,
  onSelectTheme,
  readingFont,
  onSelectReadingFont,
  fontSize,
  onSelectFontSize,
  showTashkeel,
  onToggleShowTashkeel,
  teacherMode,
  onToggleTeacherMode,
  onManualOtaCheck,
  onLogout,
}: SettingsDialogProps) {
  const isStaff = Boolean(profile && profile.role !== 'student');
  const isAdmin = Boolean(profile && (profile.role === 'owner' || profile.role === 'general_supervisor'));
  const isOwner = Boolean(profile && profile.role === 'owner');

  // Local device preferences
  const [wakeLockOn, setWakeLockOn] = useState<boolean>(() => getWakeLockPreference());
  const wakeLockSupported = isWakeLockSupported();
  const [reminderOn, setReminderOn] = useState<boolean>(() => isDailyStudyReminderEnabled());
  const [reminderHour, setReminderHour] = useState<number>(() => getDailyStudyReminderHour());

  // Saved accounts on device (ZERO passwords)
  const [savedAccounts, setSavedAccounts] = useState<SavedAccountEntry[]>([]);

  // Change own PIN state (available for ALL roles)
  const [pinFormOpen, setPinFormOpen] = useState(false);
  const [curPin, setCurPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showCurPin, setShowCurPin] = useState(false);
  const [showNewPin, setShowNewPin] = useState(false);
  const [savingPin, setSavingPin] = useState(false);

  // Admin settings (Owner / General Supervisor)
  const [autoApprove, setAutoApprove] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(true);
  const [adminWaPhone, setAdminWaPhone] = useState('');
  const [savingAdminSettings, setSavingAdminSettings] = useState(false);

  // Owner Gmail Relay check & test
  const [emailRelayConfigured, setEmailRelayConfigured] = useState<boolean | null>(null);
  const [testEmailAddr, setTestEmailAddr] = useState('');
  const [testingEmail, setTestingEmail] = useState(false);

  // OTA & Cache
  const [checkingOta, setCheckingOta] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [logoutConfirm, setLogoutConfirm] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSavedAccounts(listSavedAccounts());
    setWakeLockOn(getWakeLockPreference());
    setReminderOn(isDailyStudyReminderEnabled());
    setReminderHour(getDailyStudyReminderHour());
    setLogoutConfirm(false);

    if (isAdmin) {
      supabase
        .from('app_settings')
        .select('key, value')
        .in('key', ['auto_approve_students', 'admin_wa_phone', 'show_leaderboard'])
        .then(({ data }) => {
          const getVal = (k: string) => data?.find((r) => r.key === k)?.value || '';
          setAutoApprove(getVal('auto_approve_students').trim() === 'نعم');
          setShowLeaderboard(getVal('show_leaderboard').trim() !== 'لا');
          setAdminWaPhone(getVal('admin_wa_phone'));
        });
    }

    if (isOwner) {
      callStaffAction<{ configured?: boolean }>({ action: 'get_email_relay_status' })
        .then((res) => {
          if (res.ok) setEmailRelayConfigured(Boolean(res.configured));
        })
        .catch(() => undefined);
    }
  }, [open, isAdmin, isOwner]);

  const handleChangeOwnPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const isStudent = profile.role === 'student';
    const cleanCur = isStudent ? nd(curPin).replace(/\D/g, '') : nd(curPin).trim();
    const cleanNew = isStudent ? nd(newPin).replace(/\D/g, '') : nd(newPin).trim();
    const cleanConf = isStudent ? nd(confirmPin).replace(/\D/g, '') : nd(confirmPin).trim();

    if (cleanCur.length < 4) {
      toast.error('أدخل الرقم السري الحالي بشكل صحيح');
      return;
    }
    if (isStudent && !/^\d{4,8}$/.test(cleanNew)) {
      toast.error('الرقم السري الجديد للطالب يجب أن يتكوّن من 4 إلى 8 أرقام فقط');
      return;
    }
    if (!isStudent && (cleanNew.length < 4 || cleanNew.length > 32)) {
      toast.error('كلمة المرور الجديدة يجب أن تكون بين 4 و 32 حرفاً أو رقماً');
      return;
    }
    if (cleanNew !== cleanConf) {
      toast.error('الرقم السري الجديد وتأكيده غير متطابقين');
      return;
    }
    if (cleanNew === cleanCur) {
      toast.error('الرقم السري الجديد يجب أن يختلف عن الحالي');
      return;
    }

    setSavingPin(true);
    try {
      const res = await callAuthLoginAuthed({
        action: 'change_own_pin',
        current_pin: cleanCur,
        new_pin: cleanNew,
      });
      if (!res.ok) {
        toast.error(res.msg || 'تعذّر تغيير الرقم السري');
        return;
      }
      toast.success('تم تغيير الرقم السري بنجاح ✓');
      setCurPin('');
      setNewPin('');
      setConfirmPin('');
      setPinFormOpen(false);
    } catch {
      toast.error('تعذّر الاتصال بالخادم — تحقق من اتصال الإنترنت');
    } finally {
      setSavingPin(false);
    }
  };

  const handleSaveAdminSettings = async () => {
    if (!isAdmin) return;
    setSavingAdminSettings(true);
    try {
      const res = await callStaffAction({
        action: 'update_settings',
        entries: {
          auto_approve_students: autoApprove ? 'نعم' : 'لا',
          show_leaderboard: showLeaderboard ? 'نعم' : 'لا',
          admin_wa_phone: adminWaPhone.trim(),
        },
      });
      if (!res.ok) {
        toast.error(res.msg || 'تعذّر حفظ الإعدادات');
        return;
      }
      toast.success('تم حفظ إعدادات الأكاديمية بنجاح');
    } finally {
      setSavingAdminSettings(false);
    }
  };

  const handleTestEmailRelay = async () => {
    if (!isOwner) return;
    const clean = testEmailAddr.trim();
    if (!clean || !isValidOptionalEmail(clean)) {
      toast.error('أدخل بريداً إلكترونياً صحيحاً لإرسال الرسالة التجريبية');
      return;
    }
    setTestingEmail(true);
    try {
      const res = await callStaffAction<{ sent?: boolean; reason?: string }>({
        action: 'test_email_relay',
        to: clean,
      });
      if (res.ok && res.sent) {
        toast.success(`تم إرسال رسالة تجريبية بنجاح إلى ${clean}`);
      } else {
        toast.error(res.msg || `تعذّر الإرسال (${res.reason || 'تحقق من إعدادات Gmail Relay'})`);
      }
    } finally {
      setTestingEmail(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        sheet
        title="الإعدادات والتخصيص"
        description="المظهر والخطوط والتنبيهات والأمان والتحديثات — متاحة لجميع الأدوار"
      >
        <div className="space-y-5">
          {/* ==================== SECTION 1: 2x2 THEMES ==================== */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-2">
              <Palette className="h-4 w-4 text-[var(--g)]" />
              <h3 className="font-heading text-sm font-bold">1) المظهر والثيمات (2×2)</h3>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {THEME_CARDS.map((card) => {
                const selected = themeMode === card.mode && themeStyle === card.style;
                return (
                  <button
                    key={`${card.style}-${card.mode}`}
                    type="button"
                    onClick={() => onSelectTheme(card.mode, card.style)}
                    aria-pressed={selected}
                    className={`relative flex flex-col gap-1.5 rounded-2xl border p-2.5 text-right transition-all cursor-pointer ${
                      selected
                        ? 'border-[var(--g)] ring-2 ring-[var(--g)]/25 shadow-xs'
                        : 'border-border hover:border-[var(--g)]/60'
                    }`}
                    style={{ backgroundColor: card.bg, color: card.ink }}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1">
                        <span
                          className="h-3.5 w-3.5 rounded-full border border-black/15"
                          style={{ backgroundColor: card.accent }}
                        />
                        <span
                          className="h-3.5 w-3.5 rounded-full border border-black/15"
                          style={{ backgroundColor: card.gold }}
                        />
                      </div>
                      {selected ? (
                        <span
                          className="inline-flex h-5 w-5 items-center justify-center rounded-full text-white"
                          style={{ backgroundColor: card.accent }}
                        >
                          <Check className="h-3 w-3" />
                        </span>
                      ) : card.mode === 'dark' ? (
                        <Moon className="h-3.5 w-3.5 opacity-70" />
                      ) : (
                        <Sun className="h-3.5 w-3.5 opacity-70" />
                      )}
                    </div>
                    <div className="font-heading text-xs font-bold leading-snug">{card.title}</div>
                    <div className="text-[10px] opacity-80 leading-snug">{card.desc}</div>
                  </button>
                );
              })}
            </div>

            {/* Live Preview Box */}
            <div className="rounded-2xl border border-border bg-muted/40 p-3">
              <div className="text-[11px] font-bold text-muted-foreground mb-1">معاينة حية للنص:</div>
              <p className="arabic-reading text-foreground">
                {showTashkeel
                  ? 'قَالَ النَّبِيُّ ﷺ: «مَنْ يُرِدِ اللَّهُ بِهِ خَيْرًا يُفَقِّهْهُ فِي الدِّينِ».'
                  : 'قال النبي ﷺ: «من يرد الله به خيرا يفقهه في الدين».'}
              </p>
            </div>
          </section>

          {/* ==================== SECTION 2: FONTS & READING ==================== */}
          <section className="space-y-3 border-t border-border pt-4">
            <div className="flex items-center gap-2">
              <Type className="h-4 w-4 text-[var(--g)]" />
              <h3 className="font-heading text-sm font-bold">2) الخطوط والقراءة</h3>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-muted-foreground">خط القراءة والنصوص العلمية</div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onSelectReadingFont('naskh')}
                  aria-pressed={readingFont === 'naskh'}
                  className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors cursor-pointer ${
                    readingFont === 'naskh'
                      ? 'border-[var(--g)] bg-[var(--g)] text-[var(--onG)]'
                      : 'border-border bg-card text-foreground hover:bg-muted'
                  }`}
                >
                  التراثي (Noto Naskh)
                </button>
                <button
                  type="button"
                  onClick={() => onSelectReadingFont('modern')}
                  aria-pressed={readingFont === 'modern'}
                  className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors cursor-pointer ${
                    readingFont === 'modern'
                      ? 'border-[var(--g)] bg-[var(--g)] text-[var(--onG)]'
                      : 'border-border bg-card text-foreground hover:bg-muted'
                  }`}
                >
                  العصري (IBM Plex)
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-muted-foreground">حجم الخط</div>
              <div className="grid grid-cols-4 gap-1.5">
                {(['sm', 'md', 'lg', 'xl'] as FontSizeKey[]).map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => onSelectFontSize(sz)}
                    aria-pressed={fontSize === sz}
                    className={`min-h-[44px] rounded-xl border px-2 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                      fontSize === sz
                        ? 'border-[var(--g)] bg-[var(--g)] text-[var(--onG)]'
                        : 'border-border bg-card text-foreground hover:bg-muted'
                    }`}
                  >
                    {FONT_NAME_AR[sz]}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2.5">
              <div>
                <div className="text-xs font-bold text-foreground">إظهار التشكيل في نصوص الدروس</div>
                <div className="text-[11px] text-muted-foreground">تفضيل عرض الحركات والتشكيل في القارئ</div>
              </div>
              <Button
                type="button"
                size="sm"
                variant={showTashkeel ? 'default' : 'outline'}
                onClick={() => onToggleShowTashkeel(!showTashkeel)}
              >
                {showTashkeel ? 'مفعّل' : 'مخفي'}
              </Button>
            </div>

            {isStaff && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2.5">
                <div>
                  <div className="text-xs font-bold text-foreground">وضع المعلم السريع</div>
                  <div className="text-[11px] text-muted-foreground">إظهار أدوات العرض والشرح للكادر</div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={teacherMode ? 'gold' : 'outline'}
                  onClick={() => onToggleTeacherMode(!teacherMode)}
                >
                  {teacherMode ? 'مفعّل' : 'متوقف'}
                </Button>
              </div>
            )}
          </section>

          {/* ==================== SECTION 3: REMINDERS & SIDE FEATURES ==================== */}
          <section className="space-y-2.5 border-t border-border pt-4">
            <div className="flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-[var(--g)]" />
              <h3 className="font-heading text-sm font-bold">3) التذكيرات والخصائص الجانبية</h3>
            </div>

            {/* Wake Lock API */}
            <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2.5">
              <div className="min-w-0">
                <div className="text-xs font-bold text-foreground">إبقاء الشاشة مضاءة أثناء المذاكرة</div>
                <div className="text-[11px] text-muted-foreground">
                  {wakeLockSupported
                    ? 'يمنع انطفاء الشاشة أثناء القراءة ويعود تلقائياً عند الرجوع للتطبيق'
                    : 'هذه الميزة غير مدعومة في هذا المتصفح/الإصدار (لا تؤثر على عمل التطبيق)'}
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant={wakeLockOn ? 'default' : 'outline'}
                disabled={!wakeLockSupported}
                onClick={async () => {
                  const next = !wakeLockOn;
                  await setWakeLockPreference(next);
                  setWakeLockOn(next);
                  toast.info(next ? 'تم تفعيل إبقاء الشاشة مضاءة' : 'تم إيقاف إبقاء الشاشة مضاءة');
                }}
              >
                {wakeLockOn ? 'مفعّل' : 'متوقف'}
              </Button>
            </div>

            {/* Daily Study Reminder (Android Local Notifications) */}
            <div className="space-y-2 rounded-xl border border-border bg-muted/30 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  {reminderOn ? (
                    <BellRing className="h-4 w-4 shrink-0 text-[var(--gold)]" />
                  ) : (
                    <Bell className="h-4 w-4 shrink-0 text-muted-foreground" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-foreground">تذكير المراجعة اليومي</div>
                    <div className="text-[11px] text-muted-foreground">
                      {Capacitor.isNativePlatform()
                        ? `التنبيه اليومي الساعة ${formatHourAr(reminderHour)}`
                        : 'متاح كتذكير محلي داخل تطبيق الأندرويد المثبّت'}
                    </div>
                  </div>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant={reminderOn ? 'gold' : 'outline'}
                  onClick={async () => {
                    const next = await toggleDailyStudyReminder(!reminderOn, reminderHour, 0);
                    setReminderOn(next);
                  }}
                >
                  {reminderOn ? 'مفعّل' : 'تفعيل'}
                </Button>
              </div>
              {Capacitor.isNativePlatform() && (
                <div className="flex items-center gap-2 pt-1">
                  <label htmlFor="reminder-hour-select" className="text-xs text-muted-foreground shrink-0">
                    وقت التذكير:
                  </label>
                  <SelectNative
                    id="reminder-hour-select"
                    value={String(reminderHour)}
                    onChange={async (e) => {
                      const h = Number(e.target.value);
                      setReminderHour(h);
                      if (reminderOn) {
                        const ok = await toggleDailyStudyReminder(true, h, 0);
                        setReminderOn(ok);
                      }
                    }}
                  >
                    {REMINDER_HOURS.map((h) => (
                      <option key={h} value={h}>
                        {formatHourAr(h)}
                      </option>
                    ))}
                  </SelectNative>
                </div>
              )}
            </div>
          </section>

          {/* ==================== SECTION 4: ACCOUNT, PIN, SAVED ACCOUNTS & ADMIN ==================== */}
          <section className="space-y-3 border-t border-border pt-4">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-[var(--g)]" />
              <h3 className="font-heading text-sm font-bold">4) الحساب والأمان والتسجيل</h3>
            </div>

            {profile && (
              <div className="rounded-2xl border border-border bg-muted/35 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-heading text-sm font-bold text-foreground">{profile.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {profile.role === 'student'
                        ? `رقم الجلوس: ${profile.seat}`
                        : `الكود: ${profile.teacher_id}`}
                    </div>
                  </div>
                  <Badge variant="gold">{ROLE_LABEL_AR[profile.role]}</Badge>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2">
                  <span className="text-[11px] text-muted-foreground">
                    تبقى مسجّلاً تلقائياً داخل التطبيق حتى تضغط تسجيل الخروج بنفسك.
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setPinFormOpen((v) => !v)}
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>{pinFormOpen ? 'إخفاء تغيير الرقم السري' : 'تغيير الرقم السري'}</span>
                  </Button>
                </div>

                {pinFormOpen && (
                  <form onSubmit={handleChangeOwnPin} className="space-y-2.5 border-t border-border/70 pt-3">
                    <div className="space-y-1">
                      <label htmlFor="cur-pin-input" className="text-xs font-semibold">
                        الرقم السري الحالي
                      </label>
                      <div className="relative">
                        <Input
                          id="cur-pin-input"
                          type={showCurPin ? 'text' : 'password'}
                          inputMode={profile.role === 'student' ? 'numeric' : 'text'}
                          dir="ltr"
                          className="pl-12 text-right tabular-nums"
                          value={curPin}
                          onChange={(e) => setCurPin(e.target.value)}
                          autoComplete="current-password"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowCurPin((v) => !v)}
                          aria-label={showCurPin ? 'إخفاء الرقم السري الحالي' : 'عرض الرقم السري الحالي'}
                          className="absolute inset-y-0 left-0 inline-flex w-11 items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          {showCurPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="new-pin-input" className="text-xs font-semibold">
                        الرقم السري الجديد
                      </label>
                      <div className="relative">
                        <Input
                          id="new-pin-input"
                          type={showNewPin ? 'text' : 'password'}
                          inputMode={profile.role === 'student' ? 'numeric' : 'text'}
                          dir="ltr"
                          className="pl-12 text-right tabular-nums"
                          placeholder={profile.role === 'student' ? '4 إلى 8 أرقام' : '4 أحرف أو أرقام فأكثر'}
                          value={newPin}
                          onChange={(e) => setNewPin(e.target.value)}
                          autoComplete="new-password"
                          required
                        />
                        <button
                          type="button"
                          onClick={() => setShowNewPin((v) => !v)}
                          aria-label={showNewPin ? 'إخفاء الرقم السري الجديد' : 'عرض الرقم السري الجديد'}
                          className="absolute inset-y-0 left-0 inline-flex w-11 items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer"
                        >
                          {showNewPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="confirm-pin-input" className="text-xs font-semibold">
                        تأكيد الرقم السري الجديد
                      </label>
                      <Input
                        id="confirm-pin-input"
                        type={showNewPin ? 'text' : 'password'}
                        inputMode={profile.role === 'student' ? 'numeric' : 'text'}
                        dir="ltr"
                        className="text-right tabular-nums"
                        value={confirmPin}
                        onChange={(e) => setConfirmPin(e.target.value)}
                        autoComplete="new-password"
                        required
                      />
                    </div>

                    <Button type="submit" size="sm" className="w-full" disabled={savingPin}>
                      {savingPin ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                      <span>حفظ الرقم السري الجديد</span>
                    </Button>
                  </form>
                )}
              </div>
            )}

            {/* Saved Quick Accounts on Device (ZERO passwords stored) */}
            <div className="rounded-2xl border border-border bg-muted/25 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <UserCheck className="h-4 w-4 text-[var(--g)]" />
                  <span className="text-xs font-bold">الحسابات المحفوظة على هذا الجهاز ({savedAccounts.length})</span>
                </div>
                {savedAccounts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      clearAllSavedAccounts();
                      setSavedAccounts([]);
                      toast.info('تم مسح قائمة الحسابات المحفوظة');
                    }}
                    className="text-xs font-semibold text-[var(--no)] hover:underline cursor-pointer"
                  >
                    مسح الكل
                  </button>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                يُحفظ الاسم ورقم الجلوس/الكود فقط لتسريع الدخول — لا تُخزَّن أي كلمات مرور على الجهاز.
              </p>
              {savedAccounts.length > 0 && (
                <div className="space-y-1.5">
                  {savedAccounts.map((acc) => (
                    <div
                      key={`${acc.mode}:${acc.identifier}`}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-2.5 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold truncate">{acc.name}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {acc.roleLabel} • <span dir="ltr">{acc.identifier}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSavedAccounts(removeSavedAccount(acc.mode, acc.identifier));
                        }}
                        aria-label={`حذف ${acc.name} من الحسابات المحفوظة`}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-[var(--nobg)] hover:text-[var(--no)] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Admin-only App Settings (Owner & General Supervisor) */}
            {isAdmin && (
              <div className="rounded-2xl border border-[var(--gold)]/45 bg-[var(--partbg)]/35 p-3 space-y-2.5">
                <div className="font-heading text-xs font-bold text-[var(--part)]">
                  إعدادات الإدارة العامة للأكاديمية
                </div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span>القبول التلقائي للطلاب الجدد</span>
                  <Button
                    type="button"
                    size="sm"
                    variant={autoApprove ? 'gold' : 'outline'}
                    onClick={() => setAutoApprove((v) => !v)}
                  >
                    {autoApprove ? 'نعم (مفعّل)' : 'لا (مراجعة)'}
                  </Button>
                </div>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span>إظهار لوحة الشرف للطلاب</span>
                  <Button
                    type="button"
                    size="sm"
                    variant={showLeaderboard ? 'default' : 'outline'}
                    onClick={() => setShowLeaderboard((v) => !v)}
                  >
                    {showLeaderboard ? 'نعم' : 'لا'}
                  </Button>
                </div>
                <div className="space-y-1">
                  <label htmlFor="admin-wa-input" className="text-xs font-semibold">
                    رقم واتساب الإدارة (للدعم واستعادة البيانات)
                  </label>
                  <Input
                    id="admin-wa-input"
                    type="tel"
                    inputMode="tel"
                    dir="ltr"
                    className="text-right tabular-nums"
                    placeholder="010xxxxxxxx أو +2010..."
                    value={adminWaPhone}
                    onChange={(e) => setAdminWaPhone(e.target.value)}
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  className="w-full"
                  disabled={savingAdminSettings}
                  onClick={() => void handleSaveAdminSettings()}
                >
                  {savingAdminSettings ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  <span>حفظ إعدادات الإدارة</span>
                </Button>

                {/* Owner-only Gmail Relay Status & Test */}
                {isOwner && (
                  <div className="space-y-2 border-t border-[var(--gold)]/35 pt-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold">خدمة البريد التلقائي (Gmail Relay)</span>
                      {emailRelayConfigured === true ? (
                        <Badge variant="success">
                          <MailCheck className="h-3 w-3" />
                          <span>مفعّل وجاهز</span>
                        </Badge>
                      ) : emailRelayConfigured === false ? (
                        <Badge variant="danger">
                          <MailWarning className="h-3 w-3" />
                          <span>غير مضبوط</span>
                        </Badge>
                      ) : (
                        <Badge variant="muted">جارٍ الفحص...</Badge>
                      )}
                    </div>
                    <div className="flex gap-1.5">
                      <Input
                        type="email"
                        dir="ltr"
                        className="text-right flex-1"
                        placeholder="بريد لاختبار الإرسال..."
                        value={testEmailAddr}
                        onChange={(e) => setTestEmailAddr(e.target.value)}
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={testingEmail}
                        onClick={() => void handleTestEmailRelay()}
                      >
                        {testingEmail ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'اختبار'}
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* ==================== SECTION 5: OTA UPDATES, CACHE & LOGOUT ==================== */}
          <section className="space-y-2.5 border-t border-border pt-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <RefreshCw className="h-4 w-4 text-[var(--g)]" />
                <h3 className="font-heading text-sm font-bold">5) التحديثات والعمل أوفلاين</h3>
              </div>
              <Badge variant="muted" dir="ltr">
                v{getAppOtaVersion()}
              </Badge>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={checkingOta}
                onClick={async () => {
                  if (!Capacitor.isNativePlatform()) {
                    toast.info('تطبيق الويب يتحدّث تلقائياً عند إعادة فتح الصفحة');
                    return;
                  }
                  if (!onManualOtaCheck) return;
                  setCheckingOta(true);
                  try {
                    await onManualOtaCheck();
                  } finally {
                    setCheckingOta(false);
                  }
                }}
              >
                {checkingOta ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                <span>التحقق من وجود تحديث الآن</span>
              </Button>

              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={clearingCache}
                onClick={async () => {
                  setClearingCache(true);
                  try {
                    await clearLessonOfflineCache();
                    toast.success('تم مسح الكاش المحلي للدروس (لم تُمس مسودات الامتحانات)');
                  } finally {
                    setClearingCache(false);
                  }
                }}
              >
                <Trash2 className="h-4 w-4" />
                <span>مسح الكاش المحلي للدروس</span>
              </Button>
            </div>

            {profile && onLogout && (
              <div className="pt-2 border-t border-border">
                {logoutConfirm ? (
                  <div className="grid grid-cols-2 gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => setLogoutConfirm(false)}>
                      إلغاء
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      onClick={() => {
                        setLogoutConfirm(false);
                        onOpenChange(false);
                        onLogout();
                      }}
                    >
                      <LogOut className="h-4 w-4" />
                      <span>تأكيد الخروج</span>
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    className="w-full"
                    onClick={() => setLogoutConfirm(true)}
                  >
                    <LogOut className="h-4 w-4" />
                    <span>تسجيل الخروج من الحساب</span>
                  </Button>
                )}
              </div>
            )}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}
