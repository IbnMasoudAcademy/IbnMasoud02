import { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpCircle,
  BookOpen,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  FileText,
  FileUp,
  GitFork,
  Link2,
  Loader2,
  Lock,
  Plus,
  Save,
  Sparkles,
  Star,
  Trash2,
  Unlock,
  Youtube,
} from 'lucide-react';
import { toast } from 'sonner';
import { callStaffAction, supabase } from '@/lib/supabase';
import { MAX_INTERACTIVE_PACK_BYTES, validateInteractivePack } from '@/lib/interactiveLessons';
import {
  fetchQuestionTextsByIds,
  fetchStaffExamPool,
  fetchStaffQuestionsPage,
  STAFF_BANK_PAGE_SIZE,
  type StaffBankFilter,
  type StaffQuestionCounts,
} from '@/lib/questionQueries';
import type {
  ExamAttemptRow,
  ExamRow,
  LessonRow,
  MindMapRow,
  QuestionRow,
  QuestionType,
  SubjectRow,
} from '@/lib/types';
import { wpick } from '@/lib/scoring';
import { buildWaMessage, waShare } from '@/lib/whatsapp';
import { openExternalUrl } from '@/lib/nativeLinks';
import {
  formatArDate,
  isLessonUnlockedNow,
  QUESTION_TYPE_AR,
  QUESTION_TYPE_FROM_AR,
} from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input, SelectNative, Textarea } from '@/components/ui/input';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';

interface Props {
  classId: string;
  subject: SubjectRow;
  lessons: LessonRow[];
  questionCounts: StaffQuestionCounts;
  mindMaps: MindMapRow[];
  exams: ExamRow[];
  attempts: ExamAttemptRow[];
  onRefresh: () => void;
}

export function BankAndExamsPanel({
  classId,
  subject,
  lessons,
  questionCounts,
  mindMaps,
  exams,
  attempts,
  onRefresh,
}: Props) {
  const [subTab, setSubTab] = useState<'lessons' | 'bank' | 'exams' | 'maps'>('lessons');

  // Lesson edit modal
  const [editingLesson, setEditingLesson] = useState<LessonRow | null>(null);
  const [lesUnlockAt, setLesUnlockAt] = useState('');
  const [lesWeekStart, setLesWeekStart] = useState('');
  const [lesPdf, setLesPdf] = useState('');
  const [uploadingPack, setUploadingPack] = useState(false);

  // Bulk lesson lock/unlock confirmation state
  const [bulkLessonConfirm, setBulkLessonConfirm] = useState<{
    mode: 'lock_all' | 'unlock_up_to' | 'unlock_all';
    lessonNo?: number;
    lessonName?: string;
  } | null>(null);
  const [bulkLessonSaving, setBulkLessonSaving] = useState(false);

  // Subject 3 Golden Resource Links editor (YouTube + PDF + NotebookLM)
  const [resBookUrl, setResBookUrl] = useState(subject.book_url || '');
  const [resYoutubeUrl, setResYoutubeUrl] = useState(subject.youtube_playlist_url || '');
  const [resNotebookUrl, setResNotebookUrl] = useState(subject.notebooklm_url || '');
  const [savingResources, setSavingResources] = useState(false);

  useEffect(() => {
    setResBookUrl(subject.book_url || '');
    setResYoutubeUrl(subject.youtube_playlist_url || '');
    setResNotebookUrl(subject.notebooklm_url || '');
  }, [subject.subject_id, subject.book_url, subject.youtube_playlist_url, subject.notebooklm_url]);

  // Question Bank states — true Server-Side Pagination (30/page via .range() + count: 'exact')
  const [bankFilter, setBankFilter] = useState<StaffBankFilter>('primary');
  const [bankSearch, setBankSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [bankPage, setBankPage] = useState(1);
  const [bankItems, setBankItems] = useState<QuestionRow[]>([]);
  const [bankTotalCount, setBankTotalCount] = useState(0);
  const [bankTotalPages, setBankTotalPages] = useState(1);
  const [bankLoading, setBankLoading] = useState(false);
  const [bankReloadTick, setBankReloadTick] = useState(0);

  const [newQOpen, setNewQOpen] = useState(false);
  const [qText, setQText] = useState('');
  const [qType, setQType] = useState<QuestionType>('mcq');
  const [qLesson, setQLesson] = useState<string>(String(lessons[0]?.lesson_no || 1));
  const [qAnswer, setQAnswer] = useState('');
  const [qWrong, setQWrong] = useState('');
  const [qCorrection, setQCorrection] = useState('');
  const [qExplain, setQExplain] = useState('');
  const [qExamOnly, setQExamOnly] = useState(false);
  const [qReserve, setQReserve] = useState(false);
  const [importingXlsx, setImportingXlsx] = useState(false);

  // Smart Exam Builder states (loads timed pool on-demand when builder opens)
  const [examBuilderOpen, setExamBuilderOpen] = useState(false);
  const [examPool, setExamPool] = useState<QuestionRow[]>([]);
  const [loadingExamPool, setLoadingExamPool] = useState(false);
  const [examPoolSearch, setExamPoolSearch] = useState('');
  const [exTitle, setExTitle] = useState('');
  const [exDuration, setExDuration] = useState('30');
  const [exPublishAt, setExPublishAt] = useState('');
  const [exDeadlineAt, setExDeadlineAt] = useState('');
  const [exReveal, setExReveal] = useState<'now' | 'after'>('now');
  const [exSelectedIds, setExSelectedIds] = useState<string[]>([]);
  const [exAutoCount, setExAutoCount] = useState(10);
  const [exIncludeReserve, setExIncludeReserve] = useState(true);
  const [exNotify, setExNotify] = useState(true);
  const [savingExam, setSavingExam] = useState(false);
  const [resultsExam, setResultsExam] = useState<ExamRow | null>(null);
  const [resultsQuestionMap, setResultsQuestionMap] = useState<Map<string, string>>(() => new Map());

  // Mind map builder states
  const [mmTitle, setMmTitle] = useState('');
  const [mmLesson, setMmLesson] = useState('');
  const [mmBullets, setMmBullets] = useState('');

  // Debounce server-side search term (250ms) and reset page atomically to prevent stale offset requests
  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedSearch(bankSearch);
      setBankPage(1);
    }, 250);
    return () => window.clearTimeout(t);
  }, [bankSearch]);

  // Reset to page 1 when active subject switches
  useEffect(() => {
    setBankPage(1);
  }, [subject.subject_id]);

  // Fetch current bank page from Supabase on demand
  useEffect(() => {
    if (subTab !== 'bank') return;
    let cancelled = false;
    setBankLoading(true);
    fetchStaffQuestionsPage({
      subjectId: subject.subject_id,
      filter: bankFilter,
      search: debouncedSearch,
      page: bankPage,
      pageSize: STAFF_BANK_PAGE_SIZE,
    })
      .then((res) => {
        if (cancelled) return;
        setBankItems(res.items);
        setBankTotalCount(res.totalCount);
        setBankTotalPages(res.totalPages);
      })
      .catch(() => {
        if (!cancelled) toast.error('تعذّر تحميل صفحة الأسئلة');
      })
      .finally(() => {
        if (!cancelled) setBankLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [subTab, subject.subject_id, bankFilter, debouncedSearch, bankPage, bankReloadTick]);

  // Load timed question pool ONLY when the Smart Exam Builder modal is open
  useEffect(() => {
    if (!examBuilderOpen) return;
    let cancelled = false;
    setLoadingExamPool(true);
    fetchStaffExamPool(subject.subject_id, exIncludeReserve)
      .then((pool) => {
        if (!cancelled) setExamPool(pool);
      })
      .catch(() => {
        if (!cancelled) toast.error('تعذّر تحميل بنك أسئلة الامتحان');
      })
      .finally(() => {
        if (!cancelled) setLoadingExamPool(false);
      });
    return () => {
      cancelled = true;
    };
  }, [examBuilderOpen, subject.subject_id, exIncludeReserve]);

  // Load exact question texts ONLY when Results Analytics modal is open
  useEffect(() => {
    if (!resultsExam) return;
    let cancelled = false;
    fetchQuestionTextsByIds(resultsExam.question_ids)
      .then((map) => {
        if (!cancelled) setResultsQuestionMap(map);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [resultsExam]);

  const visibleExamPool = useMemo(() => {
    const q = examPoolSearch.trim().toLowerCase();
    const list = q
      ? examPool.filter((item) => item.question.toLowerCase().includes(q) || item.id.toLowerCase().includes(q))
      : examPool;
    return list.slice(0, 50);
  }, [examPool, examPoolSearch]);

  // Toggle lesson lock 1-tap
  const handleToggleLessonLock = async (les: LessonRow) => {
    const nextUnlocked = !les.is_unlocked;
    const res = await callStaffAction({
      action: 'update_lesson',
      subject_id: les.subject_id,
      lesson_no: les.lesson_no,
      is_unlocked: nextUnlocked,
      notify_students: nextUnlocked,
    });
    if (!res.ok) {
      toast.error(res.msg || 'تعذّر تحديث حالة الدرس');
      return;
    }
    toast.success(nextUnlocked ? `تم فتح الدرس ${les.lesson_no} وإشعار الطلاب` : `تم قفل الدرس ${les.lesson_no}`);
    onRefresh();
  };

  const handleConfirmBulkLessons = async () => {
    if (!bulkLessonConfirm) return;
    setBulkLessonSaving(true);
    try {
      const res = await callStaffAction<{
        unlocked_count?: number;
        locked_count?: number;
      }>({
        action: 'bulk_update_lessons',
        subject_id: subject.subject_id,
        mode: bulkLessonConfirm.mode,
        lesson_no: bulkLessonConfirm.lessonNo,
      });
      if (!res.ok) {
        toast.error(res.msg || 'تعذّر تنفيذ التحديث الجماعي للدروس');
        return;
      }
      if (bulkLessonConfirm.mode === 'lock_all') {
        toast.success(`تم قفل جميع دروس المادة (${res.locked_count ?? lessons.length} درساً) دون إرسال إشعارات`);
      } else if (bulkLessonConfirm.mode === 'unlock_all') {
        toast.success(`تم فتح جميع دروس المادة (${res.unlocked_count ?? lessons.length} درساً)`);
      } else {
        toast.success(
          `تم فتح الدروس حتى الدرس ${bulkLessonConfirm.lessonNo} (${res.unlocked_count ?? 0} مفتوح، ${res.locked_count ?? 0} مغلق)`
        );
      }
      setBulkLessonConfirm(null);
      onRefresh();
    } finally {
      setBulkLessonSaving(false);
    }
  };

  const handleSaveLessonDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLesson) return;
    const res = await callStaffAction({
      action: 'update_lesson',
      subject_id: editingLesson.subject_id,
      lesson_no: editingLesson.lesson_no,
      is_unlocked: editingLesson.is_unlocked,
      unlock_at: lesUnlockAt ? new Date(lesUnlockAt).toISOString() : null,
      assigned_week_start: lesWeekStart || null,
      pdf_url: lesPdf.trim(),
    });
    if (!res.ok) {
      toast.error(res.msg || 'تعذّر الحفظ');
      return;
    }
    toast.success('تم تحديث إعدادات الدرس');
    setEditingLesson(null);
    onRefresh();
  };

  const handleUploadInteractivePack = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.json')) {
      toast.error('يرجى اختيار ملف JSON صحيح');
      return;
    }
    if (file.size > MAX_INTERACTIVE_PACK_BYTES) {
      toast.error('حجم الحزمة يتجاوز الحد المسموح (5 ميجابايت)');
      return;
    }
    setUploadingPack(true);
    try {
      const rawText = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        toast.error('ملف JSON غير صالح الصياغة');
        return;
      }
      const validated = validateInteractivePack(parsed);
      if (!validated.ok) {
        toast.error(validated.msg);
        return;
      }
      if (validated.pack.subjectId !== subject.subject_id) {
        toast.error(`هذه الحزمة مخصصة لمادة أخرى (${validated.pack.subjectId})`);
        return;
      }
      const packPath = `${subject.subject_id}/pack.json`;
      const blob = new Blob([JSON.stringify(validated.pack)], { type: 'application/json' });
      const { error: upErr } = await supabase.storage
        .from('course-assets')
        .upload(packPath, blob, { upsert: true, contentType: 'application/json' });
      if (upErr) {
        toast.error('تعذّر رفع الحزمة إلى المخزن');
        return;
      }
      const res = await callStaffAction<{ interactive_pack_version?: number }>({
        action: 'save_interactive_pack',
        subject_id: subject.subject_id,
        pack_path: packPath,
      });
      if (!res.ok) {
        toast.error(res.msg || 'تعذّر تسجيل الحزمة في المادة');
        return;
      }
      toast.success(
        `تم رفع الحزمة التفاعلية بنجاح (v${res.interactive_pack_version ?? 1} • ${validated.pack.units.length} وحدة)`
      );
      onRefresh();
    } finally {
      setUploadingPack(false);
    }
  };

  const handleToggleNextPrep = async (les: LessonRow) => {
    const nextVal = !les.is_next_prep;
    const res = await callStaffAction({
      action: 'update_lesson',
      subject_id: les.subject_id,
      lesson_no: les.lesson_no,
      is_next_prep: nextVal,
    });
    if (!res.ok) {
      toast.error(res.msg || 'تعذّر تحديث وسم التحضير');
      return;
    }
    toast.success(nextVal ? `تم تعيين الدرس ${les.lesson_no} كدرس التحضير القادم` : `تم إلغاء وسم التحضير للدرس ${les.lesson_no}`);
    onRefresh();
  };

  const handleSaveSubjectResources = async (e: React.FormEvent) => {
    e.preventDefault();
    for (const [label, u] of [
      ['رابط شرح YouTube', resYoutubeUrl],
      ['رابط الكتاب PDF', resBookUrl],
      ['رابط NotebookLM', resNotebookUrl],
    ]) {
      const trimmed = u.trim();
      if (trimmed && !/^https:\/\/[^\s]+$/i.test(trimmed)) {
        toast.error(`${label} يجب أن يبدأ بـ https://`);
        return;
      }
    }
    setSavingResources(true);
    try {
      const res = await callStaffAction({
        action: 'update_subject_resources',
        subject_id: subject.subject_id,
        book_url: resBookUrl.trim(),
        youtube_playlist_url: resYoutubeUrl.trim(),
        notebooklm_url: resNotebookUrl.trim(),
      });
      if (!res.ok) {
        toast.error(res.msg || 'تعذّر حفظ روابط المصادر');
        return;
      }
      toast.success('تم حفظ روابط مصادر المادة الـ 3 بنجاح');
      onRefresh();
    } finally {
      setSavingResources(false);
    }
  };

  const handlePromoteReserve = async (qId: string) => {
    const res = await callStaffAction({ action: 'promote_reserve_question', question_id: qId });
    if (!res.ok) {
      toast.error(res.msg || 'تعذّرت الترقية');
      return;
    }
    toast.success('تمت ترقية السؤال إلى البنك الأساسي بنجاح');
    setBankReloadTick((n) => n + 1);
    onRefresh();
  };

  const handleCreateQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await callStaffAction({
      action: 'save_question',
      question: {
        subject_id: subject.subject_id,
        lesson_no: Number(qLesson || 1),
        type: qType,
        question: qText,
        answer: qAnswer,
        wrong_options: qWrong,
        correction: qCorrection,
        explanation: qExplain,
        is_exam_only: qExamOnly,
        is_reserve: qReserve,
      },
    });
    if (!res.ok) {
      toast.error(res.msg || 'تعذّر حفظ السؤال');
      return;
    }
    toast.success('تمت إضافة السؤال إلى البنك');
    setNewQOpen(false);
    setQText('');
    setQAnswer('');
    setQWrong('');
    setQCorrection('');
    setQExplain('');
    setBankReloadTick((n) => n + 1);
    onRefresh();
  };

  // Excel Question Import via dynamic SheetJS (`import('xlsx')` loaded on-demand only!)
  const handleExcelImport = async (file: File) => {
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
      toast.error('صيغة الملف غير مدعومة — يرجى اختيار ملف Excel (.xlsx أو .xls) أو CSV فقط');
      return;
    }
    setImportingXlsx(true);
    try {
      const [XLSX, buf] = await Promise.all([import('xlsx'), file.arrayBuffer()]);
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });
      const parsed = rows
        .map((r, i) => {
          const typeAr = String(r['النوع'] || r['type'] || 'اختيار').trim();
          const type = QUESTION_TYPE_FROM_AR[typeAr] || (typeAr as QuestionType);
          return {
            id: String(r['المعرف'] || r['id'] || `XLS-${subject.subject_id}-${Date.now()}-${i}`),
            lesson_no: Number(r['الدرس'] || r['lesson_no'] || 1),
            type,
            question: String(r['السؤال'] || r['question'] || '').trim(),
            answer: String(r['الإجابة'] || r['answer'] || '').trim(),
            correction: String(r['التصويب'] || r['correction'] || '').trim(),
            wrong_options: String(r['بدائل خاطئة'] || r['wrong_options'] || '').trim(),
            explanation: String(r['الشرح'] || r['explanation'] || '').trim(),
            is_trap: String(r['فخ'] || '').trim() === 'نعم',
            is_exam_only: String(r['مفعّل'] || '').trim() === 'امتحان',
            is_reserve: bankFilter === 'reserve',
          };
        })
        .filter((x) => x.question);

      if (parsed.length === 0) {
        toast.error('لم يُعثر على أسئلة صالحة في ملف الإكسل (تأكد من الأعمدة: السؤال، النوع، الإجابة)');
        return;
      }

      let importedTotal = 0;
      for (let i = 0; i < parsed.length; i += 400) {
        const res = await callStaffAction<{ imported: number }>({
          action: 'import_questions_batch',
          subject_id: subject.subject_id,
          is_reserve: bankFilter === 'reserve',
          questions: parsed.slice(i, i + 400),
        });
        if (!res.ok) {
          toast.error(res.msg || 'تعذّر استيراد دفعة أسئلة');
          return;
        }
        importedTotal += res.imported || 0;
      }
      toast.success(`تم استيراد ${importedTotal} سؤالاً بنجاح من Excel`);
      setBankReloadTick((n) => n + 1);
      onRefresh();
    } catch {
      toast.error('تعذّرت قراءة ملف الإكسل');
    } finally {
      setImportingXlsx(false);
    }
  };

  // Auto weighted draw for Smart Exam Builder
  const handleAutoDraw = () => {
    if (examPool.length === 0) {
      toast.error('لا توجد أسئلة مؤقتة متاحة للسحب بعد');
      return;
    }
    const chosen = wpick(examPool, exAutoCount);
    setExSelectedIds(chosen.map((c) => c.id));
    toast.success(`تم سحب ${chosen.length} سؤالاً موزوناً بنجاح`);
  };

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!exTitle.trim() || exSelectedIds.length === 0) {
      toast.error('أدخل عنوان الامتحان واختر الأسئلة أولاً');
      return;
    }
    setSavingExam(true);
    try {
      const res = await callStaffAction({
        action: 'save_exam',
        notify_students: exNotify,
        exam: {
          title: exTitle.trim(),
          class_id: classId,
          subject_id: subject.subject_id,
          question_ids: exSelectedIds,
          duration_min: Number(exDuration || 30),
          publish_at: exPublishAt ? new Date(exPublishAt).toISOString() : null,
          deadline_at: exDeadlineAt ? new Date(exDeadlineAt).toISOString() : null,
          reveal_mode: exReveal,
          is_active: true,
        },
      });
      if (!res.ok) {
        toast.error(res.msg || 'تعذّر حفظ الامتحان');
        return;
      }
      toast.success('تم إنشاء الامتحان وجدولته بنجاح');
      setExamBuilderOpen(false);
      setExTitle('');
      setExSelectedIds([]);
      onRefresh();
    } finally {
      setSavingExam(false);
    }
  };

  const handleSaveMindMap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mmTitle.trim()) return;
    const pts = mmBullets
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const res = await callStaffAction({
      action: 'save_mind_map',
      subject_id: subject.subject_id,
      lesson_no: mmLesson ? Number(mmLesson) : null,
      title: mmTitle.trim(),
      tree_json: { t: mmTitle.trim(), p: pts, c: [] },
    });
    if (!res.ok) {
      toast.error(res.msg || 'تعذّر حفظ المشجرة');
      return;
    }
    toast.success('تم حفظ المشجرة الذهنية');
    setMmTitle('');
    setMmBullets('');
    onRefresh();
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-4 gap-1 rounded-xl bg-muted p-1">
        {(
          [
            ['lessons', `الدروس (${lessons.length})`],
            ['bank', `البنك (${questionCounts.total})`],
            ['exams', `الامتحانات (${exams.length})`],
            ['maps', `المشجرات (${mindMaps.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`min-h-[38px] rounded-lg px-1.5 text-[11px] font-bold transition-all cursor-pointer truncate ${
              subTab === key ? 'bg-[var(--g)] text-white shadow-xs' : 'text-muted-foreground'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* ==================== SUBTAB 1: DRIP & SCHEDULED LESSONS + 3 RESOURCE LINKS ==================== */}
      {subTab === 'lessons' && (
        <div className="space-y-3">
          {/* 3 Golden Subject Resource Links Card */}
          <Card className="border-[var(--g)]/25 bg-muted/30">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-xs">
                <Link2 className="h-4 w-4 text-[var(--g)]" />
                <span>روابط مصادر المادة الـ 3 ({subject.short_name || subject.name})</span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveSubjectResources} className="space-y-2.5">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div className="space-y-1">
                    <label className="flex items-center gap-1 text-[11px] font-semibold">
                      <Youtube className="h-3.5 w-3.5 text-red-500" />
                      <span>قائمة شرح YouTube</span>
                    </label>
                    <Input
                      type="url"
                      placeholder="https://youtube.com/playlist?list=..."
                      value={resYoutubeUrl}
                      onChange={(e) => setResYoutubeUrl(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="flex items-center gap-1 text-[11px] font-semibold">
                      <FileText className="h-3.5 w-3.5 text-[var(--g)]" />
                      <span>رابط الكتاب PDF</span>
                    </label>
                    <Input
                      type="url"
                      placeholder="https://..."
                      value={resBookUrl}
                      onChange={(e) => setResBookUrl(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="flex items-center gap-1 text-[11px] font-semibold">
                      <Sparkles className="h-3.5 w-3.5 text-[var(--gold)]" />
                      <span>رابط شات NotebookLM</span>
                    </label>
                    <Input
                      type="url"
                      placeholder="https://notebooklm.google.com/..."
                      value={resNotebookUrl}
                      onChange={(e) => setResNotebookUrl(e.target.value)}
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <Button type="submit" size="sm" disabled={savingResources}>
                    {savingResources ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                    <span>حفظ الروابط الـ 3</span>
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Compact Interactive Book JSON Pack Upload Row */}
          <Card className="border-border bg-card">
            <CardContent className="p-3 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <BookOpen className="h-4 w-4 text-[var(--g)]" />
                <span className="font-heading font-bold text-foreground">حزمة الكتاب التفاعلي (JSON)</span>
                {subject.interactive_pack_path ? (
                  <Badge variant="success" dir="ltr">
                    v{subject.interactive_pack_version || 1}
                  </Badge>
                ) : (
                  <Badge variant="muted">غير مرفوعة</Badge>
                )}
              </div>
              <label className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-border bg-muted/40 px-3 py-1.5 text-xs font-bold text-foreground hover:border-[var(--g)] cursor-pointer">
                {uploadingPack ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileUp className="h-3.5 w-3.5 text-[var(--g)]" />}
                <span>{uploadingPack ? 'جارٍ الرفع...' : 'رفع ملف JSON'}</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  disabled={uploadingPack}
                  onChange={(e) => void handleUploadInteractivePack(e)}
                />
              </label>
            </CardContent>
          </Card>

          {/* Compact Bulk Lesson Lock / Unlock Control Bar */}
          {lessons.length > 0 && (
            <Card className="border-border bg-card">
              <CardContent className="p-3 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-heading font-bold text-foreground">تحكم سريع بالدروس:</span>
                  <Badge variant="success">
                    {lessons.filter(isLessonUnlockedNow).length} مفتوح
                  </Badge>
                  <Badge variant="muted">
                    {lessons.length - lessons.filter(isLessonUnlockedNow).length} مغلق
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setBulkLessonConfirm({ mode: 'lock_all' })}
                  >
                    <Lock className="h-3.5 w-3.5 text-[var(--part)]" />
                    <span>قفل كل الدروس</span>
                  </Button>

                  <div className="min-w-[190px] flex-1 sm:flex-initial">
                    <SelectNative
                      aria-label="افتح حتى الدرس"
                      value=""
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) return;
                        if (val === '__all__') {
                          setBulkLessonConfirm({ mode: 'unlock_all' });
                          return;
                        }
                        const no = Number(val);
                        const found = lessons.find((l) => l.lesson_no === no);
                        if (found) {
                          setBulkLessonConfirm({
                            mode: 'unlock_up_to',
                            lessonNo: found.lesson_no,
                            lessonName: found.name,
                          });
                        }
                      }}
                    >
                      <option value="">افتح حتى الدرس...</option>
                      {lessons.map((l) => (
                        <option key={l.lesson_no} value={String(l.lesson_no)}>
                          افتح حتى الدرس {l.lesson_no}: {l.name.slice(0, 32)}
                        </option>
                      ))}
                      <option value="__all__">فتح جميع الدروس ({lessons.length})</option>
                    </SelectNative>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Confirmation Dialog for Bulk Lesson Lock / Unlock */}
          <Dialog
            open={Boolean(bulkLessonConfirm)}
            onOpenChange={(open) => {
              if (!open && !bulkLessonSaving) setBulkLessonConfirm(null);
            }}
          >
            <DialogContent
              title={
                bulkLessonConfirm?.mode === 'lock_all'
                  ? 'تأكيد قفل جميع دروس المادة'
                  : bulkLessonConfirm?.mode === 'unlock_all'
                  ? 'تأكيد فتح جميع دروس المادة'
                  : `تأكيد الفتح حتى الدرس ${bulkLessonConfirm?.lessonNo ?? ''}`
              }
              description={`المادة: ${subject.name}`}
            >
              <div className="space-y-4">
                <p className="text-sm text-muted-foreground leading-relaxed">
                  {bulkLessonConfirm?.mode === 'lock_all'
                    ? `سيتم قفل جميع دروس مادة «${subject.name}» (${lessons.length} درساً) فوراً دون إرسال إشعارات للطلاب، ولن تظهر أسئلتها في المذاكرة أو التدريب حتى تُفتح مجدداً.`
                    : bulkLessonConfirm?.mode === 'unlock_all'
                    ? `سيتم فتح جميع دروس مادة «${subject.name}» (${lessons.length} درساً) ليتمكن الطلاب من مذاكرتها والتدرّب عليها.`
                    : `سيتم فتح الدروس من 1 حتى الدرس ${bulkLessonConfirm?.lessonNo} («${bulkLessonConfirm?.lessonName || ''}») وقفل جميع الدروس التي تليه، بحيث يقتصر التدريب والمذاكرة على ما شُرح فقط.`}
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={bulkLessonSaving}
                    onClick={() => setBulkLessonConfirm(null)}
                  >
                    إلغاء
                  </Button>
                  <Button
                    type="button"
                    variant={bulkLessonConfirm?.mode === 'lock_all' ? 'destructive' : 'default'}
                    disabled={bulkLessonSaving}
                    onClick={() => void handleConfirmBulkLessons()}
                  >
                    {bulkLessonSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    <span>تأكيد التنفيذ</span>
                  </Button>
                </div>
              </div>
            </DialogContent>
          </Dialog>

          <div className="space-y-2.5">
            {lessons.map((les) => {
              const unlocked = isLessonUnlockedNow(les);
              const waText = buildWaMessage('lessonOpen', {
                lessonNo: les.lesson_no,
                title: les.name,
                courseName: subject.name,
              });
              return (
                <Card key={les.lesson_no} className={les.is_next_prep ? 'border-[var(--gold)] bg-[var(--partbg)]/25' : ''}>
                  <CardContent className="p-3.5 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={unlocked ? 'success' : 'gold'}>
                          {unlocked ? 'مفتوح' : 'مغلق'} • درس {les.lesson_no}
                        </Badge>
                        {les.is_next_prep && (
                          <Badge variant="gold">
                            <Star className="h-3 w-3 fill-current" />
                            <span>تحضير اللقاء القادم</span>
                          </Badge>
                        )}
                        {les.assigned_week_start && (
                          <Badge variant="muted">
                            <Calendar className="h-3 w-3" />
                            <span>أسبوع: {les.assigned_week_start}</span>
                          </Badge>
                        )}
                        {les.unlock_at && (
                          <Badge variant="muted">
                            <Clock className="h-3 w-3" />
                            <span>مجدول: {formatArDate(les.unlock_at)}</span>
                          </Badge>
                        )}
                        {les.pdf_url && <Badge variant="default">ملزمة PDF</Badge>}
                      </div>
                      <div className="font-heading text-xs font-bold leading-snug">{les.name}</div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        size="sm"
                        variant={les.is_next_prep ? 'gold' : 'outline'}
                        onClick={() => void handleToggleNextPrep(les)}
                        title="تعيين كدرس التحضير المطلوب للقاء القادم"
                      >
                        <Star className={`h-3.5 w-3.5 ${les.is_next_prep ? 'fill-current' : ''}`} />
                        <span>{les.is_next_prep ? 'درس التحضير ✓' : 'تحضير قادم'}</span>
                      </Button>
                      <Button
                        size="sm"
                        variant={unlocked ? 'outline' : 'default'}
                        onClick={() => void handleToggleLessonLock(les)}
                      >
                        {unlocked ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                        <span>{unlocked ? 'قفل' : 'فتح'}</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setEditingLesson(les);
                          setLesUnlockAt(les.unlock_at ? les.unlock_at.slice(0, 16) : '');
                          setLesWeekStart(les.assigned_week_start || '');
                          setLesPdf(les.pdf_url || '');
                        }}
                      >
                        جدولة وروابط
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => void openExternalUrl(waShare(waText))}>
                        واتساب
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* ==================== SUBTAB 2: QUESTION BANK + RESERVE (5,728) + EXCEL ==================== */}
      {subTab === 'bank' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              <Button
                size="sm"
                variant={bankFilter === 'primary' ? 'default' : 'outline'}
                onClick={() => {
                  setBankFilter('primary');
                  setBankPage(1);
                }}
              >
                الأساسي ({questionCounts.primary})
              </Button>
              <Button
                size="sm"
                variant={bankFilter === 'reserve' ? 'gold' : 'outline'}
                onClick={() => {
                  setBankFilter('reserve');
                  setBankPage(1);
                }}
              >
                الاحتياطي ({questionCounts.reserve})
              </Button>
              <Button
                size="sm"
                variant={bankFilter === 'exam_only' ? 'secondary' : 'outline'}
                onClick={() => {
                  setBankFilter('exam_only');
                  setBankPage(1);
                }}
              >
                حصري للامتحان ({questionCounts.examOnly})
              </Button>
            </div>

            <div className="flex gap-1.5">
              <label className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-xs font-bold hover:bg-muted cursor-pointer">
                {importingXlsx ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileUp className="h-3.5 w-3.5 text-[var(--g)]" />}
                <span>استيراد Excel</span>
                <input
                  type="file"
                  accept="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv,.xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleExcelImport(f);
                    e.target.value = '';
                  }}
                />
              </label>
              <Button size="sm" onClick={() => setNewQOpen(true)}>
                <Plus className="h-3.5 w-3.5" />
                <span>سؤال جديد</span>
              </Button>
            </div>
          </div>

          <Input
            placeholder="ابحث في الأسئلة بالنص أو المعرّف..."
            value={bankSearch}
            onChange={(e) => setBankSearch(e.target.value)}
          />

          <div className="space-y-2">
            {bankLoading ? (
              <div className="space-y-2">
                <Skeleton className="h-24 w-full rounded-2xl" />
                <Skeleton className="h-24 w-full rounded-2xl" />
                <Skeleton className="h-24 w-full rounded-2xl" />
              </div>
            ) : bankItems.length === 0 ? (
              <Card>
                <CardContent className="py-8 text-center text-sm text-muted-foreground">
                  لا توجد أسئلة مطابقة لهذا الفلتر أو البحث حالياً.
                </CardContent>
              </Card>
            ) : (
              bankItems.map((q) => (
                <Card key={q.id}>
                  <CardContent className="p-3.5 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Badge>{QUESTION_TYPE_AR[q.type]}</Badge>
                        <Badge variant="muted">درس {q.lesson_no}</Badge>
                        {q.is_reserve && <Badge variant="gold">احتياطي</Badge>}
                        {q.is_exam_only && <Badge variant="danger">حصري للامتحان</Badge>}
                      </div>
                      {q.is_reserve && (
                        <Button size="sm" variant="default" onClick={() => void handlePromoteReserve(q.id)}>
                          <ArrowUpCircle className="h-3.5 w-3.5" />
                          <span>ترقية للأساسي</span>
                        </Button>
                      )}
                    </div>
                    <div className="arabic-reading font-bold">{q.question}</div>
                    <div className="text-[var(--ok)] text-sm">الإجابة: {q.correction || q.answer}</div>
                  </CardContent>
                </Card>
              ))
            )}
          </div>

          {/* Server-Side Pagination Controls (30/page) */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-card px-3.5 py-2.5 text-sm">
            <span className="text-muted-foreground">
              صفحة{' '}
              <strong dir="ltr" className="text-foreground tabular-nums">
                {bankPage} / {bankTotalPages}
              </strong>{' '}
              — إجمالي{' '}
              <strong dir="ltr" className="text-foreground tabular-nums">
                {bankTotalCount}
              </strong>{' '}
              سؤالاً
            </span>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={bankPage <= 1 || bankLoading}
                onClick={() => setBankPage((p) => Math.max(1, p - 1))}
              >
                <ChevronRight className="h-4 w-4" />
                <span>السابق</span>
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={bankPage >= bankTotalPages || bankLoading}
                onClick={() => setBankPage((p) => Math.min(bankTotalPages, p + 1))}
              >
                <span>التالي</span>
                <ChevronLeft className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== SUBTAB 3: SMART EXAMS & SCHEDULING ==================== */}
      {subTab === 'exams' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-heading text-sm font-bold">الامتحانات المؤقتة والمجدولة</h3>
            <Button size="sm" onClick={() => setExamBuilderOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>منشئ امتحان ذكي</span>
            </Button>
          </div>

          {exams.length === 0 ? (
            <Card>
              <CardContent className="py-8 text-center text-xs text-muted-foreground">
                لم تنشئ امتحانات لهذه المادة بعد
              </CardContent>
            </Card>
          ) : (
            exams.map((ex) => {
              const exAttempts = attempts.filter((a) => a.exam_id === ex.id && !a.is_preview);
              const submitted = exAttempts.filter((a) => a.status !== 'started');
              const avg = submitted.length
                ? Math.round(submitted.reduce((a, b) => a + Number(b.pct || 0), 0) / submitted.length)
                : 0;
              const noticeWa = buildWaMessage('notice', {
                title: ex.title,
                courseName: subject.name,
                n: ex.question_ids.length,
                dur: ex.duration_min,
                dl: ex.deadline_at ? formatArDate(ex.deadline_at) : '',
              });

              return (
                <Card key={ex.id}>
                  <CardContent className="p-4 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-heading text-sm font-bold">{ex.title}</span>
                          <Badge variant={ex.is_active ? 'success' : 'muted'}>
                            {ex.is_active ? 'مفعّل' : 'موقوف'}
                          </Badge>
                          {ex.publish_at && new Date(ex.publish_at).getTime() > Date.now() && (
                            <Badge variant="gold">مجدول: {formatArDate(ex.publish_at)}</Badge>
                          )}
                        </div>
                        <div className="mt-1 text-[11px] text-muted-foreground">
                          {ex.question_ids.length} سؤالاً • {ex.duration_min} دقيقة • سلّم {submitted.length} (متوسط{' '}
                          {avg}%)
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => setResultsExam(ex)}>
                          <ClipboardList className="h-3.5 w-3.5" />
                          <span>النتائج والتحليل</span>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => void openExternalUrl(waShare(noticeWa))}
                        >
                          إشعار واتساب
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-[var(--no)]"
                          onClick={async () => {
                            await callStaffAction({ action: 'delete_exam', exam_id: ex.id });
                            toast.success('تم حذف الامتحان');
                            onRefresh();
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })
          )}
        </div>
      )}

      {/* ==================== SUBTAB 4: MIND MAPS BUILDER ==================== */}
      {subTab === 'maps' && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <GitFork className="h-4 w-4 text-[var(--g)]" />
                <span>إضافة مشجّرة ذهنية جديدة</span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveMindMap} className="space-y-2.5">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <Input
                    className="sm:col-span-2"
                    placeholder="عنوان المشجرة"
                    value={mmTitle}
                    onChange={(e) => setMmTitle(e.target.value)}
                    required
                  />
                  <Input
                    type="number"
                    placeholder="رقم الدرس (اختياري)"
                    value={mmLesson}
                    onChange={(e) => setMmLesson(e.target.value)}
                  />
                </div>
                <Textarea
                  placeholder="اكتب نقاط وفروع المشجرة (كل نقطة في سطر مستقل)..."
                  value={mmBullets}
                  onChange={(e) => setMmBullets(e.target.value)}
                />
                <Button type="submit" size="sm">
                  <Plus className="h-4 w-4" />
                  <span>حفظ المشجرة</span>
                </Button>
              </form>
            </CardContent>
          </Card>

          <div className="space-y-2">
            {mindMaps.map((m) => (
              <Card key={m.id}>
                <CardContent className="p-3 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-heading text-xs font-bold">{m.title}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {m.lesson_no ? `الدرس ${m.lesson_no}` : 'مشجرة عامة'}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-[var(--no)]"
                    onClick={async () => {
                      await callStaffAction({ action: 'delete_mind_map', id: m.id });
                      toast.success('تم حذف المشجرة');
                      onRefresh();
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Lesson Scheduling & Media Links Modal */}
      <Dialog open={Boolean(editingLesson)} onOpenChange={(v) => !v && setEditingLesson(null)}>
        <DialogContent sheet title={`إعدادات الدرس ${editingLesson?.lesson_no || ''}`}>
          <form onSubmit={handleSaveLessonDetails} className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold">جدولة الفتح التلقائي للدرس (تاريخ وساعة)</label>
              <Input
                type="datetime-local"
                value={lesUnlockAt}
                onChange={(e) => setLesUnlockAt(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">بداية أسبوع الدرس في «خطة الأسبوع الحالي»</label>
              <Input
                type="date"
                value={lesWeekStart}
                onChange={(e) => setLesWeekStart(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">رابط ملزمة الدرس (PDF)</label>
              <Input value={lesPdf} onChange={(e) => setLesPdf(e.target.value)} placeholder="https://..." />
            </div>
            <Button type="submit" className="w-full">
              حفظ الإعدادات
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Question Modal */}
      <Dialog open={newQOpen} onOpenChange={setNewQOpen}>
        <DialogContent sheet title="إضافة سؤال جديد للبنك">
          <form onSubmit={handleCreateQuestion} className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <SelectNative value={qType} onChange={(e) => setQType(e.target.value as QuestionType)}>
                {(Object.keys(QUESTION_TYPE_AR) as QuestionType[]).map((t) => (
                  <option key={t} value={t}>
                    {QUESTION_TYPE_AR[t]}
                  </option>
                ))}
              </SelectNative>
              <SelectNative value={qLesson} onChange={(e) => setQLesson(e.target.value)}>
                {lessons.map((l) => (
                  <option key={l.lesson_no} value={l.lesson_no}>
                    الدرس {l.lesson_no}
                  </option>
                ))}
              </SelectNative>
            </div>
            <Textarea placeholder="نص السؤال..." value={qText} onChange={(e) => setQText(e.target.value)} required />
            <Input
              placeholder="الإجابة الصحيحة (افصل بين الإجابات المتعددة بـ |)"
              value={qAnswer}
              onChange={(e) => setQAnswer(e.target.value)}
              required
            />
            <Input
              placeholder="البدائل الخاطئة (مفصولة بـ |)"
              value={qWrong}
              onChange={(e) => setQWrong(e.target.value)}
            />
            {qType === 'tf' && (
              <Input
                placeholder="التصويب (إذا كانت الإجابة خطأ)"
                value={qCorrection}
                onChange={(e) => setQCorrection(e.target.value)}
              />
            )}
            <Textarea placeholder="الشرح الموثق (اختياري)" value={qExplain} onChange={(e) => setQExplain(e.target.value)} />
            <div className="flex flex-wrap gap-4 text-xs font-semibold">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={qExamOnly} onChange={(e) => setQExamOnly(e.target.checked)} />
                <span>سؤال حصري للامتحان (محجوب عن الطلاب قبل الامتحان)</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={qReserve} onChange={(e) => setQReserve(e.target.checked)} />
                <span>حفظ في الاحتياطي</span>
              </label>
            </div>
            <Button type="submit" className="w-full">
              حفظ السؤال
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Smart Exam Builder Modal */}
      <Dialog open={examBuilderOpen} onOpenChange={setExamBuilderOpen}>
        <DialogContent sheet title="منشئ الامتحانات الذكي والجدولة" className="max-w-2xl">
          <form onSubmit={handleSaveExam} className="space-y-3.5">
            <Input
              placeholder="عنوان الامتحان (مثال: اختبار نصف الفصل في الفقه)"
              value={exTitle}
              onChange={(e) => setExTitle(e.target.value)}
              required
            />
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold">المدة (دقيقة)</label>
                <Input type="number" value={exDuration} onChange={(e) => setExDuration(e.target.value)} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">عرض التصحيح</label>
                <SelectNative value={exReveal} onChange={(e) => setExReveal(e.target.value as 'now' | 'after')}>
                  <option value="now">فور التسليم</option>
                  <option value="after">بعد موعد الإغلاق</option>
                </SelectNative>
              </div>
              <div className="space-y-1 col-span-2 sm:col-span-1">
                <label className="text-xs font-semibold">عدد السحب التلقائي</label>
                <Input
                  type="number"
                  value={exAutoCount}
                  onChange={(e) => setExAutoCount(Number(e.target.value || 10))}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold">جدولة النشر التلقائي (اختياري)</label>
                <Input type="datetime-local" value={exPublishAt} onChange={(e) => setExPublishAt(e.target.value)} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">موعد الإغلاق التلقائي (اختياري)</label>
                <Input type="datetime-local" value={exDeadlineAt} onChange={(e) => setExDeadlineAt(e.target.value)} />
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-muted/40 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={exIncludeReserve}
                    onChange={(e) => setExIncludeReserve(e.target.checked)}
                  />
                  <span>السحب من الأسئلة الاحتياطية ({questionCounts.reserve})</span>
                </label>
                <Button type="button" size="sm" variant="gold" disabled={loadingExamPool} onClick={handleAutoDraw}>
                  {loadingExamPool ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  <span>سحب تلقائي موزون ({exAutoCount})</span>
                </Button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[var(--g)]">
                <span>الأسئلة المختارة للامتحان: {exSelectedIds.length} سؤالاً</span>
                <span className="text-muted-foreground font-normal">المتاح للسحب: {examPool.length} سؤالاً</span>
              </div>

              <Input
                placeholder="تصفية الأسئلة بالبحث قبل الاختيار اليدوي..."
                value={examPoolSearch}
                onChange={(e) => setExamPoolSearch(e.target.value)}
              />

              <div className="max-h-44 overflow-y-auto space-y-1.5 border-t border-border pt-2">
                {loadingExamPool ? (
                  <div className="py-4 text-center text-xs text-muted-foreground">جارٍ تحميل بنك أسئلة الامتحان...</div>
                ) : (
                  visibleExamPool.map((q) => {
                    const checked = exSelectedIds.includes(q.id);
                    return (
                      <label
                        key={q.id}
                        className="flex items-start gap-2 rounded-lg bg-card p-2 text-xs cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) setExSelectedIds([...exSelectedIds, q.id]);
                            else setExSelectedIds(exSelectedIds.filter((id) => id !== q.id));
                          }}
                          className="mt-0.5"
                        />
                        <span className="flex-1 line-clamp-2">
                          {q.is_reserve ? '🔒 [احتياطي] ' : ''}
                          {q.is_exam_only ? '⭐ [حصري] ' : ''}
                          {q.question}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input type="checkbox" checked={exNotify} onChange={(e) => setExNotify(e.target.checked)} />
              <span>إرسال إشعار فوري داخل التطبيق لطلاب الفرقة</span>
            </label>

            <Button type="submit" size="lg" className="w-full" disabled={savingExam}>
              {savingExam ? <Loader2 className="h-4 w-4 animate-spin" /> : <BookOpen className="h-4 w-4" />}
              <span>نشر / جدولة الامتحان</span>
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Exam Results & Hardest Questions Analytics Modal */}
      <Dialog open={Boolean(resultsExam)} onOpenChange={(v) => !v && setResultsExam(null)}>
        <DialogContent title={`نتائج وتحليل: ${resultsExam?.title || ''}`} className="max-w-2xl">
          {resultsExam && (() => {
            const list = attempts.filter((a) => a.exam_id === resultsExam.id && !a.is_preview);
            const submitted = list.filter((a) => a.status !== 'started');
            const hardest = resultsExam.question_ids
              .map((qId, i) => {
                const avgItem = submitted.length
                  ? Math.round(
                      (submitted.reduce((acc, a) => acc + Number(a.details_json?.[i] || 0), 0) /
                        submitted.length) *
                        100
                    )
                  : 0;
                const qTextFound = resultsQuestionMap.get(qId);
                return { qId, text: qTextFound || qId, avgItem };
              })
              .sort((a, b) => a.avgItem - b.avgItem)
              .slice(0, 5);

            return (
              <div className="space-y-4 text-xs">
                <div className="space-y-2">
                  <h4 className="font-heading font-bold">نتائج الطلاب ({submitted.length} سلّموا)</h4>
                  {list.length === 0 ? (
                    <p className="text-muted-foreground">لم يبدأ أي طالب هذا الامتحان بعد (محاولات التجربة معزولة).</p>
                  ) : (
                    list.map((a) => (
                      <div key={a.id} className="flex items-center justify-between rounded-xl border border-border p-2.5">
                        <span className="font-bold">
                          #{a.seat} — {a.student_name}
                        </span>
                        <Badge variant={a.pct >= 80 ? 'success' : a.pct >= 50 ? 'gold' : 'danger'}>
                          {a.status === 'started' ? 'جارٍ الحل' : `${a.score}/${a.max_score} (${a.pct}%)`}
                        </Badge>
                      </div>
                    ))
                  )}
                </div>

                {submitted.length > 0 && (
                  <div className="space-y-2 border-t border-border pt-3">
                    <h4 className="font-heading font-bold text-[var(--no)]">أصعب الأسئلة على الطلاب</h4>
                    {hardest.map((h) => (
                      <div key={h.qId} className="flex items-center justify-between gap-2 rounded-xl bg-muted/50 p-2.5">
                        <span className="line-clamp-2 flex-1">{h.text}</span>
                        <Badge variant="danger">{h.avgItem}%</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
