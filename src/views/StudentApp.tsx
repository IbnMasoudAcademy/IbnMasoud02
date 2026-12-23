import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Bookmark,
  Brain,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  ClipboardCheck,
  FileText,
  Flame,
  GitFork,
  Home,
  Lock,
  MessageSquare,
  NotebookPen,
  Play,
  Sparkles,
  Star,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { toast } from 'sonner';
import { callSubmitExam, supabase } from '@/lib/supabase';
import {
  fetchStudentSubjectQuestions,
  filterQuestionsByUnlockedLessons,
} from '@/lib/questionQueries';
import { openExternalUrl } from '@/lib/nativeLinks';
import {
  isDailyStudyReminderEnabled,
  scheduleExamReminderNotification,
  toggleDailyStudyReminder,
  useAndroidBackHandler,
} from '@/lib/nativeAndroid';
import {
  getLastStudyLocation,
  saveLastStudyLocation,
  type LastStudyLocation,
} from '@/lib/offlineSession';
import { useAppResume } from '@/lib/useAppResume';
import {
  fetchInteractivePack,
  filterInteractiveUnitsByUnlockedLessons,
  getLessonCompletedSteps,
  markLessonStepDone,
  type InteractiveLessonPack,
  type LessonStepKey,
} from '@/lib/interactiveLessons';
import {
  computeStreakWithGrace,
  DEFAULT_DAILY_GOAL,
  getLessonMasteryLevel,
} from '@/lib/studyGoals';
import type {
  AttendanceRecordRow,
  AttendanceSessionRow,
  AuthProfile,
  ChatQuestionDraft,
  ExamAttemptRow,
  ExamRow,
  GlobalBannerRow,
  LeaderboardEntry,
  LessonRow,
  ManualGradeRow,
  MindMapRow,
  NotificationRow,
  QuestionRow,
  StudentLessonNoteRow,
  StudentProgressRow,
  SubjectRow,
} from '@/lib/types';
import {
  buildDailyQueue,
  buildMockExamQuestions,
  computeBadges,
  computeNextSrs,
  questionFreq,
  wpick,
} from '@/lib/scoring';
import {
  buildProgressSyncId,
  enqueueOfflineSync,
  getCachedSubjectBundle,
  listOfflineSyncQueue,
  removeOfflineSyncItems,
  setCachedSubjectBundle,
} from '@/lib/offlineCache';
import {
  firstName,
  formatArDate,
  isLessonUnlockedNow,
  QUESTION_TYPE_AR,
  shuffle,
  splitPipes,
  todayDayNum,
} from '@/lib/utils';
import type { FontSizeKey, ThemeMode } from '@/lib/theme';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/input';
import { PageSkeleton } from '@/components/ui/skeleton';
import { BlurFade } from '@/components/magicui/BlurFade';
import { TopAppBar } from '@/components/shared/TopAppBar';
import { ToolsSheetDialog } from '@/components/shared/ToolsSheetDialog';
import { GlobalBannerBar } from '@/components/shared/GlobalBannerBar';
import { NotificationsSheet } from '@/components/shared/NotificationsSheet';
import { DiagramImage } from '@/components/shared/DiagramImage';
import { MindMapViewer } from '@/components/shared/MindMapViewer';
import { PracticeSession } from './student/PracticeSession';
import { TimedExamRunner } from './student/TimedExamRunner';
import { StudentRecordsView } from './student/StudentRecordsView';

const StudentProgressSheet = lazy(() =>
  import('@/components/student/StudentProgressSheet').then((m) => ({ default: m.StudentProgressSheet }))
);
const InteractiveLessonReader = lazy(() =>
  import('@/components/student/InteractiveLessonReader').then((m) => ({ default: m.InteractiveLessonReader }))
);
const CoordinatorPanel = lazy(() =>
  import('./student/CoordinatorPanel').then((m) => ({ default: m.CoordinatorPanel }))
);
const ControlledChatPanel = lazy(() =>
  import('./shared/ControlledChatPanel').then((m) => ({ default: m.ControlledChatPanel }))
);

type StudentTab = 'home' | 'study' | 'practice' | 'maps' | 'exam' | 'teacher' | 'records' | 'coordinator';

const SHORT_ROUND_SIZE = 10;

interface StudentAppProps {
  profile: AuthProfile;
  isPreview?: boolean;
  previewClassId?: string;
  previewSubjectId?: string;
  onExitPreview?: () => void;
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

function DailyGoalRing({ done, goal }: { done: number; goal: number }) {
  const safeGoal = Math.max(1, goal);
  const ratio = Math.min(1, done / safeGoal);
  const r = 15;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - ratio);
  const completed = done >= safeGoal;

  return (
    <div className="flex items-center gap-2" title={`الهدف اليومي: ${done} من ${safeGoal}`}>
      <svg width="38" height="38" viewBox="0 0 38 38" className="shrink-0 -rotate-90" aria-hidden="true">
        <circle
          cx="19"
          cy="19"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="3.5"
          className="text-muted"
        />
        <circle
          cx="19"
          cy="19"
          r={r}
          fill="none"
          stroke={completed ? 'var(--ok)' : 'var(--g)'}
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={dashOffset}
          className="transition-all duration-300"
        />
      </svg>
      <div className="leading-tight">
        <div dir="ltr" className="text-xs font-extrabold tabular-nums text-foreground">
          {done}/{safeGoal}
        </div>
        <div className="text-[10px] text-muted-foreground">هدف اليوم</div>
      </div>
    </div>
  );
}

export function StudentApp({
  profile,
  isPreview = false,
  previewClassId,
  previewSubjectId,
  onExitPreview,
  theme,
  onToggleTheme,
  fontSize,
  onCycleFontSize,
  showTashkeel = true,
  dailyGoal = DEFAULT_DAILY_GOAL,
  onOpenSettings,
  onLogout,
  onTimedExamActiveChange,
  onPracticeActiveChange,
  onHomeScreenChange,
}: StudentAppProps) {
  const effectiveClassId = previewClassId || profile.class_id || 'prep';
  const seat = profile.seat || 0;

  const [tab, setTab] = useState<StudentTab>('home');
  const [loadingBoot, setLoadingBoot] = useState(true);

  // Core data
  const [classNameAr, setClassNameAr] = useState('الفرقة الدراسية');
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [classLessons, setClassLessons] = useState<LessonRow[]>([]);
  const [subjectMasterySummary, setSubjectMasterySummary] = useState<Map<string, number>>(() => new Map());
  const [isCoordinator, setIsCoordinator] = useState<boolean>(Boolean(profile.is_coordinator));
  const [chatMutedUntil, setChatMutedUntil] = useState<string | null>(null);
  const [chatQuestionDraft, setChatQuestionDraft] = useState<ChatQuestionDraft | null>(null);
  const [activeSubjectId, setActiveSubjectId] = useState<string>(previewSubjectId || '');
  const [switcherOpen, setSwitcherOpen] = useState(false);

  // Active subject bundle (strictly per-subject lazy fetch!)
  const [lessons, setLessons] = useState<LessonRow[]>([]);
  const [questions, setQuestions] = useState<QuestionRow[]>([]);
  const [mindMaps, setMindMaps] = useState<MindMapRow[]>([]);
  const [interactivePack, setInteractivePack] = useState<InteractiveLessonPack | null>(null);

  // Student personal state
  const [progressMap, setProgressMap] = useState<Map<string, StudentProgressRow>>(() => new Map());
  const [studyDays, setStudyDays] = useState<Map<number, number>>(() => new Map());
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(() => new Set());
  const [notesMap, setNotesMap] = useState<Map<string, StudentLessonNoteRow>>(() => new Map());

  // Exams, attendance, notifications, banners, leaderboard
  const [exams, setExams] = useState<ExamRow[]>([]);
  const [attempts, setAttempts] = useState<ExamAttemptRow[]>([]);
  const [sessions, setSessions] = useState<AttendanceSessionRow[]>([]);
  const [attRecords, setAttRecords] = useState<AttendanceRecordRow[]>([]);
  const [manualGrades, setManualGrades] = useState<ManualGradeRow[]>([]);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [banners, setBanners] = useState<GlobalBannerRow[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);

  // UI sub-states
  const [notifsOpen, setNotifsOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [progressSheetOpen, setProgressSheetOpen] = useState(false);
  const [weeklyPlanOpen, setWeeklyPlanOpen] = useState(false);
  const [lockedSectionOpen, setLockedSectionOpen] = useState(false);
  const [showAllPracticeLessons, setShowAllPracticeLessons] = useState(false);
  const [otherModesOpen, setOtherModesOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const [lessonStep, setLessonStep] = useState<LessonStepKey>('book');
  const [lessonNotesOpen, setLessonNotesOpen] = useState(false);
  const [lessonQaOpen, setLessonQaOpen] = useState(false);
  const [lessonStepsDone, setLessonStepsDone] = useState<Set<LessonStepKey>>(() => new Set());

  const [lastStudyLoc, setLastStudyLoc] = useState<LastStudyLocation | null>(() =>
    getLastStudyLocation(seat)
  );
  const [selectedLessonNo, setSelectedLessonNo] = useState<number | null>(null);
  const pendingResumeLessonRef = useRef<number | null>(null);
  const [selectedMapId, setSelectedMapId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [activePractice, setActivePractice] = useState<{
    sessionId: number;
    title: string;
    items: QuestionRow[];
  } | null>(null);
  const practiceSessionSeqRef = useRef(1);
  const startPracticeSession = useCallback((title: string, items: QuestionRow[]) => {
    practiceSessionSeqRef.current += 1;
    setActivePractice({ sessionId: practiceSessionSeqRef.current, title, items });
  }, []);
  const [activeTimedExam, setActiveTimedExam] = useState<ExamRow | null>(null);
  const [reviewExamData, setReviewExamData] = useState<{
    exam: ExamRow;
    attempt: ExamAttemptRow | null;
    items: QuestionRow[];
  } | null>(null);
  const [customLessons, setCustomLessons] = useState<Set<number>>(() => new Set());
  const [customCount, setCustomCount] = useState(10);
  const [syncState, setSyncState] = useState<'saved' | 'pending' | 'offline'>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'saved'
  );
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [rtReconnectKey, setRtReconnectKey] = useState(0);
  const [dailyReminderOn, setDailyReminderOn] = useState<boolean>(() => isDailyStudyReminderEnabled());
  const examBackTapRef = useRef(0);

  // Sync Exam, Practice Focus Mode & Home visibility back to App.tsx (for OTA guard)
  useEffect(() => {
    const active = Boolean(activeTimedExam);
    onTimedExamActiveChange?.(active);
    return () => {
      onTimedExamActiveChange?.(false);
    };
  }, [activeTimedExam, onTimedExamActiveChange]);

  useEffect(() => {
    const active = Boolean(activePractice);
    onPracticeActiveChange?.(active);
    return () => {
      onPracticeActiveChange?.(false);
    };
  }, [activePractice, onPracticeActiveChange]);

  useEffect(() => {
    onHomeScreenChange?.(tab === 'home' && !activePractice && !activeTimedExam && !reviewExamData);
  }, [tab, activePractice, activeTimedExam, reviewExamData, onHomeScreenChange]);

  const activeSubject = useMemo(
    () => subjects.find((s) => s.subject_id === activeSubjectId) || subjects[0] || null,
    [subjects, activeSubjectId]
  );

  // Flush offline queue automatically when online
  const flushOfflineQueue = useCallback(async () => {
    if (isPreview || !seat || !navigator.onLine) return;
    const queued = await listOfflineSyncQueue();
    setPendingSyncCount(queued.length);
    if (queued.length === 0) {
      setSyncState('saved');
      return;
    }
    setSyncState('pending');
    const flushedIds: string[] = [];
    for (const item of queued) {
      try {
        if (item.kind === 'progress') {
          const { error } = await supabase.from('student_progress').upsert(item.payload, {
            onConflict: 'seat,question_id',
          });
          if (!error) flushedIds.push(item.id);
        } else if (item.kind === 'study_day') {
          const { error } = await supabase.from('student_study_days').upsert(item.payload, {
            onConflict: 'seat,day_num',
          });
          if (!error) flushedIds.push(item.id);
        } else if (item.kind === 'note') {
          const { error } = await supabase.from('student_lesson_notes').upsert(item.payload, {
            onConflict: 'seat,subject_id,lesson_no',
          });
          if (!error) flushedIds.push(item.id);
        }
      } catch {
        setSyncState('offline');
        break;
      }
    }
    if (flushedIds.length > 0) {
      await removeOfflineSyncItems(flushedIds);
    }
    const remaining = await listOfflineSyncQueue();
    setPendingSyncCount(remaining.length);
    setSyncState(remaining.length === 0 ? 'saved' : 'pending');
  }, [isPreview, seat]);

  useEffect(() => {
    const onOnline = () => {
      setSyncState('pending');
      void flushOfflineQueue();
    };
    const onOffline = () => setSyncState('offline');
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [flushOfflineQueue]);

  // 1) Initial Boot Fetch
  const loadBoot = useCallback(async () => {
    setLoadingBoot(true);

    const bootMetaKey = `ims_v4_boot_meta_${effectiveClassId}`;
    let cachedSubList: SubjectRow[] = [];
    try {
      const rawMeta = localStorage.getItem(bootMetaKey);
      if (rawMeta) {
        const parsed = JSON.parse(rawMeta) as { classNameAr?: string; subjects?: SubjectRow[] };
        if (parsed?.classNameAr) setClassNameAr(parsed.classNameAr);
        if (Array.isArray(parsed?.subjects) && parsed.subjects.length > 0) {
          cachedSubList = parsed.subjects;
          setSubjects(cachedSubList);
        }
      }
    } catch {
      // ignore corrupted local cache
    }

    try {
      if (cachedSubList.length > 0 && typeof navigator !== 'undefined' && !navigator.onLine) {
        const savedSub = previewSubjectId || localStorage.getItem(`ims_v4_subj_${effectiveClassId}`) || '';
        const fallbackSub =
          cachedSubList.find((s) => s.subject_id === savedSub)?.subject_id ||
          cachedSubList[0]?.subject_id ||
          savedSub;
        if (fallbackSub) setActiveSubjectId(fallbackSub);
        return;
      }

      const [clsRes, subRes, banRes, notifRes, examRes] = await Promise.all([
        supabase.from('classes').select('name').eq('class_id', effectiveClassId).maybeSingle(),
        supabase
          .from('subjects')
          .select('*')
          .eq('class_id', effectiveClassId)
          .eq('is_active', true)
          .order('sort_order'),
        supabase.from('global_banners').select('*').eq('is_active', true).order('created_at', { ascending: false }),
        supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(40),
        supabase
          .from('exams')
          .select('*')
          .eq('class_id', effectiveClassId)
          .eq('is_active', true)
          .eq('is_deleted', false)
          .order('created_at', { ascending: false }),
      ]);

      const resolvedClassName = clsRes.data?.name || '';
      if (resolvedClassName) setClassNameAr(resolvedClassName);
      const liveSubList = (subRes.data || []) as SubjectRow[];
      const subList = liveSubList.length > 0 ? liveSubList : cachedSubList;
      setSubjects(subList);
      if (liveSubList.length > 0) {
        try {
          localStorage.setItem(
            bootMetaKey,
            JSON.stringify({ classNameAr: resolvedClassName || classNameAr, subjects: liveSubList })
          );
        } catch {
          // ignore
        }
      }
      setBanners((banRes.data || []) as GlobalBannerRow[]);
      setNotifications((notifRes.data || []) as NotificationRow[]);
      setExams((examRes.data || []) as ExamRow[]);

      if (liveSubList.length > 0) {
        const { data: allLes } = await supabase
          .from('lessons')
          .select('*')
          .in(
            'subject_id',
            liveSubList.map((s) => s.subject_id)
          )
          .order('lesson_no');
        if (allLes) setClassLessons(allLes as LessonRow[]);
      }

      if (!isPreview && seat) {
        const [selfRes, attSesRes, attRecRes, gradeRes, attmpRes, daysRes, bmRes, allProgRes] = await Promise.all([
          supabase.from('students').select('is_coordinator, chat_muted_until').eq('seat', seat).maybeSingle(),
          supabase.from('attendance_sessions').select('*').eq('class_id', effectiveClassId).order('session_date', { ascending: false }),
          supabase.from('attendance_records').select('*').eq('seat', seat),
          supabase.from('manual_grades').select('*').eq('seat', seat).order('grade_date', { ascending: false }),
          supabase.from('exam_attempts').select('*').eq('seat', seat).eq('is_preview', false),
          supabase.from('student_study_days').select('*').eq('seat', seat),
          supabase.from('student_bookmarks').select('question_id').eq('seat', seat),
          supabase.from('student_progress').select('subject_id, box').eq('seat', seat),
        ]);
        if (selfRes.data) {
          setIsCoordinator(Boolean(selfRes.data.is_coordinator));
          setChatMutedUntil(selfRes.data.chat_muted_until || null);
        }
        setSessions((attSesRes.data || []) as AttendanceSessionRow[]);
        setAttRecords((attRecRes.data || []) as AttendanceRecordRow[]);
        setManualGrades((gradeRes.data || []) as ManualGradeRow[]);
        setAttempts((attmpRes.data || []) as ExamAttemptRow[]);
        const dMap = new Map<number, number>();
        (daysRes.data || []).forEach((d: { day_num: number; answers_count: number }) =>
          dMap.set(d.day_num, d.answers_count)
        );
        setStudyDays(dMap);
        setBookmarkedIds(new Set((bmRes.data || []).map((b: { question_id: string }) => b.question_id)));

        // Compute lightweight per-subject mastery % for the Subject Switcher
        const agg = new Map<string, { sum: number; count: number }>();
        ((allProgRes.data || []) as { subject_id: string; box: number }[]).forEach((row) => {
          const cur = agg.get(row.subject_id) || { sum: 0, count: 0 };
          cur.sum += (Number(row.box) || 0) / 5;
          cur.count += 1;
          agg.set(row.subject_id, cur);
        });
        const pctMap = new Map<string, number>();
        agg.forEach((v, k) => {
          pctMap.set(k, v.count > 0 ? Math.round((v.sum / v.count) * 100) : 0);
        });
        setSubjectMasterySummary(pctMap);
      }

      const savedSub = previewSubjectId || localStorage.getItem(`ims_v4_subj_${effectiveClassId}`) || '';
      const validSub =
        subList.find((s) => s.subject_id === savedSub)?.subject_id ||
        subList[0]?.subject_id ||
        savedSub;
      setActiveSubjectId(validSub);
    } catch {
      const savedSub = previewSubjectId || localStorage.getItem(`ims_v4_subj_${effectiveClassId}`) || '';
      const fallbackSub =
        cachedSubList.find((s) => s.subject_id === savedSub)?.subject_id ||
        cachedSubList[0]?.subject_id ||
        savedSub;
      if (fallbackSub) setActiveSubjectId(fallbackSub);
      toast.error('تعذّر الاتصال — تم تحميل النسخة المحفوظة محلياً');
    } finally {
      setLoadingBoot(false);
    }
  }, [effectiveClassId, isPreview, previewSubjectId, seat]);

  useEffect(() => {
    void loadBoot();
  }, [loadBoot]);

  // 2) Lazy-Load Active Subject Bundle ONLY (strictly unlocked lessons!)
  const loadSubjectBundle = useCallback(
    async (subjId: string) => {
      if (!subjId) return;
      setSelectedLessonNo(null);
      setSelectedMapId(null);
      setCustomLessons(new Set());
      setInteractivePack(null);

      const cached = await getCachedSubjectBundle(subjId);
      if (cached) {
        const cachedUnlocked = cached.lessons.filter(isLessonUnlockedNow).map((l) => l.lesson_no);
        setLessons(cached.lessons);
        setQuestions(filterQuestionsByUnlockedLessons(cached.questions, cachedUnlocked));
        setMindMaps(cached.mindMaps);
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          return;
        }
      }

      try {
        const [lesRes, mapRes] = await Promise.all([
          supabase.from('lessons').select('*').eq('subject_id', subjId).order('lesson_no'),
          supabase.from('mind_maps').select('*').eq('subject_id', subjId).order('lesson_no'),
        ]);
        if (lesRes.error) throw lesRes.error;
        if (mapRes.error) throw mapRes.error;

        const lesList = (lesRes.data || []) as LessonRow[];
        if (lesList.length === 0 && cached && cached.lessons.length > 0) {
          const { data: sesCheck } = await supabase.auth.getSession();
          if (!sesCheck.session) {
            return;
          }
        }
        const mapList = (mapRes.data || []) as MindMapRow[];
        const unlockedNos = lesList.filter(isLessonUnlockedNow).map((l) => l.lesson_no);
        const qList = await fetchStudentSubjectQuestions(subjId, unlockedNos);

        setLessons(lesList);
        setMindMaps(mapList);
        setQuestions(qList);
        if (pendingResumeLessonRef.current !== null) {
          const wanted = pendingResumeLessonRef.current;
          pendingResumeLessonRef.current = null;
          if (unlockedNos.includes(wanted)) {
            setSelectedLessonNo(wanted);
          }
        }
        void setCachedSubjectBundle({
          subjectId: subjId,
          cachedAt: Date.now(),
          lessons: lesList,
          questions: qList,
          mindMaps: mapList,
        });

        if (!isPreview && seat) {
          const [progRes, noteRes, lbRes] = await Promise.all([
            supabase.from('student_progress').select('*').eq('seat', seat).eq('subject_id', subjId),
            supabase.from('student_lesson_notes').select('*').eq('seat', seat).eq('subject_id', subjId),
            supabase.rpc('get_class_leaderboard', { p_class_id: effectiveClassId, p_subject_id: subjId }),
          ]);
          const pMap = new Map<string, StudentProgressRow>();
          (progRes.data || []).forEach((p) => pMap.set(p.question_id, p as StudentProgressRow));
          setProgressMap(pMap);

          const nMap = new Map<string, StudentLessonNoteRow>();
          (noteRes.data || []).forEach((n) =>
            nMap.set(`${n.subject_id}:${n.lesson_no}`, n as StudentLessonNoteRow)
          );
          setNotesMap(nMap);

          if (Array.isArray(lbRes.data)) setLeaderboard(lbRes.data as LeaderboardEntry[]);
        }
      } catch {
        if (!cached) toast.error('تعذّر تحميل محتوى المادة');
      }
    },
    [effectiveClassId, isPreview, seat]
  );

  useEffect(() => {
    if (activeSubjectId) {
      try {
        localStorage.setItem(`ims_v4_subj_${effectiveClassId}`, activeSubjectId);
      } catch {
        // ignore
      }
      void loadSubjectBundle(activeSubjectId);
    }
  }, [activeSubjectId, effectiveClassId, loadSubjectBundle]);

  // Lazy-load optional Interactive Book Pack (IndexedDB offline-first) for active subject
  useEffect(() => {
    if (!activeSubject) {
      setInteractivePack(null);
      return;
    }
    let cancelled = false;
    void fetchInteractivePack(activeSubject).then((pack) => {
      if (!cancelled) setInteractivePack(pack);
    });
    return () => {
      cancelled = true;
    };
  }, [activeSubject]);

  // 3) Supabase Realtime Subscriptions
  useEffect(() => {
    const channel = supabase
      .channel(`ims_student_${effectiveClassId}_${seat}_${rtReconnectKey}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, (payload) => {
        const n = payload.new as NotificationRow;
        if (
          n.recipient_type === 'all' ||
          (n.recipient_type === 'class' && n.recipient_id === effectiveClassId) ||
          (n.recipient_type === 'student' && n.recipient_id === String(seat))
        ) {
          setNotifications((prev) => (prev.some((x) => x.id === n.id) ? prev : [n, ...prev]));
          toast.info(n.title, { description: n.body });
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'global_banners' }, () => {
        supabase
          .from('global_banners')
          .select('*')
          .eq('is_active', true)
          .order('created_at', { ascending: false })
          .then(({ data }) => {
            if (data) setBanners(data as GlobalBannerRow[]);
          });
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [effectiveClassId, seat, rtReconnectKey]);

  // 4) Auto-resync on resume
  useAppResume(
    useCallback(async () => {
      setRtReconnectKey((k) => k + 1);
      await flushOfflineQueue();
      const { data: missedNotifs } = await supabase
        .from('notifications')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(30);
      if (missedNotifs) setNotifications(missedNotifs as NotificationRow[]);
      if (activeSubjectId) {
        await loadSubjectBundle(activeSubjectId);
      }
    }, [activeSubjectId, flushOfflineQueue, loadSubjectBundle]),
    !activeTimedExam
  );

  // 5) Android Hardware Back Button hierarchy
  useAndroidBackHandler(
    useCallback(() => {
      if (activeTimedExam) {
        const now = Date.now();
        if (now - examBackTapRef.current <= 2000) {
          examBackTapRef.current = 0;
          setActiveTimedExam(null);
          toast.info('تم الخروج مؤقتاً — إجاباتك محفوظة محلياً');
        } else {
          examBackTapRef.current = now;
          toast.warning('يوجد امتحان مؤقت جارٍ — اضغط رجوع مجدداً خلال ثانيتين للخروج');
        }
        return true;
      }
      if (reviewExamData) {
        setReviewExamData(null);
        return true;
      }
      if (activePractice) {
        setActivePractice(null);
        return true;
      }
      if (selectedLessonNo !== null) {
        setSelectedLessonNo(null);
        return true;
      }
      if (selectedMapId !== null) {
        setSelectedMapId(null);
        return true;
      }
      if (tab !== 'home') {
        setTab('home');
        return true;
      }
      if (isPreview && onExitPreview) {
        onExitPreview();
        return true;
      }
      return false;
    }, [activePractice, activeTimedExam, isPreview, onExitPreview, reviewExamData, selectedLessonNo, selectedMapId, tab])
  );

  // STRICT lesson-by-lesson isolation
  const unlockedLessons = useMemo(() => lessons.filter(isLessonUnlockedNow), [lessons]);
  const lockedLessons = useMemo(() => lessons.filter((l) => !isLessonUnlockedNow(l)), [lessons]);
  const unlockedLessonSet = useMemo(() => new Set(unlockedLessons.map((l) => l.lesson_no)), [unlockedLessons]);

  const studyItems = useMemo(
    () => filterQuestionsByUnlockedLessons(questions, unlockedLessonSet),
    [questions, unlockedLessonSet]
  );

  const unlockedMindMaps = useMemo(
    () => mindMaps.filter((m) => !m.lesson_no || unlockedLessonSet.has(m.lesson_no)),
    [mindMaps, unlockedLessonSet]
  );

  const unlockedBookUnits = useMemo(
    () => filterInteractiveUnitsByUnlockedLessons(interactivePack, unlockedLessonSet),
    [interactivePack, unlockedLessonSet]
  );

  const openStudyLesson = useCallback(
    (les: LessonRow) => {
      if (!isLessonUnlockedNow(les)) {
        toast.info('هذا الدرس مغلق حالياً حتى يُشرح في الحلقة');
        return;
      }
      setSelectedLessonNo(les.lesson_no);
      setLessonStep('book');
      setLessonNotesOpen(false);
      setLessonQaOpen(false);
      setLessonStepsDone(getLessonCompletedSteps(seat, les.subject_id, les.lesson_no));

      const savedNote = notesMap.get(`${les.subject_id}:${les.lesson_no}`);
      setNoteDraft(savedNote?.content || '');
      if (!isPreview && seat) {
        const subName = activeSubject?.short_name || activeSubject?.name || '';
        saveLastStudyLocation(seat, {
          subjectId: les.subject_id,
          subjectName: subName,
          lessonNo: les.lesson_no,
          lessonName: les.name,
        });
        setLastStudyLoc(getLastStudyLocation(seat));
      }
    },
    [activeSubject?.name, activeSubject?.short_name, isPreview, notesMap, seat]
  );

  const startSingleLessonPractice = useCallback(
    (les: LessonRow) => {
      if (!unlockedLessonSet.has(les.lesson_no)) {
        toast.info('هذا الدرس مغلق حالياً');
        return;
      }
      const lesItems = studyItems.filter((q) => q.lesson_no === les.lesson_no);
      if (lesItems.length === 0) {
        toast.info('لا توجد أسئلة لهذا الدرس حالياً');
        return;
      }
      if (activeSubject) {
        setLessonStepsDone(markLessonStepDone(seat, activeSubject.subject_id, les.lesson_no, 'practice'));
      }
      startPracticeSession(
        `الدرس ${les.lesson_no}: ${les.name}`,
        lesItems
          .slice()
          .sort((a, b) => (progressMap.get(a.id)?.box || 0) - (progressMap.get(b.id)?.box || 0))
      );
    },
    [activeSubject, progressMap, seat, startPracticeSession, studyItems, unlockedLessonSet]
  );

  const masteryByLesson = useMemo(() => {
    return lessons.map((l) => {
      const lItems = studyItems.filter((q) => q.lesson_no === l.lesson_no);
      const pct = lItems.length
        ? Math.round(
            (lItems.reduce((acc, q) => acc + (progressMap.get(q.id)?.box || 0) / 5, 0) / lItems.length) * 100
          )
        : 0;
      return { lessonNo: l.lesson_no, label: `د${l.lesson_no}`, name: l.name, pct, count: lItems.length };
    });
  }, [lessons, progressMap, studyItems]);

  const overallPct = useMemo(() => {
    if (studyItems.length === 0) return 0;
    const sum = studyItems.reduce((acc, q) => acc + (progressMap.get(q.id)?.box || 0) / 5, 0);
    return Math.round((sum / studyItems.length) * 100);
  }, [progressMap, studyItems]);

  const streakInfo = useMemo(() => computeStreakWithGrace(studyDays), [studyDays]);
  const todayAnswers = studyDays.get(todayDayNum()) || 0;

  // Short rounds (7–10 questions default) for daily review & unlocked comprehensive review
  const dailyData = useMemo(
    () => buildDailyQueue(studyItems, progressMap, SHORT_ROUND_SIZE),
    [progressMap, studyItems]
  );

  const attendancePct = useMemo(() => {
    if (sessions.length === 0) return null;
    const present = attRecords.filter((r) => r.status === 'present').length;
    return Math.round((present / sessions.length) * 100);
  }, [attRecords, sessions.length]);

  const badges = useMemo(
    () =>
      computeBadges({
        lessonMasteries: masteryByLesson.map((m) => m.pct / 100),
        streak: streakInfo.streak,
        masteredTraps: studyItems.filter((q) => q.is_trap && (progressMap.get(q.id)?.box || 0) >= 4).length,
        attendancePct,
      }),
    [attendancePct, masteryByLesson, progressMap, streakInfo.streak, studyItems]
  );

  // Handlers
  const handleGradeItem = async (q: QuestionRow, score: number) => {
    const next = computeNextSrs(progressMap.get(q.id), seat, q, score);
    setProgressMap((prev) => new Map(prev).set(q.id, next));
    const t = todayDayNum();
    const nextDayCount = (studyDays.get(t) || 0) + 1;
    setStudyDays((prev) => new Map(prev).set(t, nextDayCount));

    if (isPreview || !seat) return;

    const progPayload = {
      seat: next.seat,
      question_id: next.question_id,
      subject_id: next.subject_id,
      lesson_no: next.lesson_no,
      box: next.box,
      due_day: next.due_day,
      attempts: next.attempts,
      score_sum: next.score_sum,
      last_day: next.last_day,
      last_score: next.last_score,
      updated_at: new Date().toISOString(),
    };
    const dayPayload = {
      seat,
      day_num: t,
      answers_count: nextDayCount,
      updated_at: new Date().toISOString(),
    };

    try {
      if (!navigator.onLine) {
        setSyncState('offline');
        await enqueueOfflineSync({ id: buildProgressSyncId(next), kind: 'progress', payload: progPayload });
        await enqueueOfflineSync({ id: `day:${seat}:${t}`, kind: 'study_day', payload: dayPayload });
        setPendingSyncCount((c) => c + 1);
        return;
      }

      const [pErr, dErr] = await Promise.all([
        supabase.from('student_progress').upsert(progPayload, { onConflict: 'seat,question_id' }),
        supabase.from('student_study_days').upsert(dayPayload, { onConflict: 'seat,day_num' }),
      ]);
      if (pErr.error || dErr.error) {
        await enqueueOfflineSync({ id: buildProgressSyncId(next), kind: 'progress', payload: progPayload });
        await enqueueOfflineSync({ id: `day:${seat}:${t}`, kind: 'study_day', payload: dayPayload });
        setSyncState('pending');
      }
    } catch {
      try {
        await enqueueOfflineSync({ id: buildProgressSyncId(next), kind: 'progress', payload: progPayload });
        await enqueueOfflineSync({ id: `day:${seat}:${t}`, kind: 'study_day', payload: dayPayload });
      } catch {
        // ignore secondary errors
      }
      setSyncState('pending');
    }
  };

  const handleToggleBookmark = async (q: QuestionRow) => {
    const exists = bookmarkedIds.has(q.id);
    const next = new Set(bookmarkedIds);
    if (exists) next.delete(q.id);
    else next.add(q.id);
    setBookmarkedIds(next);

    if (isPreview || !seat) return;
    if (exists) {
      await supabase.from('student_bookmarks').delete().eq('seat', seat).eq('question_id', q.id);
      toast.info('تمت الإزالة من المفضلة');
    } else {
      await supabase.from('student_bookmarks').upsert({ seat, question_id: q.id, subject_id: q.subject_id });
      toast.success('تم الحفظ في المفضلة');
    }
  };

  // Audio UI removed — keep audio_pos_sec intact in DB without changing schema
  const handleSaveLessonNote = async (lessonNo: number, content: string) => {
    if (!activeSubject) return;
    const key = `${activeSubject.subject_id}:${lessonNo}`;
    const existing = notesMap.get(key);
    const row: StudentLessonNoteRow = {
      seat,
      subject_id: activeSubject.subject_id,
      lesson_no: lessonNo,
      content,
      audio_pos_sec: existing?.audio_pos_sec || 0,
      updated_at: new Date().toISOString(),
    };
    setNotesMap((prev) => new Map(prev).set(key, row));
    if (isPreview || !seat) return;

    if (!navigator.onLine) {
      await enqueueOfflineSync({ id: `note:${seat}:${key}`, kind: 'note', payload: row as unknown as Record<string, unknown> });
      toast.info('تم حفظ الملاحظة محلياً');
      return;
    }
    const { error } = await supabase
      .from('student_lesson_notes')
      .upsert(row, { onConflict: 'seat,subject_id,lesson_no' });
    if (!error) {
      toast.success('تم حفظ الملاحظة');
    }
  };

  const handleReviewExam = async (exam: ExamRow) => {
    const res = await callSubmitExam<{ attempt: ExamAttemptRow | null; review_items: QuestionRow[] }>({
      action: 'review',
      exam_id: exam.id,
    });
    if (!res.ok) {
      toast.info(res.msg || 'التصحيح غير متاح بعد');
      return;
    }
    setReviewExamData({ exam, attempt: res.attempt, items: res.review_items || [] });
  };

  const markAllNotificationsRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    if (!isPreview && seat) {
      await supabase
        .from('notifications')
        .update({ is_read: true })
        .eq('recipient_type', 'student')
        .eq('recipient_id', String(seat))
        .eq('is_read', false);
    }
  };

  const unreadNotifCount = notifications.filter((n) => !n.is_read).length;
  const pendingExam = exams.find((e) => {
    const att = attempts.find((a) => a.exam_id === e.id);
    const expired = e.deadline_at && new Date(e.deadline_at).getTime() < Date.now();
    return (!att || att.status === 'started') && !expired;
  });

  // Weekly Plan items (rendered inside collapsible Block 2 on Home)
  const weeklyPlanItems = useMemo(() => {
    const subMap = new Map(subjects.map((s) => [s.subject_id, s]));
    const now = Date.now();
    const sevenDaysMs = 7 * 86400000;

    type PlanItem = {
      id: string;
      kind: 'prep' | 'week_lesson' | 'exam';
      title: string;
      subjectId: string;
      subjectName: string;
      lessonNo?: number;
      exam?: ExamRow;
      done: boolean;
    };

    const list: PlanItem[] = [];

    classLessons
      .filter((l) => l.is_next_prep && isLessonUnlockedNow(l))
      .forEach((l) => {
        const sub = subMap.get(l.subject_id);
        const m = l.subject_id === activeSubjectId ? masteryByLesson.find((x) => x.lessonNo === l.lesson_no) : null;
        list.push({
          id: `prep:${l.subject_id}:${l.lesson_no}`,
          kind: 'prep',
          title: `الدرس ${l.lesson_no}: ${l.name}`,
          subjectId: l.subject_id,
          subjectName: sub?.short_name || sub?.name || l.subject_id,
          lessonNo: l.lesson_no,
          done: Boolean(m && m.pct >= 80),
        });
      });

    classLessons
      .filter((l) => {
        if (!l.assigned_week_start || l.is_next_prep || !isLessonUnlockedNow(l)) return false;
        const wkMs = new Date(`${l.assigned_week_start}T00:00:00`).getTime();
        return !Number.isNaN(wkMs) && Math.abs(now - wkMs) <= sevenDaysMs;
      })
      .forEach((l) => {
        const sub = subMap.get(l.subject_id);
        const m = l.subject_id === activeSubjectId ? masteryByLesson.find((x) => x.lessonNo === l.lesson_no) : null;
        list.push({
          id: `wk:${l.subject_id}:${l.lesson_no}`,
          kind: 'week_lesson',
          title: `الدرس ${l.lesson_no}: ${l.name}`,
          subjectId: l.subject_id,
          subjectName: sub?.short_name || sub?.name || l.subject_id,
          lessonNo: l.lesson_no,
          done: Boolean(m && m.pct >= 80),
        });
      });

    exams
      .filter((e) => {
        const expired = e.deadline_at && new Date(e.deadline_at).getTime() < now - sevenDaysMs;
        return !expired;
      })
      .slice(0, 4)
      .forEach((e) => {
        const sub = subMap.get(e.subject_id);
        const att = attempts.find((a) => a.exam_id === e.id && a.status !== 'started');
        list.push({
          id: `ex:${e.id}`,
          kind: 'exam',
          title: e.title,
          subjectId: e.subject_id,
          subjectName: sub?.short_name || sub?.name || e.subject_id,
          exam: e,
          done: Boolean(att),
        });
      });

    return list;
  }, [activeSubjectId, attempts, classLessons, exams, masteryByLesson, subjects]);

  const latestUnlockedLesson = unlockedLessons.length > 0 ? unlockedLessons[unlockedLessons.length - 1] : null;
  const recentThreeUnlocked = useMemo(() => unlockedLessons.slice(-3).reverse(), [unlockedLessons]);

  const wrongQuestions = useMemo(
    () =>
      studyItems.filter((q) => {
        const p = progressMap.get(q.id);
        return p && p.last_score < 0.8;
      }),
    [progressMap, studyItems]
  );

  const bookmarkedStudyItems = useMemo(
    () => studyItems.filter((q) => bookmarkedIds.has(q.id)),
    [bookmarkedIds, studyItems]
  );

  const trapStudyItems = useMemo(() => studyItems.filter((q) => q.is_trap), [studyItems]);

  // Keep all 5 bottom navigation tabs including «الرسائل» (Chat) ALWAYS visible outside Focus/Exam!
  const navItems: { id: StudentTab; label: string; icon: typeof Home }[] = [
    { id: 'home', label: 'الرئيسية', icon: Home },
    { id: 'study', label: 'ذاكر', icon: BookOpen },
    { id: 'practice', label: 'تدرّب', icon: Brain },
    { id: 'exam', label: 'امتحان', icon: ClipboardCheck },
    { id: 'teacher', label: 'الرسائل', icon: MessageSquare },
  ];

  // Focus Mode hides TopAppBar & BottomNav during active PracticeSession
  const inFocusMode = Boolean(activePractice);

  return (
    <div className="min-h-dvh bg-background text-foreground">
      {!inFocusMode && (
        <TopAppBar
          title={activeSubject?.short_name || activeSubject?.name || 'أكاديمية ابن مسعود'}
          switcherLabel={activeSubject ? `${activeSubject.short_name || activeSubject.name}` : 'اختر المادة'}
          onOpenSwitcher={subjects.length > 0 ? () => setSwitcherOpen(true) : undefined}
          theme={theme}
          onToggleTheme={onToggleTheme}
          fontSize={fontSize}
          onCycleFontSize={onCycleFontSize}
          unreadCount={unreadNotifCount}
          onOpenNotifications={() => setNotifsOpen(true)}
          onOpenTools={() => setToolsOpen(true)}
          onOpenSettings={onOpenSettings}
          syncState={syncState}
          pendingCount={pendingSyncCount}
          previewBadge={isPreview}
          onExitPreview={onExitPreview}
          onLogout={onLogout}
        />
      )}

      {/* Consolidated Tools Sheet («أدوات») — houses Settings, Logout, Theme, Resources, Records & Coordinator */}
      <ToolsSheetDialog
        open={toolsOpen}
        onOpenChange={setToolsOpen}
        roleKind="student"
        theme={theme}
        onToggleTheme={onToggleTheme}
        activeSubject={activeSubject}
        mindMapsCount={unlockedMindMaps.length}
        isCoordinator={isCoordinator}
        isPreview={isPreview}
        dailyReminderOn={dailyReminderOn}
        onToggleDailyReminder={async () => {
          const next = await toggleDailyStudyReminder(!dailyReminderOn);
          setDailyReminderOn(next);
        }}
        onOpenMindMaps={() => setTab('maps')}
        onOpenRecords={() => setTab('records')}
        onOpenCoordinator={() => setTab('coordinator')}
        onOpenSettings={onOpenSettings}
        onLogout={onLogout}
      />

      <main className={`mx-auto max-w-4xl px-3.5 sm:px-5 ${inFocusMode ? 'pt-0 pb-6' : 'pt-4 app-pb'}`}>
        {!inFocusMode && <GlobalBannerBar banners={banners} />}

        {loadingBoot ? (
          <PageSkeleton />
        ) : activeTimedExam ? (
          <TimedExamRunner
            exam={activeTimedExam}
            onFinished={() => {
              setActiveTimedExam(null);
              void loadBoot();
            }}
            onCancel={() => setActiveTimedExam(null)}
          />
        ) : activePractice ? (
          <PracticeSession
            key={activePractice.sessionId}
            title={activePractice.title}
            initialQueue={activePractice.items}
            bookmarkedIds={bookmarkedIds}
            onToggleBookmark={handleToggleBookmark}
            onGradeItem={handleGradeItem}
            onAskTeacher={(q) => {
              setChatQuestionDraft({
                subjectId: q.subject_id,
                lessonNo: q.lesson_no,
                questionId: q.id,
                questionText: q.question,
              });
              setActivePractice(null);
              setTab('teacher');
            }}
            onClose={() => setActivePractice(null)}
            onRestart={() =>
              startPracticeSession(
                activePractice.title,
                shuffle(activePractice.items).slice(0, Math.min(SHORT_ROUND_SIZE, activePractice.items.length))
              )
            }
          />
        ) : (
          <BlurFade key={`${tab}-${activeSubjectId}`}>
            {/* ==================== TAB 1: HOME (STRICTLY 3 BLOCKS) ==================== */}
            {tab === 'home' && (
              <div className="space-y-3.5">
                {/* BLOCK 1: Single Smart «ابدأ الآن» Hero Card */}
                <Card className="overflow-hidden border-0 bg-[var(--gfield)] text-white islamic-hero-pattern shadow-md">
                  <CardContent className="p-5 space-y-4">
                    <div className="space-y-1">
                      <div className="text-xs text-white/80">
                        أهلاً يا {firstName(profile.name)} • {activeSubject?.short_name || activeSubject?.name}
                      </div>

                      {pendingExam ? (
                        <>
                          <Badge variant="gold">امتحان متاح الآن</Badge>
                          <h1 className="pt-1 font-heading text-lg font-bold leading-snug">{pendingExam.title}</h1>
                          <p className="text-xs text-white/85">
                            {pendingExam.question_ids.length} سؤالاً • {pendingExam.duration_min || 'مفتوح'} دقيقة
                          </p>
                        </>
                      ) : lastStudyLoc && !isPreview ? (
                        <>
                          <h1 className="font-heading text-lg font-bold leading-snug">
                            الدرس {lastStudyLoc.lessonNo}: {lastStudyLoc.lessonName}
                          </h1>
                          <p className="text-xs text-white/85">
                            {lastStudyLoc.subjectName || activeSubject?.name} — استكمل من حيث توقفت
                          </p>
                        </>
                      ) : (
                        <>
                          <h1 className="font-heading text-lg font-bold leading-snug">ابدأ وردك اليومي</h1>
                          <p className="text-xs text-white/85">
                            {dailyData.queue.length > 0
                              ? `${dailyData.queue.length} أسئلة سريعة من الدروس المفتوحة`
                              : 'أنهيت مراجعتك اليومية لهذه المادة'}
                          </p>
                        </>
                      )}
                    </div>

                    {/* Single Primary Action Button */}
                    {pendingExam ? (
                      <Button
                        variant="gold"
                        size="lg"
                        className="w-full"
                        onClick={() => setActiveTimedExam(pendingExam)}
                      >
                        <Play className="h-4 w-4" />
                        <span>ابدأ الامتحان</span>
                      </Button>
                    ) : lastStudyLoc && !isPreview ? (
                      <Button
                        variant="gold"
                        size="lg"
                        className="w-full"
                        onClick={() => {
                          if (lastStudyLoc.subjectId !== activeSubjectId) {
                            pendingResumeLessonRef.current = lastStudyLoc.lessonNo;
                            setActiveSubjectId(lastStudyLoc.subjectId);
                            setTab('study');
                            return;
                          }
                          setTab('study');
                          const targetLes = lessons.find((l) => l.lesson_no === lastStudyLoc.lessonNo);
                          if (targetLes && isLessonUnlockedNow(targetLes)) {
                            openStudyLesson(targetLes);
                          }
                        }}
                      >
                        <Play className="h-4 w-4" />
                        <span>متابعة المذاكرة</span>
                      </Button>
                    ) : dailyData.queue.length > 0 ? (
                      <Button
                        variant="gold"
                        size="lg"
                        className="w-full"
                        onClick={() =>
                          startPracticeSession(
                            `الورد اليومي — ${activeSubject?.short_name || ''}`,
                            dailyData.queue
                          )
                        }
                      >
                        <Play className="h-4 w-4" />
                        <span>ابدأ وردك اليومي</span>
                      </Button>
                    ) : (
                      <Button variant="gold" size="lg" className="w-full" onClick={() => setTab('study')}>
                        <BookOpen className="h-4 w-4" />
                        <span>تصفّح الدروس</span>
                      </Button>
                    )}
                  </CardContent>
                </Card>

                {/* BLOCK 2: Compact 1-Row Progress Strip + Collapsible «خطة الأسبوع» */}
                <Card>
                  <CardContent className="p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-center">
                        <div dir="ltr" className="text-base font-extrabold tabular-nums text-[var(--g)]">
                          {overallPct}%
                        </div>
                        <div className="text-[10px] text-muted-foreground">الإتقان</div>
                      </div>

                      <div className="h-7 w-px bg-border" />

                      <div className="text-center">
                        <div className="flex items-center justify-center gap-1 text-base font-extrabold tabular-nums text-foreground">
                          <Flame className="h-4 w-4 text-[var(--gold)]" />
                          <span>{streakInfo.streak}</span>
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          {streakInfo.graceUsedThisWeek ? 'مداومة (يوم عذر)' : 'أيام المداومة'}
                        </div>
                      </div>

                      <div className="h-7 w-px bg-border" />

                      <DailyGoalRing done={todayAnswers} goal={dailyGoal} />
                    </div>

                    {/* 1-Tap Collapsible Weekly Plan */}
                    <div className="border-t border-border/70 pt-2">
                      <button
                        type="button"
                        onClick={() => setWeeklyPlanOpen((v) => !v)}
                        className="flex min-h-[38px] w-full items-center justify-between gap-2 text-right text-xs font-bold text-foreground cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="h-3.5 w-3.5 text-[var(--g)]" />
                          <span>خطة الأسبوع</span>
                          {weeklyPlanItems.length > 0 && (
                            <span className="text-muted-foreground">({weeklyPlanItems.length})</span>
                          )}
                        </span>
                        {weeklyPlanOpen ? (
                          <ChevronUp className="h-4 w-4 text-muted-foreground" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-muted-foreground" />
                        )}
                      </button>

                      {weeklyPlanOpen && (
                        <div className="mt-2 space-y-1.5">
                          {weeklyPlanItems.length === 0 ? (
                            <p className="text-xs text-muted-foreground py-1">
                              لا توجد مهام مجدولة هذا الأسبوع.
                            </p>
                          ) : (
                            weeklyPlanItems.map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                  if (item.kind === 'exam' && item.exam) {
                                    setTab('exam');
                                    return;
                                  }
                                  if (item.subjectId !== activeSubjectId) {
                                    if (item.lessonNo !== undefined) pendingResumeLessonRef.current = item.lessonNo;
                                    setActiveSubjectId(item.subjectId);
                                    setTab('study');
                                    return;
                                  }
                                  setTab('study');
                                  const target = lessons.find((l) => l.lesson_no === item.lessonNo);
                                  if (target && isLessonUnlockedNow(target)) openStudyLesson(target);
                                }}
                                className="flex w-full items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2 text-right text-xs hover:border-[var(--g)] cursor-pointer"
                              >
                                <div className="min-w-0 truncate font-semibold text-foreground">
                                  {item.title}
                                  <span className="mr-1.5 text-[11px] text-muted-foreground">
                                    • {item.subjectName}
                                  </span>
                                </div>
                                <Badge variant={item.done ? 'success' : 'muted'} className="shrink-0">
                                  {item.done ? 'تم' : 'متبقي'}
                                </Badge>
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {/* BLOCK 3: Lazy «تقدّمي» Sheet Trigger (Recharts / Badges / Leaderboard loaded ONLY on tap!) */}
                <button
                  type="button"
                  onClick={() => setProgressSheetOpen(true)}
                  className="flex min-h-[60px] w-full items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-right hover:border-[var(--g)] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--g)]/12 text-[var(--g)]">
                      <BarChart3 className="h-5 w-5" />
                    </span>
                    <div className="min-w-0">
                      <div className="font-heading text-sm font-bold text-foreground">تقدّمي</div>
                      <div className="text-xs text-muted-foreground truncate">
                        منحنى الإتقان والشارات ولوحة الشرف
                      </div>
                    </div>
                  </div>
                  <ChevronLeft className="h-4.5 w-4.5 shrink-0 text-muted-foreground" />
                </button>
              </div>
            )}

            {/* ==================== TAB 2: STUDY (ذاكر) ==================== */}
            {tab === 'study' && (
              <div className="space-y-4">
                {selectedLessonNo === null && (
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted p-1">
                    <button
                      type="button"
                      onClick={() => setTab('study')}
                      className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-[var(--g)] text-[var(--onG)] text-sm font-bold shadow-xs cursor-pointer"
                    >
                      <BookOpen className="h-4 w-4" />
                      <span>الدروس</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('maps')}
                      className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg text-muted-foreground hover:text-foreground text-sm font-bold cursor-pointer"
                    >
                      <GitFork className="h-4 w-4" />
                      <span>المشجّرات ({unlockedMindMaps.length})</span>
                    </button>
                  </div>
                )}

                {selectedLessonNo === null ? (
                  <div className="space-y-3">
                    {/* Unlocked Lessons ONLY at top */}
                    {unlockedLessons.length === 0 ? (
                      <Card>
                        <CardContent className="py-8 text-center text-xs text-muted-foreground">
                          لا توجد دروس مفتوحة حالياً في هذه المادة.
                        </CardContent>
                      </Card>
                    ) : (
                      <div className="space-y-2.5">
                        {unlockedLessons.map((les) => {
                          const m = masteryByLesson.find((x) => x.lessonNo === les.lesson_no);
                          const pct = m?.pct || 0;
                          const level = getLessonMasteryLevel(pct);
                          return (
                            <div
                              key={les.lesson_no}
                              className="rounded-2xl border border-border bg-card p-3.5 hover:border-[var(--g)] transition-colors space-y-2.5"
                            >
                              <button
                                type="button"
                                onClick={() => openStudyLesson(les)}
                                className="w-full text-right space-y-1.5 cursor-pointer"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                                      <span className="font-bold text-[var(--g)]">الدرس {les.lesson_no}</span>
                                      {les.is_next_prep && (
                                        <span className="inline-flex items-center gap-0.5 text-[var(--part)] font-bold">
                                          <Star className="h-3 w-3 fill-current" />
                                          تحضير
                                        </span>
                                      )}
                                    </div>
                                    <div className="font-heading text-sm font-bold leading-snug text-foreground">
                                      {les.name}
                                    </div>
                                  </div>
                                  <Badge variant={level.variant} className="shrink-0">
                                    {level.label}
                                  </Badge>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                  <div
                                    className="h-full rounded-full bg-[var(--g)]"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                              </button>

                              <div className="flex items-center justify-between gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => openStudyLesson(les)}
                                  className="text-xs font-bold text-[var(--g)] hover:underline cursor-pointer"
                                >
                                  فتح الدرس
                                </button>
                                {(m?.count || 0) > 0 && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => startSingleLessonPractice(les)}
                                  >
                                    <Brain className="h-3.5 w-3.5" />
                                    <span>تدرّب ({m?.count})</span>
                                  </Button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Auto-Collapsed Locked Lessons Section at Bottom */}
                    {lockedLessons.length > 0 && (
                      <div className="rounded-2xl border border-border bg-muted/30">
                        <button
                          type="button"
                          onClick={() => setLockedSectionOpen((v) => !v)}
                          className="flex min-h-[48px] w-full items-center justify-between gap-2 px-4 py-2.5 text-right text-xs font-bold text-muted-foreground cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-2">
                            <Lock className="h-3.5 w-3.5" />
                            <span>الدروس القادمة (مغلقة — {lockedLessons.length} درساً)</span>
                          </span>
                          {lockedSectionOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        </button>
                        {lockedSectionOpen && (
                          <div className="divide-y divide-border/70 border-t border-border/70 px-4">
                            {lockedLessons.map((les) => (
                              <div
                                key={les.lesson_no}
                                className="flex items-center justify-between gap-2 py-2.5 text-xs text-muted-foreground"
                              >
                                <span className="truncate">
                                  الدرس {les.lesson_no}: {les.name}
                                </span>
                                <span className="shrink-0 text-[11px]">
                                  {les.unlock_at ? formatArDate(les.unlock_at) : 'مغلق'}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  (() => {
                    const les = lessons.find((l) => l.lesson_no === selectedLessonNo);
                    if (!les || !unlockedLessonSet.has(les.lesson_no)) return null;
                    const lesItems = studyItems.filter((q) => q.lesson_no === les.lesson_no);
                    const lessonBookUnits = unlockedBookUnits.filter((u) => u.lesson_no === les.lesson_no);
                    const lessonMindMaps = unlockedMindMaps.filter((m) => m.lesson_no === les.lesson_no);
                    const lessonPackTrees = (interactivePack?.trees || []).filter(
                      (t) => t.lesson_no === les.lesson_no || lessonBookUnits.some((u) => u.id === t.unit)
                    );
                    const orderTypes: QuestionRow['type'][] = ['card', 'cmp', 'dia', 'tf', 'multi', 'ord', 'mcq', 'sc'];

                    const markStep = (step: LessonStepKey) => {
                      setLessonStepsDone(markLessonStepDone(seat, les.subject_id, les.lesson_no, step));
                    };

                    return (
                      <div className="space-y-4">
                        {/* Back + Lesson Title */}
                        <div className="flex items-center justify-between gap-2">
                          <Button size="sm" variant="outline" onClick={() => setSelectedLessonNo(null)}>
                            كل الدروس
                          </Button>
                          <Badge>الدرس {les.lesson_no}</Badge>
                        </div>

                        <h2 className="font-heading text-base font-bold leading-snug text-foreground">{les.name}</h2>

                        {/* 3-Step Lesson Flow Bar: 1. الشرح/الكتاب -> 2. المشجّرة -> 3. اختبر نفسك */}
                        <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-border bg-card p-1.5">
                          {(
                            [
                              { key: 'book' as const, label: 'الشرح والكتاب' },
                              { key: 'map' as const, label: 'المشجّرة' },
                              { key: 'practice' as const, label: 'اختبر نفسك' },
                            ]
                          ).map((st) => {
                            const done = lessonStepsDone.has(st.key);
                            const active = lessonStep === st.key;
                            return (
                              <button
                                key={st.key}
                                type="button"
                                onClick={() => {
                                  if (st.key === 'practice') {
                                    startSingleLessonPractice(les);
                                    return;
                                  }
                                  setLessonStep(st.key);
                                  if (st.key === 'map') markStep('map');
                                }}
                                className={`flex min-h-[42px] items-center justify-center gap-1 rounded-xl px-2 text-xs font-bold transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[var(--g)] text-[var(--onG)]'
                                    : 'text-foreground hover:bg-muted'
                                }`}
                              >
                                {done && <Check className="h-3.5 w-3.5 shrink-0" />}
                                <span className="truncate">{st.label}</span>
                              </button>
                            );
                          })}
                        </div>

                        {/* STEP 1: Calm Book Page (Slim Dock houses الفهرس | المتن وحده | التسميع | الإثراءات | البحث) */}
                        {lessonStep === 'book' && (
                          <div className="space-y-3.5">
                            {interactivePack && lessonBookUnits.length > 0 && (
                              <Suspense fallback={<PageSkeleton />}>
                                <InteractiveLessonReader
                                  pack={interactivePack}
                                  subjectId={les.subject_id}
                                  unlockedLessonNos={unlockedLessonSet}
                                  lessonNo={les.lesson_no}
                                  showTashkeel={showTashkeel}
                                  isStaff={isPreview}
                                  onUnitCompleted={() => markStep('book')}
                                />
                              </Suspense>
                            )}

                            {/* Lesson PDF Handout */}
                            {les.pdf_url && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="w-full"
                                onClick={() => {
                                  markStep('book');
                                  void openExternalUrl(les.pdf_url);
                                }}
                              >
                                <FileText className="h-4 w-4 text-[var(--g)]" />
                                <span>ملزمة الدرس (PDF)</span>
                              </Button>
                            )}

                            {/* Collapsible Personal Notes */}
                            <div className="rounded-2xl border border-border bg-card">
                              <button
                                type="button"
                                onClick={() => setLessonNotesOpen((v) => !v)}
                                className="flex min-h-[46px] w-full items-center justify-between gap-2 px-4 py-2 text-right text-xs font-bold text-foreground cursor-pointer"
                              >
                                <span className="inline-flex items-center gap-2">
                                  <NotebookPen className="h-4 w-4 text-[var(--gold)]" />
                                  <span>ملاحظاتي على الدرس</span>
                                </span>
                                {lessonNotesOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                              </button>
                              {lessonNotesOpen && (
                                <div className="space-y-2 border-t border-border px-4 py-3">
                                  <Textarea
                                    value={noteDraft}
                                    onChange={(e) => setNoteDraft(e.target.value)}
                                    placeholder="دوّن فوائدك هنا..."
                                  />
                                  <div className="flex justify-end">
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      onClick={() => void handleSaveLessonNote(les.lesson_no, noteDraft)}
                                    >
                                      حفظ الملاحظة
                                    </Button>
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Lesson Q&A Review Cards (Collapsed by default if Interactive Book is present) */}
                            {lesItems.length > 0 && (
                              <div className="space-y-2.5">
                                {lessonBookUnits.length > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setLessonQaOpen((v) => !v);
                                      markStep('book');
                                    }}
                                    className="flex min-h-[46px] w-full items-center justify-between gap-2 rounded-2xl border border-border bg-card px-4 py-2 text-right text-xs font-bold text-foreground cursor-pointer"
                                  >
                                    <span>مراجعة أسئلة الدرس ({lesItems.length})</span>
                                    {lessonQaOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                                  </button>
                                ) : null}

                                {(lessonBookUnits.length === 0 || lessonQaOpen) &&
                                  orderTypes.map((t) => {
                                    const group = lesItems
                                      .filter((q) => q.type === t)
                                      .sort((a, b) => questionFreq(b) - questionFreq(a));
                                    if (group.length === 0) return null;
                                    return (
                                      <div key={t} className="space-y-2">
                                        <h3 className="font-heading text-xs font-bold text-[var(--g)]">
                                          {QUESTION_TYPE_AR[t]} ({group.length})
                                        </h3>
                                        {group.map((q) => (
                                          <Card key={q.id}>
                                            <CardContent className="p-3.5 space-y-2 text-xs">
                                              <div className="flex items-start justify-between gap-2">
                                                <div className="font-bold text-sm leading-relaxed text-foreground">
                                                  {q.question}
                                                </div>
                                                <button
                                                  type="button"
                                                  onClick={() => void handleToggleBookmark(q)}
                                                  className="p-1.5 rounded-lg hover:bg-muted cursor-pointer shrink-0"
                                                  aria-label="المفضلة"
                                                >
                                                  <Bookmark
                                                    className={`h-4 w-4 ${
                                                      bookmarkedIds.has(q.id)
                                                        ? 'fill-[var(--gold)] text-[var(--gold)]'
                                                        : 'text-muted-foreground'
                                                    }`}
                                                  />
                                                </button>
                                              </div>
                                              {q.type === 'dia' && Boolean(q.data_json?.img) && (
                                                <DiagramImage
                                                  diagramKey={String(q.data_json.img)}
                                                  spots={
                                                    Array.isArray(q.data_json?.spots)
                                                      ? (q.data_json.spots as { n: number; x: number; y: number; lab: string }[])
                                                      : undefined
                                                  }
                                                  showLabels
                                                />
                                              )}
                                              <div className="rounded-xl bg-muted/60 p-2.5 leading-relaxed text-foreground">
                                                <span className="font-bold text-[var(--ok)]">الإجابة: </span>
                                                {q.type === 'tf'
                                                  ? q.answer === 'خطأ'
                                                    ? `خطأ — ${q.correction}`
                                                    : 'صح'
                                                  : q.type === 'multi' || q.type === 'ord' || q.type === 'sc'
                                                  ? splitPipes(q.answer).join(' • ')
                                                  : q.answer}
                                              </div>
                                              {q.explanation && (
                                                <p className="text-muted-foreground leading-relaxed">{q.explanation}</p>
                                              )}
                                            </CardContent>
                                          </Card>
                                        ))}
                                      </div>
                                    );
                                  })}
                              </div>
                            )}

                            {/* Next step prompt */}
                            <Button
                              type="button"
                              size="lg"
                              className="w-full"
                              onClick={() => {
                                markStep('book');
                                if (lessonMindMaps.length > 0 || lessonPackTrees.length > 0) {
                                  setLessonStep('map');
                                  markStep('map');
                                } else {
                                  startSingleLessonPractice(les);
                                }
                              }}
                            >
                              <span>
                                {lessonMindMaps.length > 0 || lessonPackTrees.length > 0
                                  ? 'الانتقال إلى المشجّرة'
                                  : 'اختبر نفسك في هذا الدرس'}
                              </span>
                            </Button>
                          </div>
                        )}

                        {/* STEP 2: Lesson Mind Maps (with Recall Mode) */}
                        {lessonStep === 'map' && (
                          <div className="space-y-3">
                            {lessonMindMaps.length === 0 && lessonPackTrees.length === 0 ? (
                              <Card>
                                <CardContent className="p-6 text-center space-y-3">
                                  <GitFork className="mx-auto h-7 w-7 text-muted-foreground" />
                                  <p className="text-xs text-muted-foreground">لا توجد مشجّرة مخصصة لهذا الدرس بعد.</p>
                                </CardContent>
                              </Card>
                            ) : (
                              <>
                                {lessonMindMaps.map((m) => (
                                  <MindMapViewer key={m.id} tree={m.tree_json} title={m.title} />
                                ))}
                                {lessonPackTrees.map((t) => (
                                  <MindMapViewer key={`pack-${t.id}`} tree={t.root} title={t.title} />
                                ))}
                              </>
                            )}
                            <Button
                              type="button"
                              size="lg"
                              className="w-full"
                              disabled={lesItems.length === 0}
                              onClick={() => startSingleLessonPractice(les)}
                            >
                              <Brain className="h-4 w-4" />
                              <span>اختبر نفسك في هذا الدرس ({lesItems.length})</span>
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })()
                )}
              </div>
            )}

            {/* ==================== TAB 3: PRACTICE (تدرّب المبسط) ==================== */}
            {tab === 'practice' && (
              <div className="space-y-4">
                {/* TOP: Strictly 2 Main Action Cards ONLY */}
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {/* Card 1: Latest Unlocked Lesson */}
                  <Card className="border-[var(--g)]/35 bg-[var(--g)]/5">
                    <CardContent className="p-4 space-y-3">
                      <div className="space-y-0.5">
                        <div className="text-xs font-bold text-[var(--g)]">آخر درس مفتوح</div>
                        <div className="font-heading text-sm font-bold text-foreground truncate">
                          {latestUnlockedLesson
                            ? `الدرس ${latestUnlockedLesson.lesson_no}: ${latestUnlockedLesson.name}`
                            : 'لا توجد دروس مفتوحة بعد'}
                        </div>
                      </div>
                      <Button
                        size="sm"
                        className="w-full"
                        disabled={!latestUnlockedLesson || studyItems.filter((q) => q.lesson_no === latestUnlockedLesson.lesson_no).length === 0}
                        onClick={() => latestUnlockedLesson && startSingleLessonPractice(latestUnlockedLesson)}
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>تدرّب على آخر درس</span>
                      </Button>
                    </CardContent>
                  </Card>

                  {/* Card 2: Daily / Comprehensive Short Round (7–10 questions, unlocked lessons ONLY) */}
                  <Card>
                    <CardContent className="p-4 space-y-3">
                      <div className="space-y-0.5">
                        <div className="text-xs font-bold text-muted-foreground">جولة سريعة</div>
                        <div className="font-heading text-sm font-bold text-foreground">
                          المراجعة اليومية والشامل
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        className="w-full"
                        disabled={studyItems.length === 0}
                        onClick={() => {
                          const pool =
                            dailyData.queue.length > 0
                              ? dailyData.queue.slice(0, SHORT_ROUND_SIZE)
                              : shuffle(studyItems).slice(0, Math.min(SHORT_ROUND_SIZE, studyItems.length));
                          startPracticeSession(`المراجعة السريعة — ${activeSubject?.short_name || ''}`, pool);
                        }}
                      >
                        <Sparkles className="h-3.5 w-3.5 text-[var(--gold)]" />
                        <span>
                          ابدأ جولة ({Math.min(SHORT_ROUND_SIZE, dailyData.queue.length || studyItems.length)} أسئلة)
                        </span>
                      </Button>
                    </CardContent>
                  </Card>
                </div>

                {/* MIDDLE: Latest 3 Unlocked Lessons ONLY + Show All Toggle */}
                <Card>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">تدريب حسب الدرس</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {unlockedLessons.length === 0 ? (
                      <p className="py-4 text-center text-xs text-muted-foreground">
                        لا توجد دروس مفتوحة حالياً.
                      </p>
                    ) : (
                      <>
                        {(showAllPracticeLessons ? [...unlockedLessons].reverse() : recentThreeUnlocked).map((les) => {
                          const m = masteryByLesson.find((x) => x.lessonNo === les.lesson_no);
                          const qCount = m?.count || 0;
                          const level = getLessonMasteryLevel(m?.pct || 0);
                          return (
                            <div
                              key={les.lesson_no}
                              className="flex items-center justify-between gap-2.5 rounded-xl border border-border bg-muted/20 px-3 py-2.5"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="truncate font-heading text-xs font-bold text-foreground">
                                  الدرس {les.lesson_no}: {les.name}
                                </div>
                                <div className="text-[11px] text-muted-foreground">{level.label}</div>
                              </div>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={qCount === 0}
                                onClick={() => startSingleLessonPractice(les)}
                              >
                                تدرّب ({qCount})
                              </Button>
                            </div>
                          );
                        })}

                        {unlockedLessons.length > 3 && (
                          <button
                            type="button"
                            onClick={() => setShowAllPracticeLessons((v) => !v)}
                            className="flex min-h-[40px] w-full items-center justify-center gap-1 rounded-xl border border-dashed border-border text-xs font-bold text-[var(--g)] hover:bg-muted/40 cursor-pointer"
                          >
                            <span>
                              {showAllPracticeLessons
                                ? 'إخفاء باقي الدروس'
                                : `عرض كل الدروس المفتوحة (${unlockedLessons.length})`}
                            </span>
                          </button>
                        )}
                      </>
                    )}
                  </CardContent>
                </Card>

                {/* BOTTOM: Collapsible «أوضاع أخرى» Mini-Grid (5 secondary modes) */}
                <div className="rounded-2xl border border-border bg-card">
                  <button
                    type="button"
                    onClick={() => setOtherModesOpen((v) => !v)}
                    className="flex min-h-[48px] w-full items-center justify-between gap-2 px-4 py-2.5 text-right text-sm font-bold text-foreground cursor-pointer"
                  >
                    <span>أوضاع أخرى</span>
                    {otherModesOpen ? (
                      <ChevronUp className="h-4 w-4 text-muted-foreground" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-muted-foreground" />
                    )}
                  </button>

                  {otherModesOpen && (
                    <div className="space-y-3 border-t border-border p-3.5">
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={wrongQuestions.length === 0}
                          onClick={() =>
                            startPracticeSession(
                              'أخطائي السابقة',
                              shuffle(wrongQuestions).slice(0, SHORT_ROUND_SIZE)
                            )
                          }
                          className="flex min-h-[54px] flex-col justify-center rounded-xl border border-border bg-muted/25 px-3 py-2 text-right hover:border-[var(--g)] disabled:opacity-45 cursor-pointer"
                        >
                          <span className="text-xs font-bold text-foreground">أخطائي السابقة</span>
                          <span className="text-[11px] text-muted-foreground">{wrongQuestions.length} سؤال</span>
                        </button>

                        <button
                          type="button"
                          disabled={bookmarkedStudyItems.length === 0}
                          onClick={() =>
                            startPracticeSession('المفضلة', shuffle(bookmarkedStudyItems).slice(0, SHORT_ROUND_SIZE))
                          }
                          className="flex min-h-[54px] flex-col justify-center rounded-xl border border-border bg-muted/25 px-3 py-2 text-right hover:border-[var(--gold)] disabled:opacity-45 cursor-pointer"
                        >
                          <span className="text-xs font-bold text-foreground">المفضلة</span>
                          <span className="text-[11px] text-muted-foreground">{bookmarkedStudyItems.length} سؤال</span>
                        </button>

                        <button
                          type="button"
                          disabled={trapStudyItems.length === 0}
                          onClick={() =>
                            startPracticeSession('الفخاخ المتكررة', shuffle(trapStudyItems).slice(0, SHORT_ROUND_SIZE))
                          }
                          className="flex min-h-[54px] flex-col justify-center rounded-xl border border-border bg-muted/25 px-3 py-2 text-right hover:border-[var(--g)] disabled:opacity-45 cursor-pointer"
                        >
                          <span className="text-xs font-bold text-foreground">الفخاخ المتكررة</span>
                          <span className="text-[11px] text-muted-foreground">{trapStudyItems.length} سؤال</span>
                        </button>

                        <button
                          type="button"
                          disabled={studyItems.length === 0}
                          onClick={() =>
                            startPracticeSession(
                              'الأكثر تكراراً',
                              wpick(
                                studyItems.filter((q) => q.type !== 'sc'),
                                SHORT_ROUND_SIZE
                              )
                            )
                          }
                          className="flex min-h-[54px] flex-col justify-center rounded-xl border border-border bg-muted/25 px-3 py-2 text-right hover:border-[var(--g)] disabled:opacity-45 cursor-pointer"
                        >
                          <span className="text-xs font-bold text-foreground">الأكثر تكراراً</span>
                          <span className="text-[11px] text-muted-foreground">أهم الأسئلة</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setCustomOpen((v) => !v)}
                          className="col-span-2 flex min-h-[46px] items-center justify-between rounded-xl border border-border bg-muted/25 px-3 py-2 text-right hover:border-[var(--g)] cursor-pointer"
                        >
                          <span className="text-xs font-bold text-foreground">تدريب مخصص</span>
                          {customOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        </button>
                      </div>

                      {customOpen && (
                        <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3">
                          <div className="flex flex-wrap gap-1.5">
                            {unlockedLessons.map((l) => {
                              const on = customLessons.has(l.lesson_no);
                              return (
                                <button
                                  key={l.lesson_no}
                                  type="button"
                                  onClick={() => {
                                    const next = new Set(customLessons);
                                    if (on) next.delete(l.lesson_no);
                                    else next.add(l.lesson_no);
                                    setCustomLessons(next);
                                  }}
                                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold cursor-pointer ${
                                    on ? 'border-[var(--g)] bg-[var(--g)] text-white' : 'border-border bg-card'
                                  }`}
                                >
                                  درس {l.lesson_no}
                                </button>
                              );
                            })}
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex gap-1.5">
                              {[7, 10, 15, 25].map((c) => (
                                <button
                                  key={c}
                                  type="button"
                                  onClick={() => setCustomCount(c)}
                                  className={`rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer ${
                                    customCount === c ? 'bg-[var(--g)] text-white' : 'bg-muted text-foreground'
                                  }`}
                                >
                                  {c}
                                </button>
                              ))}
                            </div>
                            <Button
                              size="sm"
                              onClick={() => {
                                const pool =
                                  customLessons.size > 0
                                    ? studyItems.filter((q) => customLessons.has(q.lesson_no))
                                    : studyItems;
                                if (pool.length === 0) {
                                  toast.info('لا توجد أسئلة في النطاق المختار');
                                  return;
                                }
                                startPracticeSession('تدريب مخصص', shuffle(pool).slice(0, customCount));
                              }}
                            >
                              ابدأ
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ==================== TAB 4: MIND MAPS ==================== */}
            {tab === 'maps' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted p-1">
                  <button
                    type="button"
                    onClick={() => setTab('study')}
                    className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg text-muted-foreground hover:text-foreground text-sm font-bold cursor-pointer"
                  >
                    <BookOpen className="h-4 w-4" />
                    <span>الدروس</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('maps')}
                    className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-[var(--g)] text-[var(--onG)] text-sm font-bold shadow-xs cursor-pointer"
                  >
                    <GitFork className="h-4 w-4" />
                    <span>المشجّرات ({unlockedMindMaps.length})</span>
                  </button>
                </div>

                {selectedMapId ? (
                  (() => {
                    const m = unlockedMindMaps.find((x) => x.id === selectedMapId);
                    if (!m) return null;
                    return (
                      <div className="space-y-3">
                        <Button size="sm" variant="outline" onClick={() => setSelectedMapId(null)}>
                          كل المشجّرات
                        </Button>
                        <MindMapViewer tree={m.tree_json} title={m.title} />
                      </div>
                    );
                  })()
                ) : unlockedMindMaps.length === 0 ? (
                  <Card>
                    <CardContent className="py-10 text-center text-xs text-muted-foreground">
                      لا توجد مشجّرات مفتوحة لهذه المادة حالياً
                    </CardContent>
                  </Card>
                ) : (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {unlockedMindMaps.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setSelectedMapId(m.id)}
                        className="rounded-2xl border border-border bg-card p-4 text-right hover:border-[var(--g)] transition-colors cursor-pointer space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <GitFork className="h-4 w-4 text-[var(--g)]" />
                          {m.lesson_no && <Badge variant="muted">الدرس {m.lesson_no}</Badge>}
                        </div>
                        <div className="font-heading text-sm font-bold leading-snug">{m.title}</div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ==================== TAB 5: EXAMS ==================== */}
            {tab === 'exam' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-heading text-base font-bold">الامتحانات</h2>
                  <Button size="sm" variant="outline" onClick={() => setTab('records')}>
                    <Award className="h-4 w-4 text-[var(--gold)]" />
                    <span>سجلي</span>
                  </Button>
                </div>

                <div className="space-y-2.5">
                  {exams.length === 0 ? (
                    <Card>
                      <CardContent className="py-6 text-center text-xs text-muted-foreground">
                        لا توجد امتحانات مؤقتة حالياً
                      </CardContent>
                    </Card>
                  ) : (
                    exams.map((ex) => {
                      const att = attempts.find((a) => a.exam_id === ex.id);
                      const isDone = att && att.status !== 'started';
                      const expired = ex.deadline_at && new Date(ex.deadline_at).getTime() < Date.now();
                      return (
                        <Card key={ex.id}>
                          <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5">
                                <span className="font-heading text-sm font-bold">{ex.title}</span>
                                {isDone ? (
                                  <Badge variant="success">{att.pct}%</Badge>
                                ) : expired ? (
                                  <Badge variant="danger">انتهى</Badge>
                                ) : (
                                  <Badge variant="gold">متاح</Badge>
                                )}
                              </div>
                              <div className="text-[11px] text-muted-foreground">
                                {ex.question_ids.length} سؤالاً • {ex.duration_min || 'مفتوح'} دقيقة
                                {ex.deadline_at ? ` • حتى ${formatArDate(ex.deadline_at)}` : ''}
                              </div>
                            </div>

                            {isDone ? (
                              <Button size="sm" variant="outline" onClick={() => void handleReviewExam(ex)}>
                                التصحيح
                              </Button>
                            ) : !expired ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {Capacitor.isNativePlatform() && !isPreview && ex.deadline_at && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => void scheduleExamReminderNotification(ex.id, ex.title, ex.deadline_at!)}
                                  >
                                    <Bell className="h-3.5 w-3.5" />
                                    <span>ذكّرني</span>
                                  </Button>
                                )}
                                <Button size="sm" onClick={() => setActiveTimedExam(ex)}>
                                  {att?.status === 'started' ? 'أكمل' : 'ابدأ'}
                                </Button>
                              </div>
                            ) : null}
                          </CardContent>
                        </Card>
                      );
                    })
                  )}
                </div>

                {activeSubject?.mock_blueprint && (
                  <Card className="border-[var(--g)]/30">
                    <CardContent className="p-4 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-heading text-sm font-bold">امتحان تجريبي</div>
                        <div className="text-xs text-muted-foreground">
                          من الدروس المفتوحة ({activeSubject.mock_blueprint.minutes} دقيقة)
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={studyItems.length === 0}
                        onClick={() => {
                          if (!activeSubject.mock_blueprint) return;
                          const sections = buildMockExamQuestions(studyItems, activeSubject.mock_blueprint);
                          const flat = sections.flatMap((s) => s.items);
                          if (flat.length === 0) {
                            toast.info('لا توجد أسئلة كافية');
                            return;
                          }
                          startPracticeSession(`امتحان تجريبي — ${activeSubject.short_name}`, flat);
                        }}
                      >
                        <CheckCircle2 className="h-4 w-4 text-[var(--g)]" />
                        <span>ابدأ</span>
                      </Button>
                    </CardContent>
                  </Card>
                )}
              </div>
            )}

            {/* ==================== TAB 6: MESSAGES (الرسائل — ALWAYS ENABLED) ==================== */}
            {tab === 'teacher' && (
              <Suspense fallback={<PageSkeleton />}>
                <ControlledChatPanel
                  mode="student"
                  profile={profile}
                  classId={effectiveClassId}
                  classNameAr={classNameAr}
                  subjects={subjects}
                  initialSubjectId={activeSubject?.subject_id || subjects[0]?.subject_id || ''}
                  studentMutedUntil={chatMutedUntil}
                  isPreview={isPreview}
                  initialQuestionDraft={chatQuestionDraft}
                  onClearQuestionDraft={() => setChatQuestionDraft(null)}
                />
              </Suspense>
            )}

            {/* ==================== TAB 7: RECORDS ==================== */}
            {tab === 'records' && (
              <div className="space-y-3">
                <Button size="sm" variant="outline" onClick={() => setTab('home')}>
                  العودة للرئيسية
                </Button>
                <StudentRecordsView
                  profile={profile}
                  classNameAr={classNameAr}
                  subjects={subjects}
                  sessions={sessions}
                  records={attRecords}
                  manualGrades={manualGrades}
                  exams={exams}
                  attempts={attempts}
                  overallMasteryPct={overallPct}
                />
              </div>
            )}

            {/* ==================== TAB 8: COORDINATOR ==================== */}
            {tab === 'coordinator' && isCoordinator && !isPreview && (
              <div className="space-y-3">
                <Button size="sm" variant="outline" onClick={() => setTab('home')}>
                  العودة للرئيسية
                </Button>
                <Suspense fallback={<PageSkeleton />}>
                  <CoordinatorPanel
                    classId={effectiveClassId}
                    classNameAr={classNameAr}
                    coordinatorSeat={seat}
                    subjects={subjects}
                  />
                </Suspense>
              </div>
            )}
          </BlurFade>
        )}
      </main>

      {/* Bottom Navigation Bar (hidden during Focus Mode Practice & Timed Exam; «الرسائل» ALWAYS preserved!) */}
      {!inFocusMode && !activeTimedExam && (
        <nav
          aria-label="التنقل الرئيسي للطالب"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 backdrop-blur-md safe-bottom no-print"
        >
          <div className="mx-auto grid max-w-4xl grid-cols-5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active =
                tab === item.id ||
                (item.id === 'study' && tab === 'maps') ||
                (item.id === 'home' && (tab === 'records' || tab === 'coordinator'));
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActivePractice(null);
                    setTab(item.id);
                  }}
                  className={`flex min-h-[60px] flex-col items-center justify-center gap-1 px-1 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                    active ? 'text-[var(--g)]' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span
                    className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors ${
                      active ? 'bg-[var(--g)]/15' : ''
                    }`}
                  >
                    <Icon className="h-5 w-5" strokeWidth={1.9} />
                  </span>
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Lazy Progress Sheet («تقدّمي»: Mastery Curve + Badges + Leaderboard) */}
      {progressSheetOpen && (
        <Suspense fallback={null}>
          <StudentProgressSheet
            open={progressSheetOpen}
            onOpenChange={setProgressSheetOpen}
            subjectName={activeSubject?.name || ''}
            subjectKind={activeSubject?.kind}
            masteryByLesson={masteryByLesson}
            goalPct={Math.round((activeSubject?.mastery_goal || 0.8) * 100)}
            badges={badges}
            leaderboard={leaderboard}
          />
        </Suspense>
      )}

      {/* Upgraded Subject Switcher Modal (shows Unlocked Lessons Count + Mastery % per Subject) */}
      <Dialog open={switcherOpen} onOpenChange={setSwitcherOpen}>
        <DialogContent sheet title="اختر المادة" description={classNameAr}>
          <div className="space-y-2">
            {subjects.map((sub) => {
              const selected = sub.subject_id === activeSubjectId;
              const subUnlockedCount =
                sub.subject_id === activeSubjectId
                  ? unlockedLessons.length
                  : classLessons.filter((l) => l.subject_id === sub.subject_id && isLessonUnlockedNow(l)).length;
              const subPct =
                sub.subject_id === activeSubjectId
                  ? overallPct
                  : subjectMasterySummary.get(sub.subject_id) ?? 0;

              return (
                <button
                  key={sub.subject_id}
                  type="button"
                  onClick={() => {
                    setActiveSubjectId(sub.subject_id);
                    setSwitcherOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-2xl border p-3.5 text-right transition-colors cursor-pointer ${
                    selected
                      ? 'border-[var(--g)] bg-[var(--g)]/10 font-bold'
                      : 'border-border bg-card hover:bg-muted/60'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-heading text-sm font-bold truncate">{sub.name}</div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      {subUnlockedCount} درس مفتوح • إتقان {subPct}%
                    </div>
                  </div>
                  <Badge variant={selected ? 'solid' : 'muted'} className="shrink-0 tabular-nums">
                    {subPct}%
                  </Badge>
                </button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* Exam Review Modal */}
      <Dialog open={Boolean(reviewExamData)} onOpenChange={(v) => !v && setReviewExamData(null)}>
        <DialogContent title={`التصحيح — ${reviewExamData?.exam.title || ''}`} className="max-w-2xl">
          {reviewExamData && (
            <div className="space-y-2.5">
              {reviewExamData.items.map((q, i) => (
                <div key={q.id} className="rounded-xl border border-border bg-muted/40 p-3 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold">
                      س{i + 1}: {q.question}
                    </span>
                    <Badge variant={(reviewExamData.attempt?.details_json?.[i] ?? 0) >= 0.8 ? 'success' : 'danger'}>
                      {reviewExamData.attempt?.details_json?.[i] ?? 0} / 1
                    </Badge>
                  </div>
                  <div className="text-[var(--ok)] font-semibold">
                    الإجابة: {q.correction || q.answer}
                  </div>
                  {q.explanation && <div className="text-muted-foreground">{q.explanation}</div>}
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Realtime Notifications Sheet */}
      <NotificationsSheet
        open={notifsOpen}
        onOpenChange={setNotifsOpen}
        notifications={notifications}
        onMarkAllRead={() => void markAllNotificationsRead()}
        onSelectNotification={(n) => {
          if (n.target_tab === 'exam') setTab('exam');
          else if (n.target_tab === 'study') setTab('study');
          else if (n.target_tab === 'teacher') setTab('teacher');
          else if (n.target_tab === 'records') setTab('records');
        }}
      />
    </div>
  );
}
