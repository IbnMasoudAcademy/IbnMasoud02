import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { ArrowDownToLine, Loader2, Sparkles } from 'lucide-react';
import { Toaster, toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { setCachedPublicAppUrl } from '@/lib/whatsapp';
import { openExternalUrl } from '@/lib/nativeLinks';
import { useAppResume } from '@/lib/useAppResume';
import {
  applyOtaUpdateNow,
  checkForOtaUpdate,
  syncOtaExamGuard,
  type OtaUpdateState,
} from '@/lib/otaUpdater';
import {
  initAndroidBackButton,
  initNativeSafeAreaInset,
  setupKeyboardScrollAssist,
  syncNativeStatusBar,
} from '@/lib/nativeAndroid';
import { initWakeLockController } from '@/lib/wakeLock';
import {
  AUTH_REJECTED_EVENT,
  clearOfflineSessionMirror,
  isExplicitAuthRejection,
  readOfflineSessionMirror,
  rememberSavedAccount,
  saveOfflineSessionMirror,
} from '@/lib/offlineSession';
import { clearAllOfflineCache } from '@/lib/offlineCache';
import { getDailyGoal } from '@/lib/studyGoals';
import type { AuthProfile, StaffAssignment, UserRole } from '@/lib/types';
import {
  applyFontSize,
  applyReadingFont,
  applyTheme,
  type FontSizeKey,
  getSavedFontSize,
  getSavedReadingFont,
  getSavedShowTashkeel,
  getSavedTeacherMode,
  getSavedTheme,
  getSavedThemeStyle,
  type ReadingFontKey,
  saveShowTashkeel,
  saveTeacherMode,
  type ThemeMode,
  type ThemeStyle,
} from '@/lib/theme';
import { LoginView } from '@/views/LoginView';
import { SettingsDialog } from '@/components/shared/SettingsDialog';
import { LazyErrorBoundary } from '@/components/shared/LazyErrorBoundary';
import { PageSkeleton } from '@/components/ui/skeleton';

const StudentApp = lazy(() =>
  import('@/views/StudentApp').then((m) => ({ default: m.StudentApp }))
);
const StaffApp = lazy(() =>
  import('@/views/StaffApp').then((m) => ({ default: m.StaffApp }))
);

const FONT_ORDER: FontSizeKey[] = ['sm', 'md', 'lg', 'xl'];

function AppFallback() {
  return (
    <div className="mx-auto max-w-md px-4 pt-12">
      <PageSkeleton />
    </div>
  );
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => getSavedTheme());
  const [themeStyle, setThemeStyle] = useState<ThemeStyle>(() => getSavedThemeStyle());
  const [readingFont, setReadingFont] = useState<ReadingFontKey>(() => getSavedReadingFont());
  const [fontSize, setFontSize] = useState<FontSizeKey>(() => getSavedFontSize());
  const [showTashkeel, setShowTashkeel] = useState<boolean>(() => getSavedShowTashkeel());
  const [teacherMode, setTeacherMode] = useState<boolean>(() => getSavedTeacherMode());
  const [dailyGoal, setDailyGoal] = useState<number>(() => getDailyGoal());
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [checkingAuth, setCheckingAuth] = useState(true);
  const [profile, setProfile] = useState<AuthProfile | null>(null);
  const [assignments, setAssignments] = useState<StaffAssignment[]>([]);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [isTimedExamActive, setIsTimedExamActive] = useState(false);
  const [isPracticeActive, setIsPracticeActive] = useState(false);
  const [isOnHomeScreen, setIsOnHomeScreen] = useState(true);
  const [otaUpdate, setOtaUpdate] = useState<OtaUpdateState>({ kind: 'idle' });
  const [otaDismissed, setOtaDismissed] = useState(false);
  const [applyingOta, setApplyingOta] = useState(false);

  const wasAuthenticatedRef = useRef(false);
  const manualLogoutRef = useRef(false);
  const offlineMirrorActiveRef = useRef(false);
  const lastOtaKeyRef = useRef('');

  useEffect(() => {
    wasAuthenticatedRef.current = Boolean(profile);
  }, [profile]);

  // Strictly wipe offline mirror + sensitive cache + auth session ONLY on explicit server rejection
  const forceWipeOnServerRejection = useCallback(async (reason?: string) => {
    manualLogoutRef.current = true;
    offlineMirrorActiveRef.current = false;
    wasAuthenticatedRef.current = false;
    clearOfflineSessionMirror();
    await clearAllOfflineCache();
    await supabase.auth.signOut().catch(() => undefined);
    setIsTimedExamActive(false);
    setIsPracticeActive(false);
    setIsOnHomeScreen(true);
    setProfile(null);
    setAssignments([]);
    toast.error(reason || 'تم إنهاء جلستك من قِبل الخادم — يرجى تسجيل الدخول مرة أخرى');
  }, []);

  // Listen for explicit auth rejections emitted by Edge Function calls (`account_disabled`, `invalid_grant`, `user_banned`)
  useEffect(() => {
    const onRejected = (ev: Event) => {
      const detail = (ev as CustomEvent<{ reason?: string }>).detail;
      void forceWipeOnServerRejection(detail?.reason);
    };
    window.addEventListener(AUTH_REJECTED_EVENT, onRejected);
    return () => window.removeEventListener(AUTH_REJECTED_EVENT, onRejected);
  }, [forceWipeOnServerRejection]);

  // Synchronize timed-exam lock with native CapacitorUpdater (blocks background reloads mid-exam)
  useEffect(() => {
    void syncOtaExamGuard(isTimedExamActive);
  }, [isTimedExamActive]);

  const runSilentOtaCheck = useCallback(async (force = false) => {
    if (!Capacitor.isNativePlatform()) return;
    const res = await checkForOtaUpdate({ force });
    if (res.kind === 'ready') {
      const key = `ready:${res.bundleId}:${res.version}`;
      if (lastOtaKeyRef.current !== key || force) {
        lastOtaKeyRef.current = key;
        setOtaDismissed(false);
      }
      setOtaUpdate(res);
      if (force) {
        toast.success(`تم تحميل التحديث الجديد (${res.version}) — اضغط على شريط التفعيل`);
      }
    } else if (res.kind === 'native_required') {
      const key = `native:${res.minNativeVersionCode}:${res.remoteVersion}`;
      if (lastOtaKeyRef.current !== key || force) {
        lastOtaKeyRef.current = key;
        setOtaDismissed(false);
      }
      setOtaUpdate(res);
      if (force) {
        toast.info('يتوفر تحديث رئيسي جديد للتطبيق (APK)');
      }
    } else if (force) {
      if (res.kind === 'up_to_date') {
        toast.success(`تطبيقك على أحدث إصدار حالياً (${res.currentVersion})`);
      } else if (res.kind === 'skipped' && res.reason === 'offline') {
        toast.info('لا يوجد اتصال بالإنترنت للتحقق من التحديثات');
      } else {
        toast.info('تعذّر التحقق من التحديثات حالياً — حاول لاحقاً');
      }
    }
  }, []);

  // Check for self-hosted OTA updates shortly after native launch (throttled to max once / 10 min)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const timer = window.setTimeout(() => {
      void runSilentOtaCheck(false);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [runSilentOtaCheck]);

  // Also re-check when returning from background / regaining internet (strictly outside active timed exams & practice)
  useAppResume(
    useCallback(() => runSilentOtaCheck(false), [runSilentOtaCheck]),
    Capacitor.isNativePlatform() && !isTimedExamActive && !isPracticeActive
  );

  // Sync 2x2 Theme + Android StatusBar + Safe Area Inset
  useEffect(() => {
    applyTheme(theme, themeStyle);
    void syncNativeStatusBar(theme, themeStyle);
  }, [theme, themeStyle]);

  useEffect(() => {
    applyReadingFont(readingFont);
  }, [readingFont]);

  useEffect(() => {
    applyFontSize(fontSize);
  }, [fontSize]);

  // Boot native helpers (Back button, Keyboard scroll assist, Status Bar safe inset, Wake Lock, Online listeners)
  useEffect(() => {
    const cleanBack = initAndroidBackButton();
    const cleanKb = setupKeyboardScrollAssist();
    const cleanSafeArea = initNativeSafeAreaInset();
    const cleanWakeLock = initWakeLockController();

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    // Preload public app_url from app_settings so WhatsApp links never use https://localhost
    supabase
      .from('app_settings')
      .select('value')
      .eq('key', 'app_url')
      .maybeSingle()
      .then(({ data }) => {
        setCachedPublicAppUrl(data?.value);
      });

    return () => {
      cleanBack();
      cleanKb();
      cleanSafeArea();
      cleanWakeLock();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Restore existing Supabase Auth session OR offline session mirror (Stay Logged In Permanently)
  useEffect(() => {
    let active = true;

    const hydrateProfileFromUser = async (
      user: { app_metadata?: Record<string, unknown> } | null | undefined,
      silentRefresh = false
    ) => {
      if (!active) return false;
      const meta = (user?.app_metadata || {}) as Record<string, string>;
      if (!user || !meta.role) return false;

      const role = meta.role as UserRole;
      if (role === 'student' && meta.seat) {
        const nextProfile: AuthProfile = {
          role: 'student',
          seat: Number(meta.seat),
          class_id: meta.class_id || 'prep',
          name: meta.name || 'طالب',
          is_coordinator: meta.is_coordinator === 'true',
        };
        offlineMirrorActiveRef.current = false;
        setProfile(nextProfile);
        setAssignments([]);
        saveOfflineSessionMirror(nextProfile, []);
        rememberSavedAccount(nextProfile);
        return true;
      }

      if (meta.teacher_id) {
        const nextProfile: AuthProfile = {
          role,
          teacher_id: meta.teacher_id,
          name: meta.name || 'معلم',
        };
        offlineMirrorActiveRef.current = false;
        setProfile(nextProfile);
        rememberSavedAccount(nextProfile);

        let nextAssigns: StaffAssignment[] = [];
        if (!silentRefresh) {
          const { data: asData } = await supabase
            .from('staff_assignments')
            .select('class_id, subject_id, role')
            .eq('teacher_id', meta.teacher_id);
          if (active && asData) {
            nextAssigns = asData as StaffAssignment[];
            setAssignments(nextAssigns);
          }
        }
        saveOfflineSessionMirror(nextProfile, nextAssigns);
        return true;
      }
      return false;
    };

    const bootAuth = async () => {
      const mirror = readOfflineSessionMirror();

      try {
        const { data, error } = await supabase.auth.getSession();
        if (!active) return;

        if (error && isExplicitAuthRejection(error)) {
          await forceWipeOnServerRejection('تم إنهاء الجلسة من قِبل الخادم — يرجى تسجيل الدخول مرة أخرى');
          if (active) setCheckingAuth(false);
          return;
        }

        if (data.session?.user) {
          const ok = await hydrateProfileFromUser(data.session.user, false);
          if (ok && active) {
            setCheckingAuth(false);
            return;
          }
        }

        // If online and no active session in memory, try ONE silent refresh before checking mirror
        if (navigator.onLine) {
          const { data: refData, error: refErr } = await supabase.auth.refreshSession();
          if (!active) return;

          if (refData?.session?.user) {
            const ok = await hydrateProfileFromUser(refData.session.user, false);
            if (ok && active) {
              setCheckingAuth(false);
              return;
            }
          } else if (refErr && isExplicitAuthRejection(refErr)) {
            if (mirror) {
              await forceWipeOnServerRejection('انتهت صلاحية الجلسة أو تم إيقاف الحساب — يرجى تسجيل الدخول');
            }
            if (active) setCheckingAuth(false);
            return;
          } else if (refErr && mirror) {
            // Flaky Wi-Fi / captive portal / 5xx network error (NOT explicit rejection) -> keep user in offline mirror
            offlineMirrorActiveRef.current = true;
            setProfile(mirror.profile);
            setAssignments(mirror.assignments);
            if (active) setCheckingAuth(false);
            return;
          }
        }

        // Offline -> keep user smoothly inside the offline session mirror
        if (mirror && !navigator.onLine) {
          offlineMirrorActiveRef.current = true;
          setProfile(mirror.profile);
          setAssignments(mirror.assignments);
        }
      } catch (err) {
        if (!active) return;
        if (isExplicitAuthRejection(err)) {
          await forceWipeOnServerRejection('تم إيقاف الحساب أو إلغاء الجلسة — يرجى تسجيل الدخول');
        } else if (mirror) {
          // Transient network exception -> remain safely in offline mirror
          offlineMirrorActiveRef.current = true;
          setProfile(mirror.profile);
          setAssignments(mirror.assignments);
        }
      } finally {
        if (active) setCheckingAuth(false);
      }
    };

    void bootAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;

      if (event === 'TOKEN_REFRESHED') {
        if (session?.user) {
          void hydrateProfileFromUser(session.user, true);
        }
        return;
      }

      if (event === 'SIGNED_OUT') {
        const hadSession = wasAuthenticatedRef.current;
        const wasManual = manualLogoutRef.current;
        // If offline and NOT manual logout and mirror exists, keep user inside offline mirror!
        if (!wasManual && !navigator.onLine && readOfflineSessionMirror()) {
          offlineMirrorActiveRef.current = true;
          return;
        }
        wasAuthenticatedRef.current = false;
        manualLogoutRef.current = false;
        offlineMirrorActiveRef.current = false;
        clearOfflineSessionMirror();
        setProfile(null);
        setAssignments([]);
        if (hadSession && !wasManual) {
          toast.error('انتهت جلسة الدخول — يرجى تسجيل الدخول مرة أخرى');
        }
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [forceWipeOnServerRejection]);

  // When returning online while authenticated (or in offline mirror), silently verify session & account active status
  useEffect(() => {
    if (!isOnline || !profile) return;
    let cancelled = false;

    const verifyOnlineAccount = async () => {
      try {
        const { data: sessionRes } = await supabase.auth.getSession();
        if (!sessionRes.session) {
          const { error: refErr } = await supabase.auth.refreshSession();
          if (cancelled) return;
          if (refErr && isExplicitAuthRejection(refErr)) {
            await forceWipeOnServerRejection('تم إيقاف الحساب أو إلغاء الجلسة — يرجى تسجيل الدخول');
            return;
          }
        }

        // Verify live `is_active` status against DB so disabled accounts are evicted on reconnect
        if (profile.role === 'student' && profile.seat) {
          const { data: st } = await supabase
            .from('students')
            .select('is_active')
            .eq('seat', profile.seat)
            .maybeSingle();
          if (!cancelled && st && st.is_active === false) {
            await forceWipeOnServerRejection('هذا الحساب موقوف حالياً، تواصل مع إدارة الأكاديمية');
          }
        } else if (profile.teacher_id) {
          const { data: stf } = await supabase
            .from('staff_users')
            .select('is_active')
            .eq('teacher_id', profile.teacher_id)
            .maybeSingle();
          if (!cancelled && stf && stf.is_active === false) {
            await forceWipeOnServerRejection('تم إيقاف هذا الحساب من قِبل إدارة الأكاديمية');
          }
        }
        offlineMirrorActiveRef.current = false;
      } catch (err) {
        if (!cancelled && isExplicitAuthRejection(err)) {
          await forceWipeOnServerRejection('تم إنهاء جلسة الدخول من الخادم');
        }
        // Transient network errors keep user safely in the offline mirror
      }
    };

    void verifyOnlineAccount();
    return () => {
      cancelled = true;
    };
  }, [isOnline, profile, forceWipeOnServerRejection]);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  const handleSelectTheme = (mode: ThemeMode, style: ThemeStyle) => {
    setTheme(mode);
    setThemeStyle(style);
  };
  const cycleFontSize = () =>
    setFontSize((cur) => FONT_ORDER[(FONT_ORDER.indexOf(cur) + 1) % FONT_ORDER.length]);

  const handleToggleShowTashkeel = (show: boolean) => {
    setShowTashkeel(show);
    saveShowTashkeel(show);
  };

  const handleToggleTeacherMode = (enabled: boolean) => {
    setTeacherMode(enabled);
    saveTeacherMode(enabled);
  };

  const handleLogout = async () => {
    manualLogoutRef.current = true;
    offlineMirrorActiveRef.current = false;
    clearOfflineSessionMirror();
    await supabase.auth.signOut().catch(() => undefined);
    wasAuthenticatedRef.current = false;
    setIsTimedExamActive(false);
    setIsPracticeActive(false);
    setIsOnHomeScreen(true);
    setProfile(null);
    setAssignments([]);
    toast.info('تم تسجيل الخروج بنجاح');
  };

  const handleApplyOtaNow = async () => {
    if (isTimedExamActive || isPracticeActive || otaUpdate.kind !== 'ready' || applyingOta) return;
    setApplyingOta(true);
    const applied = await applyOtaUpdateNow(otaUpdate.bundleId);
    if (!applied) {
      setApplyingOta(false);
      toast.info('سيتم تفعيل التحديث عند إعادة فتح التطبيق');
    }
  };

  // Show OTA prompt ONLY on Home screen (never during timed exam, practice session, or sub-tabs)
  const showOtaBanner =
    Boolean(profile) &&
    isOnHomeScreen &&
    !isTimedExamActive &&
    !isPracticeActive &&
    !otaDismissed &&
    otaUpdate.kind !== 'idle';

  return (
    <>
      <Toaster position="top-center" dir="rtl" richColors />

      {checkingAuth ? (
        <AppFallback />
      ) : !profile ? (
        <LoginView
          theme={theme}
          onToggleTheme={toggleTheme}
          fontSize={fontSize}
          onCycleFontSize={cycleFontSize}
          onOpenSettings={() => setSettingsOpen(true)}
          onAuthenticated={(p, a) => {
            manualLogoutRef.current = false;
            offlineMirrorActiveRef.current = false;
            wasAuthenticatedRef.current = true;
            saveOfflineSessionMirror(p, a);
            rememberSavedAccount(p);
            setProfile(p);
            setAssignments(a);
          }}
        />
      ) : profile.role === 'student' ? (
        <LazyErrorBoundary sectionLabel="واجهة الطالب" resetKey={`student-${profile.seat}`}>
          <Suspense fallback={<AppFallback />}>
            <StudentApp
              profile={profile}
              theme={theme}
              onToggleTheme={toggleTheme}
              fontSize={fontSize}
              onCycleFontSize={cycleFontSize}
              showTashkeel={showTashkeel}
              dailyGoal={dailyGoal}
              onOpenSettings={() => setSettingsOpen(true)}
              onLogout={() => void handleLogout()}
              onTimedExamActiveChange={setIsTimedExamActive}
              onPracticeActiveChange={setIsPracticeActive}
              onHomeScreenChange={setIsOnHomeScreen}
            />
          </Suspense>
        </LazyErrorBoundary>
      ) : (
        <LazyErrorBoundary sectionLabel="لوحة المعلم والإدارة" resetKey={`staff-${profile.teacher_id}`}>
          <Suspense fallback={<AppFallback />}>
            <StaffApp
              profile={profile}
              assignments={assignments}
              theme={theme}
              onToggleTheme={toggleTheme}
              fontSize={fontSize}
              onCycleFontSize={cycleFontSize}
              showTashkeel={showTashkeel}
              dailyGoal={dailyGoal}
              onOpenSettings={() => setSettingsOpen(true)}
              onLogout={() => void handleLogout()}
              onTimedExamActiveChange={setIsTimedExamActive}
              onPracticeActiveChange={setIsPracticeActive}
              onHomeScreenChange={setIsOnHomeScreen}
            />
          </Suspense>
        </LazyErrorBoundary>
      )}

      {/* Compact Global Settings Dialog */}
      <SettingsDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        profile={profile}
        themeMode={theme}
        themeStyle={themeStyle}
        onSelectTheme={handleSelectTheme}
        readingFont={readingFont}
        onSelectReadingFont={setReadingFont}
        fontSize={fontSize}
        onSelectFontSize={setFontSize}
        showTashkeel={showTashkeel}
        onToggleShowTashkeel={handleToggleShowTashkeel}
        teacherMode={teacherMode}
        onToggleTeacherMode={handleToggleTeacherMode}
        dailyGoal={dailyGoal}
        onDailyGoalChange={setDailyGoal}
        onManualOtaCheck={() => runSilentOtaCheck(true)}
        onLogout={profile ? () => void handleLogout() : undefined}
      />

      {showOtaBanner && (
        <div
          role="status"
          aria-live="polite"
          dir="rtl"
          className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 mx-auto max-w-md no-print"
        >
          {otaUpdate.kind === 'ready' ? (
            <div className="flex items-center gap-2 rounded-2xl border border-[var(--g)]/35 bg-card/95 p-1.5 shadow-lg backdrop-blur-md">
              <button
                type="button"
                disabled={applyingOta}
                onClick={() => void handleApplyOtaNow()}
                className="flex min-h-[44px] flex-1 items-center gap-2 rounded-xl bg-[var(--g)]/10 px-3 py-2 text-right transition-colors hover:bg-[var(--g)]/18 cursor-pointer disabled:opacity-70"
              >
                {applyingOta ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--g)]" />
                ) : (
                  <Sparkles className="h-4 w-4 shrink-0 text-[var(--g)]" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="font-heading text-xs font-bold text-foreground leading-snug">
                    {applyingOta
                      ? 'جارٍ تطبيق التحديث...'
                      : 'يتوفر تحديث جديد — اضغط للتطبيق الآن'}
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setOtaDismissed(true)}
                className="inline-flex h-11 shrink-0 items-center justify-center rounded-xl px-3 text-xs font-bold text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
              >
                لاحقاً
              </button>
            </div>
          ) : otaUpdate.kind === 'native_required' ? (
            <div className="flex items-center gap-2 rounded-2xl border border-[var(--gold)]/55 bg-[var(--partbg)]/95 p-1.5 shadow-lg backdrop-blur-md">
              <button
                type="button"
                onClick={() => void openExternalUrl(otaUpdate.apkUrl)}
                className="flex min-h-[44px] flex-1 items-center gap-2 rounded-xl px-3 py-2 text-right transition-colors hover:bg-black/5 cursor-pointer"
              >
                <ArrowDownToLine className="h-4 w-4 shrink-0 text-[var(--part)]" />
                <div className="min-w-0 flex-1">
                  <div className="font-heading text-xs font-bold text-[var(--part)] leading-snug">
                    يتوفر تحديث جديد — اضغط للتطبيق الآن
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setOtaDismissed(true)}
                className="inline-flex h-11 shrink-0 items-center justify-center rounded-xl px-3 text-xs font-bold text-[var(--part)]/80 hover:bg-black/5 hover:text-[var(--part)] transition-colors cursor-pointer"
              >
                لاحقاً
              </button>
            </div>
          ) : null}
        </div>
      )}
    </>
  );
}

export default App;
