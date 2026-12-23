import { lazy, Suspense, useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  BarChart3,
  BookMarked,
  Check,
  Copy,
  History,
  KeyRound,
  Megaphone,
  Shield,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { callStaffAction, supabase } from '@/lib/supabase';
import { copyToClipboard } from '@/lib/clipboard';
import { buildDirectRegistrationUrl } from '@/lib/whatsapp';
import type {
  AuditLogRow,
  AuthProfile,
  ClassRow,
  GlobalBannerRow,
  RegistrationRequestRow,
  StaffAssignment,
  StaffRole,
  StaffUserRow,
  SubjectRow,
} from '@/lib/types';
import { formatArDate, isValidOptionalEmail, normalizeEmail, ROLE_LABEL_AR } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input, SelectNative } from '@/components/ui/input';
import { CredentialsModal, type CredentialsPayload } from '@/components/shared/CredentialsModal';
import { LazyErrorBoundary } from '@/components/shared/LazyErrorBoundary';

const AdminAnalyticsChart = lazy(() =>
  import('@/components/shared/AdminAnalyticsChart').then((m) => ({ default: m.AdminAnalyticsChart }))
);
const HeritageLibraryAdminPanel = lazy(() =>
  import('./HeritageLibraryAdminPanel').then((m) => ({ default: m.HeritageLibraryAdminPanel }))
);

interface Props {
  profile: AuthProfile;
  classes: ClassRow[];
  subjects: SubjectRow[];
  analyticsData: { name: string; attendance: number; mastery: number; students: number }[];
  onRefreshAll: () => void;
}

export function AdminSupervisorDrawer({
  profile,
  classes,
  subjects,
  analyticsData,
  onRefreshAll,
}: Props) {
  const isOwner = profile.role === 'owner';
  const isAdmin = profile.role === 'owner' || profile.role === 'general_supervisor';

  const [section, setSection] = useState<'requests' | 'analytics' | 'banners' | 'staff' | 'academic' | 'library' | 'audit'>('requests');
  const [requests, setRequests] = useState<RegistrationRequestRow[]>([]);
  const [banners, setBanners] = useState<GlobalBannerRow[]>([]);
  const [staffList, setStaffList] = useState<StaffUserRow[]>([]);
  const [assignments, setAssignments] = useState<StaffAssignment[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [auditSearch, setAuditSearch] = useState('');

  // Protected credentials modal (cannot dismiss by outside tap)
  const [credentialsModal, setCredentialsModal] = useState<CredentialsPayload | null>(null);
  const [autoApproveStudents, setAutoApproveStudents] = useState(false);
  const [savingAutoApprove, setSavingAutoApprove] = useState(false);

  // Banner form
  const [bTitle, setBTitle] = useState('');
  const [bBody, setBBody] = useState('');
  const [bTone, setBTone] = useState<'info' | 'success' | 'warning' | 'urgent'>('info');
  const [bTarget, setBTarget] = useState('all');

  // New Staff form
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffPhone, setNewStaffPhone] = useState('');
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffEmailErr, setNewStaffEmailErr] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<StaffRole>('teacher');
  const [newStaffClass, setNewStaffClass] = useState('prep');
  const [newStaffSubj, setNewStaffSubj] = useState('*');

  // New Subject / Edit Subject Resources form
  const [newSubId, setNewSubId] = useState('');
  const [newSubName, setNewSubName] = useState('');
  const [newSubClass, setNewSubClass] = useState('prep');
  const [newSubKind, setNewSubKind] = useState<'علمي' | 'تلاوة'>('علمي');
  const [newSubTerm, setNewSubTerm] = useState('1 و 2');
  const [newSubBookUrl, setNewSubBookUrl] = useState('');
  const [newSubYoutubeUrl, setNewSubYoutubeUrl] = useState('');
  const [newSubNotebookUrl, setNewSubNotebookUrl] = useState('');
  const [editingSubId, setEditingSubId] = useState<string | null>(null);

  // Promote Class form (Owner only)
  const [fromClass, setFromClass] = useState('prep');
  const [toClass, setToClass] = useState('y1');

  const loadAdminData = async () => {
    const [reqRes, banRes, setRes] = await Promise.all([
      supabase.from('registration_requests').select('*').order('created_at', { ascending: false }).limit(60),
      supabase.from('global_banners').select('*').order('created_at', { ascending: false }),
      supabase.from('app_settings').select('value').eq('key', 'auto_approve_students').maybeSingle(),
    ]);
    setRequests((reqRes.data || []) as RegistrationRequestRow[]);
    setBanners((banRes.data || []) as GlobalBannerRow[]);
    setAutoApproveStudents((setRes.data?.value || '').trim() === 'نعم');

    if (isAdmin) {
      const [stRes, asRes, logRes] = await Promise.all([
        supabase.from('staff_users').select('*').order('teacher_id'),
        supabase.from('staff_assignments').select('*'),
        supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(80),
      ]);
      setStaffList((stRes.data || []) as StaffUserRow[]);
      setAssignments((asRes.data || []) as StaffAssignment[]);
      setAuditLogs((logRes.data || []) as AuditLogRow[]);
    }
  };

  useEffect(() => {
    void loadAdminData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin]);

  const handleReviewReq = async (reqRow: RegistrationRequestRow, approve: boolean) => {
    const res = await callStaffAction<{
      seat?: number;
      teacher_id?: string;
      plain_pin?: string;
      name?: string;
      phone?: string;
      email?: string;
      email_sent?: boolean;
      email_address?: string | null;
      email_reason?: string | null;
    }>({
      action: 'review_registration',
      request_id: reqRow.id,
      approve,
      class_id: reqRow.class_id || 'prep',
    });
    if (!res.ok) {
      toast.error(res.msg || 'تعذّر تنفيذ الإجراء');
      return;
    }
    if (approve && res.plain_pin) {
      setCredentialsModal({
        title: reqRow.request_type === 'teacher' ? 'تم اعتماد المعلم وتفعيل الحساب' : 'تم قبول الطالب وتفعيل الحساب',
        accountType: reqRow.request_type === 'teacher' ? 'staff' : 'student',
        name: res.name || reqRow.name,
        phone: res.phone || reqRow.phone,
        email: res.email_address || res.email || reqRow.email || null,
        emailSent: Boolean(res.email_sent),
        emailReason: res.email_reason || null,
        code: String(res.seat || res.teacher_id || ''),
        pin: res.plain_pin,
      });
      toast.success(
        res.email_sent
          ? 'تم قبول الطلب وتفعيل الحساب وإرسال البيانات بالبريد تلقائياً'
          : 'تم قبول الطلب وتفعيل الحساب فوراً'
      );
    } else {
      toast.info('تم رفض الطلب');
    }
    void loadAdminData();
    onRefreshAll();
  };

  const handleToggleAutoApprove = async () => {
    const nextVal = !autoApproveStudents;
    setSavingAutoApprove(true);
    try {
      const res = await callStaffAction({
        action: 'update_settings',
        entries: { auto_approve_students: nextVal ? 'نعم' : 'لا' },
      });
      if (!res.ok) {
        toast.error(res.msg || 'تعذّر حفظ الإعداد');
        return;
      }
      setAutoApproveStudents(nextVal);
      toast.success(
        nextVal
          ? 'تم تفعيل القبول التلقائي للطلاب الجدد'
          : 'تم إيقاف القبول التلقائي — جميع الطلبات ستمر بمراجعة الإدارة'
      );
    } finally {
      setSavingAutoApprove(false);
    }
  };

  const handleResetStaffPin = async (st: StaffUserRow) => {
    const res = await callStaffAction<{
      teacher_id?: string;
      name?: string;
      phone?: string;
      email?: string;
      plain_pin?: string;
      email_sent?: boolean;
      email_address?: string | null;
      email_reason?: string | null;
    }>({
      action: 'reset_staff_pin',
      teacher_id: st.teacher_id,
    });
    if (!res.ok || !res.plain_pin) {
      toast.error(res.msg || 'تعذّرت إعادة تعيين الرقم السري');
      return;
    }
    setCredentialsModal({
      title: 'تم توليد رقم سري جديد للكادر',
      accountType: 'staff',
      name: res.name || st.name,
      phone: res.phone || st.phone,
      email: res.email_address || res.email || st.email || null,
      emailSent: Boolean(res.email_sent),
      emailReason: res.email_reason || null,
      code: res.teacher_id || st.teacher_id,
      pin: res.plain_pin,
    });
  };

  const handleCreateBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await callStaffAction({
      action: 'save_banner',
      banner: { title: bTitle, body: bBody, tone: bTone, target_class_id: bTarget, is_active: true },
    });
    if (!res.ok) {
      toast.error(res.msg || 'تعذّر إنشاء الإعلان');
      return;
    }
    toast.success('تم نشر الإعلان العام فوراً');
    setBTitle('');
    setBBody('');
    void loadAdminData();
    onRefreshAll();
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidOptionalEmail(newStaffEmail)) {
      setNewStaffEmailErr('يرجى إدخال بريد إلكتروني صحيح أو تركه فارغاً');
      return;
    }
    setNewStaffEmailErr('');
    const cleanEmail = normalizeEmail(newStaffEmail);
    const res = await callStaffAction<{
      staff: StaffUserRow;
      plain_pin?: string;
      email_sent?: boolean;
      email_address?: string | null;
      email_reason?: string | null;
    }>({
      action: 'save_staff',
      is_new: true,
      staff: {
        name: newStaffName,
        phone: newStaffPhone,
        email: cleanEmail,
        role: newStaffRole,
        is_active: true,
        assignments: [{ class_id: newStaffClass, subject_id: newStaffSubj, role: newStaffRole }],
      },
    });
    if (!res.ok) {
      toast.error(res.msg || 'تعذّر إضافة المعلم/المشرف');
      return;
    }
    if (res.plain_pin) {
      setCredentialsModal({
        title: 'تمت إضافة الكادر وتوليد الرقم السري',
        accountType: 'staff',
        name: res.staff.name,
        phone: res.staff.phone,
        email: res.email_address || res.staff.email || cleanEmail || null,
        emailSent: Boolean(res.email_sent),
        emailReason: res.email_reason || null,
        code: res.staff.teacher_id,
        pin: res.plain_pin,
      });
    }
    toast.success(`تمت إضافة ${res.staff.name} (${res.staff.teacher_id})`);
    setNewStaffName('');
    setNewStaffPhone('');
    setNewStaffEmail('');
    void loadAdminData();
  };

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    for (const [label, u] of [
      ['رابط YouTube', newSubYoutubeUrl],
      ['رابط PDF', newSubBookUrl],
      ['رابط NotebookLM', newSubNotebookUrl],
    ]) {
      const trimmed = u.trim();
      if (trimmed && !/^https:\/\/[^\s]+$/i.test(trimmed)) {
        toast.error(`${label} يجب أن يبدأ بـ https://`);
        return;
      }
    }
    const sid = editingSubId || newSubId.trim() || `${newSubClass}_${Date.now().toString().slice(-4)}`;
    const existing = subjects.find((s) => s.subject_id === sid);
    const res = await callStaffAction({
      action: 'save_subject',
      subject: {
        subject_id: sid,
        class_id: newSubClass,
        name: newSubName.trim(),
        short_name: existing?.short_name || newSubName.trim().slice(0, 18),
        kind: newSubKind,
        term: newSubTerm,
        is_active: existing ? existing.is_active : true,
        book_url: newSubBookUrl.trim(),
        youtube_playlist_url: newSubYoutubeUrl.trim(),
        notebooklm_url: newSubNotebookUrl.trim(),
      },
    });
    if (!res.ok) {
      toast.error(res.msg || 'تعذّر حفظ المادة');
      return;
    }
    toast.success(editingSubId ? 'تم تحديث بيانات ومصادر المادة بنجاح' : 'تمت إضافة المادة بنجاح');
    setEditingSubId(null);
    setNewSubId('');
    setNewSubName('');
    setNewSubBookUrl('');
    setNewSubYoutubeUrl('');
    setNewSubNotebookUrl('');
    onRefreshAll();
  };

  const pendingRequests = requests.filter((r) => r.status === 'pending');

  return (
    <div className="space-y-4">
      {/* Sub-navigation grid — all 6 tabs clearly visible on mobile & desktop */}
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" variant={section === 'requests' ? 'default' : 'outline'} onClick={() => setSection('requests')}>
          <UserCheck className="h-3.5 w-3.5" />
          <span>طلبات التسجيل ({pendingRequests.length})</span>
        </Button>
        <Button size="sm" variant={section === 'analytics' ? 'default' : 'outline'} onClick={() => setSection('analytics')}>
          <BarChart3 className="h-3.5 w-3.5" />
          <span>تقارير مقارنة الأداء</span>
        </Button>
        {isAdmin && (
          <>
            <Button size="sm" variant={section === 'banners' ? 'default' : 'outline'} onClick={() => setSection('banners')}>
              <Megaphone className="h-3.5 w-3.5" />
              <span>الإعلانات العامة</span>
            </Button>
            <Button size="sm" variant={section === 'staff' ? 'default' : 'outline'} onClick={() => setSection('staff')}>
              <Users className="h-3.5 w-3.5" />
              <span>المعلمون والإسناد</span>
            </Button>
            <Button size="sm" variant={section === 'academic' ? 'default' : 'outline'} onClick={() => setSection('academic')}>
              <ArrowLeftRight className="h-3.5 w-3.5" />
              <span>المواد والترحيل</span>
            </Button>
            <Button size="sm" variant={section === 'library' ? 'default' : 'outline'} onClick={() => setSection('library')}>
              <BookMarked className="h-3.5 w-3.5" />
              <span>المكتبة التراثية</span>
            </Button>
            <Button size="sm" variant={section === 'audit' ? 'default' : 'outline'} onClick={() => setSection('audit')}>
              <History className="h-3.5 w-3.5" />
              <span>سجل النشاطات</span>
            </Button>
          </>
        )}
      </div>

      {/* Protected Credentials Modal (Registration Approval, New Staff, Reset Staff PIN) */}
      <CredentialsModal credentials={credentialsModal} onClose={() => setCredentialsModal(null)} />

      {/* ==================== 1) REGISTRATION REQUESTS ==================== */}
      {section === 'requests' && (
        <div className="space-y-3">
          {isAdmin && (
            <Card className="border-border bg-muted/30">
              <CardContent className="p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="font-heading text-sm font-bold text-foreground">
                    القبول التلقائي لتسجيل الطلاب الجدد
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {autoApproveStudents
                      ? 'مفعّل: يُنشأ رقم الجلوس والرقم السري للطالب فوراً عند التسجيل الذاتي بدون انتظار مراجعة.'
                      : 'متوقف (الافتراضي والأكثر أماناً): تبقى طلبات الطلاب قيد المراجعة حتى تعتمدها الإدارة.'}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant={autoApproveStudents ? 'gold' : 'outline'}
                  disabled={savingAutoApprove}
                  onClick={() => void handleToggleAutoApprove()}
                >
                  {autoApproveStudents ? 'مفعّل (نعم)' : 'متوقف (لا)'}
                </Button>
              </CardContent>
            </Card>
          )}

          {/* Direct Class Registration Links (?register=<class_id>) */}
          <Card className="border-border bg-card">
            <CardContent className="p-3.5 space-y-2">
              <div className="font-heading text-xs font-bold text-foreground">
                روابط التسجيل المباشر للفرق (تفتح نموذج التسجيل بالفرقة المختارة تلقائياً)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {classes.map((c) => (
                  <Button
                    key={c.class_id}
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      const url = buildDirectRegistrationUrl(c.class_id);
                      const ok = await copyToClipboard(url);
                      if (ok) toast.success(`تم نسخ رابط تسجيل ${c.name}`);
                      else toast.error('تعذّر النسخ تلقائياً');
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>{c.name}</span>
                  </Button>
                ))}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm">طلبات التسجيل الذاتي قيد المراجعة ({pendingRequests.length})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {pendingRequests.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">لا توجد طلبات تسجيل جديدة حالياً</p>
              ) : (
                pendingRequests.map((r) => (
                  <div key={r.id} className="rounded-2xl border border-border bg-muted/30 p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <Badge variant={r.request_type === 'teacher' ? 'gold' : 'default'}>
                            {r.request_type === 'teacher' ? 'معلم' : 'طالب'}
                          </Badge>
                          <span className="font-heading text-sm font-bold">{r.name}</span>
                        </div>
                        <div className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                          <span dir="ltr">{r.phone}</span>
                          {r.email ? (
                            <>
                              {' '}
                              • <span dir="ltr">{r.email}</span>
                            </>
                          ) : null}{' '}
                          {r.class_id ? `• الفرقة: ${r.class_id}` : ''}{' '}
                          {r.subject_note ? `• ${r.subject_note}` : ''}
                        </div>
                      </div>
                      <div className="flex gap-1.5">
                        <Button size="sm" onClick={() => void handleReviewReq(r, true)}>
                          <Check className="h-3.5 w-3.5" />
                          <span>قبول وتفعيل</span>
                        </Button>
                        <Button size="sm" variant="destructive" onClick={() => void handleReviewReq(r, false)}>
                          <X className="h-3.5 w-3.5" />
                          <span>رفض</span>
                        </Button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* ==================== 2) COMPARATIVE ANALYTICS (LAZY RECHARTS) ==================== */}
      {section === 'analytics' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">مقارنة نسب الحضور والإتقان عبر الفرق الدراسية</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Suspense fallback={<div className="h-64 animate-pulse rounded-xl bg-muted" />}>
              <AdminAnalyticsChart data={analyticsData} />
            </Suspense>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {analyticsData.map((row) => (
                <div key={row.name} className="rounded-2xl border border-border bg-muted/40 p-3 text-center">
                  <div className="font-heading text-xs font-bold">{row.name}</div>
                  <div className="mt-1 text-lg font-extrabold text-[var(--g)] tabular-nums">{row.students}</div>
                  <div className="text-[10px] text-muted-foreground">طالب نشط</div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* ==================== 3) GLOBAL BANNERS ==================== */}
      {section === 'banners' && isAdmin && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">إنشاء إعلان عام أعلى شاشة الجميع</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateBanner} className="space-y-2.5">
                <Input placeholder="عنوان الإعلان..." value={bTitle} onChange={(e) => setBTitle(e.target.value)} required />
                <Input placeholder="تفاصيل مختصرة (اختياري)..." value={bBody} onChange={(e) => setBBody(e.target.value)} />
                <div className="grid grid-cols-2 gap-2">
                  <SelectNative value={bTone} onChange={(e) => setBTone(e.target.value as typeof bTone)}>
                    <option value="info">معلومة (أخضر)</option>
                    <option value="success">بشرى / إنجاز</option>
                    <option value="warning">تنبيه (ذهبي)</option>
                    <option value="urgent">عاجل (أحمر)</option>
                  </SelectNative>
                  <SelectNative value={bTarget} onChange={(e) => setBTarget(e.target.value)}>
                    <option value="all">جميع الفرق والمستخدمين</option>
                    {classes.map((c) => (
                      <option key={c.class_id} value={c.class_id}>
                        {c.name}
                      </option>
                    ))}
                  </SelectNative>
                </div>
                <Button type="submit" className="w-full">
                  نشر الإعلان الآن
                </Button>
              </form>
            </CardContent>
          </Card>

          <div className="space-y-2">
            {banners.map((b) => (
              <Card key={b.id}>
                <CardContent className="p-3.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <Badge variant={b.is_active ? 'success' : 'muted'}>{b.is_active ? 'نشط' : 'متوقف'}</Badge>
                      <span className="font-heading text-xs font-bold">{b.title}</span>
                    </div>
                    {b.body && <p className="mt-0.5 text-xs text-muted-foreground">{b.body}</p>}
                  </div>
                  <div className="flex gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        await callStaffAction({
                          action: 'save_banner',
                          banner: { ...b, is_active: !b.is_active },
                        });
                        void loadAdminData();
                        onRefreshAll();
                      }}
                    >
                      {b.is_active ? 'إيقاف' : 'تفعيل'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-[var(--no)]"
                      onClick={async () => {
                        await callStaffAction({ action: 'delete_banner', id: b.id });
                        void loadAdminData();
                        onRefreshAll();
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* ==================== 4) STAFF & ASSIGNMENTS ==================== */}
      {section === 'staff' && isAdmin && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">إضافة معلم أو مشرف جديد</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateStaff} className="space-y-2.5">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Input
                    placeholder="الاسم الكامل"
                    value={newStaffName}
                    onChange={(e) => setNewStaffName(e.target.value)}
                    required
                  />
                  <Input
                    type="tel"
                    inputMode="tel"
                    dir="ltr"
                    className="text-right tabular-nums"
                    placeholder="رقم الهاتف (010... أو +966...)"
                    value={newStaffPhone}
                    onChange={(e) => setNewStaffPhone(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <label className="flex items-center justify-between text-xs font-semibold text-foreground">
                    <span>البريد الإلكتروني</span>
                    <span className="text-muted-foreground font-normal">(اختياري — لاستلام بيانات الدخول تلقائياً)</span>
                  </label>
                  <Input
                    type="email"
                    dir="ltr"
                    className="text-right"
                    placeholder="teacher@example.com"
                    value={newStaffEmail}
                    onChange={(e) => {
                      setNewStaffEmail(e.target.value);
                      if (newStaffEmailErr) setNewStaffEmailErr('');
                    }}
                    onBlur={() => {
                      if (newStaffEmail.trim() && !isValidOptionalEmail(newStaffEmail)) {
                        setNewStaffEmailErr('يرجى إدخال بريد إلكتروني صحيح أو تركه فارغاً');
                      }
                    }}
                    aria-invalid={Boolean(newStaffEmailErr)}
                  />
                  {newStaffEmailErr && <p className="text-xs font-medium text-[var(--no)]">{newStaffEmailErr}</p>}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <SelectNative value={newStaffRole} onChange={(e) => setNewStaffRole(e.target.value as StaffRole)}>
                    <option value="teacher">معلم</option>
                    <option value="assistant">مساعد معلم</option>
                    <option value="class_supervisor">مشرف فرقة</option>
                    {isOwner && <option value="general_supervisor">مشرف عام</option>}
                  </SelectNative>
                  <SelectNative value={newStaffClass} onChange={(e) => setNewStaffClass(e.target.value)}>
                    <option value="*">جميع الفرق</option>
                    {classes.map((c) => (
                      <option key={c.class_id} value={c.class_id}>
                        {c.name}
                      </option>
                    ))}
                  </SelectNative>
                  <SelectNative value={newStaffSubj} onChange={(e) => setNewStaffSubj(e.target.value)}>
                    <option value="*">جميع مواد الفرقة</option>
                    {subjects
                      .filter((s) => newStaffClass === '*' || s.class_id === newStaffClass)
                      .map((s) => (
                        <option key={s.subject_id} value={s.subject_id}>
                          {s.short_name || s.name}
                        </option>
                      ))}
                  </SelectNative>
                </div>
                {!isOwner && (
                  <p className="text-[11px] text-muted-foreground">
                    تعيين أو تعديل دور «المشرف العام» متاح لمدير النظام (المالك) فقط.
                  </p>
                )}
                <Button type="submit" className="w-full">
                  إضافة وتوليد الرقم السري
                </Button>
              </form>
            </CardContent>
          </Card>

          <div className="space-y-2">
            {staffList.map((st) => {
              const stAssigns = assignments.filter((a) => a.teacher_id === st.teacher_id);
              const canManageTarget =
                st.role !== 'owner' && (isOwner || st.role !== 'general_supervisor');
              return (
                <Card key={st.teacher_id}>
                  <CardContent className="p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <Badge variant="default">{st.teacher_id}</Badge>
                        <span className="font-heading text-sm font-bold">{st.name}</span>
                        <Badge variant="gold">{ROLE_LABEL_AR[st.role]}</Badge>
                        {!st.is_active && <Badge variant="danger">موقوف</Badge>}
                      </div>
                      <div className="mt-1 text-[11px] text-muted-foreground">
                        الإسناد: {stAssigns.map((a) => `${a.class_id}/${a.subject_id}`).join(' ، ') || 'غير مسند'}
                        {st.email ? (
                          <>
                            {' '}
                            • <span dir="ltr">{st.email}</span>
                          </>
                        ) : null}
                      </div>
                    </div>
                    {canManageTarget && (
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          size="sm"
                          variant="gold"
                          onClick={() => void handleResetStaffPin(st)}
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          <span>رقم سري جديد</span>
                        </Button>
                        <Button
                          size="sm"
                          variant={st.is_active ? 'destructive' : 'default'}
                          onClick={async () => {
                            const res = await callStaffAction({
                              action: 'save_staff',
                              staff: { ...st, is_active: !st.is_active },
                            });
                            if (!res.ok) {
                              toast.error(res.msg || 'تعذّر تحديث حالة الحساب');
                              return;
                            }
                            toast.success(st.is_active ? 'تم إيقاف الحساب فوراً' : 'تم إعادة تفعيل الحساب');
                            void loadAdminData();
                          }}
                        >
                          {st.is_active ? 'إيقاف فوري' : 'تفعيل'}
                        </Button>
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* ==================== 5) ACADEMIC: SUBJECTS, TERM SWITCH, YEAR-END PROMOTION ==================== */}
      {section === 'academic' && isAdmin && (
        <div className="space-y-4">
          {/* Term Switcher */}
          <Card>
            <CardHeader>
              <CardTitle className="text-sm">التبديل السريع بين الفصول الدراسية</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              {(
                [
                  ['1', 'تفعيل مواد الفصل الأول'],
                  ['2', 'تفعيل مواد الفصل الثاني'],
                  ['all', 'تفعيل كل المواد (26)'],
                ] as const
              ).map(([termVal, label]) => (
                <Button
                  key={termVal}
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    const res = await callStaffAction({ action: 'switch_term', term: termVal });
                    if (res.ok) {
                      toast.success(`تم تحديث حالة المواد (${label})`);
                      onRefreshAll();
                    }
                  }}
                >
                  {label}
                </Button>
              ))}
            </CardContent>
          </Card>

          {/* Add / Edit Subject & 3 Resource Links */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between text-sm">
                <span>{editingSubId ? `تعديل مادة ومصادرها (${editingSubId})` : 'إضافة مادة دراسية جديدة ومصادرها الـ 3'}</span>
                {editingSubId && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setEditingSubId(null);
                      setNewSubId('');
                      setNewSubName('');
                      setNewSubBookUrl('');
                      setNewSubYoutubeUrl('');
                      setNewSubNotebookUrl('');
                    }}
                  >
                    إلغاء التعديل
                  </Button>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={handleCreateSubject} className="space-y-2.5">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Input
                    placeholder="اسم المادة (مثال: السيرة النبوية)"
                    value={newSubName}
                    onChange={(e) => setNewSubName(e.target.value)}
                    required
                  />
                  <Input
                    placeholder="معرّف المادة بالإنجليزية (اختياري)"
                    value={newSubId}
                    disabled={Boolean(editingSubId)}
                    onChange={(e) => setNewSubId(e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <SelectNative value={newSubClass} onChange={(e) => setNewSubClass(e.target.value)}>
                    {classes.map((c) => (
                      <option key={c.class_id} value={c.class_id}>
                        {c.name}
                      </option>
                    ))}
                  </SelectNative>
                  <SelectNative value={newSubKind} onChange={(e) => setNewSubKind(e.target.value as 'علمي' | 'تلاوة')}>
                    <option value="علمي">علمي</option>
                    <option value="تلاوة">تلاوة</option>
                  </SelectNative>
                  <SelectNative value={newSubTerm} onChange={(e) => setNewSubTerm(e.target.value)}>
                    <option value="1 و 2">الفصل 1 و 2</option>
                    <option value="1">الفصل 1</option>
                    <option value="2">الفصل 2</option>
                  </SelectNative>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <Input
                    type="url"
                    placeholder="رابط شرح YouTube (https://...)"
                    value={newSubYoutubeUrl}
                    onChange={(e) => setNewSubYoutubeUrl(e.target.value)}
                  />
                  <Input
                    type="url"
                    placeholder="رابط الكتاب PDF (https://...)"
                    value={newSubBookUrl}
                    onChange={(e) => setNewSubBookUrl(e.target.value)}
                  />
                  <Input
                    type="url"
                    placeholder="رابط شات NotebookLM (https://...)"
                    value={newSubNotebookUrl}
                    onChange={(e) => setNewSubNotebookUrl(e.target.value)}
                  />
                </div>
                <Button type="submit" size="sm">
                  {editingSubId ? 'حفظ تعديلات المادة والروابط' : 'إضافة المادة'}
                </Button>
              </form>

              {/* Existing Subjects quick-edit list */}
              <div className="space-y-1.5 border-t border-border pt-3 max-h-56 overflow-y-auto">
                <div className="text-xs font-bold text-muted-foreground">تعديل روابط المصادر للمواد الحالية ({subjects.length}):</div>
                {subjects.map((sub) => (
                  <div
                    key={sub.subject_id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-bold">{sub.name}</span>
                      <span className="mr-1.5 text-[10px] text-muted-foreground">({sub.class_id})</span>
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {sub.youtube_playlist_url && <Badge variant="danger">YouTube</Badge>}
                        {sub.book_url && <Badge variant="default">PDF</Badge>}
                        {sub.notebooklm_url && <Badge variant="gold">NotebookLM</Badge>}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditingSubId(sub.subject_id);
                        setNewSubId(sub.subject_id);
                        setNewSubName(sub.name);
                        setNewSubClass(sub.class_id);
                        setNewSubKind(sub.kind);
                        setNewSubTerm(sub.term);
                        setNewSubBookUrl(sub.book_url || '');
                        setNewSubYoutubeUrl(sub.youtube_playlist_url || '');
                        setNewSubNotebookUrl(sub.notebooklm_url || '');
                      }}
                    >
                      تعديل المصادر
                    </Button>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {/* Year-End Class Promotion (Owner only) */}
          {isOwner && (
            <Card className="border-[var(--gold)]">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Shield className="h-4 w-4 text-[var(--gold)]" />
                  <span>نظام الترحيل التلقائي بين الفرق نهاية العام (مدير النظام فقط)</span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-xs text-muted-foreground">
                  يرحّل جميع الطلاب النشطين من الفرقة المصدر إلى الفرقة التالية مع حفظ كامل سجلاتهم وتقدمهم ودرجاتهم التاريخية.
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <SelectNative value={fromClass} onChange={(e) => setFromClass(e.target.value)}>
                    {classes.map((c) => (
                      <option key={c.class_id} value={c.class_id}>
                        من: {c.name}
                      </option>
                    ))}
                  </SelectNative>
                  <SelectNative value={toClass} onChange={(e) => setToClass(e.target.value)}>
                    {classes.map((c) => (
                      <option key={c.class_id} value={c.class_id}>
                        إلى: {c.name}
                      </option>
                    ))}
                  </SelectNative>
                </div>
                <Button
                  variant="gold"
                  onClick={async () => {
                    const res = await callStaffAction<{ moved_count: number }>({
                      action: 'promote_class',
                      from_class_id: fromClass,
                      to_class_id: toClass,
                    });
                    if (!res.ok) toast.error(res.msg || 'تعذّر الترحيل');
                    else {
                      toast.success(`تم ترحيل ${res.moved_count} طالباً بنجاح مع حفظ سجلاتهم`);
                      onRefreshAll();
                    }
                  }}
                >
                  تنفيذ ترحيل الفرقة
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* ==================== 5b) HERITAGE LIBRARY CURATION (Owner + General Supervisor) ==================== */}
      {section === 'library' && isAdmin && (
        <LazyErrorBoundary sectionLabel="المكتبة التراثية للدفعات" resetKey="admin-heritage-lib">
          <Suspense fallback={<div className="h-64 animate-pulse rounded-2xl bg-muted" />}>
            <HeritageLibraryAdminPanel
              classes={classes}
              subjects={subjects}
              onRefreshAll={onRefreshAll}
            />
          </Suspense>
        </LazyErrorBoundary>
      )}

      {/* ==================== 6) AUDIT LOG VIEWER (Owner + General Supervisor) ==================== */}
      {section === 'audit' && isAdmin && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">سجل النشاطات الإدارية (Audit Log)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Input
              placeholder="ابحث باسم الفاعل أو نوع العملية..."
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
            />
            <div className="space-y-2 max-h-96 overflow-y-auto">
              {auditLogs
                .filter((l) => {
                  const s = auditSearch.trim().toLowerCase();
                  if (!s) return true;
                  return (
                    l.actor_name.toLowerCase().includes(s) ||
                    l.action.toLowerCase().includes(s) ||
                    l.entity_type.toLowerCase().includes(s)
                  );
                })
                .map((log) => (
                  <div key={log.id} className="rounded-xl border border-border bg-muted/30 p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Badge variant="default">{log.action}</Badge>
                        <span className="font-bold">{log.actor_name}</span>
                      </div>
                      <span className="text-[10px] text-muted-foreground">{formatArDate(log.created_at)}</span>
                    </div>
                    <div className="text-[11px] text-muted-foreground">
                      الكيان: {log.entity_type} ({log.entity_id})
                    </div>
                  </div>
                ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
