import { useCallback, useEffect, useState } from 'react';
import { CalendarCheck2, HeartHandshake, Loader2, Save, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { cairoTodayIso } from '@/lib/utils';
import type { CoordinatorRosterRow, SubjectRow } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input, SelectNative } from '@/components/ui/input';
import { RemindBrothersPanel } from '@/views/shared/RemindBrothersPanel';

interface CoordinatorPanelProps {
  classId: string;
  classNameAr: string;
  coordinatorSeat: number;
  subjects: SubjectRow[];
}

export function CoordinatorPanel({
  classId,
  classNameAr,
  coordinatorSeat,
  subjects,
}: CoordinatorPanelProps) {
  const [subTab, setSubTab] = useState<'remind' | 'attendance'>('remind');
  const [roster, setRoster] = useState<CoordinatorRosterRow[]>([]);
  const [loadingRoster, setLoadingRoster] = useState(true);

  // Coordinator Attendance state (NO grades, NO mastery — pure attendance!)
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(subjects[0]?.subject_id || '');
  const [sessionDate, setSessionDate] = useState(() => cairoTodayIso());
  const [statuses, setStatuses] = useState<Record<number, 'present' | 'excused' | 'absent'>>({});
  const [savingAtt, setSavingAtt] = useState(false);

  useEffect(() => {
    if (!selectedSubjectId && subjects[0]) {
      setSelectedSubjectId(subjects[0].subject_id);
    }
  }, [selectedSubjectId, subjects]);

  const loadRoster = useCallback(async () => {
    setLoadingRoster(true);
    try {
      const { data, error } = await supabase.rpc('get_coordinator_roster');
      if (error) {
        toast.error('تعذّر تحميل قائمة الدفعة');
        setRoster([]);
        return;
      }
      const list = (data || []) as CoordinatorRosterRow[];
      setRoster(list);
    } finally {
      setLoadingRoster(false);
    }
  }, []);

  useEffect(() => {
    void loadRoster();
  }, [loadRoster]);

  // Load existing attendance session for selected subject & date
  useEffect(() => {
    if (subTab !== 'attendance' || !selectedSubjectId || roster.length === 0) return;
    let active = true;
    (async () => {
      const defaults: Record<number, 'present' | 'excused' | 'absent'> = {};
      roster.forEach((st) => {
        defaults[st.seat] = 'present';
      });

      const { data: ses } = await supabase
        .from('attendance_sessions')
        .select('id')
        .eq('class_id', classId)
        .eq('subject_id', selectedSubjectId)
        .eq('session_date', sessionDate)
        .maybeSingle();

      if (ses?.id) {
        const { data: recs } = await supabase
          .from('attendance_records')
          .select('seat, status')
          .eq('session_id', ses.id);
        (recs || []).forEach((r: { seat: number; status: 'present' | 'excused' | 'absent' }) => {
          defaults[r.seat] = r.status;
        });
      }

      if (active) setStatuses(defaults);
    })();
    return () => {
      active = false;
    };
  }, [classId, roster, selectedSubjectId, sessionDate, subTab]);

  const handleSaveAttendance = async () => {
    if (!selectedSubjectId) return;
    setSavingAtt(true);
    try {
      const { data: ses, error: sesErr } = await supabase
        .from('attendance_sessions')
        .upsert(
          {
            session_date: sessionDate,
            class_id: classId,
            subject_id: selectedSubjectId,
            recorded_by_seat: coordinatorSeat,
            note: 'مسجّل بواسطة منسّق الدفعة',
          },
          { onConflict: 'session_date,class_id,subject_id' }
        )
        .select('id')
        .single();

      if (sesErr || !ses) {
        toast.error('تعذّر حفظ جلسة الحضور: ' + (sesErr?.message || 'تحقق من صلاحية المنسّق'));
        return;
      }

      const upserts = roster.map((st) => ({
        session_id: ses.id,
        seat: st.seat,
        status: statuses[st.seat] || 'present',
        updated_at: new Date().toISOString(),
      }));

      const { error: recErr } = await supabase
        .from('attendance_records')
        .upsert(upserts, { onConflict: 'session_id,seat' });

      if (recErr) {
        toast.error('تعذّر حفظ سجل الحضور: ' + recErr.message);
        return;
      }

      toast.success('تم تسجيل غياب وحضور الدفعة بنجاح');
    } finally {
      setSavingAtt(false);
    }
  };

  const presentCnt = Object.values(statuses).filter((s) => s === 'present').length;
  const excusedCnt = Object.values(statuses).filter((s) => s === 'excused').length;
  const absentCnt = Object.values(statuses).filter((s) => s === 'absent').length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge variant="gold">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>مهام منسّق الدفعة</span>
          </Badge>
          <span className="text-xs text-muted-foreground">{classNameAr}</span>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
          <button
            type="button"
            onClick={() => setSubTab('remind')}
            className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-bold cursor-pointer ${
              subTab === 'remind' ? 'bg-[var(--g)] text-white shadow-xs' : 'text-muted-foreground'
            }`}
          >
            <HeartHandshake className="h-3.5 w-3.5" />
            <span>ذكّر إخوانك</span>
          </button>
          <button
            type="button"
            onClick={() => setSubTab('attendance')}
            className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-bold cursor-pointer ${
              subTab === 'attendance' ? 'bg-[var(--g)] text-white shadow-xs' : 'text-muted-foreground'
            }`}
          >
            <CalendarCheck2 className="h-3.5 w-3.5" />
            <span>غياب الدفعة</span>
          </button>
        </div>
      </div>

      {loadingRoster ? (
        <div className="flex items-center justify-center py-12 text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin text-[var(--g)]" />
        </div>
      ) : subTab === 'remind' ? (
        <RemindBrothersPanel
          classId={classId}
          classNameAr={classNameAr}
          roster={roster}
          subjects={subjects}
          actorSeat={coordinatorSeat}
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>رصد غياب وحضور الدفعة</span>
              <div className="flex items-center gap-1.5 text-xs">
                <Badge variant="success">حاضر: {presentCnt}</Badge>
                <Badge variant="gold">بعذر: {excusedCnt}</Badge>
                <Badge variant="danger">غائب: {absentCnt}</Badge>
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold">المادة</label>
                <SelectNative value={selectedSubjectId} onChange={(e) => setSelectedSubjectId(e.target.value)}>
                  {subjects.map((s) => (
                    <option key={s.subject_id} value={s.subject_id}>
                      {s.short_name || s.name}
                    </option>
                  ))}
                </SelectNative>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold">تاريخ اليوم</label>
                <Input type="date" value={sessionDate} onChange={(e) => setSessionDate(e.target.value)} />
              </div>
            </div>

            <div className="space-y-2">
              {roster.map((st) => {
                const cur = statuses[st.seat] || 'present';
                return (
                  <div
                    key={st.seat}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-muted/30 p-3"
                  >
                    <div>
                      <span className="font-heading text-xs font-bold">{st.name}</span>
                      <span className="mr-2 text-[11px] text-muted-foreground tabular-nums">#{st.seat}</span>
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {(['present', 'excused', 'absent'] as const).map((val) => {
                        const label = val === 'present' ? 'حاضر' : val === 'excused' ? 'بعذر' : 'غائب';
                        const active = cur === val;
                        const tone =
                          val === 'present'
                            ? 'bg-[var(--ok)] text-white'
                            : val === 'excused'
                            ? 'bg-[var(--gold)] text-[#1D1500]'
                            : 'bg-[var(--no)] text-white';
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setStatuses((prev) => ({ ...prev, [st.seat]: val }))}
                            className={`min-h-[34px] rounded-lg px-2.5 text-xs font-bold cursor-pointer ${
                              active ? tone : 'border border-border bg-card text-muted-foreground'
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <Button size="lg" className="w-full" disabled={savingAtt} onClick={() => void handleSaveAttendance()}>
              {savingAtt ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span>حفظ غياب الدفعة</span>
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
