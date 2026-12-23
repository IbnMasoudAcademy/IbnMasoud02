import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Clock,
  CornerUpRight,
  Loader2,
  Lock,
  Megaphone,
  MessageCircle,
  MessageSquare,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Unlock,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { callStaffAction, supabase } from '@/lib/supabase';
import { useAppResume } from '@/lib/useAppResume';
import { scrollInputIntoView } from '@/lib/nativeAndroid';
import type {
  AuthProfile,
  ChannelSettingsRow,
  ChannelType,
  ChatQuestionDraft,
  MessageRow,
  StudentRow,
  SubjectRow,
} from '@/lib/types';
import { formatArDate, nd } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input, SelectNative, Textarea } from '@/components/ui/input';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';

const PAGE_SIZE = 40;
const DEFAULT_QUICK_REPLIES = [
  'بارك الله فيك، أحسنت السؤال',
  'راجع الدرس المفتوح في تبويب ذاكر ثم اسألني فيما أشكل',
  'سؤال مهم، سنشرحه في اللقاء القادم بإذن الله',
];

interface ControlledChatPanelProps {
  mode: 'student' | 'staff';
  profile: AuthProfile;
  classId: string;
  classNameAr: string;
  subjects: SubjectRow[];
  initialSubjectId: string;
  students?: StudentRow[]; // provided in staff mode
  studentMutedUntil?: string | null; // provided in student mode
  isPreview?: boolean;
  initialQuestionDraft?: ChatQuestionDraft | null;
  onClearQuestionDraft?: () => void;
}

function getDateBucketLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const dDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const diff = Math.round((today - dDay) / 86400000);
  if (diff === 0) return 'اليوم';
  if (diff === 1) return 'أمس';
  return d.toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' });
}

function formatTimeOnly(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' });
}

export function ControlledChatPanel({
  mode,
  profile,
  classId,
  classNameAr,
  subjects,
  initialSubjectId,
  students = [],
  studentMutedUntil = null,
  isPreview = false,
  initialQuestionDraft = null,
  onClearQuestionDraft,
}: ControlledChatPanelProps) {
  const isStaff = mode === 'staff';
  const isAdmin = profile.role === 'owner' || profile.role === 'general_supervisor';
  const userKey = isStaff ? `staff:${profile.teacher_id}` : `student:${profile.seat}`;

  const [channelType, setChannelType] = useState<ChannelType>(
    initialQuestionDraft ? 'private_teacher_student' : 'subject'
  );
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(
    initialQuestionDraft?.subjectId || initialSubjectId || subjects[0]?.subject_id || ''
  );
  const [selectedStudentSeat, setSelectedStudentSeat] = useState<number>(
    isStaff ? students[0]?.seat || 0 : profile.seat || 0
  );

  // Messages & Settings & Reads
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [settings, setSettings] = useState<ChannelSettingsRow | null>(null);
  const [unreadByChannel, setUnreadByChannel] = useState<Record<string, number>>({});
  const [showPinnedExpanded, setShowPinnedExpanded] = useState(true);
  const [rtReconnectKey, setRtReconnectKey] = useState(0);

  // Filters (Staff)
  const [staffFilter, setStaffFilter] = useState<'all' | 'unread' | 'needs_reply'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Composer states
  const [draftBody, setDraftBody] = useState('');
  const [replyTo, setReplyTo] = useState<MessageRow | null>(null);
  const [sending, setSending] = useState(false);

  // Moderation dialogs (explicit confirmations per Apple HIG / NN/g #5)
  const [lockModalOpen, setLockModalOpen] = useState(false);
  const [lockReasonDraft, setLockReasonDraft] = useState('');
  const [quickReplyModalOpen, setQuickReplyModalOpen] = useState(false);
  const [newQuickReply, setNewQuickReply] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<MessageRow | null>(null);
  const [muteTarget, setMuteTarget] = useState<{ seat: number; name: string } | null>(null);
  const [muteHours, setMuteHours] = useState<number>(24);

  const feedBottomRef = useRef<HTMLDivElement | null>(null);
  const settingsRef = useRef<ChannelSettingsRow | null>(null);
  settingsRef.current = settings;

  useEffect(() => {
    if (initialQuestionDraft) {
      setChannelType('private_teacher_student');
      setSelectedSubjectId(initialQuestionDraft.subjectId);
      setDraftBody((prev) =>
        prev || `أستاذي الكريم، لدي استفسار حول هذا السؤال في الدرس ${initialQuestionDraft.lessonNo}:`
      );
    }
  }, [initialQuestionDraft]);

  // Keep selectedSubjectId synced when user switches class/subject from TopAppBar
  useEffect(() => {
    if (subjects.length === 0) {
      if (selectedSubjectId) setSelectedSubjectId('');
      return;
    }
    const currentValid = subjects.some((s) => s.subject_id === selectedSubjectId);
    if (!currentValid) {
      const nextId =
        (initialSubjectId && subjects.some((s) => s.subject_id === initialSubjectId) ? initialSubjectId : '') ||
        subjects[0].subject_id;
      setSelectedSubjectId(nextId);
    }
  }, [initialSubjectId, selectedSubjectId, subjects]);

  useEffect(() => {
    if (initialSubjectId && subjects.some((s) => s.subject_id === initialSubjectId)) {
      setSelectedSubjectId(initialSubjectId);
    }
  }, [initialSubjectId, subjects]);

  // Keep selectedStudentSeat valid for the current class in Staff mode
  useEffect(() => {
    if (!isStaff) return;
    if (students.length === 0) {
      if (selectedStudentSeat !== 0) setSelectedStudentSeat(0);
      return;
    }
    if (!students.some((st) => st.seat === selectedStudentSeat)) {
      setSelectedStudentSeat(students[0].seat);
    }
  }, [isStaff, selectedStudentSeat, students]);

  const activeChannelKey = useMemo(() => {
    if (channelType === 'admin_broadcast') return 'admin:broadcast';
    if (channelType === 'cohort') return classId ? `cohort:${classId}` : '';
    if (channelType === 'subject') return selectedSubjectId ? `subject:${selectedSubjectId}` : '';
    const targetSeat = isStaff ? selectedStudentSeat : profile.seat || 0;
    if (!selectedSubjectId || !targetSeat) return '';
    return `dm:${selectedSubjectId}:${targetSeat}`;
  }, [channelType, classId, isStaff, profile.seat, selectedStudentSeat, selectedSubjectId]);

  const activeSubjectName = useMemo(() => {
    const s = subjects.find((x) => x.subject_id === selectedSubjectId);
    return s?.short_name || s?.name || 'المادة';
  }, [selectedSubjectId, subjects]);

  const activeChannelTitle = useMemo(() => {
    if (channelType === 'admin_broadcast') return 'بث إداري للمعلمين والمشرفين';
    if (channelType === 'cohort') return `شات دفعتي — ${classNameAr}`;
    if (channelType === 'subject') return `مجموعة مادة ${activeSubjectName}`;
    if (isStaff) {
      const st = students.find((x) => x.seat === selectedStudentSeat);
      return st ? `محادثة خاصة: ${st.name}` : `خاص (${activeSubjectName})`;
    }
    return `خاص مع أستاذ ${activeSubjectName}`;
  }, [activeSubjectName, channelType, classNameAr, isStaff, selectedStudentSeat, students]);

  const isMutedNow = useMemo(() => {
    if (isStaff || !studentMutedUntil) return false;
    return new Date(studentMutedUntil).getTime() > Date.now();
  }, [isStaff, studentMutedUntil]);

  // Mark channel as read in message_reads
  const markChannelRead = useCallback(
    async (chKey: string) => {
      if (isPreview || !chKey) return;
      try {
        await supabase.from('message_reads').upsert(
          { user_key: userKey, channel_key: chKey, last_read_at: new Date().toISOString() },
          { onConflict: 'user_key,channel_key' }
        );
        setUnreadByChannel((prev) => ({ ...prev, [chKey]: 0 }));
      } catch {
        // Ignore transient offline / read-receipt errors
      }
    },
    [isPreview, userKey]
  );

  // Load unread counts across key channels
  const loadUnreadSummary = useCallback(async () => {
    if (isPreview) return;
    try {
      const keys = [
        ...(classId ? [`cohort:${classId}`] : []),
        ...(selectedSubjectId ? [`subject:${selectedSubjectId}`] : []),
        ...(!isStaff && selectedSubjectId && profile.seat
          ? [`dm:${selectedSubjectId}:${profile.seat}`]
          : []),
      ];
      if (keys.length === 0) return;

      const { data: reads } = await supabase
        .from('message_reads')
        .select('channel_key, last_read_at')
        .eq('user_key', userKey)
        .in('channel_key', keys);

      const readMap = new Map((reads || []).map((r: { channel_key: string; last_read_at: string }) => [r.channel_key, r.last_read_at]));
      const nextUnread: Record<string, number> = {};

      await Promise.all(
        keys.map(async (k) => {
          if (k === activeChannelKey) {
            nextUnread[k] = 0;
            return;
          }
          const since = readMap.get(k);
          let q = supabase
            .from('messages')
            .select('id', { count: 'exact', head: true })
            .eq('channel_key', k)
            .is('deleted_at', null)
            .eq('is_deleted', false);
          if (since) q = q.gt('created_at', since);
          const { count } = await q;
          nextUnread[k] = count || 0;
        })
      );
      setUnreadByChannel(nextUnread);
    } catch {
      // Ignore transient badge-summary errors
    }
  }, [activeChannelKey, classId, isPreview, isStaff, profile.seat, selectedSubjectId, userKey]);

  // Load last 40 messages + channel settings (retries once after session refresh on transient 401)
  const loadChannel = useCallback(
    async (olderThanIso?: string) => {
      if (!activeChannelKey) {
        setMessages([]);
        setHasMore(false);
        setSettings(null);
        setLoadError(null);
        setLoading(false);
        return;
      }
      if (!olderThanIso) {
        setLoading(true);
        setLoadError(null);
      }

      const fetchOnce = async () => {
        let q = supabase
          .from('messages')
          .select('*')
          .eq('channel_key', activeChannelKey)
          .is('deleted_at', null)
          .eq('is_deleted', false)
          .order('created_at', { ascending: false })
          .limit(PAGE_SIZE + 1);

        if (olderThanIso) {
          q = q.lt('created_at', olderThanIso);
        }

        return Promise.all([
          q,
          olderThanIso
            ? Promise.resolve({ data: settingsRef.current, error: null })
            : supabase.from('channel_settings').select('*').eq('channel_key', activeChannelKey).maybeSingle(),
        ]);
      };

      try {
        let [msgRes, setRes] = await fetchOnce();
        if (msgRes.error && /jwt|token|401|expired|unauthoriz/i.test(String(msgRes.error.message || ''))) {
          await supabase.auth.refreshSession().catch(() => undefined);
          [msgRes, setRes] = await fetchOnce();
        }

        if (msgRes.error) throw msgRes.error;
        const rows = (msgRes.data || []) as MessageRow[];
        const more = rows.length > PAGE_SIZE;
        const trimmed = more ? rows.slice(0, PAGE_SIZE) : rows;
        const chronological = trimmed.reverse();

        setHasMore(more);
        if (olderThanIso) {
          setMessages((prev) => [...chronological, ...prev]);
        } else {
          setMessages(chronological);
          setSettings((setRes.data as ChannelSettingsRow | null) || null);
          void markChannelRead(activeChannelKey);
        }
      } catch {
        setLoadError('تعذّر تحميل الرسائل — تحقق من اتصالك بالإنترنت ثم حاول مرة أخرى');
      } finally {
        setLoading(false);
      }
    },
    [activeChannelKey, markChannelRead]
  );

  useEffect(() => {
    void loadChannel();
    void loadUnreadSummary();
  }, [loadChannel, loadUnreadSummary]);

  // Supabase Realtime for BOTH messages & channel_settings (re-subscribes on app resume!)
  useEffect(() => {
    if (!activeChannelKey) return;
    const ch = supabase
      .channel(`ims_chat_rt_${activeChannelKey}_${rtReconnectKey}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages', filter: `channel_key=eq.${activeChannelKey}` },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const incoming = payload.new as MessageRow;
            if (incoming.deleted_at || incoming.is_deleted) return;
            setMessages((prev) => (prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]));
            void markChannelRead(activeChannelKey);
          } else if (payload.eventType === 'UPDATE') {
            const updated = payload.new as MessageRow;
            if (updated.deleted_at || updated.is_deleted) {
              setMessages((prev) => prev.filter((m) => m.id !== updated.id));
            } else {
              setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
            }
          }
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'channel_settings', filter: `channel_key=eq.${activeChannelKey}` },
        (payload) => {
          const updated = payload.new as ChannelSettingsRow | undefined;
          if (updated) setSettings(updated);
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(ch);
    };
  }, [activeChannelKey, markChannelRead, rtReconnectKey]);

  // Auto-resync missed messages & re-bind Realtime channel when resuming from background or coming online
  useAppResume(
    useCallback(() => {
      setRtReconnectKey((k) => k + 1);
      void loadChannel();
      void loadUnreadSummary();
    }, [loadChannel, loadUnreadSummary]),
    Boolean(activeChannelKey)
  );

  // Send message via Server-Enforced RPC `public.send_chat_message`
  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draftBody.trim();
    if (!text || isPreview) return;
    if (!activeChannelKey) {
      toast.error(
        channelType === 'private_teacher_student' && isStaff
          ? 'اختر طالباً ومادة أولاً لبدء المحادثة الخاصة'
          : 'اختر مادة صالحة أولاً'
      );
      return;
    }
    if (!isStaff && text.length > 500) {
      toast.error('الحد الأقصى لرسالة الطالب 500 حرف');
      return;
    }

    const rpcParams = {
      p_channel_type: channelType,
      p_channel_key: activeChannelKey,
      p_class_id: channelType === 'admin_broadcast' ? 'all' : classId,
      p_subject_id: channelType === 'cohort' || channelType === 'admin_broadcast' ? channelType : selectedSubjectId,
      p_body: text,
      p_recipient_seat:
        channelType === 'private_teacher_student' ? (isStaff ? selectedStudentSeat : profile.seat || null) : null,
      p_reply_to_id: replyTo?.id || null,
      p_linked_lesson_no: initialQuestionDraft?.lessonNo || null,
      p_linked_question_id: initialQuestionDraft?.questionId || null,
      p_media_path: '',
    };

    setSending(true);
    try {
      let { data, error } = await supabase.rpc('send_chat_message', rpcParams);

      if (error && /jwt|token|401|expired|unauthoriz/i.test(String(error.message || ''))) {
        await supabase.auth.refreshSession().catch(() => undefined);
        const retry = await supabase.rpc('send_chat_message', rpcParams);
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        toast.error('تعذّر إرسال الرسالة: ' + error.message);
        return;
      }

      const result = data as { ok: boolean; msg?: string; message?: MessageRow } | null;
      if (!result?.ok) {
        toast.error(result?.msg || 'تعذّر إرسال الرسالة');
        return;
      }

      if (result.message) {
        setMessages((prev) => (prev.some((m) => m.id === result.message!.id) ? prev : [...prev, result.message!]));
      }
      setDraftBody('');
      setReplyTo(null);
      onClearQuestionDraft?.();
      setTimeout(() => feedBottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch {
      toast.error('تعذّر الاتصال بالخادم — تحقق من الإنترنت ثم أعد الإرسال');
    } finally {
      setSending(false);
    }
  };

  // Staff moderation handlers
  const handleToggleLock = async (nextLocked: boolean, reason = '') => {
    try {
      const res = await callStaffAction<{ settings: ChannelSettingsRow }>({
        action: 'toggle_channel_lock',
        channel_key: activeChannelKey,
        is_locked: nextLocked,
        locked_reason: reason,
      });
      if (!res.ok) {
        toast.error(res.msg || 'تعذّر تحديث حالة القناة');
        return;
      }
      setSettings(res.settings);
      setLockModalOpen(false);
      setLockReasonDraft('');
      toast.success(nextLocked ? 'تم إغلاق الشات (وضع الإعلانات فقط)' : 'تم فتح الشات للطلاب');
    } catch {
      toast.error('تعذّر الاتصال بالخادم');
    }
  };

  const handleSlowModeChange = async (sec: number) => {
    try {
      const res = await callStaffAction<{ settings: ChannelSettingsRow }>({
        action: 'update_channel_settings',
        channel_key: activeChannelKey,
        slow_mode_sec: sec,
      });
      if (!res.ok) {
        toast.error(res.msg || 'تعذّر ضبط وضع التهدئة');
        return;
      }
      setSettings(res.settings);
      toast.success(sec === 0 ? 'تم إيقاف وضع التهدئة' : `تم تفعيل وضع التهدئة (${sec} ثانية)`);
    } catch {
      toast.error('تعذّر الاتصال بالخادم');
    }
  };

  const handleSaveQuickReplies = async (nextList: string[]) => {
    try {
      const res = await callStaffAction<{ settings: ChannelSettingsRow }>({
        action: 'update_channel_settings',
        channel_key: activeChannelKey,
        quick_replies_json: nextList,
      });
      if (!res.ok) {
        toast.error(res.msg || 'تعذّر حفظ الردود السريعة');
        return;
      }
      setSettings(res.settings);
      toast.success('تم تحديث قائمة الردود السريعة');
    } catch {
      toast.error('تعذّر الاتصال بالخادم');
    }
  };

  const handlePinToggle = async (m: MessageRow) => {
    try {
      const res = await callStaffAction({
        action: 'pin_message',
        message_id: m.id,
        is_pinned: !m.is_pinned,
      });
      if (res.ok) {
        setMessages((prev) => prev.map((x) => (x.id === m.id ? { ...x, is_pinned: !m.is_pinned } : x)));
        toast.success(m.is_pinned ? 'تم إلغاء التثبيت' : 'تم تثبيت الرسالة أعلى القناة');
      } else {
        toast.error(res.msg || 'تعذّر تحديث التثبيت');
      }
    } catch {
      toast.error('تعذّر الاتصال بالخادم');
    }
  };

  const handleResolveToggle = async (m: MessageRow) => {
    try {
      const res = await callStaffAction({
        action: 'resolve_message',
        message_id: m.id,
        is_resolved: !m.is_resolved,
      });
      if (res.ok) {
        setMessages((prev) =>
          prev.map((x) => (x.id === m.id ? { ...x, is_resolved: !m.is_resolved, read_by_teacher: true } : x))
        );
        toast.success(!m.is_resolved ? 'تم تمييز السؤال كـ «تمت الإجابة ✅»' : 'تم إلغاء وسم الإجابة');
      } else {
        toast.error(res.msg || 'تعذّر تحديث حالة السؤال');
      }
    } catch {
      toast.error('تعذّر الاتصال بالخادم');
    }
  };

  const confirmDeleteMessage = async () => {
    if (!deleteTarget) return;
    try {
      const res = await callStaffAction({ action: 'soft_delete_message', message_id: deleteTarget.id });
      if (res.ok) {
        setMessages((prev) => prev.filter((x) => x.id !== deleteTarget.id));
        toast.success('تم حذف الرسالة بنجاح');
      } else {
        toast.error(res.msg || 'تعذّر الحذف');
      }
    } catch {
      toast.error('تعذّر الاتصال بالخادم');
    } finally {
      setDeleteTarget(null);
    }
  };

  const confirmMuteStudent = async () => {
    if (!muteTarget) return;
    try {
      const res = await callStaffAction({
        action: 'mute_student_chat',
        seat: muteTarget.seat,
        hours: muteHours,
      });
      if (res.ok) {
        toast.success(
          muteHours === 0
            ? `تم فك الكتم عن ${muteTarget.name}`
            : `تم كتم ${muteTarget.name} عن الشات الجماعي لمدة ${muteHours} ساعة`
        );
      } else {
        toast.error(res.msg || 'تعذّر تنفيذ الكتم');
      }
    } catch {
      toast.error('تعذّر الاتصال بالخادم');
    } finally {
      setMuteTarget(null);
    }
  };

  const pinnedMessages = useMemo(() => messages.filter((m) => m.is_pinned || m.kind === 'pin'), [messages]);
  const msgById = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);

  const visibleMessages = useMemo(() => {
    const q = nd(searchQuery).toLowerCase();
    return messages.filter((m) => {
      if (isStaff && staffFilter === 'unread' && (m.sender_role === 'staff' || m.read_by_teacher)) return false;
      if (isStaff && staffFilter === 'needs_reply' && (m.sender_role === 'staff' || m.is_resolved)) return false;
      if (!q) return true;
      return (
        m.body.toLowerCase().includes(q) ||
        m.sender_name.toLowerCase().includes(q) ||
        m.sender_id.includes(q)
      );
    });
  }, [isStaff, messages, searchQuery, staffFilter]);

  const quickReplies =
    settings?.quick_replies_json && settings.quick_replies_json.length > 0
      ? settings.quick_replies_json
      : DEFAULT_QUICK_REPLIES;

  const isLocked = Boolean(settings?.is_locked);
  const studentBlockedByLock = !isStaff && isLocked;
  const studentBlockedByMute = !isStaff && isMutedNow && (channelType === 'subject' || channelType === 'cohort');
  const charCount = draftBody.length;
  const overCharLimit = !isStaff && charCount > 500;

  return (
    <div className="space-y-3 pb-4">
      {/* 1) Top Channel Switcher (3 Clear Channels + Admin Broadcast for Staff) */}
      <div className={`grid gap-2 sm:flex sm:flex-wrap ${isStaff ? 'grid-cols-2' : 'grid-cols-3'}`}>
        {(
          [
            ['private_teacher_student', 'خاص', 'خاص مع الأستاذ', MessageCircle, `dm:${selectedSubjectId}:${profile.seat || 0}`],
            ['subject', 'المواد', 'مجموعات المواد', BookOpen, `subject:${selectedSubjectId}`],
            ['cohort', 'دفعتي', 'دفعتي', Users, `cohort:${classId}`],
            ...(isStaff
              ? ([['admin_broadcast', 'بث إداري', 'بث إداري', Megaphone, 'admin:broadcast']] as const)
              : []),
          ] as const
        ).map(([key, shortLabel, fullLabel, Icon, unreadKey]) => {
          const active = channelType === key;
          const cnt = unreadByChannel[unreadKey] || 0;
          return (
            <button
              key={key}
              type="button"
              onClick={() => {
                setChannelType(key);
                setReplyTo(null);
              }}
              className={`relative flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 sm:px-3 py-2 text-sm font-bold transition-colors cursor-pointer ${
                active
                  ? 'border-[var(--g)] bg-[var(--g)] text-[var(--onG)] shadow-xs'
                  : 'border-border bg-card text-foreground hover:bg-muted'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" strokeWidth={1.9} />
              <span className="sm:hidden whitespace-nowrap">{shortLabel}</span>
              <span className="hidden sm:inline whitespace-nowrap">{fullLabel}</span>
              {cnt > 0 && !active && (
                <span
                  dir="ltr"
                  className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[var(--no)] px-1 text-[11px] font-bold text-white tabular-nums"
                >
                  {cnt}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Sub-Selectors (Subject / Student picker) */}
      {(channelType === 'subject' || channelType === 'private_teacher_student') && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <SelectNative
            aria-label="اختر المادة"
            value={selectedSubjectId}
            onChange={(e) => setSelectedSubjectId(e.target.value)}
          >
            {subjects.map((s) => (
              <option key={s.subject_id} value={s.subject_id}>
                مادة: {s.short_name || s.name}
              </option>
            ))}
          </SelectNative>

          {isStaff && channelType === 'private_teacher_student' && (
            <SelectNative
              aria-label="اختر الطالب"
              value={selectedStudentSeat}
              disabled={students.length === 0}
              onChange={(e) => setSelectedStudentSeat(Number(e.target.value))}
            >
              {students.length === 0 ? (
                <option value={0}>لا يوجد طلاب نشطون في هذه الفرقة</option>
              ) : (
                students.map((st) => (
                  <option key={st.seat} value={st.seat}>
                    #{st.seat} — {st.name}
                  </option>
                ))
              )}
            </SelectNative>
          )}
        </div>
      )}

      {/* 2) Real Mobile Chat Window */}
      <Card className="overflow-hidden border-border shadow-sm">
        {/* Sticky Chat Header */}
        <div className="border-b border-border bg-muted/40 px-4 py-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-heading text-base font-bold text-foreground truncate">{activeChannelTitle}</h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {isLocked ? (
                  <Badge variant="danger">
                    <Lock className="h-3.5 w-3.5" />
                    <span>مغلق للإعلانات فقط</span>
                  </Badge>
                ) : (
                  <Badge variant="success">
                    <Unlock className="h-3.5 w-3.5" />
                    <span>مفتوح للمشاركة</span>
                  </Badge>
                )}
                {settings?.slow_mode_sec ? (
                  <Badge variant="gold">
                    <Clock className="h-3.5 w-3.5" />
                    <span dir="ltr" className="tabular-nums">
                      تهدئة {settings.slow_mode_sec}s
                    </span>
                  </Badge>
                ) : null}
              </div>
            </div>

            {/* Staff Moderation Controls */}
            {isStaff && (channelType === 'subject' || channelType === 'cohort') && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant={isLocked ? 'default' : 'destructive'}
                  onClick={() => {
                    if (isLocked) void handleToggleLock(false);
                    else setLockModalOpen(true);
                  }}
                >
                  {isLocked ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                  <span>{isLocked ? 'فتح الشات' : 'إغلاق الشات'}</span>
                </Button>

                <SelectNative
                  aria-label="وضع التهدئة"
                  className="w-auto min-h-[44px] text-sm"
                  value={String(settings?.slow_mode_sec || 0)}
                  onChange={(e) => void handleSlowModeChange(Number(e.target.value))}
                >
                  <option value="0">التهدئة: إيقاف</option>
                  <option value="30">تهدئة: 30 ثانية</option>
                  <option value="60">تهدئة: دقيقة</option>
                </SelectNative>
              </div>
            )}
          </div>

          {/* Staff Search & Filter Bar */}
          {isStaff && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    ['all', 'الكل'],
                    ['unread', 'غير المقروء'],
                    ['needs_reply', 'تحتاج رد'],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setStaffFilter(k)}
                    className={`min-h-[44px] rounded-xl px-3.5 text-sm font-bold cursor-pointer ${
                      staffFilter === k ? 'bg-[var(--g)] text-[var(--onG)]' : 'border border-border bg-card'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="relative flex-1 min-w-[160px]">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  className="pr-9"
                  placeholder="بحث باسم الطالب أو رقم الجلوس..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
            </div>
          )}
        </div>

        {/* Collapsible Pinned Messages Bar */}
        {pinnedMessages.length > 0 && (
          <div className="border-b border-[var(--gold)]/40 bg-[var(--partbg)]/55 px-4 py-2.5">
            <button
              type="button"
              onClick={() => setShowPinnedExpanded((v) => !v)}
              className="flex min-h-[44px] w-full items-center justify-between gap-2 text-right text-sm font-bold text-[var(--part)] cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <Pin className="h-4 w-4 shrink-0" />
                <span>رسالة مثبّتة ({pinnedMessages.length})</span>
              </span>
              <span className="text-xs underline">{showPinnedExpanded ? 'طي' : 'عرض'}</span>
            </button>
            {showPinnedExpanded && (
              <div className="mt-1.5 space-y-1.5">
                {pinnedMessages.slice(-2).map((pm) => (
                  <p key={pm.id} className="text-sm text-foreground leading-relaxed line-clamp-3">
                    {pm.body}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Chat Messages Feed */}
        <div className="max-h-[44dvh] sm:max-h-[54dvh] min-h-[240px] overflow-y-auto px-3.5 py-4 space-y-4 bg-background/50">
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-16 w-3/4 rounded-2xl" />
              <Skeleton className="h-16 w-2/3 mr-auto rounded-2xl" />
              <Skeleton className="h-20 w-4/5 rounded-2xl" />
            </div>
          ) : loadError ? (
            <div className="flex flex-col items-center justify-center py-10 text-center space-y-3">
              <AlertCircle className="h-9 w-9 text-[var(--no)]" />
              <p className="text-sm font-semibold text-foreground">{loadError}</p>
              <Button variant="outline" onClick={() => void loadChannel()}>
                <RefreshCw className="h-4 w-4" />
                <span>إعادة المحاولة</span>
              </Button>
            </div>
          ) : (
            <>
              {hasMore && (
                <div className="flex justify-center">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => messages[0] && void loadChannel(messages[0].created_at)}
                  >
                    تحميل رسائل أقدم
                  </Button>
                </div>
              )}

              {visibleMessages.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center space-y-2.5">
                  <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--g)]/12 text-[var(--g)]">
                    <MessageSquare className="h-7 w-7" strokeWidth={1.8} />
                  </div>
                  <h3 className="font-heading text-base font-bold text-foreground">لا توجد رسائل في هذه القناة بعد</h3>
                  <p className="max-w-sm text-sm text-muted-foreground leading-relaxed">
                    {isStaff
                      ? 'يمكنك إرسال توجيه أو ترحيب لطلاب هذه القناة باستخدام صندوق الكتابة أو الردود السريعة بالأسفل.'
                      : 'ابدأ بطرح أول سؤال علمي واضح لأستاذك أو زملائك في حدود 500 حرف، وسنحفظ إجابته للجميع.'}
                  </p>
                </div>
              ) : (
                visibleMessages.map((m, idx) => {
                  const prev = visibleMessages[idx - 1];
                  const curBucket = getDateBucketLabel(m.created_at);
                  const showDateHeader = !prev || getDateBucketLabel(prev.created_at) !== curBucket;
                  const isMine = isStaff
                    ? m.sender_role === 'staff' && m.sender_id === profile.teacher_id
                    : m.sender_role === 'student' && m.sender_id === String(profile.seat);
                  const quoted = m.reply_to_id ? msgById.get(m.reply_to_id) : undefined;

                  return (
                    <div key={m.id} className="space-y-3">
                      {showDateHeader && (
                        <div className="flex items-center justify-center">
                          <span className="rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-muted-foreground">
                            {curBucket}
                          </span>
                        </div>
                      )}

                      <div className={`flex flex-col ${isMine ? 'items-start' : 'items-end'}`}>
                        <div
                          className={`w-full max-w-[90%] sm:max-w-[78%] rounded-2xl border p-3.5 space-y-2 shadow-xs ${
                            isMine
                              ? 'border-[var(--g)]/25 bg-[var(--g)]/10 text-foreground rounded-tr-sm'
                              : m.sender_role === 'staff'
                              ? 'border-[var(--gold)]/45 bg-card text-foreground rounded-tl-sm'
                              : 'border-border bg-card text-foreground rounded-tl-sm'
                          }`}
                        >
                          {/* Sender Header */}
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-heading font-bold text-foreground">
                                {m.sender_role === 'staff' ? `أ/ ${m.sender_name}` : m.sender_name}
                              </span>
                              <Badge variant={m.sender_role === 'staff' ? 'gold' : 'muted'}>
                                {m.sender_role === 'staff' ? 'أستاذ / مشرف' : 'طالب'}
                              </Badge>
                              {m.is_resolved && (
                                <Badge variant="success">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  <span>تمت الإجابة</span>
                                </Badge>
                              )}
                            </div>
                            <span dir="ltr" className="text-xs text-muted-foreground tabular-nums">
                              {formatTimeOnly(m.created_at)}
                            </span>
                          </div>

                          {/* Quote Reply Preview */}
                          {quoted && (
                            <div className="rounded-xl border-r-3 border-[var(--g)] bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                              <span className="font-bold text-foreground block">{quoted.sender_name}:</span>
                              <span className="line-clamp-2">{quoted.body}</span>
                            </div>
                          )}

                          {/* Linked Lesson / Question Chip */}
                          {(m.linked_lesson_no || m.linked_question_id) && (
                            <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-muted/70 px-3 py-1.5 text-xs font-semibold text-[var(--g)]">
                              <BookOpen className="h-3.5 w-3.5 shrink-0" />
                              {m.linked_lesson_no && <span>الدرس {m.linked_lesson_no}</span>}
                              {m.linked_question_id && (
                                <span dir="ltr" className="tabular-nums">
                                  • سؤال #{m.linked_question_id}
                                </span>
                              )}
                            </div>
                          )}

                          {/* Message Body (16px + 1.8 Arabic reading line-height) */}
                          <p className="arabic-reading whitespace-pre-wrap text-foreground">{m.body}</p>

                          {/* Per-Message Action Row (>= 44px touch targets + 8px gap) */}
                          <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-border/50">
                            <button
                              type="button"
                              onClick={() => setReplyTo(m)}
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                            >
                              <CornerUpRight className="h-4 w-4" />
                              <span>رد باقتباس</span>
                            </button>

                            {isStaff && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void handlePinToggle(m)}
                                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                                >
                                  <Pin className="h-4 w-4" />
                                  <span>{m.is_pinned ? 'إلغاء التثبيت' : 'تثبيت'}</span>
                                </button>
                                {m.sender_role === 'student' && (
                                  <button
                                    type="button"
                                    onClick={() => void handleResolveToggle(m)}
                                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-[var(--ok)] hover:bg-[var(--okbg)] cursor-pointer"
                                  >
                                    <CheckCircle2 className="h-4 w-4" />
                                    <span>{m.is_resolved ? 'إلغاء الحل' : 'تمت الإجابة'}</span>
                                  </button>
                                )}
                                {m.sender_role === 'student' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setMuteTarget({ seat: Number(m.sender_id), name: m.sender_name });
                                      setMuteHours(24);
                                    }}
                                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-[var(--part)] hover:bg-[var(--partbg)] cursor-pointer"
                                  >
                                    <VolumeX className="h-4 w-4" />
                                    <span>كتم</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(m)}
                                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-[var(--no)] hover:bg-[var(--nobg)] cursor-pointer"
                                >
                                  <Trash2 className="h-4 w-4" />
                                  <span>حذف</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={feedBottomRef} />
            </>
          )}
        </div>

        {/* Sticky Bottom Thumb-Zone Composer (Fitts's Law) */}
        <div className="border-t border-border bg-card p-3.5 space-y-2.5">
          {studentBlockedByLock ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-[var(--no)]/35 bg-[var(--nobg)] p-3.5 text-sm font-bold text-[var(--no)]">
              <Lock className="h-5 w-5 shrink-0" />
              <span>
                {settings?.locked_reason
                  ? `الشات مغلق حالياً: ${settings.locked_reason}`
                  : 'الشات مغلق حالياً — للإعلانات والقراءة فقط'}
              </span>
            </div>
          ) : studentBlockedByMute ? (
            <div className="flex items-center gap-2.5 rounded-xl border border-[var(--gold)]/45 bg-[var(--partbg)] p-3.5 text-sm font-bold text-[var(--part)]">
              <VolumeX className="h-5 w-5 shrink-0" />
              <span>
                أنت مكتوم مؤقتاً عن الشات الجماعي حتى{' '}
                <span dir="ltr" className="tabular-nums">
                  {formatArDate(studentMutedUntil)}
                </span>{' '}
                — يمكنك متابعة دروسك وتدريباتك بشكل طبيعي.
              </span>
            </div>
          ) : channelType === 'admin_broadcast' && !isAdmin ? (
            <div className="flex items-center gap-2 rounded-xl bg-muted p-3 text-sm font-semibold text-muted-foreground">
              <Megaphone className="h-4 w-4 shrink-0" />
              <span>هذه القناة للقراءة واستقبال التعاميم الإدارية فقط.</span>
            </div>
          ) : !activeChannelKey ? (
            <div className="flex items-center gap-2 rounded-xl bg-muted p-3 text-sm font-semibold text-muted-foreground">
              <Users className="h-4 w-4 shrink-0" />
              <span>
                {isStaff && channelType === 'private_teacher_student'
                  ? 'لا يوجد طلاب نشطون في هذه الفرقة حالياً لبدء محادثة خاصة.'
                  : 'اختر مادة أولاً لتفعيل الكتابة في هذه القناة.'}
              </span>
            </div>
          ) : (
            <>
              {/* Staff Quick Replies Bar */}
              {isStaff && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
                  {quickReplies.map((qr, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setDraftBody(qr)}
                      className="min-h-[44px] shrink-0 rounded-xl border border-border bg-muted/60 px-3 text-sm font-semibold text-foreground hover:border-[var(--g)] cursor-pointer"
                    >
                      {qr.slice(0, 38)}
                      {qr.length > 38 ? '…' : ''}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setQuickReplyModalOpen(true)}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-xl border border-dashed border-[var(--g)] px-3 text-sm font-bold text-[var(--g)] cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    <span>تعديل الردود السريعة</span>
                  </button>
                </div>
              )}

              {/* Active Linked Question Card */}
              {initialQuestionDraft && (
                <div className="flex items-start justify-between gap-2 rounded-xl border border-[var(--g)]/35 bg-[var(--g)]/8 p-2.5 text-xs">
                  <div>
                    <span className="font-bold text-[var(--g)] block">
                      سؤال مرفق (الدرس {initialQuestionDraft.lessonNo} • #{initialQuestionDraft.questionId}):
                    </span>
                    <span className="text-foreground line-clamp-2">{initialQuestionDraft.questionText}</span>
                  </div>
                  <button
                    type="button"
                    onClick={onClearQuestionDraft}
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl hover:bg-muted cursor-pointer"
                    aria-label="إزالة السؤال المرفق"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* Active Quote Reply Bar */}
              {replyTo && (
                <div className="flex items-center justify-between gap-2 rounded-xl border-r-3 border-[var(--g)] bg-muted/60 px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <span className="font-bold text-[var(--g)]">رد باقتباس على {replyTo.sender_name}: </span>
                    <span className="truncate block text-muted-foreground">{replyTo.body}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl hover:bg-muted cursor-pointer"
                    aria-label="إلغاء الاقتباس"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              <form onSubmit={handleSend} className="space-y-2">
                <div className="flex items-end gap-2">
                  <Textarea
                    rows={2}
                    className="min-h-[52px] text-base leading-relaxed resize-none"
                    value={draftBody}
                    onChange={(e) => setDraftBody(e.target.value)}
                    onFocus={(e) => scrollInputIntoView(e.currentTarget)}
                    placeholder={isStaff ? 'اكتب رسالتك أو إجابتك للطلاب...' : 'اكتب سؤالك أو رسالتك بوضوح...'}
                    disabled={isPreview}
                  />
                  <Button
                    type="submit"
                    size="icon"
                    className="h-12 w-12 shrink-0 rounded-xl"
                    disabled={sending || !draftBody.trim() || overCharLimit || isPreview}
                    aria-label="إرسال الرسالة"
                  >
                    {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
                  </Button>
                </div>

                {!isStaff && (
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>الرسائل الجماعية نصية فقط حفاظاً على الانضباط</span>
                    <span
                      dir="ltr"
                      className={`tabular-nums font-bold ${overCharLimit ? 'text-[var(--no)]' : ''}`}
                    >
                      {charCount} / 500
                    </span>
                  </div>
                )}
              </form>
            </>
          )}
        </div>
      </Card>

      {/* Lock Channel Modal */}
      <Dialog open={lockModalOpen} onOpenChange={setLockModalOpen}>
        <DialogContent title="إغلاق الشات مؤقتاً (وضع الإعلانات فقط)">
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground leading-relaxed">
              لن يتمكن الطلاب من الإرسال في هذه القناة حتى تعيد فتحها، بينما يمكنك أنت والمشرفون إرسال الإعلانات والتوجيهات.
            </p>
            <div className="space-y-1.5">
              <label className="text-sm font-semibold">سبب الإغلاق (اختياري)</label>
              <Input
                value={lockReasonDraft}
                onChange={(e) => setLockReasonDraft(e.target.value)}
                placeholder="مثال: مغلق وقت الامتحان / للإعلانات فقط"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Button variant="outline" onClick={() => setLockModalOpen(false)}>
                إلغاء
              </Button>
              <Button variant="destructive" onClick={() => void handleToggleLock(true, lockReasonDraft)}>
                <Lock className="h-4 w-4" />
                <span>إغلاق الشات</span>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Explicit Delete Confirmation Modal */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(v) => !v && setDeleteTarget(null)}>
        <DialogContent title="تأكيد حذف الرسالة">
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground leading-relaxed">
              سيتم إخفاء هذه الرسالة عن جميع الطلاب والمشرفين مع تسجيل العملية في سجل النشاطات.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Button variant="outline" onClick={() => setDeleteTarget(null)}>
                إلغاء
              </Button>
              <Button variant="destructive" onClick={() => void confirmDeleteMessage()}>
                <Trash2 className="h-4 w-4" />
                <span>حذف الرسالة</span>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Explicit Mute Student Modal */}
      <Dialog open={Boolean(muteTarget)} onOpenChange={(v) => !v && setMuteTarget(null)}>
        <DialogContent title={`كتم الطالب عن الشات الجماعي — ${muteTarget?.name || ''}`}>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground leading-relaxed">
              يمنع الكتم المؤقت الطالب من الكتابة في القنوات الجماعية فقط دون التأثير على مذاكرته أو امتحاناته.
            </p>
            <SelectNative value={String(muteHours)} onChange={(e) => setMuteHours(Number(e.target.value))}>
              <option value="24">كتم لمدة 24 ساعة</option>
              <option value="72">كتم لمدة 3 أيام</option>
              <option value="168">كتم لمدة أسبوع</option>
              <option value="0">فك الكتم فوراً</option>
            </SelectNative>
            <div className="grid grid-cols-2 gap-3">
              <Button variant="outline" onClick={() => setMuteTarget(null)}>
                إلغاء
              </Button>
              <Button
                variant={muteHours === 0 ? 'default' : 'destructive'}
                onClick={() => void confirmMuteStudent()}
              >
                {muteHours === 0 ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                <span>{muteHours === 0 ? 'فك الكتم' : 'تأكيد الكتم'}</span>
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Quick Replies Editor Modal */}
      <Dialog open={quickReplyModalOpen} onOpenChange={setQuickReplyModalOpen}>
        <DialogContent title="إدارة الردود السريعة للقناة">
          <div className="space-y-3">
            <div className="flex gap-2">
              <Input
                value={newQuickReply}
                onChange={(e) => setNewQuickReply(e.target.value)}
                placeholder="اكتب رداً سريعاً جديداً..."
              />
              <Button
                onClick={() => {
                  if (!newQuickReply.trim()) return;
                  const next = [...quickReplies, newQuickReply.trim()];
                  setNewQuickReply('');
                  void handleSaveQuickReplies(next);
                }}
              >
                إضافة
              </Button>
            </div>
            <div className="space-y-2">
              {quickReplies.map((qr, i) => (
                <div key={i} className="flex items-center justify-between gap-2 rounded-xl border border-border p-2.5 text-sm">
                  <span className="flex-1">{qr}</span>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="text-[var(--no)]"
                    onClick={() => void handleSaveQuickReplies(quickReplies.filter((_, idx) => idx !== i))}
                    aria-label="حذف الرد السريع"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
