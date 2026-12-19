import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { ArrowDownToLine, Loader2, Sparkles, X } from 'lucide-react';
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
  setupKeyboardScrollAssist,
  syncNativeStatusBar,
} from '@/lib/nativeAndroid';
import type { AuthProfile, StaffAssignment, UserRole } from '@/lib/types';
import {
  applyFontSize,
  applyTheme,
  type FontSizeKey,
  getSavedFontSize,
  getSavedTheme,
  type ThemeMode,
} from '@/lib/theme';
import { LoginView } from '@/views/LoginView';
import { PageSkeleton } from '@/components/ui/skeleton';

const StudentApp = lazy(() =>
  import('@/views/StudentApp').then((m) => ({ default: m.StudentApp }))
);
const StaffApp = lazy(() =>
  import('@/views/StaffApp').then((m) => ({ default: m.StaffApp }))
);

const FONT_ORDER: FontSizeKey[] = ['sm', 'md', 'lg'];

function AppFallback() {
  return (
    <div className="mx-auto max-w-md px-4 pt-12">
      <PageSkeleton />
    </div>
  );
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => getSavedTheme());
  const [fontSize, setFontSize] = useState<FontSizeKey>(() => getSavedFontSize());
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [profile, setProfile] = useState<AuthProfile | null>(null);
  const [assignments, setAssignments] = useState<StaffAssignment[]>([]);
  const [isTimedExamActive, setIsTimedExamActive] = useState(false);
  const [otaUpdate, setOtaUpdate] = useState<OtaUpdateState>({ kind: 'idle' });
  const [otaDismissed, setOtaDismissed] = useState(false);
  const [applyingOta, setApplyingOta] = useState(false);

  // Track whether user was actively authenticated so unexpected session loss triggers a clear Arabic toast
  const wasAuthenticatedRef = useRef(false);
  const manualLogoutRef = useRef(false);
  const lastOtaKeyRef = useRef('');

  useEffect(() => {
    wasAuthenticatedRef.current = Boolean(profile);
  }, [profile]);

  // Synchronize timed-exam lock with native CapacitorUpdater (blocks background reloads mid-exam)
  useEffect(() => {
    void syncOtaExamGuard(isTimedExamActive);
  }, [isTimedExamActive]);

  const runSilentOtaCheck = useCallback(async () => {
    if (!Capacitor.isNativePlatform()) return;
    const res = await checkForOtaUpdate();
    if (res.kind === 'ready') {
      const key = `ready:${res.bundleId}:${res.version}`;
      if (lastOtaKeyRef.current !== key) {
        lastOtaKeyRef.current = key;
        setOtaDismissed(false);
      }
      setOtaUpdate(res);
    } else if (res.kind === 'native_required') {
      const key = `native:${res.minNativeVersionCode}:${res.remoteVersion}`;
      if (lastOtaKeyRef.current !== key) {
        lastOtaKeyRef.current = key;
        setOtaDismissed(false);
      }
      setOtaUpdate(res);
    }
  }, []);

  // Check for self-hosted OTA updates shortly after native launch (throttled to max once / 30 min)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const timer = window.setTimeout(() => {
      void runSilentOtaCheck();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [runSilentOtaCheck]);

  // Also re-check when returning from background / regaining internet (strictly outside active timed exams)
  useAppResume(runSilentOtaCheck, Capacitor.isNativePlatform() && !isTimedExamActive);

  useEffect(() => {
    applyTheme(theme);
    void syncNativeStatusBar(theme);
  }, [theme]);

  useEffect(() => {
    const cleanBack = initAndroidBackButton();
    const cleanKb = setupKeyboardScrollAssist();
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
    };
  }, []);

  useEffect(() => {
    applyFontSize(fontSize);
  }, [fontSize]);

  // Restore existing Supabase Auth session & monitor live auth state transitions
  useEffect(() => {
    let active = true;

    const hydrateProfileFromUser = async (
      user: { app_metadata?: Record<string, unknown> } | null | undefined,
      silentRefresh = false
    ) => {
      if (!active) return;
      const meta = (user?.app_metadata || {}) as Record<string, string>;
      if (user && meta.role) {
        const role = meta.role as UserRole;
        if (role === 'student' && meta.seat) {
          setProfile({
            role: 'student',
            seat: Number(meta.seat),
            class_id: meta.class_id || 'prep',
            name: meta.name || 'طالب',
            is_coordinator: meta.is_coordinator === 'true',
          });
        } else if (meta.teacher_id) {
          setProfile({
            role,
            teacher_id: meta.teacher_id,
            name: meta.name || 'معلم',
          });
          if (!silentRefresh) {
            const { data: asData } = await supabase
              .from('staff_assignments')
              .select('class_id, subject_id, role')
              .eq('teacher_id', meta.teacher_id);
            if (active && asData) setAssignments(asData as StaffAssignment[]);
          }
        }
      }
    };

    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!active) return;
        await hydrateProfileFromUser(data.session?.user, false);
        if (active) setCheckingAuth(false);
      })
      .catch(() => {
        if (active) setCheckingAuth(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;

      if (event === 'TOKEN_REFRESHED') {
        // Silently refresh metadata without interrupting active user flow
        if (session?.user) {
          void hydrateProfileFromUser(session.user, true);
        }
        return;
      }

      if (event === 'SIGNED_OUT' || (!session && wasAuthenticatedRef.current)) {
        const hadSession = wasAuthenticatedRef.current;
        const wasManual = manualLogoutRef.current;
        wasAuthenticatedRef.current = false;
        manualLogoutRef.current = false;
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
  }, []);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  const cycleFontSize = () =>
    setFontSize((cur) => FONT_ORDER[(FONT_ORDER.indexOf(cur) + 1) % FONT_ORDER.length]);

  const handleLogout = async () => {
    manualLogoutRef.current = true;
    await supabase.auth.signOut();
    wasAuthenticatedRef.current = false;
    setIsTimedExamActive(false);
    setProfile(null);
    setAssignments([]);
    toast.info('تم تسجيل الخروج بنجاح');
  };

  const handleApplyOtaNow = async () => {
    if (isTimedExamActive || otaUpdate.kind !== 'ready' || applyingOta) return;
    setApplyingOta(true);
    const applied = await applyOtaUpdateNow(otaUpdate.bundleId);
    if (!applied) {
      setApplyingOta(false);
      toast.info('سيتم تفعيل التحديث تلقائياً عند إعادة فتح التطبيق');
    }
  };

  const showOtaBanner = !isTimedExamActive && !otaDismissed && otaUpdate.kind !== 'idle';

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
          onAuthenticated={(p, a) => {
            manualLogoutRef.current = false;
            wasAuthenticatedRef.current = true;
            setProfile(p);
            setAssignments(a);
          }}
        />
      ) : profile.role === 'student' ? (
        <Suspense fallback={<AppFallback />}>
          <StudentApp
            profile={profile}
            theme={theme}
            onToggleTheme={toggleTheme}
            fontSize={fontSize}
            onCycleFontSize={cycleFontSize}
            onLogout={() => void handleLogout()}
            onTimedExamActiveChange={setIsTimedExamActive}
          />
        </Suspense>
      ) : (
        <Suspense fallback={<AppFallback />}>
          <StaffApp
            profile={profile}
            assignments={assignments}
            theme={theme}
            onToggleTheme={toggleTheme}
            fontSize={fontSize}
            onCycleFontSize={cycleFontSize}
            onLogout={() => void handleLogout()}
            onTimedExamActiveChange={setIsTimedExamActive}
          />
        </Suspense>
      )}

      {showOtaBanner && (
        <div
          role="status"
          aria-live="polite"
          dir="rtl"
          className={`fixed inset-x-3 z-50 mx-auto max-w-md no-print ${
            profile
              ? 'bottom-[calc(4.75rem+env(safe-area-inset-bottom))]'
              : 'bottom-[calc(1rem+env(safe-area-inset-bottom))]'
          }`}
        >
          {otaUpdate.kind === 'ready' ? (
            <div className="flex items-center gap-2 rounded-2xl border border-[var(--g)]/35 bg-card/95 p-1.5 shadow-lg backdrop-blur-md">
              <button
                type="button"
                disabled={applyingOta}
                onClick={() => void handleApplyOtaNow()}
                className="flex min-h-[44px] flex-1 items-center gap-2.5 rounded-xl bg-[var(--g)]/10 px-3 py-2 text-right transition-colors hover:bg-[var(--g)]/18 cursor-pointer disabled:opacity-70"
              >
                {applyingOta ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[var(--g)]" />
                ) : (
                  <Sparkles className="h-4 w-4 shrink-0 text-[var(--g)]" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="font-heading text-xs font-bold text-foreground leading-snug">
                    {applyingOta
                      ? 'جارٍ تفعيل التحديث الجديد...'
                      : '✨ تم تحميل تحديث جديد للتطبيق — اضغط للتفعيل الآن'}
                  </div>
                  {otaUpdate.notes && !applyingOta && (
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {otaUpdate.notes}
                    </p>
                  )}
                </div>
              </button>
              <button
                type="button"
                onClick={() => setOtaDismissed(true)}
                aria-label="إخفاء إشعار التحديث"
                title="التفعيل عند الفتح القادم"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground hover:bg-muted hover:text-foreground transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : otaUpdate.kind === 'native_required' ? (
            <div className="flex items-center gap-2 rounded-2xl border border-[var(--gold)]/55 bg-[var(--partbg)]/95 p-1.5 shadow-lg backdrop-blur-md">
              <button
                type="button"
                onClick={() => void openExternalUrl(otaUpdate.apkUrl)}
                className="flex min-h-[44px] flex-1 items-center gap-2.5 rounded-xl px-3 py-2 text-right transition-colors hover:bg-black/5 cursor-pointer"
              >
                <ArrowDownToLine className="h-4 w-4 shrink-0 text-[var(--part)]" />
                <div className="min-w-0 flex-1">
                  <div className="font-heading text-xs font-bold text-[var(--part)] leading-snug">
                    يتوفر تحديث رئيسي جديد للتطبيق — اضغط للتحديث
                  </div>
                  {otaUpdate.notes && (
                    <p className="mt-0.5 truncate text-[11px] text-[var(--part)]/85">
                      {otaUpdate.notes}
                    </p>
                  )}
                </div>
              </button>
              <button
                type="button"
                onClick={() => setOtaDismissed(true)}
                aria-label="إخفاء إشعار التحديث"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[var(--part)]/80 hover:bg-black/5 hover:text-[var(--part)] transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : null}
        </div>
      )}
    </>
  );
}

export default App;
