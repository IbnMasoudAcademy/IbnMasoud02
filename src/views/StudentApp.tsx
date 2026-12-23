import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Bell,
  BookOpen,
  Bookmark,
  Brain,
  Calendar,
  CalendarCheck2,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Flame,
  GitFork,
  HeartHandshake,
  History,
  Home,
  Lock,
  MessageSquare,
  NotebookPen,
  Play,
  Send,
  ShieldAlert,
  Sparkles,
  Star,
  Trophy,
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
  computeStreak,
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
import { NumberTicker } from '@/components/magicui/NumberTicker';
import { BorderBeam } from '@/components/magicui/BorderBeam';
import { BlurFade } from '@/components/magicui/BlurFade';
import { TopAppBar } from '@/components/shared/TopAppBar';
import { ToolsSheetDialog } from '@/components/shared/ToolsSheetDialog';
import { GlobalBannerBar } from '@/components/shared/GlobalBannerBar';
import { NotificationsSheet } from '@/components/shared/NotificationsSheet';
import { AudioPlayer } from '@/components/shared/AudioPlayer';
import { DiagramImage } from '@/components/shared/DiagramImage';
import { MindMapViewer } from '@/components/shared/MindMapViewer';
import { PracticeSession } from './student/PracticeSession';
import { TimedExamRunner } from './student/TimedExamRunner';
import { StudentRecordsView } from './student/StudentRecordsView';

const StudentMasteryChart = lazy(() =>
  import('@/components/shared/StudentMasteryChart').then((m) => ({ default: m.StudentMasteryChart }))
);
const CoordinatorPanel = lazy(() =>
  import('./student/CoordinatorPanel').then((m) => ({ default: m.CoordinatorPanel }))
);
const ControlledChatPanel = lazy(() =>
  import('./shared/ControlledChatPanel').then((m) => ({ default: m.ControlledChatPanel }))
);

type StudentTab = 'home' | 'study' | 'practice' | 'maps' | 'exam' | 'teacher' | 'records' | 'coordinator';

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
  onOpenSettings?: () => void;
  onLogout: () => void;
  onTimedExamActiveChange?: (active: boolean) => void;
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
  onOpenSettings,
  onLogout,
  onTimedExamActiveChange,
}: StudentAppProps) {
  const effectiveClassId = previewClassId || profile.class_id || 'prep';
  const seat = profile.seat || 0;

  const [tab, setTab] = useState<StudentTab>('home');
  const [loadingBoot, setLoadingBoot] = useState(true);
  const [loadingSubject, setLoadingSubject] = useState(false);

  // Core data
  const [classNameAr, setClassNameAr] = useState('الفرقة الدراسية');
  const [subjects, setSubjects] = useState<SubjectRow[]>([]);
  const [classLessons, setClassLessons] = useState<LessonRow[]>([]);
  const [isCoordinator, setIsCoordinator] = useState<boolean>(Boolean(profile.is_coordinator));
  const [chatMutedUntil, setChatMutedUntil] = useState<string | null>(null);
  const [chatQuestionDraft, setChatQuestionDraft] = useState<ChatQuestionDraft | null>(null);
  const [activeSubjectId, setActiveSubjectId] = useState<string>(previewSubjectId || '');
  const [switcherOpen, setSwitcherOpen] = useState(false);

  // Active subject bundle (strictly per-subject lazy fetch!)
  const [lessons, setLessons] = useState<LessonRow[]>([]);
  const [questions, setQuestions] = useState<QuestionRow[]>([]);
  const [mindMaps, setMindMaps] = useState<MindMapRow[]>([]);

  // Student personal state
  const [progressMap, setProgressMap] = useState<Map<string, StudentProgressRow>>(() => new Map());
  const [studyDays, setStudyDays] = useState<Map<number, number>>(() => new Map());
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<string>>(() => new Set());
  const [notesMap, setNotesMap] = useState<Map<string, StudentLessonNoteRow>>(() => new Map());

  // Exams, attendance, messages, notifications, banners, leaderboard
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

  // Notify root App.tsx whenever a timed exam is running so OTA updater never reloads mid-exam
  useEffect(() => {
    const active = Boolean(activeTimedExam);
    onTimedExamActiveChange?.(active);
    return () => {
      onTimedExamActiveChange?.(false);
    };
  }, [activeTimedExam, onTimedExamActiveChange]);
  const [reviewExamData, setReviewExamData] = useState<{
    exam: ExamRow;
    attempt: ExamAttemptRow | null;
    items: QuestionRow[];
  } | null>(null);
  const [customLessons, setCustomLessons] = useState<Set<number>>(() => new Set());
  const [customCount, setCustomCount] = useState(15);
  const [syncState, setSyncState] = useState<'saved' | 'pending' | 'offline'>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'saved'
  );
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [rtReconnectKey, setRtReconnectKey] = useState(0);
  const [dailyReminderOn, setDailyReminderOn] = useState<boolean>(() => isDailyStudyReminderEnabled());
  const examBackTapRef = useRef(0);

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

  // 1) Initial Boot Fetch (class, subjects, banners, notifications, exams, attendance, grades, messages)
  const loadBoot = useCallback(async () => {
    setLoadingBoot(true);

    // Hydrate cached class/subjects metadata immediately so cold offline boots show subjects & cached lessons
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

      // Fetch all lessons across active class subjects for the "خطة الأسبوع الحالي" card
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
        const [selfRes, attSesRes, attRecRes, gradeRes, attmpRes, daysRes, bmRes] = await Promise.all([
          supabase.from('students').select('is_coordinator, chat_muted_until').eq('seat', seat).maybeSingle(),
          supabase.from('attendance_sessions').select('*').eq('class_id', effectiveClassId).order('session_date', { ascending: false }),
          supabase.from('attendance_records').select('*').eq('seat', seat),
          supabase.from('manual_grades').select('*').eq('seat', seat).order('grade_date', { ascending: false }),
          supabase.from('exam_attempts').select('*').eq('seat', seat).eq('is_preview', false),
          supabase.from('student_study_days').select('*').eq('seat', seat),
          supabase.from('student_bookmarks').select('question_id').eq('seat', seat),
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
      toast.error('تعذّر تحميل بيانات المنصة، سيتم استخدام النسخة المحفوظة محلياً');
    } finally {
      setLoadingBoot(false);
    }
  }, [effectiveClassId, isPreview, previewSubjectId, seat]);

  useEffect(() => {
    void loadBoot();
  }, [loadBoot]);

  // 2) Lazy-Load Active Subject Bundle ONLY (strictly never loads locked-lesson questions or all 16,827 questions!)
  const loadSubjectBundle = useCallback(
    async (subjId: string) => {
      if (!subjId) return;
      setLoadingSubject(true);
      setSelectedLessonNo(null);
      setSelectedMapId(null);
      setCustomLessons(new Set());

      // Show cached bundle immediately if available (strictly filtered to unlocked lessons!)
      const cached = await getCachedSubjectBundle(subjId);
      if (cached) {
        const cachedUnlocked = cached.lessons
          .filter(isLessonUnlockedNow)
          .map((l) => l.lesson_no);
        setLessons(cached.lessons);
        setQuestions(filterQuestionsByUnlockedLessons(cached.questions, cachedUnlocked));
        setMindMaps(cached.mindMaps);
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setLoadingSubject(false);
          return;
        }
      }

      try {
        // Fetch lessons & mind maps first so DB question query strictly fetches ONLY unlocked lessons
        const [lesRes, mapRes] = await Promise.all([
          supabase.from('lessons').select('*').eq('subject_id', subjId).order('lesson_no'),
          supabase.from('mind_maps').select('*').eq('subject_id', subjId).order('lesson_no'),
        ]);
        if (lesRes.error) throw lesRes.error;
        if (mapRes.error) throw mapRes.error;

        const lesList = (lesRes.data || []) as LessonRow[];
        // Never wipe a valid local offline cache with an empty unauthenticated RLS response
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
      } finally {
        setLoadingSubject(false);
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

  // 3) Supabase Realtime Subscriptions (Notifications Bell, Global Banners — re-binds on app resume!)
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

  // 4) Auto-resync on Android app resume / tab visibility / online reconnect (1.5s debounced)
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

  // 5) Android Hardware Back Button hierarchy (sub-views -> non-home tabs -> exam confirmation -> root exit)
  useAndroidBackHandler(
    useCallback(() => {
      if (activeTimedExam) {
        const now = Date.now();
        if (now - examBackTapRef.current <= 2000) {
          examBackTapRef.current = 0;
          setActiveTimedExam(null);
          toast.info('تم الخروج مؤقتاً من شاشة الامتحان — إجاباتك محفوظة محلياً');
        } else {
          examBackTapRef.current = now;
          toast.warning('يوجد امتحان مؤقت جارٍ! اضغط رجوع مرة أخرى خلال ثانيتين للخروج (إجاباتك محفوظة محلياً)');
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

  // Computed metrics for active subject (STRICT lesson-by-lesson gatekeeping)
  const unlockedLessons = useMemo(
    () => lessons.filter(isLessonUnlockedNow),
    [lessons]
  );

  const lockedLessonsCount = Math.max(0, lessons.length - unlockedLessons.length);

  const unlockedLessonSet = useMemo(
    () => new Set(unlockedLessons.map((l) => l.lesson_no)),
    [unlockedLessons]
  );

  const studyItems = useMemo(
    () => filterQuestionsByUnlockedLessons(questions, unlockedLessonSet),
    [questions, unlockedLessonSet]
  );

  const unlockedMindMaps = useMemo(
    () => mindMaps.filter((m) => !m.lesson_no || unlockedLessonSet.has(m.lesson_no)),
    [mindMaps, unlockedLessonSet]
  );

  const openStudyLesson = useCallback(
    (les: LessonRow) => {
      if (!isLessonUnlockedNow(les)) {
        toast.info('هذا الدرس مغلق حالياً حتى يُشرح في الحلقة');
        return;
      }
      setSelectedLessonNo(les.lesson_no);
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
        toast.info('هذا الدرس مغلق حالياً ولا يمكن التدرب عليه قبل فتحه');
        return;
      }
      const lesItems = studyItems.filter((q) => q.lesson_no === les.lesson_no);
      if (lesItems.length === 0) {
        toast.info('لا توجد أسئلة متاحة لهذا الدرس حالياً');
        return;
      }
      startPracticeSession(
        `تدرّب على الدرس ${les.lesson_no} فقط: ${les.name}`,
        lesItems
          .slice()
          .sort((a, b) => (progressMap.get(a.id)?.box || 0) - (progressMap.get(b.id)?.box || 0))
      );
    },
    [progressMap, startPracticeSession, studyItems, unlockedLessonSet]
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

  const masteredCount = useMemo(
    () => studyItems.filter((q) => (progressMap.get(q.id)?.box || 0) >= 4).length,
    [progressMap, studyItems]
  );

  const overallPct = useMemo(() => {
    if (studyItems.length === 0) return 0;
    const sum = studyItems.reduce((acc, q) => acc + (progressMap.get(q.id)?.box || 0) / 5, 0);
    return Math.round((sum / studyItems.length) * 100);
  }, [progressMap, studyItems]);

  const streak = useMemo(() => computeStreak(studyDays), [studyDays]);
  const dailyData = useMemo(
    () => buildDailyQueue(studyItems, progressMap, activeSubject?.daily_size || 15),
    [activeSubject?.daily_size, progressMap, studyItems]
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
        streak,
        masteredTraps: studyItems.filter((q) => q.is_trap && (progressMap.get(q.id)?.box || 0) >= 4).length,
        attendancePct,
      }),
    [attendancePct, masteryByLesson, progressMap, streak, studyItems]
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
      // Never let IndexedDB/network failures freeze the practice session UI
      try {
        await enqueueOfflineSync({ id: buildProgressSyncId(next), kind: 'progress', payload: progPayload });
        await enqueueOfflineSync({ id: `day:${seat}:${t}`, kind: 'study_day', payload: dayPayload });
      } catch {
        // Ignore secondary storage errors (e.g., private browsing quota)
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
      toast.success('تم الحفظ في المفضلة للمراجعة لاحقاً');
    }
  };

  const handleSaveLessonNote = async (lessonNo: number, content: string, audioPosSec?: number) => {
    if (!activeSubject) return;
    const key = `${activeSubject.subject_id}:${lessonNo}`;
    const existing = notesMap.get(key);
    const row: StudentLessonNoteRow = {
      seat,
      subject_id: activeSubject.subject_id,
      lesson_no: lessonNo,
      content,
      audio_pos_sec: audioPosSec !== undefined ? audioPosSec : existing?.audio_pos_sec || 0,
      updated_at: new Date().toISOString(),
    };
    setNotesMap((prev) => new Map(prev).set(key, row));
    if (isPreview || !seat) return;

    if (!navigator.onLine) {
      await enqueueOfflineSync({ id: `note:${seat}:${key}`, kind: 'note', payload: row as unknown as Record<string, unknown> });
      toast.info('تم حفظ الملاحظة محلياً وستتم مزامنتها عند عودة الإنترنت');
      return;
    }
    const { error } = await supabase
      .from('student_lesson_notes')
      .upsert(row, { onConflict: 'seat,subject_id,lesson_no' });
    if (!error && audioPosSec === undefined) {
      toast.success('تم حفظ ملاحظاتك على الدرس');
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

  // Current Week Plan ("خطة الأسبوع الحالي"): Next Prep lessons + Week-assigned lessons + Active exams across all class subjects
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

    // 1) Next Prep lessons across all subjects (highest priority)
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

    // 2) Lessons explicitly assigned to this week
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

    // 3) Active exams for this week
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

  const renderWeeklyPlanCard = () => {
    const doneCount = weeklyPlanItems.filter((i) => i.done).length;
    return (
      <Card className="border-[var(--g)]/25 bg-card">
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="flex items-center gap-2">
              <Calendar className="h-4 w-4 text-[var(--g)]" />
              <span>خطة الأسبوع الحالي والتحضير القادم</span>
            </span>
            <Badge variant={weeklyPlanItems.length > 0 && doneCount === weeklyPlanItems.length ? 'success' : 'gold'}>
              {weeklyPlanItems.length > 0 ? `تم ${doneCount} من ${weeklyPlanItems.length}` : 'محدّثة تلقائياً'}
            </Badge>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {weeklyPlanItems.length === 0 ? (
            <p className="text-xs text-muted-foreground leading-relaxed">
              لا توجد دروس تحضير قادمة أو امتحانات مجدولة لهذا الأسبوع بعد — تابع وردك اليومي من الدروس المفتوحة.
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
                    setActiveSubjectId(item.subjectId);
                  }
                  setTab('study');
                  if (item.lessonNo !== undefined) {
                    setSelectedLessonNo(item.lessonNo);
                  }
                }}
                className={`flex w-full items-center justify-between gap-2.5 rounded-xl border p-3 text-right transition-colors cursor-pointer ${
                  item.kind === 'prep'
                    ? 'border-[var(--gold)]/60 bg-[var(--partbg)]/40 hover:bg-[var(--partbg)]/70'
                    : 'border-border bg-muted/30 hover:border-[var(--g)]'
                }`}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {item.kind === 'prep' ? (
                      <Badge variant="gold">
                        <Star className="h-3 w-3 fill-current" />
                        <span>تحضير اللقاء القادم</span>
                      </Badge>
                    ) : item.kind === 'exam' ? (
                      <Badge variant="danger">امتحان الأسبوع</Badge>
                    ) : (
                      <Badge variant="default">درس الأسبوع</Badge>
                    )}
                    <Badge variant="muted">{item.subjectName}</Badge>
                  </div>
                  <div className="truncate font-heading text-xs font-bold text-foreground">{item.title}</div>
                </div>
                <Badge variant={item.done ? 'success' : 'muted'} className="shrink-0">
                  {item.done ? 'تم ✓' : 'متبقي'}
                </Badge>
              </button>
            ))
          )}
        </CardContent>
      </Card>
    );
  };

  // Strictly MAX 5 Bottom Tabs on Mobile (UX/UI Global Standards Guide p.7)
  const navItems: { id: StudentTab; label: string; icon: typeof Home }[] = [
    { id: 'home', label: 'الرئيسية', icon: Home },
    { id: 'study', label: 'ذاكر', icon: BookOpen },
    { id: 'practice', label: 'تدرّب', icon: Brain },
    { id: 'exam', label: 'امتحان', icon: ClipboardCheck },
    { id: 'teacher', label: 'الرسائل', icon: MessageSquare },
  ];

  return (
    <div className="min-h-dvh bg-background text-foreground">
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

      {/* Consolidated Tools & Secondary Resources Sheet («أدوات») */}
      <ToolsSheetDialog
        open={toolsOpen}
        onOpenChange={setToolsOpen}
        roleKind="student"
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
      />

      <main className="mx-auto max-w-4xl px-3.5 sm:px-5 pt-4 app-pb">
        <GlobalBannerBar banners={banners} />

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
              startPracticeSession(activePractice.title, shuffle(activePractice.items))
            }
          />
        ) : (
          <BlurFade key={`${tab}-${activeSubjectId}`}>
            {/* ==================== TAB 1: HOME ==================== */}
            {tab === 'home' && (
              <div className="space-y-4">
                {/* Greeting Hero */}
                <Card className="relative overflow-hidden border-0 bg-[var(--gfield)] text-white islamic-hero-pattern shadow-md">
                  <BorderBeam duration={11} colorFrom="#F6C935" colorTo="#5BE0AA" />
                  <CardContent className="p-5 space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-xs font-medium text-white/80">
                          {classNameAr} • {activeSubject?.name}
                        </div>
                        <h1 className="mt-1 font-heading text-xl font-bold">
                          أهلاً بك يا {firstName(profile.name)}
                        </h1>
                        <p className="mt-1 text-xs text-white/85">
                          أتقنت <strong className="text-[var(--gold)]">{masteredCount}</strong> من{' '}
                          <strong>{studyItems.length}</strong> سؤالاً متاحاً في هذه المادة
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isCoordinator && !isPreview && (
                          <button
                            type="button"
                            onClick={() => setTab('coordinator')}
                            className="flex flex-col items-center rounded-2xl bg-[var(--gold)] px-3 py-2 text-center text-[#1D1500] hover:brightness-95 transition-all cursor-pointer shadow-xs"
                          >
                            <HeartHandshake className="h-5 w-5" />
                            <span className="mt-0.5 text-[10px] font-extrabold">مهام المنسّق</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setTab('records')}
                          className="flex flex-col items-center rounded-2xl bg-white/12 px-3 py-2 text-center hover:bg-white/20 transition-colors cursor-pointer"
                        >
                          <Award className="h-5 w-5 text-[var(--gold)]" />
                          <span className="mt-0.5 text-[10px] font-bold">سجلي وشهادتي</span>
                        </button>
                      </div>
                    </div>

                    {/* 3 Live KPI Counters */}
                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-2xl bg-black/20 p-2.5 text-center">
                        <div className="text-lg font-extrabold text-[var(--gold)]">
                          <NumberTicker value={overallPct} suffix="%" />
                        </div>
                        <div className="text-[10px] text-white/80">نسبة الإتقان</div>
                      </div>
                      <div className="rounded-2xl bg-black/20 p-2.5 text-center">
                        <div className="flex items-center justify-center gap-1 text-lg font-extrabold text-[#5BE0AA]">
                          <Flame className="h-4 w-4 text-[var(--gold)]" />
                          <NumberTicker value={streak} />
                        </div>
                        <div className="text-[10px] text-white/80">أيام المداومة</div>
                      </div>
                      <div className="rounded-2xl bg-black/20 p-2.5 text-center">
                        <div className="text-lg font-extrabold text-white">
                          <NumberTicker value={attendancePct ?? 100} suffix="%" />
                        </div>
                        <div className="text-[10px] text-white/80">نسبة الحضور</div>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Pending Timed Exam Alert */}
                {pendingExam && (
                  <Card className="border-[var(--gold)] bg-[var(--partbg)]/60">
                    <CardContent className="flex items-center justify-between gap-3 p-3.5">
                      <div className="min-w-0">
                        <Badge variant="gold">امتحان مؤقت متاح الآن</Badge>
                        <div className="mt-1 truncate font-heading text-sm font-bold">{pendingExam.title}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {pendingExam.question_ids.length} سؤالاً • {pendingExam.duration_min || 'مفتوح'} دقيقة
                        </div>
                      </div>
                      <Button variant="gold" size="sm" onClick={() => setActiveTimedExam(pendingExam)}>
                        <Play className="h-4 w-4" />
                        <span>ابدأ</span>
                      </Button>
                    </CardContent>
                  </Card>
                )}

                {/* Current Week Plan & Next Prep Card */}
                {renderWeeklyPlanCard()}

                {/* Continue Where You Left Off Card */}
                {lastStudyLoc && !isPreview && (
                  <Card className="border-[var(--g)]/35 bg-card">
                    <CardContent className="flex items-center justify-between gap-3 p-3.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--g)]/12 text-[var(--g)]">
                          <History className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-[var(--g)]">استكمال المذاكرة من حيث توقفت</div>
                          <div className="truncate font-heading text-sm font-bold text-foreground">
                            الدرس {lastStudyLoc.lessonNo}: {lastStudyLoc.lessonName}
                          </div>
                          {lastStudyLoc.subjectName && (
                            <div className="text-[11px] text-muted-foreground truncate">
                              {lastStudyLoc.subjectName}
                            </div>
                          )}
                        </div>
                      </div>
                      <Button
                        size="sm"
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
                        <Play className="h-3.5 w-3.5" />
                        <span>متابعة</span>
                      </Button>
                    </CardContent>
                  </Card>
                )}

                {/* Daily 15-Minute Review Card */}
                <Card className="relative overflow-hidden">
                  <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-[var(--gold)]" />
                        <h2 className="font-heading text-sm font-bold">ورد المراجعة اليومي (15 دقيقة)</h2>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {dailyData.queue.length > 0
                          ? `جاهز لك ${dailyData.queue.length} سؤالاً من الدروس المفتوحة (${dailyData.dueCount} للمراجعة + ${dailyData.freshCount} جديد)`
                          : 'أحسنت! أنهيت مراجعتك اليومية لهذه المادة'}
                      </p>
                    </div>
                    <Button
                      disabled={dailyData.queue.length === 0}
                      onClick={() =>
                        startPracticeSession(
                          `المراجعة اليومية — ${activeSubject?.short_name || ''}`,
                          dailyData.queue
                        )
                      }
                    >
                      <Play className="h-4 w-4" />
                      <span>{dailyData.queue.length > 0 ? 'ابدأ الورد اليومي' : 'أنهيت اليوم'}</span>
                    </Button>
                  </CardContent>
                </Card>

                {/* Mastery Curve per Lesson with 80% Goal Line */}
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center justify-between text-sm">
                      <span>منحنى الإتقان عبر الدروس</span>
                      <Badge variant="default">الهدف {Math.round((activeSubject?.mastery_goal || 0.8) * 100)}%</Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {loadingSubject ? (
                      <div className="h-44 animate-pulse rounded-xl bg-muted" />
                    ) : masteryByLesson.length === 0 ? (
                      <p className="py-6 text-center text-xs text-muted-foreground">
                        {activeSubject?.kind === 'تلاوة'
                          ? 'هذه مادة تلاوة وحلقات قرآن — تابع تقييماتك وحضورك في تبويب «سجلي وشهادتي».'
                          : 'لا توجد دروس متاحة حالياً في هذه المادة.'}
                      </p>
                    ) : (
                      <Suspense fallback={<div className="h-48 animate-pulse rounded-xl bg-muted" />}>
                        <StudentMasteryChart
                          data={masteryByLesson}
                          goalPct={Math.round((activeSubject?.mastery_goal || 0.8) * 100)}
                        />
                      </Suspense>
                    )}
                  </CardContent>
                </Card>

                {/* Achievement Badges */}
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-sm">
                      <Trophy className="h-4 w-4 text-[var(--gold)]" />
                      <span>شارات الإنجاز والمداومة</span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    {badges.map((b) => (
                      <div
                        key={b.id}
                        className={`rounded-2xl border p-3 text-center transition-all ${
                          b.unlocked
                            ? 'border-[var(--gold)]/50 bg-[var(--partbg)]/50'
                            : 'border-border bg-muted/40 opacity-60'
                        }`}
                      >
                        <div className="mx-auto mb-1.5 flex h-9 w-9 items-center justify-center rounded-xl bg-card shadow-xs">
                          {b.icon === 'flame' ? (
                            <Flame className={`h-4 w-4 ${b.unlocked ? 'text-[var(--gold)]' : 'text-muted-foreground'}`} />
                          ) : b.icon === 'shield' ? (
                            <ShieldAlert className={`h-4 w-4 ${b.unlocked ? 'text-[var(--g)]' : 'text-muted-foreground'}`} />
                          ) : b.icon === 'calendar' ? (
                            <CalendarCheck2 className={`h-4 w-4 ${b.unlocked ? 'text-[var(--ok)]' : 'text-muted-foreground'}`} />
                          ) : (
                            <Trophy className={`h-4 w-4 ${b.unlocked ? 'text-[var(--gold)]' : 'text-muted-foreground'}`} />
                          )}
                        </div>
                        <div className="font-heading text-xs font-bold">{b.title}</div>
                        <div className="mt-0.5 text-[10px] text-muted-foreground leading-snug">{b.desc}</div>
                      </div>
                    ))}
                  </CardContent>
                </Card>

                {/* Honor Roll (Leaderboard) */}
                {leaderboard.length > 0 && (
                  <Card>
                    <CardHeader>
                      <CardTitle className="flex items-center gap-2 text-sm">
                        <Award className="h-4 w-4 text-[var(--gold)]" />
                        <span>لوحة الشرف — المتفوقون في {activeSubject?.short_name}</span>
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      {leaderboard.slice(0, 7).map((entry) => (
                        <div
                          key={entry.rank_no}
                          className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                            entry.is_me
                              ? 'border-[var(--g)] bg-[var(--g)]/10 font-bold'
                              : 'border-border bg-card'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <span
                              className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-extrabold ${
                                entry.rank_no <= 3
                                  ? 'bg-[var(--gold)] text-[#1D1500]'
                                  : 'bg-muted text-muted-foreground'
                              }`}
                            >
                              {entry.rank_no}
                            </span>
                            <span>
                              {entry.display_name} {entry.is_me ? '(أنت)' : ''}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 tabular-nums">
                            <Badge variant="success">{entry.overall_pct}%</Badge>
                            <span className="text-[11px] text-muted-foreground">{entry.mastered_count} متقن</span>
                          </div>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                )}
              </div>
            )}

            {/* ==================== TAB 2: STUDY (ذاكر + المشجّرات) ==================== */}
            {tab === 'study' && (
              <div className="space-y-4">
                {/* Clean Sub-Switch between Lessons & Mind Maps */}
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted p-1">
                  <button
                    type="button"
                    onClick={() => setTab('study')}
                    className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[var(--g)] text-[var(--onG)] text-sm font-bold shadow-xs cursor-pointer"
                  >
                    <BookOpen className="h-4 w-4" />
                    <span>الدروس والمذاكرة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('maps')}
                    className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg text-muted-foreground hover:text-foreground text-sm font-bold cursor-pointer"
                  >
                    <GitFork className="h-4 w-4" />
                    <span>المشجّرات ({unlockedMindMaps.length})</span>
                  </button>
                </div>

                {selectedLessonNo === null && renderWeeklyPlanCard()}

                {selectedLessonNo === null ? (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="font-heading text-base font-bold">دروس {activeSubject?.name}</h2>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="success">{unlockedLessons.length} مفتوح</Badge>
                        {lockedLessonsCount > 0 && (
                          <Badge variant="muted">{lockedLessonsCount} مغلق</Badge>
                        )}
                      </div>
                    </div>
                    {lessons.map((les) => {
                      const unlocked = isLessonUnlockedNow(les);
                      const m = masteryByLesson.find((x) => x.lessonNo === les.lesson_no);
                      const lesQCount = m?.count || 0;
                      return (
                        <div
                          key={les.lesson_no}
                          className={`rounded-2xl border p-4 transition-all ${
                            unlocked
                              ? 'border-border bg-card hover:border-[var(--g)]'
                              : 'border-border/60 bg-muted/40 opacity-65'
                          }`}
                        >
                          <button
                            type="button"
                            disabled={!unlocked}
                            onClick={() => openStudyLesson(les)}
                            className={`w-full text-right ${unlocked ? 'cursor-pointer' : 'cursor-not-allowed'}`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Badge variant={unlocked ? 'default' : 'muted'}>الدرس {les.lesson_no}</Badge>
                                  {les.is_next_prep && (
                                    <Badge variant="gold">
                                      <Star className="h-3 w-3 fill-current" />
                                      <span>تحضير اللقاء القادم</span>
                                    </Badge>
                                  )}
                                  {!unlocked && (
                                    <Badge variant="gold">
                                      <Lock className="h-3 w-3" />
                                      <span>
                                        {les.unlock_at ? `يُفتح ${formatArDate(les.unlock_at)}` : 'مغلق حتى يُشرح'}
                                      </span>
                                    </Badge>
                                  )}
                                </div>
                                <div className="font-heading text-sm font-bold leading-snug">{les.name}</div>
                              </div>
                              {unlocked && (
                                <Badge variant={(m?.pct || 0) >= 80 ? 'success' : 'muted'}>{m?.pct || 0}%</Badge>
                              )}
                            </div>
                            {unlocked && (
                              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                <div
                                  className="h-full rounded-full bg-[var(--g)]"
                                  style={{ width: `${m?.pct || 0}%` }}
                                />
                              </div>
                            )}
                          </button>

                          {/* Per-lesson isolated actions (Lesson-by-lesson gating) */}
                          {unlocked && (
                            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => openStudyLesson(les)}
                              >
                                <BookOpen className="h-3.5 w-3.5" />
                                <span>مذاكرة الدرس</span>
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                disabled={lesQCount === 0}
                                onClick={() => startSingleLessonPractice(les)}
                              >
                                <Brain className="h-3.5 w-3.5" />
                                <span>تدرّب على أسئلة هذا الدرس فقط ({lesQCount})</span>
                              </Button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  (() => {
                    const les = lessons.find((l) => l.lesson_no === selectedLessonNo);
                    if (!les || !unlockedLessonSet.has(les.lesson_no)) return null;
                    const lesItems = studyItems.filter((q) => q.lesson_no === les.lesson_no);
                    const savedNote = notesMap.get(`${les.subject_id}:${les.lesson_no}`);
                    const orderTypes: QuestionRow['type'][] = ['card', 'cmp', 'dia', 'tf', 'multi', 'ord', 'mcq', 'sc'];

                    return (
                      <div className="space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Button size="sm" variant="outline" onClick={() => setSelectedLessonNo(null)}>
                            كل الدروس
                          </Button>
                          <Button
                            size="sm"
                            disabled={lesItems.length === 0}
                            onClick={() => startSingleLessonPractice(les)}
                          >
                            <Brain className="h-4 w-4" />
                            <span>تدرّب على أسئلة هذا الدرس فقط ({lesItems.length})</span>
                          </Button>
                        </div>

                        <Card>
                          <CardContent className="p-4 space-y-3">
                            <Badge>الدرس {les.lesson_no}</Badge>
                            <h2 className="font-heading text-base font-bold leading-snug">{les.name}</h2>

                            {/* Audio Library Player (0.75x - 2x + saved position) */}
                            {les.audio_url && (
                              <AudioPlayer
                                src={les.audio_url}
                                title={`شرح الدرس ${les.lesson_no}`}
                                initialPos={savedNote?.audio_pos_sec || 0}
                                onSavePosition={(sec) =>
                                  void handleSaveLessonNote(les.lesson_no, noteDraft, sec)
                                }
                              />
                            )}

                            {/* Lesson PDF Handout */}
                            {les.pdf_url && (
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="w-full"
                                onClick={() => void openExternalUrl(les.pdf_url)}
                              >
                                <FileText className="h-4 w-4 text-[var(--g)]" />
                                <span>تحميل / عرض ملزمة الدرس (PDF)</span>
                              </Button>
                            )}
                          </CardContent>
                        </Card>

                        {/* Personal Lesson Notes Notebook */}
                        <Card>
                          <CardHeader>
                            <CardTitle className="flex items-center gap-2 text-sm">
                              <NotebookPen className="h-4 w-4 text-[var(--gold)]" />
                              <span>كراسة ملاحظاتي وفوائدي على الدرس</span>
                            </CardTitle>
                          </CardHeader>
                          <CardContent className="space-y-2">
                            <Textarea
                              value={noteDraft}
                              onChange={(e) => setNoteDraft(e.target.value)}
                              placeholder="دوّن هنا فوائد الدرس أو المسائل التي تريد مراجعتها..."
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
                          </CardContent>
                        </Card>

                        {/* Organized Lesson Facts & Questions */}
                        {orderTypes.map((t) => {
                          const group = lesItems
                            .filter((q) => q.type === t)
                            .sort((a, b) => questionFreq(b) - questionFreq(a));
                          if (group.length === 0) return null;
                          return (
                            <div key={t} className="space-y-2">
                              <h3 className="font-heading text-sm font-bold text-[var(--g)]">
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
                                        aria-label="حفظ في المفضلة"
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
                                    {q.is_trap && <Badge variant="gold">فخ متكرر</Badge>}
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
                                          ? `خطأ — التصويب: ${q.correction}`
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
                    );
                  })()
                )}
              </div>
            )}

            {/* ==================== TAB 3: PRACTICE (تدرّب — بوابة بوابة / درس درس) ==================== */}
            {tab === 'practice' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-heading text-base font-bold">التدريب درساً بدرس (الدروس المفتوحة فقط)</h2>
                    <p className="text-xs text-muted-foreground">
                      لا تظهر أبداً أي أسئلة من دروس مغلقة لم تُشرح بعد
                      {lockedLessonsCount > 0 ? ` (${lockedLessonsCount} درساً مغلقاً محمياً)` : ''}.
                    </p>
                  </div>
                  <Badge variant="success">
                    {unlockedLessons.length} درس مفتوح • {studyItems.length} سؤال
                  </Badge>
                </div>

                {/* Per-Lesson Isolated Practice List */}
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center justify-between text-sm">
                      <span>تدرّب على كل درس على حدة</span>
                      <Badge variant="muted">بوابة بوابة</Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {unlockedLessons.length === 0 ? (
                      <p className="py-5 text-center text-xs text-muted-foreground">
                        لا توجد دروس مفتوحة بعد في هذه المادة — بمجرد فتح المعلم لأول درس ستظهر تدريباته هنا.
                      </p>
                    ) : (
                      unlockedLessons.map((les) => {
                        const m = masteryByLesson.find((x) => x.lessonNo === les.lesson_no);
                        const qCount = m?.count || 0;
                        return (
                          <div
                            key={les.lesson_no}
                            className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 rounded-xl border border-border bg-muted/25 p-3"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Badge variant="default">الدرس {les.lesson_no}</Badge>
                                <Badge variant={(m?.pct || 0) >= 80 ? 'success' : 'muted'}>
                                  إتقان {m?.pct || 0}%
                                </Badge>
                              </div>
                              <div className="font-heading text-sm font-bold leading-snug">{les.name}</div>
                            </div>
                            <Button
                              size="sm"
                              className="w-full sm:w-auto shrink-0"
                              disabled={qCount === 0}
                              onClick={() => startSingleLessonPractice(les)}
                            >
                              <Brain className="h-3.5 w-3.5" />
                              <span>تدرّب على هذا الدرس فقط ({qCount})</span>
                            </Button>
                          </div>
                        );
                      })
                    )}
                  </CardContent>
                </Card>

                {/* Scoped Comprehensive Practice (Unlocked Lessons ONLY) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-heading text-sm font-bold text-foreground">
                      التدريب الشامل (على الدروس المفتوحة التي شُرحت فقط — {unlockedLessons.length} درساً)
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <Card className="border-[var(--g)]/40 bg-[var(--g)]/5 sm:col-span-2">
                      <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="font-heading text-sm font-bold text-[var(--g)]">
                            التدريب الشامل للدروس المفتوحة فقط
                          </div>
                          <p className="text-xs text-muted-foreground">
                            مزيج عشوائي من جميع الدروس التي شُرحت حتى الآن ({studyItems.length} سؤالاً متاحاً)
                          </p>
                        </div>
                        <Button
                          size="sm"
                          disabled={studyItems.length === 0}
                          onClick={() =>
                            startPracticeSession(
                              `التدريب الشامل (الدروس المفتوحة — ${activeSubject?.short_name || ''})`,
                              shuffle(studyItems).slice(0, Math.min(25, studyItems.length))
                            )
                          }
                        >
                          <Play className="h-3.5 w-3.5" />
                          <span>ابدأ الشامل</span>
                        </Button>
                      </CardContent>
                    </Card>

                    <Card className="hover:border-[var(--g)] transition-colors">
                      <CardContent className="p-4 flex items-center justify-between gap-3">
                        <div>
                          <div className="font-heading text-sm font-bold">المراجعة اليومية</div>
                          <p className="text-xs text-muted-foreground">تكرار متباعد ذكي ({dailyData.queue.length} سؤالاً)</p>
                        </div>
                        <Button
                          size="sm"
                          disabled={dailyData.queue.length === 0}
                          onClick={() => startPracticeSession('المراجعة اليومية', dailyData.queue)}
                        >
                          ابدأ
                        </Button>
                      </CardContent>
                    </Card>

                  <Card className="hover:border-[var(--gold)] transition-colors">
                    <CardContent className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-heading text-sm font-bold">المفضلة (Bookmarks)</div>
                        <p className="text-xs text-muted-foreground">
                          الأسئلة التي حفظتها للمراجعة ({studyItems.filter((q) => bookmarkedIds.has(q.id)).length})
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="gold"
                        disabled={studyItems.filter((q) => bookmarkedIds.has(q.id)).length === 0}
                        onClick={() =>
                          startPracticeSession(
                            'تدريب على الأسئلة المفضلة',
                            shuffle(studyItems.filter((q) => bookmarkedIds.has(q.id)))
                          )
                        }
                      >
                        ابدأ
                      </Button>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardContent className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-heading text-sm font-bold">الفخاخ المتكررة</div>
                        <p className="text-xs text-muted-foreground">
                          تنبيهات المواضع الدقيقة ({studyItems.filter((q) => q.is_trap).length} سؤالاً)
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={studyItems.filter((q) => q.is_trap).length === 0}
                        onClick={() =>
                          startPracticeSession(
                            'تدريب الفخاخ المتكررة',
                            shuffle(studyItems.filter((q) => q.is_trap)).slice(0, 15)
                          )
                        }
                      >
                        ابدأ
                      </Button>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardContent className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-heading text-sm font-bold">الأكثر تكراراً في الامتحانات</div>
                        <p className="text-xs text-muted-foreground">أهم الأسئلة الموزونة حسب المصادر</p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={studyItems.length === 0}
                        onClick={() =>
                          startPracticeSession(
                            'الأكثر تكراراً',
                            wpick(
                              studyItems.filter((q) => q.type !== 'sc'),
                              15
                            )
                          )
                        }
                      >
                        ابدأ
                      </Button>
                    </CardContent>
                  </Card>

                  <Card className="sm:col-span-2">
                    <CardContent className="p-4 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-heading text-sm font-bold">أخطائي السابقة</div>
                        <p className="text-xs text-muted-foreground">
                          أسئلة لم تصل فيها للإتقان بعد (
                          {studyItems.filter((q) => {
                            const p = progressMap.get(q.id);
                            return p && p.last_score < 0.8;
                          }).length}
                          )
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={
                          studyItems.filter((q) => {
                            const p = progressMap.get(q.id);
                            return p && p.last_score < 0.8;
                          }).length === 0
                        }
                        onClick={() =>
                          startPracticeSession(
                            'مراجعة أخطائي السابقة',
                            shuffle(
                              studyItems.filter((q) => {
                                const p = progressMap.get(q.id);
                                return p && p.last_score < 0.8;
                              })
                            ).slice(0, 15)
                          )
                        }
                      >
                        ابدأ
                      </Button>
                    </CardContent>
                  </Card>
                  </div>
                </div>

                {/* Custom Practice Builder */}
                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm">تدريب مخصص حسب الدروس</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex flex-wrap gap-1.5">
                      {lessons
                        .filter(isLessonUnlockedNow)
                        .map((l) => {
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
                              className={`rounded-xl border px-2.5 py-1.5 text-xs font-semibold cursor-pointer ${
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
                        {[10, 15, 25, 40].map((c) => (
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
                        ابدأ التدريب المخصص
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}

            {/* ==================== TAB 4: MIND MAPS (المشجّرات داخل ذاكر) ==================== */}
            {tab === 'maps' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-muted p-1">
                  <button
                    type="button"
                    onClick={() => setTab('study')}
                    className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg text-muted-foreground hover:text-foreground text-sm font-bold cursor-pointer"
                  >
                    <BookOpen className="h-4 w-4" />
                    <span>الدروس والمذاكرة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('maps')}
                    className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[var(--g)] text-[var(--onG)] text-sm font-bold shadow-xs cursor-pointer"
                  >
                    <GitFork className="h-4 w-4" />
                    <span>المشجّرات ({unlockedMindMaps.length})</span>
                  </button>
                </div>
                <div className="flex items-center justify-between">
                  <h2 className="font-heading text-base font-bold">المشجّرات الذهنية التفاعلية</h2>
                  <Badge variant="muted">{unlockedMindMaps.length} مشجّرة</Badge>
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
                      لا توجد مشجرات مفتوحة لهذه المادة حالياً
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

            {/* ==================== TAB 5: EXAMS (امتحان) ==================== */}
            {tab === 'exam' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-heading text-base font-bold">الامتحانات المؤقتة والتجريبية</h2>
                  <Button size="sm" variant="outline" onClick={() => setTab('records')}>
                    <Award className="h-4 w-4 text-[var(--gold)]" />
                    <span>سجلي وشهادتي</span>
                  </Button>
                </div>

                {/* Timed Exams */}
                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold text-muted-foreground">الامتحانات الرسمية المؤقتة</h3>
                  {exams.length === 0 ? (
                    <Card>
                      <CardContent className="py-6 text-center text-xs text-muted-foreground">
                        لا توجد امتحانات مؤقتة منشورة حالياً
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
                                  <Badge variant="success">تم التسليم ({att.pct}%)</Badge>
                                ) : expired ? (
                                  <Badge variant="danger">انتهى الموعد</Badge>
                                ) : (
                                  <Badge variant="gold">متاح</Badge>
                                )}
                              </div>
                              <div className="text-[11px] text-muted-foreground">
                                {ex.question_ids.length} سؤالاً • المدة: {ex.duration_min || 'مفتوحة'} دقيقة
                                {ex.deadline_at ? ` • حتى ${formatArDate(ex.deadline_at)}` : ''}
                              </div>
                            </div>

                            {isDone ? (
                              <Button size="sm" variant="outline" onClick={() => void handleReviewExam(ex)}>
                                عرض التصحيح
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
                                  {att?.status === 'started' ? 'أكمل الامتحان' : 'ابدأ الامتحان'}
                                </Button>
                              </div>
                            ) : null}
                          </CardContent>
                        </Card>
                      );
                    })
                  )}
                </div>

                {/* Mock Exam Generator */}
                {activeSubject?.mock_blueprint && (
                  <Card className="border-[var(--g)]/30">
                    <CardHeader>
                      <CardTitle className="text-sm">امتحان تجريبي شامل ({activeSubject.short_name})</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <p className="text-xs text-muted-foreground">
                        محاكاة كاملة لمواصفات الامتحان النهائي ({activeSubject.mock_blueprint.total} درجة •{' '}
                        {activeSubject.mock_blueprint.minutes} دقيقة) من الدروس المفتوحة في أي وقت.
                      </p>
                      <Button
                        className="w-full"
                        variant="outline"
                        disabled={studyItems.length === 0}
                        onClick={() => {
                          if (!activeSubject.mock_blueprint) return;
                          const sections = buildMockExamQuestions(studyItems, activeSubject.mock_blueprint);
                          const flat = sections.flatMap((s) => s.items);
                          if (flat.length === 0) {
                            toast.info('لا توجد أسئلة كافية لبناء امتحان تجريبي');
                            return;
                          }
                          startPracticeSession(`امتحان تجريبي — ${activeSubject.short_name}`, flat);
                        }}
                      >
                        <CheckCircle2 className="h-4 w-4 text-[var(--g)]" />
                        <span>ابدأ امتحاناً تجريبياً الآن</span>
                      </Button>
                    </CardContent>
                  </Card>
                )}
              </div>
            )}

            {/* ==================== TAB 5: MESSAGES & GROUPS (الرسائل والمجموعات المنضبط) ==================== */}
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

            {/* ==================== TAB 7: RECORDS & CERTIFICATE ==================== */}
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

            {/* ==================== TAB 8: CLASS COORDINATOR (ONLY IF is_coordinator === true) ==================== */}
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

      {/* Fixed Safe-Area Bottom Navigation Bar (hidden during PracticeSession & TimedExamRunner to avoid blocking taps) */}
      {!activePractice && !activeTimedExam && (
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

      {/* Subject Switcher Bottom Sheet */}
      <Dialog open={switcherOpen} onOpenChange={setSwitcherOpen}>
        <DialogContent sheet title="اختر المادة الدراسية" description={`مواد ${classNameAr} المفعّلة حالياً`}>
          <div className="space-y-2">
            {subjects.map((sub) => {
              const selected = sub.subject_id === activeSubjectId;
              return (
                <button
                  key={sub.subject_id}
                  type="button"
                  onClick={() => {
                    setActiveSubjectId(sub.subject_id);
                    setSwitcherOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-2xl border p-3.5 text-right transition-colors cursor-pointer ${
                    selected
                      ? 'border-[var(--g)] bg-[var(--g)]/10 font-bold'
                      : 'border-border bg-card hover:bg-muted/60'
                  }`}
                >
                  <div>
                    <div className="font-heading text-sm font-bold">{sub.name}</div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      {sub.kind} • الفصل {sub.term}
                    </div>
                  </div>
                  {selected && <Badge variant="solid">الحالية</Badge>}
                </button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>

      {/* Exam Review Modal */}
      <Dialog open={Boolean(reviewExamData)} onOpenChange={(v) => !v && setReviewExamData(null)}>
        <DialogContent
          title={`التصحيح النموذجي — ${reviewExamData?.exam.title || ''}`}
          className="max-w-2xl"
        >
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
                    الإجابة النموذجية: {q.correction || q.answer}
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
