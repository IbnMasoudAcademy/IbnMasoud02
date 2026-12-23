import { useEffect, useMemo, useState } from 'react';
import {
  CalendarCheck2,
  Download,
  FileSpreadsheet,
  GraduationCap,
  Loader2,
  Printer,
  Save,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';
import { callStaffAction, supabase } from '@/lib/supabase';
import type {
  AttendanceRecordRow,
  AttendanceSessionRow,
  ManualGradeRow,
  StudentRow,
  SubjectRow,
} from '@/lib/types';
import { compressImageFile, validateUploadFile } from '@/lib/imageCompress';
import { downloadCsvUtf8Bom } from '@/lib/exportCsv';
import { buildTableReportPrintBody, printOrShareHtmlDocument } from '@/lib/nativePrint';
import { buildWaMessage, waLink } from '@/lib/whatsapp';
import { openExternalUrl } from '@/lib/nativeLinks';
import { cairoTodayIso, formatArDateShort } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input, SelectNative } from '@/components/ui/input';

interface Props {
  classId: string;
  subject: SubjectRow;
  students: StudentRow[];
  sessions: AttendanceSessionRow[];
  records: AttendanceRecordRow[];
  manualGrades: ManualGradeRow[];
  onRefresh: () => void;
}

type DraftRec = {
  seat: number;
  status: 'present' | 'excused' | 'absent';
  portion: string;
  tajweed_grade: string;
  hifz_grade: string;
  note: string;
};

export function AttendanceAndGradesPanel({
  classId,
  subject,
  students,
  sessions,
  records,
  manualGrades,
  onRefresh,
}: Props) {
  const activeStudents = useMemo(() => students.filter((s) => s.is_active), [students]);
  const isTilawah = subject.kind === 'تلاوة';

  const [subTab, setSubTab] = useState<'attendance' | 'grades'>('attendance');
  const [date, setDate] = useState(() => cairoTodayIso());
  const [sessionNote, setSessionNote] = useState('');
  const [drafts, setDrafts] = useState<Record<number, DraftRec>>({});
  const [savingAtt, setSavingAtt] = useState(false);

  // Manual Grade Form
  const [gradeSeat, setGradeSeat] = useState<string>(activeStudents[0]?.seat ? String(activeStudents[0].seat) : '');
  const [gradeKind, setGradeKind] = useState<'تحريري' | 'شفوي' | 'تطبيق عملي'>(isTilawah ? 'شفوي' : 'تحريري');
  const [gradeTitle, setGradeTitle] = useState('');
  const [gradeScore, setGradeScore] = useState('');
  const [gradeMax, setGradeMax] = useState('20');
  const [gradeNote, setGradeNote] = useState('');
  const [gradeFile, setGradeFile] = useState<File | null>(null);
  const [savingGrade, setSavingGrade] = useState(false);

  // Keep gradeSeat valid whenever class or activeStudents list changes
  useEffect(() => {
    if (activeStudents.length === 0) {
      if (gradeSeat) setGradeSeat('');
      return;
    }
    const stillValid = activeStudents.some((s) => String(s.seat) === gradeSeat);
    if (!stillValid) {
      setGradeSeat(String(activeStudents[0].seat));
    }
  }, [activeStudents, gradeSeat]);

  // Load existing session & attendance records for chosen date/subject (including when records load async!)
  useEffect(() => {
    const existingSes = sessions.find(
      (s) => s.session_date === date && s.subject_id === subject.subject_id
    );
    const map: Record<number, DraftRec> = {};
    activeStudents.forEach((st) => {
      const rec = existingSes
        ? records.find((r) => r.session_id === existingSes.id && r.seat === st.seat)
        : undefined;
      map[st.seat] = {
        seat: st.seat,
        status: rec?.status || 'present',
        portion: rec?.portion || '',
        tajweed_grade: rec?.tajweed_grade != null ? String(rec.tajweed_grade) : '',
        hifz_grade: rec?.hifz_grade != null ? String(rec.hifz_grade) : '',
        note: rec?.note || '',
      };
    });
    setDrafts(map);
    setSessionNote(existingSes?.note || '');
  }, [date, subject.subject_id, sessions, records, activeStudents]);

  const setAllStatus = (status: 'present' | 'excused' | 'absent') => {
    setDrafts((prev) => {
      const next = { ...prev };
      Object.keys(next).forEach((k) => {
        next[Number(k)] = { ...next[Number(k)], status };
      });
      return next;
    });
  };

  const handleSaveAttendance = async () => {
    if (activeStudents.length === 0) {
      toast.info('لا يوجد طلاب نشطون في هذه الفرقة لتسجيل الحضور');
      return;
    }
    setSavingAtt(true);
    try {
      const payload = activeStudents.map((st) => {
        const d = drafts[st.seat] || {
          seat: st.seat,
          status: 'present' as const,
          portion: '',
          tajweed_grade: '',
          hifz_grade: '',
          note: '',
        };
        return {
          seat: d.seat,
          status: d.status,
          portion: d.portion,
          tajweed_grade: d.tajweed_grade === '' ? null : Number(d.tajweed_grade),
          hifz_grade: d.hifz_grade === '' ? null : Number(d.hifz_grade),
          note: d.note,
        };
      });
      const res = await callStaffAction({
        action: 'save_attendance',
        session_date: date,
        class_id: classId,
        subject_id: subject.subject_id,
        note: sessionNote,
        records: payload,
      });
      if (!res.ok) {
        toast.error(res.msg || 'تعذّر حفظ الحضور');
        return;
      }
      toast.success('تم حفظ كشف الحضور والتقييمات بنجاح');
      onRefresh();
    } catch {
      toast.error('تعذّر الاتصال بالخادم — تحقق من الإنترنت ثم حاول مرة أخرى');
    } finally {
      setSavingAtt(false);
    }
  };

  const handleSaveGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gradeSeat || !gradeTitle.trim() || gradeScore === '') {
      toast.error('يرجى استكمال بيانات الدرجة');
      return;
    }
    setSavingGrade(true);
    try {
      let filePath = '';
      if (gradeFile) {
        const check = validateUploadFile(gradeFile);
        if (!check.ok) {
          toast.error(check.error);
          return;
        }
        const uploadBody =
          check.kind === 'image' ? await compressImageFile(gradeFile, 1280, 300 * 1024) : gradeFile;
        const ext = check.kind === 'pdf' ? 'pdf' : 'jpg';
        filePath = `${classId}/${gradeSeat}/${Date.now()}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from('exam-files')
          .upload(filePath, uploadBody, {
            contentType: check.kind === 'pdf' ? 'application/pdf' : uploadBody.type || 'image/jpeg',
            upsert: true,
          });
        if (upErr) {
          toast.error('فشل رفع الملف: ' + upErr.message);
          return;
        }
      }

      const res = await callStaffAction({
        action: 'save_manual_grade',
        grade: {
          grade_date: cairoTodayIso(),
          class_id: classId,
          subject_id: subject.subject_id,
          kind: gradeKind,
          title: gradeTitle.trim(),
          max_score: Number(gradeMax || 20),
          seat: Number(gradeSeat),
          score: Number(gradeScore),
          note: gradeNote.trim(),
          file_path: filePath,
        },
      });
      if (!res.ok) {
        toast.error(res.msg || 'تعذّر حفظ الدرجة');
        return;
      }
      toast.success('تم رصد الدرجة وإشعار الطالب');
      setGradeTitle('');
      setGradeScore('');
      setGradeNote('');
      setGradeFile(null);
      onRefresh();
    } catch {
      toast.error('تعذّر الاتصال بالخادم — تحقق من الإنترنت ثم حاول مرة أخرى');
    } finally {
      setSavingGrade(false);
    }
  };

  const handleExportAttendanceCsv = async () => {
    try {
      const subSessions = sessions.filter((s) => s.subject_id === subject.subject_id);
      const headers = ['رقم الجلوس', 'الاسم', 'حاضر', 'بعذر', 'غائب', 'نسبة الحضور %'];
      const rows = activeStudents.map((st) => {
        const stRecs = records.filter(
          (r) => r.seat === st.seat && subSessions.some((s) => s.id === r.session_id)
        );
        const p = stRecs.filter((r) => r.status === 'present').length;
        const e = stRecs.filter((r) => r.status === 'excused').length;
        const a = stRecs.filter((r) => r.status === 'absent').length;
        const pct = subSessions.length ? Math.round((p / subSessions.length) * 100) : 0;
        return [st.seat, st.name, p, e, a, `${pct}%`];
      });
      await downloadCsvUtf8Bom(`حضور_${subject.short_name || subject.subject_id}_${date}.csv`, headers, rows);
      toast.success('تم تصدير كشف الحضور بصيغة Excel CSV');
    } catch {
      toast.error('تعذّر تصدير ملف الحضور');
    }
  };

  const handleExportGradesCsv = async () => {
    try {
      const subGrades = manualGrades.filter((g) => g.subject_id === subject.subject_id);
      const headers = ['التاريخ', 'رقم الجلوس', 'الاسم', 'النوع', 'العنوان', 'الدرجة', 'العظمى', 'ملاحظة'];
      const rows = subGrades.map((g) => {
        const st = students.find((s) => s.seat === g.seat);
        return [g.grade_date, g.seat, st?.name || '', g.kind, g.title, g.score, g.max_score, g.note];
      });
      await downloadCsvUtf8Bom(`درجات_${subject.short_name || subject.subject_id}.csv`, headers, rows);
      toast.success('تم تصدير كشف الدرجات بصيغة Excel CSV');
    } catch {
      toast.error('تعذّر تصدير ملف الدرجات');
    }
  };

  const handlePrintReport = async () => {
    try {
      if (subTab === 'attendance') {
        const subSessions = sessions.filter((s) => s.subject_id === subject.subject_id);
        const headers = ['رقم الجلوس', 'الاسم', 'حاضر', 'بعذر', 'غائب', 'نسبة الحضور'];
        const rows = activeStudents.map((st) => {
          const stRecs = records.filter(
            (r) => r.seat === st.seat && subSessions.some((s) => s.id === r.session_id)
          );
          const p = stRecs.filter((r) => r.status === 'present').length;
          const e = stRecs.filter((r) => r.status === 'excused').length;
          const a = stRecs.filter((r) => r.status === 'absent').length;
          const pct = subSessions.length ? Math.round((p / subSessions.length) * 100) : 0;
          return [st.seat, st.name, p, e, a, `${pct}%`];
        });
        await printOrShareHtmlDocument({
          filename: `تقرير_حضور_${subject.subject_id}_${date}.html`,
          title: `تقرير حضور ${subject.short_name || subject.name}`,
          bodyHtml: buildTableReportPrintBody({
            reportTitle: 'كشف الحضور والانضباط',
            subtitle: subject.name,
            dateStr: date,
            headers,
            rows,
          }),
        });
      } else {
        const subGrades = manualGrades.filter((g) => g.subject_id === subject.subject_id);
        const headers = ['التاريخ', 'رقم الجلوس', 'الطالب', 'النوع', 'العنوان', 'الدرجة'];
        const rows = subGrades.map((g) => {
          const st = students.find((s) => s.seat === g.seat);
          return [g.grade_date, g.seat, st?.name || `#${g.seat}`, g.kind, g.title, `${g.score} / ${g.max_score}`];
        });
        await printOrShareHtmlDocument({
          filename: `تقرير_درجات_${subject.subject_id}.html`,
          title: `كشف درجات ${subject.short_name || subject.name}`,
          bodyHtml: buildTableReportPrintBody({
            reportTitle: 'كشف الدرجات والتقييمات',
            subtitle: subject.name,
            dateStr: date,
            headers,
            rows,
          }),
        });
      }
    } catch {
      toast.error('تعذّر تجهيز تقرير الطباعة / PDF');
    }
  };

  const presentCount = Object.values(drafts).filter((d) => d.status === 'present').length;
  const excusedCount = Object.values(drafts).filter((d) => d.status === 'excused').length;
  const absentCount = Object.values(drafts).filter((d) => d.status === 'absent').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
          <button
            type="button"
            onClick={() => setSubTab('attendance')}
            className={`min-h-[38px] rounded-lg px-3 text-xs font-bold cursor-pointer ${
              subTab === 'attendance' ? 'bg-[var(--g)] text-white' : 'text-muted-foreground'
            }`}
          >
            {isTilawah ? 'الحضور وحلقات التلاوة' : 'تسجيل الحضور (3 حالات)'}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('grades')}
            className={`min-h-[38px] rounded-lg px-3 text-xs font-bold cursor-pointer ${
              subTab === 'grades' ? 'bg-[var(--g)] text-white' : 'text-muted-foreground'
            }`}
          >
            الدرجات اليدوية والورق
          </button>
        </div>

        <div className="flex gap-1.5 no-print">
          <Button
            size="sm"
            variant="outline"
            onClick={() => void (subTab === 'attendance' ? handleExportAttendanceCsv() : handleExportGradesCsv())}
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[var(--ok)]" />
            <span>Excel</span>
          </Button>
          <Button size="sm" variant="outline" onClick={() => void handlePrintReport()}>
            <Printer className="h-3.5 w-3.5" />
            <span>PDF</span>
          </Button>
        </div>
      </div>

      {subTab === 'attendance' ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="flex items-center gap-1.5">
                <CalendarCheck2 className="h-4 w-4 text-[var(--g)]" />
                <span>كشف حضور {subject.short_name || subject.name}</span>
              </span>
              <div className="flex items-center gap-1.5 text-xs">
                <Badge variant="success">حاضر: {presentCount}</Badge>
                <Badge variant="gold">بعذر: {excusedCount}</Badge>
                <Badge variant="danger">غائب: {absentCount}</Badge>
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold">تاريخ المحاضرة / الحلقة</label>
                <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">ملاحظة عامة للجلسة (اختياري)</label>
                <Input
                  value={sessionNote}
                  onChange={(e) => setSessionNote(e.target.value)}
                  placeholder="مثال: مراجعة باب الصلاة / سورة لقمان"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" variant="outline" onClick={() => setAllStatus('present')}>
                تحديد الكل حاضر
              </Button>
              <Button size="sm" variant="outline" onClick={() => setAllStatus('absent')}>
                تحديد الكل غائب
              </Button>
            </div>

            <div className="space-y-2">
              {activeStudents.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border bg-muted/30 p-6 text-center text-xs text-muted-foreground">
                  لا يوجد طلاب نشطون مسجّلون في هذه الفرقة حالياً. يمكنك إضافة طلاب من تبويب «الطلاب».
                </div>
              ) : (
                activeStudents.map((st) => {
                  const d = drafts[st.seat] || {
                    seat: st.seat,
                    status: 'present',
                    portion: '',
                    tajweed_grade: '',
                    hifz_grade: '',
                    note: '',
                  };
                  return (
                    <div key={st.seat} className="rounded-2xl border border-border bg-muted/30 p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-heading text-xs font-bold">{st.name}</span>
                          <span className="mr-2 text-[11px] text-muted-foreground tabular-nums">#{st.seat}</span>
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          {(['present', 'excused', 'absent'] as const).map((statusVal) => {
                            const label =
                              statusVal === 'present' ? 'حاضر' : statusVal === 'excused' ? 'بعذر' : 'غائب';
                            const active = d.status === statusVal;
                            const tone =
                              statusVal === 'present'
                                ? 'bg-[var(--ok)] text-white'
                                : statusVal === 'excused'
                                ? 'bg-[var(--gold)] text-[#1D1500]'
                                : 'bg-[var(--no)] text-white';
                            return (
                              <button
                                key={statusVal}
                                type="button"
                                onClick={() =>
                                  setDrafts((prev) => ({ ...prev, [st.seat]: { ...d, status: statusVal } }))
                                }
                                className={`min-h-[34px] rounded-lg px-2.5 text-xs font-bold transition-all cursor-pointer ${
                                  active ? tone : 'border border-border bg-card text-muted-foreground'
                                }`}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Quran / Tilawah Oral Evaluation Bank */}
                      {(isTilawah || d.portion || d.tajweed_grade || d.hifz_grade) && d.status !== 'absent' && (
                        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-border/60 sm:grid-cols-4">
                          <Input
                            placeholder="المقدار (مثال: 3 صفحات)"
                            value={d.portion}
                            onChange={(e) =>
                              setDrafts((prev) => ({ ...prev, [st.seat]: { ...d, portion: e.target.value } }))
                            }
                          />
                          <Input
                            type="number"
                            placeholder="درجة التجويد"
                            value={d.tajweed_grade}
                            onChange={(e) =>
                              setDrafts((prev) => ({ ...prev, [st.seat]: { ...d, tajweed_grade: e.target.value } }))
                            }
                          />
                          <Input
                            type="number"
                            placeholder="درجة الحفظ"
                            value={d.hifz_grade}
                            onChange={(e) =>
                              setDrafts((prev) => ({ ...prev, [st.seat]: { ...d, hifz_grade: e.target.value } }))
                            }
                          />
                          <Input
                            placeholder="ملاحظة شفوية"
                            value={d.note}
                            onChange={(e) =>
                              setDrafts((prev) => ({ ...prev, [st.seat]: { ...d, note: e.target.value } }))
                            }
                          />
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            <Button
              size="lg"
              className="w-full"
              disabled={savingAtt || activeStudents.length === 0}
              onClick={() => void handleSaveAttendance()}
            >
              {savingAtt ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span>حفظ الحضور والتقييمات</span>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {/* Manual Grade Entry Form */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <GraduationCap className="h-4 w-4 text-[var(--g)]" />
                <span>رصد درجة يدوية / رفع صورة ورقة امتحان</span>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveGrade} className="space-y-3">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">الطالب</label>
                    <SelectNative value={gradeSeat} onChange={(e) => setGradeSeat(e.target.value)}>
                      <option value="">اختر الطالب...</option>
                      {activeStudents.map((s) => (
                        <option key={s.seat} value={s.seat}>
                          {s.seat} — {s.name}
                        </option>
                      ))}
                    </SelectNative>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">نوع التقييم</label>
                    <SelectNative
                      value={gradeKind}
                      onChange={(e) => setGradeKind(e.target.value as 'تحريري' | 'شفوي' | 'تطبيق عملي')}
                    >
                      <option value="تحريري">تحريري</option>
                      <option value="شفوي">شفوي</option>
                      <option value="تطبيق عملي">تطبيق عملي</option>
                    </SelectNative>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div className="space-y-1 sm:col-span-1">
                    <label className="text-xs font-semibold">عنوان التقييم</label>
                    <Input
                      value={gradeTitle}
                      onChange={(e) => setGradeTitle(e.target.value)}
                      placeholder="مثال: اختبار الشهر الأول"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">الدرجة</label>
                    <Input
                      type="number"
                      step="0.5"
                      value={gradeScore}
                      onChange={(e) => setGradeScore(e.target.value)}
                      placeholder="18"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">الدرجة العظمى</label>
                    <Input type="number" value={gradeMax} onChange={(e) => setGradeMax(e.target.value)} required />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">ملاحظة الأستاذ</label>
                    <Input value={gradeNote} onChange={(e) => setGradeNote(e.target.value)} placeholder="أحسنت..." />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">صورة ورقة الامتحان (≤ 300KB) أو PDF (≤ 5MB)</label>
                    <label className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/40 px-3 text-xs font-semibold cursor-pointer hover:bg-muted">
                      <Upload className="h-4 w-4 text-[var(--g)]" />
                      <span className="truncate">{gradeFile ? gradeFile.name : 'اختر صورة أو PDF'}</span>
                      <input
                        type="file"
                        accept="image/*,application/pdf,.pdf"
                        className="hidden"
                        onChange={(e) => {
                          const picked = e.target.files?.[0] || null;
                          if (!picked) {
                            setGradeFile(null);
                            return;
                          }
                          const check = validateUploadFile(picked);
                          if (!check.ok) {
                            toast.error(check.error);
                            setGradeFile(null);
                            e.target.value = '';
                            return;
                          }
                          setGradeFile(picked);
                        }}
                      />
                    </label>
                  </div>
                </div>

                <Button type="submit" className="w-full" disabled={savingGrade}>
                  {savingGrade ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  <span>حفظ الدرجة وإشعار الطالب</span>
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Recorded Manual Grades */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between text-sm">
                <span>الدرجات المرصودة ({manualGrades.filter((g) => g.subject_id === subject.subject_id).length})</span>
                <Button size="sm" variant="ghost" onClick={() => void handleExportGradesCsv()}>
                  <Download className="h-3.5 w-3.5" />
                  <span>تصدير</span>
                </Button>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {manualGrades
                .filter((g) => g.subject_id === subject.subject_id)
                .map((g) => {
                  const st = students.find((s) => s.seat === g.seat);
                  const pct = g.max_score > 0 ? Math.round((g.score / g.max_score) * 100) : 0;
                  const waUrl = st?.phone
                    ? waLink(
                        st.phone,
                        buildWaMessage('manualRes', {
                          name: st.name,
                          kind: g.kind,
                          title: g.title,
                          courseName: subject.name,
                          score: g.score,
                          max: g.max_score,
                          pct,
                          note: g.note,
                        })
                      )
                    : '';
                  return (
                    <div
                      key={g.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border p-3 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-1.5">
                          <Badge variant="gold">{g.kind}</Badge>
                          <span className="font-bold">
                            {st?.name || `#${g.seat}`} — {g.title}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-muted-foreground">
                          {formatArDateShort(g.grade_date)} {g.note ? `• ${g.note}` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="default" className="tabular-nums">
                          {g.score} / {g.max_score} ({pct}%)
                        </Badge>
                        {waUrl && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => void openExternalUrl(waUrl)}
                          >
                            واتساب
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
