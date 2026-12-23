import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CalendarCheck2,
  Eye,
  HeartHandshake,
  Home,
  KeyRound,
  LayoutDashboard,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  UserPlus,
  Users,
  WifiOff,
} from 'lucide-react';
import { toast } from 'sonner';
import { callStaffAction, supabase } from '@/lib/supabase';
import { fetchStaffQuestionCounts, type StaffQuestionCounts } from '@/lib/questionQueries';
import type {
  AttendanceRecordRow,
  AttendanceSessionRow,
  AuthProfile,
  ClassRow,
  ExamAttemptRow,
  ExamRow,
  GlobalBannerRow,
  LessonRow,
  ManualGradeRow,
  MessageRow,
  MindMapRow,
  NotificationRow,
  StaffAssignment,
  StudentRow,
  SubjectRow,
} from '@/lib/types';
import type { FontSizeKey, ThemeMode } from '@/lib/theme';
import { isValidOptionalEmail, isValidPhone, nd, normalizeEmail, normalizePhone, relDays, ROLE_LABEL_AR } from '@/lib/utils';
import { buildWaMessage, waLink } from '@/lib/whatsapp';
import { openExternalUrl } from '@/lib/nativeLinks';
import { useAndroidBackHandler } from '@/lib/nativeAndroid';
import { useAppResume } from '@/lib/useAppResume';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input, Textarea } from '@/components/ui/input';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { PageSkeleton } from '@/components/ui/skeleton';
import { NumberTicker } from '@/components/magicui/NumberTicker';
import { BlurFade } from '@/components/magicui/BlurFade';
import { TopAppBar } from '@/components/shared/TopAppBar';
import { ToolsSheetDialog } from '@/components/shared/ToolsSheetDialog';
import { GlobalBannerBar } from '@/components/shared/GlobalBannerBar';
import { NotificationsSheet } from '@/components/shared/NotificationsSheet';
import { CredentialsModal, type CredentialsPayload } from '@/components/shared/CredentialsModal';
import { LazyErrorBoundary } from '@/components/shared/LazyErrorBoundary';

const StudentApp = lazy(() =>
  import('./StudentApp').then((m) => ({ default: m.StudentApp }))
);

const AttendanceAndGradesPanel = lazy(() =>
  import('./staff/AttendanceAndGradesPanel').then((m) => ({ default: m.AttendanceAndGradesPanel }))
);
const BankAndExamsPanel = lazy(() =>
  import('./staff/BankAndExamsPanel').then((m) => ({ default: m.BankAndExamsPanel }))
);
const AdminSupervisorDrawer = lazy(() =>
  import('./staff/AdminSupervisorDrawer').then((m) => ({ default: m.AdminSupervisorDrawer }))
);
const RemindBrothersPanel = lazy(() =>
  import('./shared/RemindBrothersPanel').then((m) => ({ default: m.RemindBrothersPanel }))
);
const ControlledChatPanel = lazy(() =>
  import('./shared/ControlledChatPanel').then((m) => ({ default: m.ControlledChatPanel }))
);

type StaffTab = 'home' | 'students' | 'attendance' | 'content' | 'messages' | 'admin' | 'remind';

interface StaffAppProps {
  profile: AuthProfile;
  assignments: StaffAssignment[];
  theme: ThemeMode;
  onToggleTheme: () => void;
  fontSize: FontSizeKey;
  onCycleFontSize: () => void;
  showTashkeel?: boolean;
  dailyGoal?: number;
  onOpenSettings?: () => void;
  onLogout: () => void;
  onTimedExamActiveChange?: (active: boolean) => void;
  onPracticeActiveChange?: (active: boolean) => void;
  onHomeScreenChange?: (onHome: boolean) => void;
}

export function StaffApp({
  profile,
  assignments,
  theme,
  onToggleTheme,
  fontSize,
  onCycleFontSize,
  showTashkeel = true,
  dailyGoal,
  onOpenSettings,
  onLogout,
  onTimedExamActiveChange,
  onPracticeActiveChange,
  onHomeScreenChange,
}: StaffAppProps) {
  const isSupervisorOrAdmin = ['owner', 'general_supervisor', 'class_supervisor'].includes(profile.role);

  const [tab, setTab] = useState<StaffTab>('home');
  const [previewStudentMode, setPreviewStudentMode] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [scopeError, setScopeError] = useState<string | null>(null);

  // Scoped data
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [activeClassId, setActiveClassId] = useState<string>('prep');
  const [activeSubjectId, setActiveSubjectId] = useState<string>('');
  const [switcherOpen, setSwitcherOpen] = useState(false);

  // Active class & subject operational data
  const [allStudents, setAllStudents] = useState<StudentRow[]>([]);
  const [lessons, setLessons] = useState<LessonRow[]>([]);
  const [questionCounts, setQuestionCounts] = useState<StaffQuestionCounts>({
    total: 0,
    primary: 0,
    studyPrimary: 0,
    reserve: 0,
    examOnly: 0,
  });
  const [mindMaps, setMindMaps] = useState<MindMapRow[]>([]);
  const [exams, setExams] = useState<ExamRow[]>([]);
  const [attempts, setAttempts] = useState<ExamAttemptRow[]>([]);
  const [sessions, setSessions] = useState<AttendanceSessionRow[]>([]);
  const [attRecords, setAttRecords] = useState<AttendanceRecordRow[]>([]);
  const [manualGrades, setManualGrades] = useState<ManualGradeRow[]>([]);
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [banners, setBanners] = useState<GlobalBannerRow[]>([]);
  const [progressCounts, setProgressCounts] = useState<Map<number, { mastered: number; totalScore: number }>>(
    () => new Map()
  );

  // Modals & forms
  const [notifsOpen, setNotifsOpen] = useState(false);
  const [studentSearch, setStudentSearch] = useState('');
  const [studentFilter, setStudentFilter] = useState<'all' | 'active' | 'never' | 'stale' | 'inactive'>('all');
  const [selectedStudent, setSelectedStudent] = useState<StudentRow | null>(null);
  const [addStudentOpen, setAddStudentOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [newStName, setNewStName] = useState('');
  const [newStPhone, setNewStPhone] = useState('');
  const [newStEmail, setNewStEmail] = useState('');
  const [newStEmailErr, setNewStEmailErr] = useState('');
  const [credentialsModal, setCredentialsModal] = useState<CredentialsPayload | null>(null);
  const [credModalReopenAdd, setCredModalReopenAdd] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkResult, setBulkResult] = useState<{
    added: { seat: number; name: string; phone: string; plain_pin: string }[];
    skipped: { name: string; phone: string; reason: string }[];
  } | null>(null);
  const [savingForm, setSavingForm] = useState(false);

  // WhatsApp sequential queue modal
  const [waQueue, setWaQueue] = useState<{ name: string; phone: string; text: string }[]>([]);
  const [waQueueIdx, setWaQueueIdx] = useState(0);
  const [rtReconnectKey, setRtReconnectKey] = useState(0);

  const handleToggleCoordinator = async (st: StudentRow) => {
    const nextVal = !st.is_coordinator;
    const res = await callStaffAction({
      action: 'update_student',
      seat: st.seat,
      is_coordinator: nextVal,
    });
    if (!res.ok) {
      toast.error(res.msg || 'تعذّر تحديث صلاحية المنسّق');
      return;
    }
    setAllStudents((prev) =>
      prev.map((row) => (row.seat === st.seat ? { ...row, is_coordinator: nextVal } : row))
    );
    setSelectedStudent((prev) => (prev && prev.seat === st.seat ? { ...prev, is_coordinator: nextVal } : prev));
    toast.success(
      nextVal
        ? `تم تعيين ${st.name} منسّقاً للدفعة (ظهرت له مهام الغياب والتذكير فوراً)`
        : `تم إلغاء صلاحية منسّق الدفعة عن ${st.name} فوراً`
    );
  };

  const classSubjects = useMemo(
    () => subjects.filter((s) => s.class_id === activeClassId),
    [subjects, activeClassId]
  );

  const activeSubject = useMemo(
    () => classSubjects.find((s) => s.subject_id === activeSubjectId) || classSubjects[0] || subjects[0] || null,
    [classSubjects, activeSubjectId, subjects]
  );

  const classStudents = useMemo(
    () => allStudents.filter((s) => s.class_id === activeClassId),
    [allStudents, activeClassId]
  );

  // 1) Load accessible classes, subjects, students, banners, notifications (with offline local fallback!)
  const loadScope = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setScopeError(null);

    const cacheKey = `ims_v4_staff_scope_${profile.teacher_id || 'staff'}`;
    let cachedClasses: ClassRow[] = [];
    let cachedSubjects: SubjectRow[] = [];
    let cachedStudents: StudentRow[] = [];
    try {
      const raw = localStorage.getItem(cacheKey);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          classes?: ClassRow[];
          subjects?: SubjectRow[];
          students?: StudentRow[];
        };
        if (Array.isArray(parsed.classes)) cachedClasses = parsed.classes;
        if (Array.isArray(parsed.subjects)) cachedSubjects = parsed.subjects;
        if (Array.isArray(parsed.students)) cachedStudents = parsed.students;
      }
    } catch {
      // ignore corrupted local cache
    }

    try {
      const [clsRes, subRes, stRes, banRes, notifRes] = await Promise.all([
        supabase.from('classes').select('*').order('sort_order'),
        supabase.from('subjects').select('*').order('sort_order'),
        supabase.from('students').select('*').order('seat'),
        supabase.from('global_banners').select('*').eq('is_active', true).order('created_at', { ascending: false }),
        supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(40),
      ]);

      const hadError = Boolean(clsRes.error || subRes.error);
      const liveClasses = (clsRes.data || []) as ClassRow[];
      const liveSubjects = (subRes.data || []) as SubjectRow[];
      const liveStudents = (stRes.data || []) as StudentRow[];

      const clsList = liveClasses.length > 0 ? liveClasses : cachedClasses;
      const subList = liveSubjects.length > 0 ? liveSubjects : cachedSubjects;
      const stList = liveStudents.length > 0 || !hadError ? liveStudents : cachedStudents;

      setClasses(clsList);
      setSubjects(subList);
      setAllStudents(stList);
      setBanners((banRes.data || []) as GlobalBannerRow[]);
      setNotifications((notifRes.data || []) as NotificationRow[]);

      if (liveSubjects.length > 0) {
        try {
          localStorage.setItem(
            cacheKey,
            JSON.stringify({ classes: clsList, subjects: liveSubjects, students: liveStudents })
          );
        } catch {
          // ignore storage quota errors
        }
      } else if (hadError || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        setScopeError('غير متصل أو تعذّر تحميل بيانات الفرق والمواد من الخادم');
      }

      // Choose initial valid class & subject
      const firstSub = subList[0];
      if (firstSub) {
        setActiveClassId((prev) =>
          subList.some((s) => s.class_id === prev) ? prev : firstSub.class_id
        );
        setActiveSubjectId((prev) =>
          subList.some((s) => s.subject_id === prev) ? prev : firstSub.subject_id
        );
      }
    } catch {
      if (cachedClasses.length > 0) setClasses(cachedClasses);
      if (cachedSubjects.length > 0) setSubjects(cachedSubjects);
      if (cachedStudents.length > 0) setAllStudents(cachedStudents);
      setScopeError('غير متصل بالإنترنت — تعذّر تحديث بيانات الفرق والمواد');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [profile.teacher_id]);

  useEffect(() => {
    void loadScope();
  }, [loadScope]);

  // 2) Load active subject operational data (strictly per-subject!)
  const loadSubjectData = useCallback(async () => {
    if (!activeSubject) return;
    const subjId = activeSubject.subject_id;
    const clsId = activeSubject.class_id;

    const [lesRes, qCounts, mapRes, exRes, sesRes, grRes, msgRes, progRes] = await Promise.all([
      supabase.from('lessons').select('*').eq('subject_id', subjId).order('lesson_no'),
      fetchStaffQuestionCounts(subjId),
      supabase.from('mind_maps').select('*').eq('subject_id', subjId).order('lesson_no'),
      supabase.from('exams').select('*').eq('subject_id', subjId).eq('is_deleted', false).order('created_at', { ascending: false }),
      supabase.from('attendance_sessions').select('*').eq('class_id', clsId).order('session_date', { ascending: false }),
      supabase.from('manual_grades').select('*').eq('subject_id', subjId).order('grade_date', { ascending: false }),
      supabase.from('messages').select('*').eq('subject_id', subjId).eq('is_deleted', false).order('created_at', { ascending: false }).limit(80),
      supabase.from('student_progress').select('seat, box').eq('subject_id', subjId),
    ]);

    const exList = (exRes.data || []) as ExamRow[];
    const sesList = (sesRes.data || []) as AttendanceSessionRow[];

    setLessons((lesRes.data || []) as LessonRow[]);
    setQuestionCounts(qCounts);
    setMindMaps((mapRes.data || []) as MindMapRow[]);
    setExams(exList);
    setSessions(sesList);
    setManualGrades((grRes.data || []) as ManualGradeRow[]);
    setMessages((msgRes.data || []) as MessageRow[]);

    const pMap = new Map<number, { mastered: number; totalScore: number }>();
    (progRes.data || []).forEach((r: { seat: number; box: number }) => {
      const cur = pMap.get(r.seat) || { mastered: 0, totalScore: 0 };
      if (r.box >= 4) cur.mastered += 1;
      cur.totalScore += r.box / 5;
      pMap.set(r.seat, cur);
    });
    setProgressCounts(pMap);

    // Fetch exam attempts & attendance records for active exams/sessions
    const [attmpRes, recRes] = await Promise.all([
      exList.length
        ? supabase.from('exam_attempts').select('*').in('exam_id', exList.map((e) => e.id))
        : Promise.resolve({ data: [] }),
      sesList.length
        ? supabase.from('attendance_records').select('*').in('session_id', sesList.map((s) => s.id))
        : Promise.resolve({ data: [] }),
    ]);
    setAttempts((attmpRes.data || []) as ExamAttemptRow[]);
    setAttRecords((recRes.data || []) as AttendanceRecordRow[]);
  }, [activeSubject]);

  useEffect(() => {
    void loadSubjectData();
  }, [loadSubjectData]);

  // 3) Realtime Notifications for Staff (re-subscribes on app resume!)
  useEffect(() => {
    const ch = supabase
      .channel(`ims_staff_${profile.teacher_id}_${rtReconnectKey}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, (payload) => {
        const n = payload.new as NotificationRow;
        if (
          n.recipient_type === 'all' ||
          (n.recipient_type === 'staff' &&
            (n.recipient_id === profile.teacher_id || (isSupervisorOrAdmin && n.recipient_id === 'admins')))
        ) {
          setNotifications((prev) => (prev.some((x) => x.id === n.id) ? prev : [n, ...prev]));
          toast.info(n.title, { description: n.body });
        }
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(ch);
    };
  }, [isSupervisorOrAdmin, profile.teacher_id, rtReconnectKey]);

  // 4) Auto-resync on app resume / visibility / online reconnect (1.5s debounce)
  useAppResume(
    useCallback(() => {
      setRtReconnectKey((k) => k + 1);
      void loadScope(true);
      void loadSubjectData();
    }, [loadScope, loadSubjectData]),
    !previewStudentMode
  );

  // 5) Android Hardware Back Button hierarchy for Staff (non-home tab -> home -> double-tap exit)
  useAndroidBackHandler(
    useCallback(() => {
      if (tab !== 'home') {
        setTab('home');
        return true;
      }
      return false;
    }, [tab]),
    !previewStudentMode
  );

  // Inform App.tsx when Staff is on Home screen so OTA banner appears ONLY on Home
  useEffect(() => {
    if (previewStudentMode) return;
    onHomeScreenChange?.(tab === 'home');
  }, [tab, previewStudentMode, onHomeScreenChange]);

  // Student status helpers
  const getStudentStatus = (st: StudentRow): 'active' | 'never' | 'stale' | 'inactive' => {
    if (!st.is_active) return 'inactive';
    if (!st.last_login_at) return 'never';
    const days = (Date.now() - new Date(st.last_login_at).getTime()) / 86400000;
    if (days > 7) return 'stale';
    return 'active';
  };

  // Consecutive Unexcused Absence Alert (>= 2 absent without excuse)
  const absenceAlertStudents = useMemo(() => {
    if (!activeSubject) return [];
    const subSesIds = sessions
      .filter((s) => s.subject_id === activeSubject.subject_id)
      .slice(0, 5)
      .map((s) => s.id);
    if (subSesIds.length === 0) return [];

    return classStudents
      .filter((st) => st.is_active)
      .filter((st) => {
        const absCount = attRecords.filter(
          (r) => r.seat === st.seat && subSesIds.includes(r.session_id) && r.status === 'absent'
        ).length;
        return absCount >= 2;
      });
  }, [activeSubject, attRecords, classStudents, sessions]);

  // Analytics across classes for Supervisor/Admin Recharts
  const analyticsData = useMemo(() => {
    return classes.map((c) => {
      const clsSts = allStudents.filter((s) => s.class_id === c.class_id && s.is_active);
      const clsSes = sessions.filter((s) => s.class_id === c.class_id);
      const clsRecs = attRecords.filter((r) => clsSes.some((s) => s.id === r.session_id));
      const attPct = clsRecs.length
        ? Math.round((clsRecs.filter((r) => r.status === 'present').length / clsRecs.length) * 100)
        : 0;
      const activePct = clsSts.length
        ? Math.round((clsSts.filter((s) => s.login_count > 0).length / clsSts.length) * 100)
        : 0;
      return {
        name: c.name.replace('الفرقة ', ''),
        attendance: attPct,
        mastery: activePct,
        students: clsSts.length,
      };
    });
  }, [allStudents, attRecords, classes, sessions]);

  // Actions
  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidOptionalEmail(newStEmail)) {
      setNewStEmailErr('يرجى إدخال بريد إلكتروني صحيح أو تركه فارغاً');
      return;
    }
    setNewStEmailErr('');
    setSavingForm(true);
    try {
      const cleanEmail = normalizeEmail(newStEmail);
      const res = await callStaffAction<{
        student: StudentRow;
        plain_pin: string;
        email_sent?: boolean;
        email_address?: string | null;
        email_reason?: string | null;
      }>({
        action: 'add_student',
        name: newStName,
        phone: normalizePhone(newStPhone),
        email: cleanEmail,
        class_id: activeClassId,
      });
      if (!res.ok) {
        toast.error(res.msg || 'تعذّرت إضافة الطالب');
        return;
      }
      setAddStudentOpen(false);
      setCredModalReopenAdd(true);
      setCredentialsModal({
        title: 'تم إنشاء حساب الطالب بنجاح',
        accountType: 'student',
        name: res.student.name,
        phone: res.student.phone,
        email: res.email_address || res.student.email || cleanEmail || null,
        emailSent: Boolean(res.email_sent),
        emailReason: res.email_reason || null,
        code: String(res.student.seat),
        pin: res.plain_pin,
      });
      setNewStName('');
      setNewStPhone('');
      setNewStEmail('');
      toast.success(
        res.email_sent
          ? `تمت إضافة الطالب (#${res.student.seat}) وإرسال البيانات بالبريد تلقائياً`
          : `تمت إضافة الطالب برقم جلوس ${res.student.seat}`
      );
      void loadScope();
    } finally {
      setSavingForm(false);
    }
  };

  const parsedBulkLines = useMemo(() => {
    return bulkText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        // Supports Egyptian (010..., 10..., +20..., 0020...) & International (+966..., 00966...) with Arabic or Latin digits
        const m = line.match(/^(.+?)[,،\t\s]+([+]?[\d٠-٩۰-۹][\d٠-٩۰-۹\s\-().]{7,20})$/);
        const name = m ? m[1].trim() : line;
        const phone = m ? normalizePhone(m[2]) : '';
        const ok = name.split(/\s+/).length >= 2 && isValidPhone(phone);
        return { name, phone, ok };
      });
  }, [bulkText]);

  const handleBulkSubmit = async () => {
    const ready = parsedBulkLines.filter((l) => l.ok).map(({ name, phone }) => ({ name, phone }));
    if (ready.length === 0) {
      toast.error('لا توجد أسطر جاهزة للإضافة');
      return;
    }
    setSavingForm(true);
    try {
      const res = await callStaffAction<{
        added: { seat: number; name: string; phone: string; plain_pin: string }[];
        skipped: { name: string; phone: string; reason: string }[];
      }>({ action: 'add_students_bulk', class_id: activeClassId, rows: ready });
      if (!res.ok) {
        toast.error(res.msg || 'تعذّرت الإضافة الجماعية');
        return;
      }
      setBulkResult({ added: res.added || [], skipped: res.skipped || [] });
      toast.success(`تمت إضافة ${res.added?.length || 0} طالباً بنجاح`);
      void loadScope();
    } finally {
      setSavingForm(false);
    }
  };

  // Isolated "Preview as Student" mode (lazy-loaded)
  if (previewStudentMode) {
    return (
      <LazyErrorBoundary sectionLabel="معاينة كطالب" resetKey="preview-student" onRetry={() => setPreviewStudentMode(false)}>
        <Suspense fallback={<div className="mx-auto max-w-md px-4 pt-12"><PageSkeleton /></div>}>
          <StudentApp
            profile={{ role: 'student', seat: 0, name: `تجربة: ${profile.name}`, class_id: activeClassId }}
            isPreview
            previewClassId={activeClassId}
            previewSubjectId={activeSubject?.subject_id}
            onExitPreview={() => setPreviewStudentMode(false)}
            theme={theme}
            onToggleTheme={onToggleTheme}
            fontSize={fontSize}
            onCycleFontSize={onCycleFontSize}
            showTashkeel={showTashkeel}
            dailyGoal={dailyGoal}
            onOpenSettings={onOpenSettings}
            onLogout={onLogout}
            onTimedExamActiveChange={onTimedExamActiveChange}
            onPracticeActiveChange={onPracticeActiveChange}
            onHomeScreenChange={onHomeScreenChange}
          />
        </Suspense>
      </LazyErrorBoundary>
    );
  }

  const renderMissingSubjectCard = (sectionLabel: string) => {
    const isOfflineNow = typeof navigator !== 'undefined' && !navigator.onLine;
    return (
      <Card className="border-border bg-card">
        <CardContent className="flex flex-col items-center justify-center gap-3 py-10 px-4 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--partbg)] text-[var(--part)]">
            {isOfflineNow || scopeError ? <WifiOff className="h-6 w-6" /> : <BookOpen className="h-6 w-6" />}
          </div>
          <div className="space-y-1 max-w-sm">
            <h3 className="font-heading text-sm font-bold text-foreground">
              {isOfflineNow || scopeError
                ? `غير متصل — تعذّر فتح ${sectionLabel}`
                : `اختر المادة أولاً لفتح ${sectionLabel}`}
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {scopeError
                ? scopeError
                : subjects.length > 0
                ? 'اختر الفرقة والمادة النشطة من القائمة بالأسفل لعرض هذا القسم.'
                : 'لم تُحمَّل مواد مسندة لهذا الحساب حالياً. تحقق من الاتصال بالإنترنت ثم أعد المحاولة.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {subjects.length > 0 && (
              <Button type="button" size="sm" onClick={() => setSwitcherOpen(true)}>
                <BookOpen className="h-4 w-4" />
                <span>اختيار المادة</span>
              </Button>
            )}
            <Button type="button" size="sm" variant="outline" onClick={() => void loadScope()}>
              <RefreshCw className="h-4 w-4" />
              <span>إعادة المحاولة</span>
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  };

  const activeStudentsList = classStudents.filter((s) => s.is_active);
  const latestExam = exams[0] || null;
  const latestAttempts = latestExam
    ? attempts.filter((a) => a.exam_id === latestExam.id && !a.is_preview)
    : [];
  const latestSubmitted = latestAttempts.filter((a) => a.status !== 'started');
  const latestAvg = latestSubmitted.length
    ? Math.round(latestSubmitted.reduce((a, b) => a + Number(b.pct || 0), 0) / latestSubmitted.length)
    : 0;

  const statusCounts = {
    active: classStudents.filter((s) => getStudentStatus(s) === 'active').length,
    never: classStudents.filter((s) => getStudentStatus(s) === 'never').length,
    stale: classStudents.filter((s) => getStudentStatus(s) === 'stale').length,
    inactive: classStudents.filter((s) => !s.is_active).length,
  };

  const filteredStudents = classStudents.filter((st) => {
    if (studentFilter !== 'all' && getStudentStatus(st) !== studentFilter) return false;
    const q = nd(studentSearch).toLowerCase();
    if (!q) return true;
    return st.name.toLowerCase().includes(q) || String(st.seat).includes(q) || st.phone.includes(q);
  });

  const unreadReplies = messages.filter((m) => m.sender_role === 'student' && !m.read_by_teacher).length;
  const unreadNotifs = notifications.filter((n) => !n.is_read).length;

  // Strictly MAX 5 Bottom Tabs on Mobile (UX/UI Global Standards Guide p.7)
  // Desktop (lg:) shows all 6 tabs comfortably in a top bar
  const desktopNavItems: { id: StaffTab; label: string; icon: typeof Home; badge?: number }[] = [
    { id: 'home', label: 'الرئيسية', icon: Home },
    { id: 'students', label: 'الطلاب', icon: Users },
    { id: 'attendance', label: 'الحضور', icon: CalendarCheck2 },
    { id: 'content', label: 'البنك والامتحان', icon: BookOpen },
    { id: 'messages', label: 'الرسائل', icon: MessageSquare, badge: unreadReplies },
    ...(isSupervisorOrAdmin ? [{ id: 'admin' as StaffTab, label: 'الإدارة', icon: LayoutDashboard }] : []),
  ];

  const mobileNavItems: { id: StaffTab; label: string; icon: typeof Home; badge?: number }[] = isSupervisorOrAdmin
    ? [
        { id: 'home', label: 'الرئيسية', icon: Home },
        { id: 'students', label: 'الطلاب', icon: Users },
        { id: 'attendance', label: 'الحضور', icon: CalendarCheck2 },
        { id: 'messages', label: 'الرسائل', icon: MessageSquare, badge: unreadReplies },
        { id: 'admin', label: 'الإدارة', icon: LayoutDashboard },
      ]
    : desktopNavItems;

  const activeClassName = classes.find((c) => c.class_id === activeClassId)?.name || activeClassId;

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <TopAppBar
        title={profile.name}
        switcherLabel={
          activeSubject
            ? `${activeClassName.replace('الفرقة ', '')} • ${activeSubject.short_name || activeSubject.name}`
            : activeClassName
        }
        onOpenSwitcher={() => setSwitcherOpen(true)}
        theme={theme}
        onToggleTheme={onToggleTheme}
        fontSize={fontSize}
        onCycleFontSize={onCycleFontSize}
        unreadCount={unreadNotifs}
        onOpenNotifications={() => setNotifsOpen(true)}
        onOpenTools={() => setToolsOpen(true)}
        onOpenSettings={onOpenSettings}
        onLogout={onLogout}
      />

      <ToolsSheetDialog
        open={toolsOpen}
        onOpenChange={setToolsOpen}
        roleKind="staff"
        theme={theme}
        onToggleTheme={onToggleTheme}
        activeSubject={activeSubject}
        activeClassId={activeClassId}
        activeClassName={activeClassName}
        onOpenContent={() => setTab('content')}
        onOpenPreviewStudent={() => setPreviewStudentMode(true)}
        onOpenRemindBrothers={() => setTab('remind')}
        onOpenSettings={onOpenSettings}
        onLogout={onLogout}
      />

      <main className="mx-auto max-w-5xl px-3.5 sm:px-5 pt-4 app-pb">
        {/* Clean Desktop Top Tab Strip (lg:) — no hidden navigation */}
        <div className="hidden lg:flex items-center gap-2 mb-4 pb-2 border-b border-border no-print">
          {desktopNavItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--g)] text-[var(--onG)] shadow-xs'
                    : 'bg-card border border-border text-foreground hover:bg-muted'
                }`}
              >
                <Icon className="h-4 w-4" strokeWidth={1.9} />
                <span>{item.label}</span>
                {item.badge ? (
                  <span dir="ltr" className="rounded-full bg-[var(--no)] px-1.5 py-0.5 text-[11px] text-white tabular-nums">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <GlobalBannerBar banners={banners} />

        {loading ? (
          <PageSkeleton />
        ) : (
          <BlurFade key={`${tab}-${activeSubject?.subject_id || ''}`}>
            {/* ==================== TAB 1: HOME ==================== */}
            {tab === 'home' && (
              <div className="space-y-4">
                {/* Staff Role Header Hero */}
                <Card className="border-0 bg-[var(--gfield)] text-white islamic-hero-pattern shadow-md">
                  <CardContent className="p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <Badge variant="gold" className="mb-1.5">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>{ROLE_LABEL_AR[profile.role]}</span>
                        </Badge>
                        <h1 className="font-heading text-lg font-bold">{profile.name}</h1>
                        <p className="text-xs text-white/85">
                          {activeClassName} — {activeSubject?.name || 'اختر مادة'}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="gold"
                        onClick={() => setPreviewStudentMode(true)}
                      >
                        <Eye className="h-4 w-4" />
                        <span>تجربة كطالب</span>
                      </Button>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-2xl bg-black/20 p-2.5 text-center">
                        <div className="text-lg font-extrabold text-[var(--gold)]">
                          <NumberTicker value={activeStudentsList.length} />
                        </div>
                        <div className="text-[10px] text-white/80">طلاب نشطون</div>
                      </div>
                      <div className="rounded-2xl bg-black/20 p-2.5 text-center">
                        <div className="text-lg font-extrabold text-[#5BE0AA]">
                          <NumberTicker value={questionCounts.total} />
                        </div>
                        <div className="text-[10px] text-white/80">أسئلة المادة</div>
                      </div>
                      <div className="rounded-2xl bg-black/20 p-2.5 text-center">
                        <div className="text-lg font-extrabold text-white">
                          <NumberTicker value={lessons.length} />
                        </div>
                        <div className="text-[10px] text-white/80">عدد الدروس</div>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Consecutive Unexcused Absence Alert */}
                {absenceAlertStudents.length > 0 && (
                  <Card className="border-[var(--no)]/40 bg-[var(--nobg)]/50">
                    <CardContent className="p-3.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-start gap-2">
                        <AlertTriangle className="h-5 w-5 text-[var(--no)] shrink-0 mt-0.5" />
                        <div className="text-xs">
                          <div className="font-heading font-bold text-[var(--no)]">
                            تنبيه غياب متكرر بدون عذر ({absenceAlertStudents.length} طالب)
                          </div>
                          <div className="text-muted-foreground mt-0.5">
                            {absenceAlertStudents.map((s) => s.name).join(' ، ')}
                          </div>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => {
                          setWaQueue(
                            absenceAlertStudents
                              .filter((s) => s.phone)
                              .map((s) => ({
                                name: s.name,
                                phone: s.phone,
                                text: `السلام عليكم يا ${s.name}، نرجو الاطمئنان عليك؛ فقد تكرر غيابك بدون عذر في مادة ${activeSubject?.name || ''}.`,
                              }))
                          );
                          setWaQueueIdx(0);
                        }}
                      >
                        تواصل واتساب
                      </Button>
                    </CardContent>
                  </Card>
                )}

                {/* Latest Exam Follow-Up Card */}
                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm">متابعة الامتحان الأخير</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {latestExam ? (
                      <>
                        <div className="flex items-center justify-between">
                          <span className="font-heading text-sm font-bold">{latestExam.title}</span>
                          <Badge variant="default" className="tabular-nums">
                            {latestAttempts.length} / {activeStudentsList.length} دخلوا
                          </Badge>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-center text-xs">
                          <div className="rounded-xl bg-[var(--okbg)] p-2 text-[var(--ok)] font-bold">
                            سلّم: {latestSubmitted.length}
                          </div>
                          <div className="rounded-xl bg-[var(--partbg)] p-2 text-[var(--part)] font-bold">
                            متوسط: {latestAvg}%
                          </div>
                          <div className="rounded-xl bg-muted p-2 text-muted-foreground font-bold">
                            لم يدخل: {Math.max(0, activeStudentsList.length - latestAttempts.length)}
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              const enteredSeats = new Set(latestAttempts.map((a) => a.seat));
                              const notEntered = activeStudentsList.filter((s) => !enteredSeats.has(s.seat) && s.phone);
                              if (notEntered.length === 0) {
                                toast.info('جميع الطلاب دخلوا الامتحان أو لا توجد أرقام هواتف');
                                return;
                              }
                              setWaQueue(
                                notEntered.map((s) => ({
                                  name: s.name,
                                  phone: s.phone,
                                  text: buildWaMessage('notice', {
                                    name: s.name,
                                    title: latestExam.title,
                                    courseName: activeSubject?.name,
                                    n: latestExam.question_ids.length,
                                    dur: latestExam.duration_min,
                                  }),
                                }))
                              );
                              setWaQueueIdx(0);
                            }}
                          >
                            تذكير من لم يدخل (واتساب)
                          </Button>
                          <Button size="sm" variant="secondary" onClick={() => setTab('content')}>
                            إدارة الامتحانات
                          </Button>
                        </div>
                      </>
                    ) : (
                      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span>لم تنشئ امتحاناً مؤقتاً لهذه المادة بعد</span>
                        <Button size="sm" onClick={() => setTab('content')}>
                          أنشئ امتحاناً
                        </Button>
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* Student Status Chips */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {(
                    [
                      ['active', 'نشط', statusCounts.active, 'text-[var(--ok)]'],
                      ['never', 'لم يدخل بعد', statusCounts.never, 'text-[var(--part)]'],
                      ['stale', 'متوقف > 7 أيام', statusCounts.stale, 'text-[var(--no)]'],
                      ['inactive', 'موقوف', statusCounts.inactive, 'text-muted-foreground'],
                    ] as const
                  ).map(([key, label, cnt, cls]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setStudentFilter(key);
                        setTab('students');
                      }}
                      className="rounded-2xl border border-border bg-card p-3 text-right hover:border-[var(--g)] transition-colors cursor-pointer"
                    >
                      <div className={`text-xl font-extrabold tabular-nums ${cls}`}>{cnt}</div>
                      <div className="text-xs font-semibold text-muted-foreground">{label}</div>
                    </button>
                  ))}
                </div>

                {/* Quick Actions */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Button size="lg" className="col-span-2 sm:col-span-4" onClick={() => setTab('attendance')}>
                    <CalendarCheck2 className="h-5 w-5" />
                    <span>تسجيل حضور محاضرة اليوم / تقييمات التلاوة</span>
                  </Button>
                  <Button variant="outline" onClick={() => setAddStudentOpen(true)}>
                    <UserPlus className="h-4 w-4" />
                    <span>إضافة طالب</span>
                  </Button>
                  <Button variant="outline" onClick={() => setBulkOpen(true)}>
                    <Users className="h-4 w-4" />
                    <span>إضافة مجموعة</span>
                  </Button>
                  <Button variant="outline" onClick={() => setTab('content')}>
                    <BookOpen className="h-4 w-4" />
                    <span>الدروس والبنك</span>
                  </Button>
                  {isSupervisorOrAdmin && (
                    <Button variant="gold" onClick={() => setTab('remind')}>
                      <HeartHandshake className="h-4 w-4" />
                      <span>ذكّر إخوانك</span>
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    onClick={() => {
                      const idle = activeStudentsList.filter((s) => getStudentStatus(s) !== 'active' && s.phone);
                      if (idle.length === 0) {
                        toast.info('لا يوجد طلاب متأخرون بأرقام هواتف صالحة');
                        return;
                      }
                      setWaQueue(
                        idle.map((s) => ({
                          name: s.name,
                          phone: s.phone,
                          text: buildWaMessage('remind', {
                            name: s.name,
                            seat: s.seat,
                            courseName: activeSubject?.name,
                          }),
                        }))
                      );
                      setWaQueueIdx(0);
                    }}
                  >
                    <Send className="h-4 w-4" />
                    <span>تذكير المتأخرين</span>
                  </Button>
                </div>
              </div>
            )}

            {/* ==================== TAB 2: STUDENTS ==================== */}
            {tab === 'students' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-heading text-base font-bold">
                    طلاب {activeClassName} ({classStudents.length})
                  </h2>
                  <div className="flex gap-1.5">
                    {isSupervisorOrAdmin && (
                      <Button size="sm" variant="gold" onClick={() => setTab('remind')}>
                        <HeartHandshake className="h-3.5 w-3.5" />
                        <span>ذكّر إخوانك</span>
                      </Button>
                    )}
                    <Button size="sm" onClick={() => setAddStudentOpen(true)}>
                      <Plus className="h-3.5 w-3.5" />
                      <span>طالب</span>
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setBulkOpen(true)}>
                      <Users className="h-3.5 w-3.5" />
                      <span>مجموعة</span>
                    </Button>
                  </div>
                </div>

                <Input
                  placeholder="ابحث بالاسم أو رقم الجلوس أو الهاتف..."
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                />

                <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                  {(
                    [
                      ['all', 'الكل'],
                      ['active', 'نشط'],
                      ['never', 'لم يدخل'],
                      ['stale', 'متوقف'],
                      ['inactive', 'موقوف'],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setStudentFilter(k)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold shrink-0 cursor-pointer ${
                        studentFilter === k ? 'bg-[var(--g)] text-white' : 'border border-border bg-card'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="space-y-2">
                  {filteredStudents.map((st) => {
                    const prog = progressCounts.get(st.seat);
                    const totalQ = Math.max(1, questionCounts.studyPrimary);
                    const masteryPct = prog ? Math.round((prog.totalScore / totalQ) * 100) : 0;
                    const status = getStudentStatus(st);
                    return (
                      <div
                        key={st.seat}
                        className="w-full rounded-2xl border border-border bg-card p-3.5 hover:border-[var(--g)] transition-colors space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedStudent(st)}
                            className="flex-1 text-right cursor-pointer min-w-0"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge variant="muted" className="tabular-nums">
                                #{st.seat}
                              </Badge>
                              <span className="font-heading text-sm font-bold">{st.name}</span>
                              {st.is_coordinator && <Badge variant="gold">منسّق الدفعة</Badge>}
                            </div>
                            <div className="mt-1 text-[11px] text-muted-foreground">
                              آخر دخول: {relDays(st.last_login_at)} • الإتقان: {masteryPct}%
                            </div>
                          </button>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {isSupervisorOrAdmin && st.is_active && (
                              <button
                                type="button"
                                role="switch"
                                aria-checked={Boolean(st.is_coordinator)}
                                onClick={() => void handleToggleCoordinator(st)}
                                className={`inline-flex min-h-[34px] items-center gap-1 rounded-xl border px-2.5 text-[11px] font-bold transition-colors cursor-pointer ${
                                  st.is_coordinator
                                    ? 'border-[var(--gold)] bg-[var(--gold)] text-[#1D1500]'
                                    : 'border-border bg-muted/50 text-muted-foreground hover:text-foreground'
                                }`}
                                title="تبديل صلاحية منسّق الدفعة (غياب الدفعة + ذكّر إخوانك بدون درجات)"
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                                <span>منسّق الدفعة</span>
                              </button>
                            )}
                            <Badge
                              variant={
                                status === 'active'
                                  ? 'success'
                                  : status === 'never'
                                  ? 'gold'
                                  : status === 'stale'
                                  ? 'danger'
                                  : 'muted'
                              }
                            >
                              {status === 'active'
                                ? 'نشط'
                                : status === 'never'
                                ? 'لم يدخل'
                                : status === 'stale'
                                ? 'متوقف'
                                : 'موقوف'}
                            </Badge>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ==================== TAB 3: ATTENDANCE & MANUAL GRADES ==================== */}
            {tab === 'attendance' &&
              (activeSubject ? (
                <LazyErrorBoundary
                  sectionLabel="الحضور والدرجات"
                  resetKey={`att-${activeClassId}-${activeSubject.subject_id}`}
                  onRetry={() => void loadSubjectData()}
                >
                  <Suspense fallback={<PageSkeleton />}>
                    <AttendanceAndGradesPanel
                      classId={activeClassId}
                      subject={activeSubject}
                      students={classStudents}
                      sessions={sessions}
                      records={attRecords}
                      manualGrades={manualGrades}
                      onRefresh={() => void loadSubjectData()}
                    />
                  </Suspense>
                </LazyErrorBoundary>
              ) : (
                renderMissingSubjectCard('الحضور والدرجات')
              ))}

            {/* ==================== TAB 4: LESSONS, BANK (PRIMARY+RESERVE), EXAMS, MAPS ==================== */}
            {tab === 'content' &&
              (activeSubject ? (
                <LazyErrorBoundary
                  sectionLabel="الدروس والبنك"
                  resetKey={`content-${activeClassId}-${activeSubject.subject_id}`}
                  onRetry={() => void loadSubjectData()}
                >
                  <Suspense fallback={<PageSkeleton />}>
                    <BankAndExamsPanel
                      classId={activeClassId}
                      subject={activeSubject}
                      lessons={lessons}
                      questionCounts={questionCounts}
                      mindMaps={mindMaps}
                      exams={exams}
                      attempts={attempts}
                      onRefresh={() => void loadSubjectData()}
                    />
                  </Suspense>
                </LazyErrorBoundary>
              ) : (
                renderMissingSubjectCard('الدروس والبنك')
              ))}

            {/* ==================== TAB 5: CONTROLLED CHAT & GROUPS (الرسائل والمجموعات) ==================== */}
            {tab === 'messages' &&
              (activeSubject ? (
                <LazyErrorBoundary
                  sectionLabel="الرسائل والمجموعات"
                  resetKey={`msg-${activeClassId}-${activeSubject.subject_id}`}
                  onRetry={() => void loadSubjectData()}
                >
                  <Suspense fallback={<PageSkeleton />}>
                    <ControlledChatPanel
                      mode="staff"
                      profile={profile}
                      classId={activeClassId}
                      classNameAr={activeClassName}
                      subjects={classSubjects}
                      initialSubjectId={activeSubject.subject_id}
                      students={activeStudentsList}
                    />
                  </Suspense>
                </LazyErrorBoundary>
              ) : (
                renderMissingSubjectCard('الرسائل والمجموعات')
              ))}

            {/* ==================== TAB 6: SUPERVISOR / ADMIN DRAWER ==================== */}
            {tab === 'admin' && isSupervisorOrAdmin && (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2 lg:hidden">
                  <Button size="sm" variant="outline" onClick={() => setTab('content')}>
                    <BookOpen className="h-4 w-4 text-[var(--g)]" />
                    <span>إدارة الدروس والبنك والامتحانات</span>
                  </Button>
                  <Button size="sm" variant="gold" onClick={() => setTab('remind')}>
                    <HeartHandshake className="h-4 w-4" />
                    <span>ذكّر إخوانك</span>
                  </Button>
                </div>
                <LazyErrorBoundary sectionLabel="لوحة الإدارة" resetKey="admin-drawer">
                  <Suspense fallback={<PageSkeleton />}>
                    <AdminSupervisorDrawer
                      profile={profile}
                      classes={classes}
                      subjects={subjects}
                      analyticsData={analyticsData}
                      onRefreshAll={() => {
                        void loadScope(true);
                        void loadSubjectData();
                      }}
                    />
                  </Suspense>
                </LazyErrorBoundary>
              </div>
            )}

            {/* ==================== TAB 7: REMIND BROTHERS (SUPERVISOR / ADMIN) ==================== */}
            {tab === 'remind' && isSupervisorOrAdmin && (
              <div className="space-y-3">
                <Button size="sm" variant="outline" onClick={() => setTab('home')}>
                  العودة للرئيسية
                </Button>
                <LazyErrorBoundary sectionLabel="تذكير الإخوة" resetKey={`remind-${activeClassId}`}>
                  <Suspense fallback={<PageSkeleton />}>
                    <RemindBrothersPanel
                      classId={activeClassId}
                      classNameAr={activeClassName}
                      roster={activeStudentsList.map((s) => ({
                        seat: s.seat,
                        name: s.name,
                        phone: s.phone,
                        class_id: s.class_id,
                      }))}
                      subjects={classSubjects}
                      actorSeat={null}
                    />
                  </Suspense>
                </LazyErrorBoundary>
              </div>
            )}
          </BlurFade>
        )}
      </main>

      {/* Fixed Safe-Area Mobile Bottom Navigation Bar (Strictly MAX 5 Tabs — hidden on lg: desktop) */}
      <nav
        aria-label="التنقل الرئيسي للمعلم والمشرف"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur-md safe-bottom no-print lg:hidden"
      >
        <div className="mx-auto grid max-w-5xl grid-cols-5">
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const active =
              tab === item.id ||
              (item.id === 'admin' && (tab === 'content' || tab === 'remind'));
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative flex min-h-[60px] flex-col items-center justify-center gap-1 px-1 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  active ? 'text-[var(--g)]' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <span
                  className={`relative flex h-7 w-12 items-center justify-center rounded-full transition-colors ${
                    active ? 'bg-[var(--g)]/15' : ''
                  }`}
                >
                  <Icon className="h-5 w-5" strokeWidth={1.9} />
                  {item.badge ? (
                    <span
                      dir="ltr"
                      className="absolute -top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--no)] px-1 text-[10px] font-bold text-white tabular-nums"
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </span>
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Class & Subject Switcher Sheet */}
      <Dialog open={switcherOpen} onOpenChange={setSwitcherOpen}>
        <DialogContent sheet title="التبديل بين الفرق والمواد" description="اختر الفرقة والمادة النشطة">
          <div className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {classes
                .filter((c) => subjects.some((s) => s.class_id === c.class_id))
                .map((c) => (
                  <Button
                    key={c.class_id}
                    size="sm"
                    variant={activeClassId === c.class_id ? 'default' : 'outline'}
                    onClick={() => {
                      setActiveClassId(c.class_id);
                      const first = subjects.find((s) => s.class_id === c.class_id);
                      if (first) setActiveSubjectId(first.subject_id);
                    }}
                  >
                    {c.name}
                  </Button>
                ))}
            </div>

            <div className="space-y-2">
              {classSubjects.map((sub) => (
                <button
                  key={sub.subject_id}
                  type="button"
                  onClick={() => {
                    setActiveSubjectId(sub.subject_id);
                    setSwitcherOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-2xl border p-3.5 text-right cursor-pointer ${
                    sub.subject_id === activeSubject?.subject_id
                      ? 'border-[var(--g)] bg-[var(--g)]/10 font-bold'
                      : 'border-border bg-card hover:bg-muted/60'
                  }`}
                >
                  <div>
                    <div className="font-heading text-sm font-bold">{sub.name}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {sub.kind} • الفصل {sub.term} {sub.is_active ? '' : '• غير مفعّلة'}
                    </div>
                  </div>
                  {sub.subject_id === activeSubject?.subject_id && <Badge variant="solid">الحالية</Badge>}
                </button>
              ))}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Single Student Add Modal */}
      <Dialog open={addStudentOpen} onOpenChange={setAddStudentOpen}>
        <DialogContent sheet title={`إضافة طالب جديد — ${activeClassName}`}>
          <form onSubmit={handleAddStudent} className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">الاسم الكامل</label>
              <Input value={newStName} onChange={(e) => setNewStName(e.target.value)} placeholder="مثال: محمد أحمد علي" required />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">رقم الهاتف (واتساب)</label>
              <Input type="tel" dir="ltr" className="text-right tabular-nums" value={newStPhone} onChange={(e) => setNewStPhone(e.target.value)} placeholder="010... أو +2010... أو +966..." required />
            </div>
            <div className="space-y-1">
              <label className="flex items-center justify-between text-xs font-semibold">
                <span>البريد الإلكتروني</span>
                <span className="font-normal text-muted-foreground">(اختياري — لاستلام بيانات الدخول تلقائياً)</span>
              </label>
              <Input
                type="email"
                dir="ltr"
                className="text-right"
                value={newStEmail}
                onChange={(e) => {
                  setNewStEmail(e.target.value);
                  if (newStEmailErr) setNewStEmailErr('');
                }}
                onBlur={() => {
                  if (newStEmail.trim() && !isValidOptionalEmail(newStEmail)) {
                    setNewStEmailErr('يرجى إدخال بريد إلكتروني صحيح أو تركه فارغاً');
                  }
                }}
                aria-invalid={Boolean(newStEmailErr)}
                placeholder="student@example.com"
              />
              {newStEmailErr && <p className="text-xs font-medium text-[var(--no)]">{newStEmailErr}</p>}
            </div>
            <Button type="submit" size="lg" className="w-full" disabled={savingForm}>
              {savingForm ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
              <span>إضافة وتوليد رقم الجلوس والرقم السري</span>
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Bulk Student Add Modal */}
      <Dialog open={bulkOpen} onOpenChange={(v) => { setBulkOpen(v); if (!v) setBulkResult(null); }}>
        <DialogContent sheet title={`إضافة مجموعة طلاب — ${activeClassName}`} className="max-w-xl">
          {bulkResult ? (
            <div className="space-y-3 text-xs">
              <Badge variant="success">تمت إضافة {bulkResult.added.length} طالباً</Badge>
              {bulkResult.added.map((a) => (
                <div key={a.seat} className="flex items-center justify-between rounded-xl border border-border p-2.5">
                  <div>
                    <span className="font-bold">{a.name}</span>
                    <div className="text-muted-foreground tabular-nums">
                      جلوس: {a.seat} • سري: {a.plain_pin}
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void openExternalUrl(
                        waLink(a.phone, buildWaMessage('login', { name: a.name, seat: a.seat, pin: a.plain_pin }))
                      )
                    }
                  >
                    واتساب
                  </Button>
                </div>
              ))}
              {bulkResult.skipped.length > 0 && (
                <div className="rounded-xl bg-[var(--nobg)] p-2.5 text-[var(--no)]">
                  تم تخطي {bulkResult.skipped.length} سطراً (مكرر أو بيانات ناقصة).
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                اكتب كل طالب في سطر: <strong>الاسم الكامل ، رقم الهاتف</strong> (مثال: أحمد علي محمود، 01012345678)
              </p>
              <Textarea
                rows={6}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={'أحمد علي محمود، 01012345678\nعمر خالد حسن، 01123456789'}
              />
              <div className="text-xs font-semibold text-[var(--g)]">
                جاهز للإضافة: {parsedBulkLines.filter((l) => l.ok).length} من {parsedBulkLines.length}
              </div>
              <Button className="w-full" disabled={savingForm} onClick={() => void handleBulkSubmit()}>
                إضافة الطلاب الجاهزين
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Student Profile Sheet */}
      <Dialog open={Boolean(selectedStudent)} onOpenChange={(v) => !v && setSelectedStudent(null)}>
        <DialogContent sheet title={selectedStudent ? `${selectedStudent.name} (#${selectedStudent.seat})` : ''}>
          {selectedStudent && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2 rounded-2xl bg-muted/50 p-3">
                <div>الهاتف: <strong dir="ltr" className="inline-block tabular-nums">{selectedStudent.phone || '—'}</strong></div>
                <div>آخر دخول: <strong>{relDays(selectedStudent.last_login_at)}</strong></div>
                <div>مرات الدخول: <strong>{selectedStudent.login_count}</strong></div>
                <div>الحالة: <strong>{selectedStudent.is_active ? 'نشط' : 'موقوف'}</strong></div>
                <div className="col-span-2">
                  البريد الإلكتروني:{' '}
                  <strong dir="ltr" className="inline-block">
                    {selectedStudent.email || '—'}
                  </strong>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {isSupervisorOrAdmin && (
                  <Button
                    size="sm"
                    variant={selectedStudent.is_coordinator ? 'gold' : 'outline'}
                    onClick={() => void handleToggleCoordinator(selectedStudent)}
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>{selectedStudent.is_coordinator ? 'إلغاء منسّق الدفعة' : 'تعيين منسّق الدفعة'}</span>
                  </Button>
                )}
                {isSupervisorOrAdmin && (
                  <Button
                    size="sm"
                    variant="gold"
                    onClick={async () => {
                      const res = await callStaffAction<{
                        seat?: number;
                        name?: string;
                        phone?: string;
                        email?: string;
                        plain_pin?: string;
                        email_sent?: boolean;
                        email_address?: string | null;
                        email_reason?: string | null;
                      }>({
                        action: 'reset_student_pin',
                        seat: selectedStudent.seat,
                      });
                      if (!res.ok || !res.plain_pin) {
                        toast.error(res.msg || 'تعذّرت إعادة تعيين الرقم السري');
                        return;
                      }
                      const target = selectedStudent;
                      setSelectedStudent(null);
                      setCredModalReopenAdd(false);
                      setCredentialsModal({
                        title: 'تم توليد رقم سري جديد للطالب',
                        accountType: 'student',
                        name: res.name || target.name,
                        phone: res.phone || target.phone,
                        email: res.email_address || res.email || target.email || null,
                        emailSent: Boolean(res.email_sent),
                        emailReason: res.email_reason || null,
                        code: String(res.seat || target.seat),
                        pin: res.plain_pin,
                      });
                    }}
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    <span>إعادة تعيين الرقم السري</span>
                  </Button>
                )}

                <Button
                  size="sm"
                  variant={selectedStudent.is_active ? 'destructive' : 'default'}
                  onClick={async () => {
                    const res = await callStaffAction({
                      action: 'update_student',
                      seat: selectedStudent.seat,
                      is_active: !selectedStudent.is_active,
                    });
                    if (res.ok) {
                      toast.success(selectedStudent.is_active ? 'تم إيقاف الطالب فوراً' : 'تم تفعيل الطالب');
                      setSelectedStudent(null);
                      void loadScope();
                    }
                  }}
                >
                  {selectedStudent.is_active ? 'إيقاف الحساب فوراً' : 'إعادة تفعيل'}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* WhatsApp Sequential Queue Modal */}
      <Dialog open={waQueue.length > 0} onOpenChange={(v) => !v && setWaQueue([])}>
        <DialogContent sheet title={`مرسل واتساب المدمج (${waQueueIdx + 1} من ${waQueue.length})`}>
          {waQueue[waQueueIdx] && (
            <div className="space-y-3 text-xs">
              <div className="font-heading text-sm font-bold">{waQueue[waQueueIdx].name}</div>
              <div className="rounded-xl bg-muted p-3 whitespace-pre-wrap leading-relaxed">
                {waQueue[waQueueIdx].text}
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  className="flex-1"
                  onClick={() => {
                    const item = waQueue[waQueueIdx];
                    if (item) {
                      void openExternalUrl(waLink(item.phone, item.text));
                    }
                    if (waQueueIdx + 1 < waQueue.length) setWaQueueIdx((i) => i + 1);
                    else setWaQueue([]);
                  }}
                >
                  فتح واتساب والانتقال للتالي
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    if (waQueueIdx + 1 < waQueue.length) setWaQueueIdx((i) => i + 1);
                    else setWaQueue([]);
                  }}
                >
                  تخطي
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Protected Credentials Modal (Add Student & Reset Student PIN) */}
      <CredentialsModal
        credentials={credentialsModal}
        onClose={() => {
          setCredentialsModal(null);
          setCredModalReopenAdd(false);
        }}
        secondaryActionLabel={credModalReopenAdd ? 'إضافة طالب آخر' : undefined}
        onSecondaryAction={
          credModalReopenAdd
            ? () => {
                setCredentialsModal(null);
                setCredModalReopenAdd(false);
                setAddStudentOpen(true);
              }
            : undefined
        }
      />

      {/* Realtime Notifications Sheet */}
      <NotificationsSheet
        open={notifsOpen}
        onOpenChange={setNotifsOpen}
        notifications={notifications}
        onMarkAllRead={async () => {
          setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
          if (profile.teacher_id) {
            await supabase
              .from('notifications')
              .update({ is_read: true })
              .eq('recipient_type', 'staff')
              .eq('recipient_id', profile.teacher_id);
          }
        }}
        onSelectNotification={(n) => {
          if (n.target_tab === 'admin-requests' && isSupervisorOrAdmin) setTab('admin');
        }}
      />
    </div>
  );
}
