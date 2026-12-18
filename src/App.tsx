import { useEffect, useState } from 'react';
import { Toaster, toast } from 'sonner';
import { supabase } from '@/lib/supabase';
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
import { StudentApp } from '@/views/StudentApp';
import { StaffApp } from '@/views/StaffApp';
import { PageSkeleton } from '@/components/ui/skeleton';

const FONT_ORDER: FontSizeKey[] = ['sm', 'md', 'lg'];

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(() => getSavedTheme());
  const [fontSize, setFontSize] = useState<FontSizeKey>(() => getSavedFontSize());
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [profile, setProfile] = useState<AuthProfile | null>(null);
  const [assignments, setAssignments] = useState<StaffAssignment[]>([]);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    applyFontSize(fontSize);
  }, [fontSize]);

  // Restore existing Supabase Auth session cleanly from app_metadata
  useEffect(() => {
    let active = true;
    supabase.auth
      .getSession()
      .then(async ({ data }) => {
        if (!active) return;
        const user = data.session?.user;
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
            const { data: asData } = await supabase
              .from('staff_assignments')
              .select('class_id, subject_id, role')
              .eq('teacher_id', meta.teacher_id);
            if (active && asData) setAssignments(asData as StaffAssignment[]);
          }
        }
        setCheckingAuth(false);
      })
      .catch(() => {
        if (active) setCheckingAuth(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  const cycleFontSize = () =>
    setFontSize((cur) => FONT_ORDER[(FONT_ORDER.indexOf(cur) + 1) % FONT_ORDER.length]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setProfile(null);
    setAssignments([]);
    toast.info('تم تسجيل الخروج بنجاح');
  };

  return (
    <>
      <Toaster position="top-center" dir="rtl" richColors />
      {checkingAuth ? (
        <div className="mx-auto max-w-md px-4 pt-12">
          <PageSkeleton />
        </div>
      ) : !profile ? (
        <LoginView
          theme={theme}
          onToggleTheme={toggleTheme}
          fontSize={fontSize}
          onCycleFontSize={cycleFontSize}
          onAuthenticated={(p, a) => {
            setProfile(p);
            setAssignments(a);
          }}
        />
      ) : profile.role === 'student' ? (
        <StudentApp
          profile={profile}
          theme={theme}
          onToggleTheme={toggleTheme}
          fontSize={fontSize}
          onCycleFontSize={cycleFontSize}
          onLogout={() => void handleLogout()}
        />
      ) : (
        <StaffApp
          profile={profile}
          assignments={assignments}
          theme={theme}
          onToggleTheme={toggleTheme}
          fontSize={fontSize}
          onCycleFontSize={cycleFontSize}
          onLogout={() => void handleLogout()}
        />
      )}
    </>
  );
}

export default App;
