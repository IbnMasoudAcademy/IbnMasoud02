import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { setCachedPublicAppUrl } from '@/lib/whatsapp';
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

  // Track whether user was actively authenticated so unexpected session loss triggers a clear Arabic toast
  const wasAuthenticatedRef = useRef(false);
  const manualLogoutRef = useRef(false);

  useEffect(() => {
    wasAuthenticatedRef.current = Boolean(profile);
  }, [profile]);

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
    setProfile(null);
    setAssignments([]);
    toast.info('تم تسجيل الخروج بنجاح');
  };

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
          />
        </Suspense>
      )}
    </>
  );
}

export default App;
