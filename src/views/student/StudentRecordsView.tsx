import { useState } from 'react';
import { Award, CalendarCheck2, FileImage, Printer } from 'lucide-react';
import { toast } from 'sonner';
import { callSubmitExam } from '@/lib/supabase';
import { buildCertificatePrintBody, printOrShareHtmlDocument } from '@/lib/nativePrint';
import type {
  AttendanceRecordRow,
  AttendanceSessionRow,
  AuthProfile,
  ExamAttemptRow,
  ExamRow,
  ManualGradeRow,
  SubjectRow,
} from '@/lib/types';
import { formatArDateShort } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent } from '@/components/ui/dialog';

interface StudentRecordsViewProps {
  profile: AuthProfile;
  classNameAr: string;
  subjects: SubjectRow[];
  sessions: AttendanceSessionRow[];
  records: AttendanceRecordRow[];
  manualGrades: ManualGradeRow[];
  exams: ExamRow[];
  attempts: ExamAttemptRow[];
  overallMasteryPct: number;
}

export function StudentRecordsView({
  profile,
  classNameAr,
  subjects,
  sessions,
  records,
  manualGrades,
  exams,
  attempts,
  overallMasteryPct,
}: StudentRecordsViewProps) {
  const [certOpen, setCertOpen] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const sessionMap = new Map(sessions.map((s) => [s.id, s]));

  // Attendance stats per subject
  const subjectAttendance = subjects.map((sub) => {
    const subSessions = sessions.filter((s) => s.subject_id === sub.subject_id);
    const subRecs = records.filter((r) => sessionMap.get(r.session_id)?.subject_id === sub.subject_id);
    const present = subRecs.filter((r) => r.status === 'present').length;
    const excused = subRecs.filter((r) => r.status === 'excused').length;
    const absent = subRecs.filter((r) => r.status === 'absent').length;
    const total = subSessions.length;
    const pct = total > 0 ? Math.round((present / total) * 100) : null;
    return { sub, present, excused, absent, total, pct };
  });

  const tilawahRecords = records
    .filter((r) => r.portion || r.tajweed_grade != null || r.hifz_grade != null)
    .map((r) => ({ ...r, session: sessionMap.get(r.session_id) }));

  const openSignedFile = async (filePath: string) => {
    const res = await callSubmitExam<{ url: string }>({
      action: 'get_signed_url',
      bucket: 'exam-files',
      path: filePath,
    });
    if (!res.ok || !res.url) {
      toast.error(res.msg || 'تعذّر فتح الملف');
      return;
    }
    setPreviewUrl(res.url);
  };

  const totalSessions = sessions.length;
  const totalPresent = records.filter((r) => r.status === 'present').length;
  const globalAttPct = totalSessions > 0 ? Math.round((totalPresent / totalSessions) * 100) : 100;

  const handlePrintCertificate = async () => {
    try {
      const completedAttempts = attempts.filter((a) => a.status !== 'started');
      const rows = [
        ...completedAttempts.map((a) => {
          const ex = exams.find((e) => e.id === a.exam_id);
          return {
            label: ex?.title || 'امتحان مؤقت',
            scoreText: `${a.score} / ${a.max_score}`,
            pctText: `${a.pct}%`,
          };
        }),
        ...manualGrades.map((g) => ({
          label: `${g.kind}: ${g.title}`,
          scoreText: `${g.score} / ${g.max_score}`,
          pctText: `${g.max_score > 0 ? Math.round((g.score / g.max_score) * 100) : 0}%`,
        })),
      ];

      const bodyHtml = buildCertificatePrintBody({
        studentName: profile.name,
        seat: profile.seat ?? '—',
        classNameAr,
        dateStr: formatArDateShort(new Date().toISOString()),
        attendancePct: globalAttPct,
        masteryPct: overallMasteryPct,
        completedCount: completedAttempts.length + manualGrades.length,
        rows,
      });

      await printOrShareHtmlDocument({
        filename: `شهادة_${profile.seat || 'طالب'}.html`,
        title: `شهادة وكشف درجات — ${profile.name}`,
        bodyHtml,
      });
    } catch {
      toast.error('تعذّر تجهيز ملف الطباعة — حاول مرة أخرى');
    }
  };

  return (
    <div className="space-y-4">
      {/* Certificate & Transcript Action Card */}
      <Card className="border-[var(--gold)]/40 bg-gradient-to-l from-[var(--g)]/10 via-card to-[var(--partbg)]/40">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--gold)]/20 text-[var(--part)]">
              <Award className="h-6 w-6" />
            </div>
            <div>
              <h3 className="font-heading text-sm font-bold">كشف الدرجات وشهادة إتمام الفصل</h3>
              <p className="text-xs text-muted-foreground">عرض وطباعة كشف الدرجات والحضور الرسمي بصيغة PDF</p>
            </div>
          </div>
          <Button variant="gold" size="sm" onClick={() => setCertOpen(true)}>
            <Printer className="h-4 w-4" />
            <span>إصدار الشهادة / الكشف</span>
          </Button>
        </CardContent>
      </Card>

      {/* Attendance Per Subject */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <CalendarCheck2 className="h-4 w-4 text-[var(--g)]" />
            <span>سجل الحضور حسب المادة</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {subjectAttendance.map(({ sub, present, excused, absent, total, pct }) => (
            <div key={sub.subject_id} className="rounded-xl border border-border bg-muted/30 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-heading text-xs font-bold">{sub.short_name || sub.name}</span>
                <Badge variant={pct === null ? 'muted' : pct >= 85 ? 'success' : pct >= 70 ? 'gold' : 'danger'}>
                  {pct === null ? 'لا توجد محاضرات بعد' : `${pct}%`}
                </Badge>
              </div>
              {total > 0 && (
                <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                  <span className="text-[var(--ok)] font-semibold">حاضر: {present}</span>
                  <span className="text-[var(--part)] font-semibold">بعذر: {excused}</span>
                  <span className="text-[var(--no)] font-semibold">غائب: {absent}</span>
                  <span>الإجمالي: {total}</span>
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Quran & Tilawah Oral Log */}
      {tilawahRecords.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">تقييمات التلاوة والحفظ</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {tilawahRecords.map((r, i) => (
              <div key={i} className="rounded-xl border border-border p-3 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold">{r.portion || 'تسميع الحلقة'}</span>
                  <span className="text-muted-foreground">{formatArDateShort(r.session?.session_date)}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {r.tajweed_grade != null && <Badge variant="default">التجويد: {r.tajweed_grade}</Badge>}
                  {r.hifz_grade != null && <Badge variant="success">الحفظ: {r.hifz_grade}</Badge>}
                </div>
                {r.note && <p className="text-muted-foreground">{r.note}</p>}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Manual Grades & Exam Sheet Files */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">الدرجات اليدوية وأوراق الامتحانات ({manualGrades.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5">
          {manualGrades.length === 0 ? (
            <p className="text-xs text-muted-foreground text-center py-4">لا توجد درجات يدوية مرصودة حتى الآن</p>
          ) : (
            manualGrades.map((g) => {
              const pct = g.max_score > 0 ? Math.round((g.score / g.max_score) * 100) : 0;
              return (
                <div key={g.id} className="rounded-xl border border-border bg-card p-3 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="gold">{g.kind}</Badge>
                        <span className="font-heading text-xs font-bold">{g.title}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">{formatArDateShort(g.grade_date)}</div>
                    </div>
                    <div className="text-left">
                      <div className="text-sm font-extrabold text-[var(--g)] tabular-nums">
                        {g.score} / {g.max_score}
                      </div>
                      <div className="text-[10px] text-muted-foreground">{pct}%</div>
                    </div>
                  </div>
                  {g.note && <p className="text-xs text-muted-foreground">{g.note}</p>}
                  {g.file_path && (
                    <Button size="sm" variant="outline" onClick={() => void openSignedFile(g.file_path)}>
                      <FileImage className="h-3.5 w-3.5" />
                      <span>معاينة ورقة الامتحان</span>
                    </Button>
                  )}
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* Printable Certificate / Transcript Modal */}
      <Dialog open={certOpen} onOpenChange={setCertOpen}>
        <DialogContent title="شهادة وكشف درجات الطالب" className="max-w-2xl">
          <div className="space-y-4">
            <div className="print-card rounded-2xl border-2 border-[var(--g)] bg-white p-6 text-[#13201A] space-y-5">
              <div className="flex items-center justify-between border-b border-[#DCE6E0] pb-4">
                <div className="flex items-center gap-3">
                  <img src="./icons/icon-192.png" alt="الشعار" className="h-14 w-14 object-contain" />
                  <div>
                    <div className="font-heading text-base font-bold text-[#0F5132]">
                      أكاديمية ابن مسعود للعلوم الشرعية
                    </div>
                    <div className="text-xs text-[#52635A]">كشف الدرجات وشهادة إتمام المقرر الدراسي</div>
                  </div>
                </div>
                <div className="text-left text-xs text-[#52635A]">
                  <div>التاريخ: {formatArDateShort(new Date().toISOString())}</div>
                  <div>رقم الجلوس: {profile.seat}</div>
                </div>
              </div>

              <div className="text-center space-y-1 py-2">
                <p className="text-xs text-[#52635A]">تشهد إدارة أكاديمية ابن مسعود للعلوم الشرعية بأن الطالب/ـة:</p>
                <h2 className="font-heading text-xl font-extrabold text-[#0F5132]">{profile.name}</h2>
                <p className="text-xs font-semibold text-[#C89B3C]">{classNameAr}</p>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="rounded-xl bg-[#F1F6F3] p-3">
                  <div className="text-lg font-extrabold text-[#0F5132]">{globalAttPct}%</div>
                  <div className="text-[11px] text-[#52635A]">نسبة الحضور</div>
                </div>
                <div className="rounded-xl bg-[#F1F6F3] p-3">
                  <div className="text-lg font-extrabold text-[#0F5132]">{overallMasteryPct}%</div>
                  <div className="text-[11px] text-[#52635A]">الإتقان التراكمي</div>
                </div>
                <div className="rounded-xl bg-[#F1F6F3] p-3">
                  <div className="text-lg font-extrabold text-[#0F5132]">
                    {attempts.filter((a) => a.status !== 'started').length + manualGrades.length}
                  </div>
                  <div className="text-[11px] text-[#52635A]">الاختبارات المنجزة</div>
                </div>
              </div>

              {(attempts.length > 0 || manualGrades.length > 0) && (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border border-[#DCE6E0]">
                    <thead className="bg-[#0F5132] text-white">
                      <tr>
                        <th className="p-2 text-right">التقييم / الامتحان</th>
                        <th className="p-2 text-center">الدرجة</th>
                        <th className="p-2 text-center">النسبة</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DCE6E0]">
                      {attempts
                        .filter((a) => a.status !== 'started')
                        .map((a) => {
                          const ex = exams.find((e) => e.id === a.exam_id);
                          return (
                            <tr key={a.id}>
                              <td className="p-2 font-medium">{ex?.title || 'امتحان مؤقت'}</td>
                              <td className="p-2 text-center tabular-nums">
                                {a.score} / {a.max_score}
                              </td>
                              <td className="p-2 text-center font-bold">{a.pct}%</td>
                            </tr>
                          );
                        })}
                      {manualGrades.map((g) => (
                        <tr key={g.id}>
                          <td className="p-2 font-medium">
                            {g.kind}: {g.title}
                          </td>
                          <td className="p-2 text-center tabular-nums">
                            {g.score} / {g.max_score}
                          </td>
                          <td className="p-2 text-center font-bold">
                            {g.max_score > 0 ? Math.round((g.score / g.max_score) * 100) : 0}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              <div className="flex items-center justify-between pt-4 border-t border-[#DCE6E0] text-xs text-[#52635A]">
                <span>إدارة أكاديمية ابن مسعود للعلوم الشرعية</span>
                <span>توقيع المشرف العام: __________________</span>
              </div>
            </div>

            <div className="flex justify-end gap-2 no-print">
              <Button variant="outline" onClick={() => setCertOpen(false)}>
                إغلاق
              </Button>
              <Button onClick={() => void handlePrintCertificate()}>
                <Printer className="h-4 w-4" />
                <span>طباعة / حفظ PDF</span>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Signed Image Lightbox */}
      <Dialog open={Boolean(previewUrl)} onOpenChange={(v) => !v && setPreviewUrl(null)}>
        <DialogContent title="ورقة الامتحان المرفقة" className="max-w-2xl">
          {previewUrl && <img src={previewUrl} alt="ورقة امتحان" className="w-full rounded-xl object-contain" />}
        </DialogContent>
      </Dialog>
    </div>
  );
}
