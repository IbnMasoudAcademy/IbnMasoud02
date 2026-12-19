import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  HeartHandshake,
  MessageCircle,
  Phone,
  PhoneMissed,
  RefreshCw,
  Search,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAppResume } from '@/lib/useAppResume';
import type {
  CoordinatorRosterRow,
  ReminderTemplateRow,
  StudyReminderRow,
  SubjectRow,
} from '@/lib/types';
import { firstName, nd } from '@/lib/utils';
import { waLink } from '@/lib/whatsapp';
import { openExternalUrl } from '@/lib/nativeLinks';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input, SelectNative, Textarea } from '@/components/ui/input';

interface RemindBrothersPanelProps {
  classId: string;
  classNameAr: string;
  roster: CoordinatorRosterRow[];
  subjects: SubjectRow[];
  actorSeat?: number | null; // null when used by staff
}

type FilterMode = 'pending' | 'contacted' | 'all';

function defaultTomorrowIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}

function getArabicDayName(isoDate: string): string {
  const d = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(d.getTime())) return 'الدراسة';
  return d.toLocaleDateString('ar-EG', { weekday: 'long' });
}

function getArabicFormattedDate(isoDate: string): string {
  const d = new Date(`${isoDate}T12:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric' });
}

const STATUS_META: Record<
  StudyReminderRow['contact_status'],
  { label: string; variant: 'muted' | 'default' | 'gold' | 'success' | 'danger' }
> = {
  pending: { label: 'لم يُتواصل بعد', variant: 'muted' },
  reminded: { label: 'تم تذكيره', variant: 'default' },
  called: { label: 'تم الاتصال', variant: 'gold' },
  both: { label: 'واتساب + اتصال', variant: 'success' },
  no_answer: { label: 'لم يرد', variant: 'danger' },
};

export function RemindBrothersPanel({
  classId,
  classNameAr,
  roster,
  subjects,
  actorSeat = null,
}: RemindBrothersPanelProps) {
  const [targetDate, setTargetDate] = useState<string>(defaultTomorrowIso);
  const [studyTime, setStudyTime] = useState('بعد صلاة المغرب');
  const [templates, setTemplates] = useState<ReminderTemplateRow[]>([]);
  const [selectedTplId, setSelectedTplId] = useState<string>('');
  const [customBody, setCustomBody] = useState<string>(
    'السلام عليكم ورحمة الله وبركاته يا {name}،\nنذكّركم بموعد مجلس العلم يوم {day} الموافق {date} الساعة {time}.\nمواد اللقاء: {subjects}\nنسعد بحضوركم 🌿'
  );
  const [remindersMap, setRemindersMap] = useState<Map<number, StudyReminderRow>>(() => new Map());
  const [filter, setFilter] = useState<FilterMode>('pending');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [rtReconnectKey, setRtReconnectKey] = useState(0);

  const subjectsText = useMemo(() => {
    const active = subjects.filter((s) => s.is_active);
    if (active.length === 0) return 'مواد الدفعة';
    return active.map((s) => s.short_name || s.name).join('، ');
  }, [subjects]);

  const fillTemplate = useCallback(
    (studentName: string) => {
      return customBody
        .replaceAll('{name}', firstName(studentName) || studentName)
        .replaceAll('{day}', getArabicDayName(targetDate))
        .replaceAll('{date}', getArabicFormattedDate(targetDate))
        .replaceAll('{time}', studyTime.trim() || 'الموعد المحدد')
        .replaceAll('{subjects}', subjectsText);
    },
    [customBody, studyTime, subjectsText, targetDate]
  );

  const loadTemplatesAndReminders = useCallback(async () => {
    if (!classId) return;
    setLoading(true);
    try {
      const [tplRes, remRes] = await Promise.all([
        supabase.from('reminder_templates').select('*').order('is_default', { ascending: false }),
        supabase
          .from('study_reminders')
          .select('*')
          .eq('class_id', classId)
          .eq('target_study_date', targetDate),
      ]);

      if (tplRes.data && tplRes.data.length > 0) {
        const list = tplRes.data as ReminderTemplateRow[];
        setTemplates(list);
        if (!selectedTplId) {
          const def = list.find((t) => t.is_default) || list[0];
          setSelectedTplId(def.id);
          setCustomBody(def.body);
        }
      }

      const map = new Map<number, StudyReminderRow>();
      (remRes.data || []).forEach((r) => {
        const row = r as StudyReminderRow;
        map.set(row.student_seat, row);
      });
      setRemindersMap(map);
    } finally {
      setLoading(false);
    }
  }, [classId, selectedTplId, targetDate]);

  useEffect(() => {
    void loadTemplatesAndReminders();
  }, [loadTemplatesAndReminders]);

  // Realtime sync across multiple coordinators & supervisors (re-subscribes on app resume!)
  useEffect(() => {
    if (!classId) return;
    const ch = supabase
      .channel(`ims_study_reminders_${classId}_${targetDate}_${rtReconnectKey}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'study_reminders',
          filter: `class_id=eq.${classId}`,
        },
        (payload) => {
          const row = payload.new as StudyReminderRow | undefined;
          if (!row || row.target_study_date !== targetDate) return;
          setRemindersMap((prev) => {
            const next = new Map(prev);
            next.set(row.student_seat, row);
            return next;
          });
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(ch);
    };
  }, [classId, targetDate, rtReconnectKey]);

  useAppResume(
    useCallback(() => {
      setRtReconnectKey((k) => k + 1);
      void loadTemplatesAndReminders();
    }, [loadTemplatesAndReminders]),
    Boolean(classId)
  );

  const upsertStatus = async (
    studentSeat: number,
    status: StudyReminderRow['contact_status'],
    via?: 'whatsapp' | 'call'
  ) => {
    const existing = remindersMap.get(studentSeat);
    const nowIso = new Date().toISOString();

    let nextStatus = status;
    if (via === 'whatsapp' && existing?.contact_status === 'called') nextStatus = 'both';
    if (via === 'call' && existing?.contact_status === 'reminded') nextStatus = 'both';

    const payload: StudyReminderRow = {
      class_id: classId,
      target_study_date: targetDate,
      student_seat: studentSeat,
      whatsapp_reminded_at:
        via === 'whatsapp' || nextStatus === 'reminded' || nextStatus === 'both'
          ? nowIso
          : existing?.whatsapp_reminded_at || null,
      whatsapp_reminded_by:
        via === 'whatsapp' || nextStatus === 'reminded' || nextStatus === 'both'
          ? actorSeat
          : existing?.whatsapp_reminded_by ?? null,
      called_at:
        via === 'call' || nextStatus === 'called' || nextStatus === 'both'
          ? nowIso
          : existing?.called_at || null,
      called_by:
        via === 'call' || nextStatus === 'called' || nextStatus === 'both'
          ? actorSeat
          : existing?.called_by ?? null,
      contact_status: nextStatus,
      note: existing?.note || '',
      updated_at: nowIso,
    };

    // Optimistic update
    setRemindersMap((prev) => new Map(prev).set(studentSeat, payload));

    const { error } = await supabase.from('study_reminders').upsert(payload, {
      onConflict: 'class_id,target_study_date,student_seat',
    });

    if (error) {
      toast.error('تعذّر تحديث حالة التواصل: ' + error.message);
      void loadTemplatesAndReminders();
    }
  };

  const contactedCount = useMemo(() => {
    return roster.filter((st) => {
      const stStatus = remindersMap.get(st.seat)?.contact_status || 'pending';
      return stStatus !== 'pending' && stStatus !== 'no_answer';
    }).length;
  }, [remindersMap, roster]);

  const filteredRoster = useMemo(() => {
    const q = nd(search).toLowerCase();
    return roster.filter((st) => {
      const stStatus = remindersMap.get(st.seat)?.contact_status || 'pending';
      const isDone = stStatus === 'reminded' || stStatus === 'called' || stStatus === 'both';
      if (filter === 'pending' && isDone) return false;
      if (filter === 'contacted' && !isDone) return false;
      if (!q) return true;
      return st.name.toLowerCase().includes(q) || String(st.seat).includes(q) || st.phone.includes(q);
    });
  }, [filter, remindersMap, roster, search]);

  return (
    <div className="space-y-4">
      {/* Header & Progress Banner */}
      <Card className="border-[var(--g)]/30 bg-gradient-to-l from-[var(--g)]/10 via-card to-[var(--partbg)]/40">
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--g)]/15 text-[var(--g)]">
                <HeartHandshake className="h-5 w-5" />
              </div>
              <div>
                <h3 className="font-heading text-sm font-bold">ذكّر إخوانك — {classNameAr}</h3>
                <p className="text-[11px] text-muted-foreground">
                  مزامنة فورية بين المنسقين • تم التواصل مع{' '}
                  <strong className="text-[var(--g)]">{contactedCount}</strong> من <strong>{roster.length}</strong>
                </p>
              </div>
            </div>
            <Button size="sm" variant="outline" onClick={() => void loadTemplatesAndReminders()} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="space-y-1">
              <label className="text-xs font-semibold">يوم الدراسة القادم</label>
              <Input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold">وقت اللقاء (يُدرج في {'{time}'})</label>
              <Input
                value={studyTime}
                onChange={(e) => setStudyTime(e.target.value)}
                placeholder="مثال: 6:00 مساءً"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Editable Template Box */}
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>قالب رسالة التذكير (قابل للتعديل والمعاينة)</span>
            {templates.length > 0 && (
              <SelectNative
                className="w-auto min-h-[34px] py-1 text-xs"
                value={selectedTplId}
                onChange={(e) => {
                  const tpl = templates.find((t) => t.id === e.target.value);
                  setSelectedTplId(e.target.value);
                  if (tpl) setCustomBody(tpl.body);
                }}
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </SelectNative>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <Textarea rows={3} value={customBody} onChange={(e) => setCustomBody(e.target.value)} />
          <div className="rounded-xl border border-dashed border-border bg-muted/40 p-2.5 text-[11px] text-muted-foreground whitespace-pre-wrap leading-relaxed">
            <span className="font-bold text-foreground block mb-1">معاينة الرسالة:</span>
            {fillTemplate(roster[0]?.name || 'عبدالله')}
          </div>
        </CardContent>
      </Card>

      {/* Filter & Search */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1.5">
          {(
            [
              ['pending', `المتبقي (${roster.length - contactedCount})`],
              ['contacted', `تم التواصل (${contactedCount})`],
              ['all', `الكل (${roster.length})`],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`min-h-[36px] rounded-xl px-3 text-xs font-bold cursor-pointer ${
                filter === k ? 'bg-[var(--g)] text-white' : 'border border-border bg-card'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pr-9"
            placeholder="بحث بالاسم أو الرقم..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {/* Classmates Reminder List */}
      <div className="space-y-2.5">
        {filteredRoster.length === 0 ? (
          <Card>
            <CardContent className="py-8 text-center text-xs text-muted-foreground">
              {roster.length === 0
                ? 'لا يوجد طلاب نشطون في هذه الفرقة حالياً'
                : 'أحسنت! لا يوجد طلاب متبقّون في هذا التصنيف'}
            </CardContent>
          </Card>
        ) : (
          filteredRoster.map((st) => {
            const rem = remindersMap.get(st.seat);
            const curStatus = rem?.contact_status || 'pending';
            const meta = STATUS_META[curStatus];
            const waUrl = st.phone ? waLink(st.phone, fillTemplate(st.name)) : '';
            const cleanTel = nd(st.phone).replace(/\D/g, '');

            return (
              <Card key={st.seat}>
                <CardContent className="p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <Badge variant="muted" className="tabular-nums">
                          #{st.seat}
                        </Badge>
                        <span className="font-heading text-sm font-bold truncate">{st.name}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                        {st.phone || 'بلا رقم هاتف مسجّل'}
                      </div>
                    </div>
                    <Badge variant={meta.variant}>{meta.label}</Badge>
                  </div>

                  {/* Direct WhatsApp + Call CTAs */}
                  <div className="grid grid-cols-2 gap-2">
                    {waUrl ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          void upsertStatus(st.seat, 'reminded', 'whatsapp');
                          void openExternalUrl(waUrl);
                        }}
                      >
                        <MessageCircle className="h-4 w-4" />
                        <span>تذكير واتساب</span>
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" disabled>
                        <MessageCircle className="h-4 w-4" />
                        <span>لا يوجد رقم</span>
                      </Button>
                    )}

                    {cleanTel ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="gold"
                        onClick={() => {
                          void upsertStatus(st.seat, 'called', 'call');
                          void openExternalUrl(`tel:${cleanTel}`);
                        }}
                      >
                        <Phone className="h-4 w-4" />
                        <span>اتصال مباشر</span>
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" disabled>
                        <Phone className="h-4 w-4" />
                        <span>لا يوجد رقم</span>
                      </Button>
                    )}
                  </div>

                  {/* 1-tap Status Quick Pills */}
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-border/60">
                    {(
                      [
                        ['reminded', 'تم تذكيره'],
                        ['called', 'تم الاتصال'],
                        ['both', 'كلاهما'],
                        ['no_answer', 'لم يرد'],
                      ] as const
                    ).map(([statusKey, label]) => {
                      const active = curStatus === statusKey;
                      return (
                        <button
                          key={statusKey}
                          type="button"
                          onClick={() => void upsertStatus(st.seat, statusKey)}
                          className={`inline-flex min-h-[32px] items-center gap-1 rounded-lg px-2.5 text-[11px] font-bold transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--g)] text-white'
                              : 'border border-border bg-muted/40 text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {statusKey === 'no_answer' ? (
                            <PhoneMissed className="h-3 w-3" />
                          ) : (
                            <CheckCircle2 className="h-3 w-3" />
                          )}
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>
            );
          })
        )}
      </div>
    </div>
  );
}
