import { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
  MailCheck,
  MailWarning,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { toast } from 'sonner';
import type { AuthProfile } from '@/lib/types';
import type { FontSizeKey, ReadingFontKey, ThemeMode, ThemeStyle } from '@/lib/theme';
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
import { DAILY_GOAL_OPTIONS, getDailyGoal, setDailyGoal } from '@/lib/studyGoals';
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
  dailyGoal?: number;
  onDailyGoalChange?: (goal: number) => void;
  onManualOtaCheck?: () => Promise<void>;
  onLogout?: () => void;
}

const REMINDER_HOURS = [6, 7, 8, 9, 10, 12, 14, 16, 18, 19, 20, 21, 22, 23];

function formatHourAr(h: number): string {
  const h12 = h % 12 || 12;
  return `${h12}:00 ${h >= 12 ? 'م' : 'ص'}`;
}

function CompactSwitch({
  checked,
  disabled,
  label,
  onToggle,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
        checked ? 'border-[var(--g)] bg-[var(--g)]' : 'border-border bg-muted'
      }`}
    >
      <span
        className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transition-transform ${
          checked ? '-translate-x-1' : '-translate-x-6'
        }`}
      />
    </button>
  );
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
  dailyGoal: dailyGoalProp,
  onDailyGoalChange,
  onManualOtaCheck,
  onLogout,
}: SettingsDialogProps) {
  const isStaff = Boolean(profile && profile.role !== 'student');
  const isAdmin = Boolean(profile && (profile.role === 'owner' || profile.role === 'general_supervisor'));
  const isOwner = Boolean(profile && profile.role === 'owner');

  const [wakeLockOn, setWakeLockOn] = useState<boolean>(() => getWakeLockPreference());
  const wakeLockSupported = isWakeLockSupported();
  const [reminderOn, setReminderOn] = useState<boolean>(() => isDailyStudyReminderEnabled());
  const [reminderHour, setReminderHour] = useState<number>(() => getDailyStudyReminderHour());
  const [goalValue, setGoalValue] = useState<number>(() => dailyGoalProp ?? getDailyGoal());

  const [savedAccounts, setSavedAccounts] = useState<SavedAccountEntry[]>([]);
  const [savedOpen, setSavedOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [maintenanceOpen, setMaintenanceOpen] = useState(false);

  // Change own PIN
  const [pinFormOpen, setPinFormOpen] = useState(false);
  const [curPin, setCurPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showCurPin, setShowCurPin] = useState(false);
  const [showNewPin, setShowNewPin] = useState(false);
  const [savingPin, setSavingPin] = useState(false);

  // Admin settings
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
    setGoalValue(dailyGoalProp ?? getDailyGoal());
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
  }, [open, isAdmin, isOwner, dailyGoalProp]);

  const handleChangeOwnPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    const isStudent = profile.role === 'student';
    const cleanCur = isStudent ? nd(curPin).replace(/\D/g, '') : nd(curPin).trim();
    const cleanNew = isStudent ? nd(newPin).replace(/\D/g, '') : nd(newPin).trim();
    const cleanConf = isStudent ? nd(confirmPin).replace(/\D/g, '') : nd(confirmPin).trim();

    if (cleanCur.length < 4) {
      toast.error('أدخل الرقم السري الحالي');
      return;
    }
    if (isStudent && !/^\d{4,8}$/.test(cleanNew)) {
      toast.error('الرقم السري يجب أن يكون من 4 إلى 8 أرقام');
      return;
    }
    if (!isStudent && (cleanNew.length < 4 || cleanNew.length > 32)) {
      toast.error('كلمة المرور يجب أن تكون بين 4 و32 حرفاً');
      return;
    }
    if (cleanNew !== cleanConf) {
      toast.error('الرقم السري الجديد وتأكيده غير متطابقين');
      return;
    }
    if (cleanNew === cleanCur) {
      toast.error('اختر رقماً سرياً مختلفاً عن الحالي');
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
      toast.success('تم تغيير الرقم السري بنجاح');
      setCurPin('');
      setNewPin('');
      setConfirmPin('');
      setPinFormOpen(false);
    } catch {
      toast.error('تعذّر الاتصال بالخادم');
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
      toast.success('تم حفظ إعدادات الأكاديمية');
    } finally {
      setSavingAdminSettings(false);
    }
  };

  const handleTestEmailRelay = async () => {
    if (!isOwner) return;
    const clean = testEmailAddr.trim();
    if (!clean || !isValidOptionalEmail(clean)) {
      toast.error('أدخل بريداً إلكترونياً صحيحاً');
      return;
    }
    setTestingEmail(true);
    try {
      const res = await callStaffAction<{ sent?: boolean; reason?: string }>({
        action: 'test_email_relay',
        to: clean,
      });
      if (res.ok && res.sent) {
        toast.success(`تم إرسال رسالة تجريبية إلى ${clean}`);
      } else {
        toast.error(res.msg || 'تعذّر الإرسال');
      }
    } finally {
      setTestingEmail(false);
    }
  };

  const compactSizeChoice: 'sm' | 'md' | 'lg' = fontSize === 'sm' ? 'sm' : fontSize === 'md' ? 'md' : 'lg';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent sheet title="الإعدادات">
        <div className="divide-y divide-border/80">
          {/* Row 1: Theme Color Swatches (2 small circles ONLY: Green | Paper) */}
          <div className="flex min-h-[54px] items-center justify-between gap-3 py-2.5">
            <span className="text-sm font-bold text-foreground">لون الواجهة</span>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => onSelectTheme(themeMode, 'classic')}
                aria-pressed={themeStyle === 'classic'}
                aria-label="أخضر"
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold transition-all cursor-pointer ${
                  themeStyle === 'classic'
                    ? 'border-[var(--g)] bg-[var(--g)]/12 text-foreground'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                <span
                  className="h-5 w-5 rounded-full border border-black/15 shrink-0"
                  style={{ backgroundColor: '#0F5132' }}
                />
                <span>أخضر</span>
              </button>

              <button
                type="button"
                onClick={() => onSelectTheme(themeMode, 'heritage')}
                aria-pressed={themeStyle === 'heritage'}
                aria-label="ورقي"
                className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold transition-all cursor-pointer ${
                  themeStyle === 'heritage'
                    ? 'border-[var(--gold)] bg-[var(--partbg)] text-foreground'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                <span
                  className="h-5 w-5 rounded-full border border-black/15 shrink-0"
                  style={{ backgroundColor: '#E8DFC8' }}
                />
                <span>ورقي</span>
              </button>
            </div>
          </div>

          {/* Row 2: Dark Mode Toggle */}
          <div className="flex min-h-[54px] items-center justify-between gap-3 py-2.5">
            <span className="text-sm font-bold text-foreground">الوضع الليلي</span>
            <CompactSwitch
              checked={themeMode === 'dark'}
              label="الوضع الليلي"
              onToggle={() => onSelectTheme(themeMode === 'dark' ? 'light' : 'dark', themeStyle)}
            />
          </div>

          {/* Row 3: Font Size (صغير | عادي | كبير) */}
          <div className="flex min-h-[54px] items-center justify-between gap-3 py-2.5">
            <span className="text-sm font-bold text-foreground">حجم الخط</span>
            <div className="inline-flex rounded-xl border border-border bg-muted/40 p-0.5">
              {(
                [
                  { key: 'sm', label: 'صغير' },
                  { key: 'md', label: 'عادي' },
                  { key: 'lg', label: 'كبير' },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onSelectFontSize(item.key)}
                  aria-pressed={compactSizeChoice === item.key}
                  className={`min-h-[36px] rounded-lg px-3 text-xs font-bold transition-colors cursor-pointer ${
                    compactSizeChoice === item.key
                      ? 'bg-[var(--g)] text-[var(--onG)]'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Row 4: Reading Font (نسخ | عصري) */}
          <div className="flex min-h-[54px] items-center justify-between gap-3 py-2.5">
            <span className="text-sm font-bold text-foreground">خط القراءة</span>
            <div className="inline-flex rounded-xl border border-border bg-muted/40 p-0.5">
              <button
                type="button"
                onClick={() => onSelectReadingFont('naskh')}
                aria-pressed={readingFont === 'naskh'}
                className={`min-h-[36px] rounded-lg px-3 text-xs font-bold transition-colors cursor-pointer ${
                  readingFont === 'naskh'
                    ? 'bg-[var(--g)] text-[var(--onG)]'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                نسخ
              </button>
              <button
                type="button"
                onClick={() => onSelectReadingFont('modern')}
                aria-pressed={readingFont === 'modern'}
                className={`min-h-[36px] rounded-lg px-3 text-xs font-bold transition-colors cursor-pointer ${
                  readingFont === 'modern'
                    ? 'bg-[var(--g)] text-[var(--onG)]'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                عصري
              </button>
            </div>
          </div>

          {/* Row 5: Tashkeel */}
          <div className="flex min-h-[54px] items-center justify-between gap-3 py-2.5">
            <span className="text-sm font-bold text-foreground">إظهار التشكيل</span>
            <CompactSwitch
              checked={showTashkeel}
              label="إظهار التشكيل"
              onToggle={() => onToggleShowTashkeel(!showTashkeel)}
            />
          </div>

          {/* Row 6: Keep Screen Awake */}
          <div className="flex min-h-[54px] items-center justify-between gap-3 py-2.5">
            <span className="text-sm font-bold text-foreground">إبقاء الشاشة مضاءة</span>
            <CompactSwitch
              checked={wakeLockOn}
              disabled={!wakeLockSupported}
              label="إبقاء الشاشة مضاءة"
              onToggle={async () => {
                const next = !wakeLockOn;
                await setWakeLockPreference(next);
                setWakeLockOn(next);
              }}
            />
          </div>

          {/* Row 7: Daily Study Reminder */}
          <div className="py-2.5 space-y-2">
            <div className="flex min-h-[42px] items-center justify-between gap-3">
              <span className="text-sm font-bold text-foreground">تذكير المراجعة اليومي</span>
              <div className="flex items-center gap-2">
                {Capacitor.isNativePlatform() && reminderOn && (
                  <SelectNative
                    aria-label="وقت التذكير"
                    className="h-9 w-24 text-xs"
                    value={String(reminderHour)}
                    onChange={async (e) => {
                      const h = Number(e.target.value);
                      setReminderHour(h);
                      const ok = await toggleDailyStudyReminder(true, h, 0);
                      setReminderOn(ok);
                    }}
                  >
                    {REMINDER_HOURS.map((h) => (
                      <option key={h} value={h}>
                        {formatHourAr(h)}
                      </option>
                    ))}
                  </SelectNative>
                )}
                <CompactSwitch
                  checked={reminderOn}
                  label="تذكير المراجعة اليومي"
                  onToggle={async () => {
                    const next = await toggleDailyStudyReminder(!reminderOn, reminderHour, 0);
                    setReminderOn(next);
                  }}
                />
              </div>
            </div>
          </div>

          {/* Row 8: Daily Goal (Questions per day) */}
          <div className="flex min-h-[54px] items-center justify-between gap-3 py-2.5">
            <span className="text-sm font-bold text-foreground">الهدف اليومي</span>
            <div className="inline-flex rounded-xl border border-border bg-muted/40 p-0.5">
              {DAILY_GOAL_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => {
                    const saved = setDailyGoal(opt);
                    setGoalValue(saved);
                    onDailyGoalChange?.(saved);
                  }}
                  aria-pressed={goalValue === opt}
                  className={`min-h-[36px] min-w-[38px] rounded-lg px-2 text-xs font-bold tabular-nums transition-colors cursor-pointer ${
                    goalValue === opt
                      ? 'bg-[var(--g)] text-[var(--onG)]'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          {/* Staff-only Teacher Mode Row */}
          {isStaff && (
            <div className="flex min-h-[54px] items-center justify-between gap-3 py-2.5">
              <span className="text-sm font-bold text-foreground">وضع المعلم</span>
              <CompactSwitch
                checked={teacherMode}
                label="وضع المعلم"
                onToggle={() => onToggleTeacherMode(!teacherMode)}
              />
            </div>
          )}

          {/* Collapsible: Saved Accounts (only if non-empty) */}
          {savedAccounts.length > 0 && (
            <div className="py-2.5">
              <button
                type="button"
                onClick={() => setSavedOpen((v) => !v)}
                className="flex min-h-[42px] w-full items-center justify-between gap-2 text-right text-sm font-bold text-foreground cursor-pointer"
              >
                <span>الحسابات المحفوظة ({savedAccounts.length})</span>
                {savedOpen ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
              </button>
              {savedOpen && (
                <div className="mt-2 space-y-1.5">
                  {savedAccounts.map((acc) => (
                    <div
                      key={`${acc.mode}:${acc.identifier}`}
                      className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-2.5 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold truncate">{acc.name}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {acc.roleLabel} • <span dir="ltr">{acc.identifier}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSavedAccounts(removeSavedAccount(acc.mode, acc.identifier))}
                        aria-label={`حذف ${acc.name}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-[var(--nobg)] hover:text-[var(--no)] cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      clearAllSavedAccounts();
                      setSavedAccounts([]);
                    }}
                    className="text-xs font-semibold text-[var(--no)] hover:underline cursor-pointer"
                  >
                    مسح الكل
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Collapsible: Admin Settings (Owner / General Supervisor) */}
          {isAdmin && (
            <div className="py-2.5">
              <button
                type="button"
                onClick={() => setAdminOpen((v) => !v)}
                className="flex min-h-[42px] w-full items-center justify-between gap-2 text-right text-sm font-bold text-foreground cursor-pointer"
              >
                <span>إعدادات الأكاديمية</span>
                {adminOpen ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
              </button>
              {adminOpen && (
                <div className="mt-2 space-y-2.5 rounded-2xl border border-border bg-muted/25 p-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span>القبول التلقائي للطلاب</span>
                    <CompactSwitch
                      checked={autoApprove}
                      label="القبول التلقائي للطلاب"
                      onToggle={() => setAutoApprove((v) => !v)}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span>إظهار لوحة الشرف</span>
                    <CompactSwitch
                      checked={showLeaderboard}
                      label="إظهار لوحة الشرف"
                      onToggle={() => setShowLeaderboard((v) => !v)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="admin-wa-input" className="text-xs font-semibold">
                      رقم واتساب الإدارة
                    </label>
                    <Input
                      id="admin-wa-input"
                      type="tel"
                      inputMode="tel"
                      dir="ltr"
                      className="text-right tabular-nums"
                      placeholder="010xxxxxxxx"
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
                    <span>حفظ</span>
                  </Button>

                  {isOwner && (
                    <div className="space-y-2 border-t border-border pt-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold">البريد التلقائي</span>
                        {emailRelayConfigured === true ? (
                          <Badge variant="success">
                            <MailCheck className="h-3 w-3" />
                            <span>جاهز</span>
                          </Badge>
                        ) : emailRelayConfigured === false ? (
                          <Badge variant="danger">
                            <MailWarning className="h-3 w-3" />
                            <span>غير مضبوط</span>
                          </Badge>
                        ) : (
                          <Badge variant="muted">...</Badge>
                        )}
                      </div>
                      <div className="flex gap-1.5">
                        <Input
                          type="email"
                          dir="ltr"
                          className="text-right flex-1"
                          placeholder="بريد للاختبار"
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
            </div>
          )}

          {/* Collapsible: App Version & Cache */}
          <div className="py-2.5">
            <button
              type="button"
              onClick={() => setMaintenanceOpen((v) => !v)}
              className="flex min-h-[42px] w-full items-center justify-between gap-2 text-right text-sm font-bold text-foreground cursor-pointer"
            >
              <span>التحديثات والتخزين</span>
              <div className="flex items-center gap-2">
                <span dir="ltr" className="text-xs font-semibold text-muted-foreground">
                  v{getAppOtaVersion()}
                </span>
                {maintenanceOpen ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}
              </div>
            </button>
            {maintenanceOpen && (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={checkingOta}
                  onClick={async () => {
                    if (!Capacitor.isNativePlatform()) {
                      toast.info('التحديث يعمل تلقائياً');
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
                  {checkingOta ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                  <span>فحص التحديث</span>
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
                      toast.success('تم مسح الكاش المحلي');
                    } finally {
                      setClearingCache(false);
                    }
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>مسح الكاش</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="col-span-2"
                  disabled={clearingCache}
                  onClick={async () => {
                    setClearingCache(true);
                    try {
                      const mod = await import('@/lib/heritageLibraryStore');
                      await mod.clearLibraryCache();
                      toast.success('تم مسح كاش المكتبة التراثية');
                    } finally {
                      setClearingCache(false);
                    }
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>مسح كاش المكتبة التراثية</span>
                </Button>
              </div>
            )}
          </div>

          {/* Bottom Row 1: Change PIN */}
          {profile && (
            <div className="py-2.5">
              <button
                type="button"
                onClick={() => setPinFormOpen((v) => !v)}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 text-right text-sm font-bold text-foreground cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-[var(--g)]" />
                  <span>تغيير الرقم السري</span>
                </span>
                <span className="text-xs text-muted-foreground">
                  {ROLE_LABEL_AR[profile.role]}
                </span>
              </button>

              {pinFormOpen && (
                <form onSubmit={handleChangeOwnPin} className="mt-2 space-y-2 rounded-2xl border border-border bg-muted/25 p-3">
                  <div className="relative">
                    <Input
                      id="cur-pin-input"
                      type={showCurPin ? 'text' : 'password'}
                      inputMode={profile.role === 'student' ? 'numeric' : 'text'}
                      dir="ltr"
                      className="pl-11 text-right tabular-nums"
                      placeholder="الرقم السري الحالي"
                      value={curPin}
                      onChange={(e) => setCurPin(e.target.value)}
                      autoComplete="current-password"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowCurPin((v) => !v)}
                      aria-label={showCurPin ? 'إخفاء' : 'عرض'}
                      className="absolute inset-y-0 left-0 inline-flex w-10 items-center justify-center text-muted-foreground cursor-pointer"
                    >
                      {showCurPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>

                  <div className="relative">
                    <Input
                      id="new-pin-input"
                      type={showNewPin ? 'text' : 'password'}
                      inputMode={profile.role === 'student' ? 'numeric' : 'text'}
                      dir="ltr"
                      className="pl-11 text-right tabular-nums"
                      placeholder="الرقم السري الجديد"
                      value={newPin}
                      onChange={(e) => setNewPin(e.target.value)}
                      autoComplete="new-password"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPin((v) => !v)}
                      aria-label={showNewPin ? 'إخفاء' : 'عرض'}
                      className="absolute inset-y-0 left-0 inline-flex w-10 items-center justify-center text-muted-foreground cursor-pointer"
                    >
                      {showNewPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>

                  <Input
                    id="confirm-pin-input"
                    type={showNewPin ? 'text' : 'password'}
                    inputMode={profile.role === 'student' ? 'numeric' : 'text'}
                    dir="ltr"
                    className="text-right tabular-nums"
                    placeholder="تأكيد الرقم السري الجديد"
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value)}
                    autoComplete="new-password"
                    required
                  />

                  <Button type="submit" size="sm" className="w-full" disabled={savingPin}>
                    {savingPin ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    <span>حفظ الرقم السري</span>
                  </Button>
                </form>
              )}
            </div>
          )}

          {/* Bottom Row 2: Logout */}
          {profile && onLogout && (
            <div className="pt-3">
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
                <button
                  type="button"
                  onClick={() => setLogoutConfirm(true)}
                  className="flex min-h-[44px] w-full items-center justify-between gap-2 text-right text-sm font-bold text-[var(--no)] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <LogOut className="h-4 w-4" />
                    <span>تسجيل الخروج</span>
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
