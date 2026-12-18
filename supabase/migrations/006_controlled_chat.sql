-- =============================================================================
-- Migration 006: Controlled Chat & Groups System (3 Channels + Server Controls)
-- STRICTLY ADDITIVE: zero DROP TABLE, zero TRUNCATE, preserves all 16,827 Qs.
-- =============================================================================

-- 1) Extend public.messages additively
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS channel_type text NOT NULL DEFAULT 'private_teacher_student'
    CHECK (channel_type IN ('private_teacher_student', 'subject', 'cohort', 'admin_broadcast')),
  ADD COLUMN IF NOT EXISTS channel_key text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS reply_to_id uuid REFERENCES public.messages(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_pinned boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_resolved boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS linked_lesson_no integer,
  ADD COLUMN IF NOT EXISTS linked_question_id text,
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz,
  ADD COLUMN IF NOT EXISTS deleted_by text;

-- Backfill legacy messages cleanly
UPDATE public.messages
SET
  channel_type = CASE
    WHEN recipient_seat IS NULL AND sender_role = 'staff' THEN 'subject'
    ELSE 'private_teacher_student'
  END,
  channel_key = CASE
    WHEN recipient_seat IS NULL AND sender_role = 'staff' THEN 'subject:' || subject_id
    WHEN sender_role = 'student' THEN 'dm:' || subject_id || ':' || sender_id
    ELSE 'dm:' || subject_id || ':' || COALESCE(recipient_seat::text, '0')
  END,
  is_pinned = (kind = 'pin'),
  reply_to_id = COALESCE(reply_to_id, reply_to)
WHERE channel_key = '';

-- 2) Temporary chat mute on public.students (does not suspend study account)
ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS chat_muted_until timestamptz;

-- 3) Channel settings table (lock, slow mode, hourly limit, quick replies)
CREATE TABLE IF NOT EXISTS public.channel_settings (
  channel_key text PRIMARY KEY,
  is_locked boolean NOT NULL DEFAULT false,
  locked_reason text NOT NULL DEFAULT '',
  locked_by text,
  locked_at timestamptz,
  slow_mode_sec integer NOT NULL DEFAULT 0 CHECK (slow_mode_sec >= 0),
  student_hourly_limit integer NOT NULL DEFAULT 10 CHECK (student_hourly_limit >= 1),
  pinned_welcome text NOT NULL DEFAULT '',
  quick_replies_json jsonb NOT NULL DEFAULT '["بارك الله فيك، أحسنت السؤال","راجع الدرس المفتوح في تبويب ذاكر ثم اسألني فيما أشكل","سؤال مهم، سنشرحه في اللقاء القادم بإذن الله"]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 4) Message unread tracking per user & channel
CREATE TABLE IF NOT EXISTS public.message_reads (
  user_key text NOT NULL,
  channel_key text NOT NULL,
  last_read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_key, channel_key)
);

-- 5) Performance indexes
CREATE INDEX IF NOT EXISTS idx_messages_channel_key_created
  ON public.messages (channel_key, created_at DESC)
  WHERE deleted_at IS NULL AND is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_messages_deleted_at
  ON public.messages (deleted_at)
  WHERE deleted_at IS NOT NULL;

-- 6) Enable RLS on new tables & refine messages RLS
ALTER TABLE public.channel_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_reads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "channel_settings_read" ON public.channel_settings;
CREATE POLICY "channel_settings_read" ON public.channel_settings
  FOR SELECT TO authenticated
  USING (private.is_active_student() OR private.is_active_staff());

DROP POLICY IF EXISTS "message_reads_self_all" ON public.message_reads;
CREATE POLICY "message_reads_self_all" ON public.message_reads
  FOR ALL TO authenticated
  USING (
    (private.is_active_student() AND user_key = 'student:' || private.jwt_seat()::text)
    OR (private.is_active_staff() AND user_key = 'staff:' || private.jwt_teacher_id())
  )
  WITH CHECK (
    (private.is_active_student() AND user_key = 'student:' || private.jwt_seat()::text)
    OR (private.is_active_staff() AND user_key = 'staff:' || private.jwt_teacher_id())
  );

-- Enforce all student sends strictly through server-validated RPC public.send_chat_message
DROP POLICY IF EXISTS "messages_student_insert_reply" ON public.messages;

DROP POLICY IF EXISTS "messages_student_read" ON public.messages;
CREATE POLICY "messages_student_read" ON public.messages
  FOR SELECT TO authenticated
  USING (
    private.is_active_student()
    AND is_deleted = false
    AND deleted_at IS NULL
    AND is_preview = false
    AND (
      (channel_type = 'cohort' AND channel_key = 'cohort:' || private.jwt_class_id())
      OR (channel_type = 'subject' AND class_id = private.jwt_class_id())
      OR (
        channel_type = 'private_teacher_student'
        AND class_id = private.jwt_class_id()
        AND (
          recipient_seat = private.jwt_seat()
          OR (sender_role = 'student' AND sender_id = private.jwt_seat()::text)
          OR channel_key LIKE '%:' || private.jwt_seat()::text
        )
      )
    )
  );

DROP POLICY IF EXISTS "messages_staff_read" ON public.messages;
CREATE POLICY "messages_staff_read" ON public.messages
  FOR SELECT TO authenticated
  USING (
    private.is_active_staff()
    AND is_deleted = false
    AND deleted_at IS NULL
    AND (
      channel_type = 'admin_broadcast'
      OR (channel_type = 'cohort' AND private.staff_can_access_class(class_id))
      OR private.staff_can_access_subject(subject_id)
    )
  );

-- 7) Server-Enforced Chat Send RPC (enforces cohort isolation, lock, mute, 500 chars, slow mode, hourly limit, no student group media)
CREATE OR REPLACE FUNCTION public.send_chat_message(
  p_channel_type text,
  p_channel_key text,
  p_class_id text,
  p_subject_id text,
  p_body text,
  p_recipient_seat integer DEFAULT NULL,
  p_reply_to_id uuid DEFAULT NULL,
  p_linked_lesson_no integer DEFAULT NULL,
  p_linked_question_id text DEFAULT NULL,
  p_media_path text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role text := private.jwt_role();
  v_body text := trim(COALESCE(p_body, ''));
  v_media text := trim(COALESCE(p_media_path, ''));
  v_seat int;
  v_student record;
  v_staff record;
  v_settings record;
  v_last_sent timestamptz;
  v_hourly_cnt int;
  v_sub_class text;
  v_inserted public.messages%ROWTYPE;
BEGIN
  IF p_channel_type NOT IN ('private_teacher_student', 'subject', 'cohort', 'admin_broadcast') THEN
    RETURN jsonb_build_object('ok', false, 'msg', 'نوع القناة غير صالح');
  END IF;

  IF v_body = '' AND v_media = '' THEN
    RETURN jsonb_build_object('ok', false, 'msg', 'اكتب نص الرسالة أولاً');
  END IF;

  -- ================= STUDENT PATH =================
  IF v_role = 'student' THEN
    v_seat := private.jwt_seat();
    SELECT seat, name, class_id, is_active, chat_muted_until
    INTO v_student
    FROM public.students
    WHERE seat = v_seat;

    IF NOT FOUND OR NOT v_student.is_active THEN
      RETURN jsonb_build_object('ok', false, 'msg', 'حسابك غير نشط حالياً');
    END IF;

    -- Character limit (max 500 chars)
    IF char_length(v_body) > 500 THEN
      RETURN jsonb_build_object('ok', false, 'msg', 'الحد الأقصى لرسالة الطالب 500 حرف');
    END IF;

    -- Block admin_broadcast for students
    IF p_channel_type = 'admin_broadcast' THEN
      RETURN jsonb_build_object('ok', false, 'msg', 'هذه القناة مخصصة للإدارة فقط');
    END IF;

    -- Block student media uploads in group channels
    IF p_channel_type IN ('subject', 'cohort') AND v_media <> '' THEN
      RETURN jsonb_build_object('ok', false, 'msg', 'غير مسموح للطلاب بإرفاق صور أو ملفات في القنوات الجماعية');
    END IF;

    -- Strict cohort & subject isolation
    IF p_channel_type = 'cohort' THEN
      IF p_class_id <> v_student.class_id OR p_channel_key <> ('cohort:' || v_student.class_id) THEN
        RETURN jsonb_build_object('ok', false, 'msg', 'لا يمكنك الكتابة في شات فرقة أخرى');
      END IF;
    ELSE
      SELECT class_id INTO v_sub_class FROM public.subjects WHERE subject_id = p_subject_id;
      IF v_sub_class IS NULL OR v_sub_class <> v_student.class_id THEN
        RETURN jsonb_build_object('ok', false, 'msg', 'هذه المادة لا تتبع فرقتك الدراسية');
      END IF;
      IF p_channel_type = 'subject' AND p_channel_key <> ('subject:' || p_subject_id) THEN
        RETURN jsonb_build_object('ok', false, 'msg', 'معرّف قناة المادة غير مطابق');
      END IF;
      IF p_channel_type = 'private_teacher_student' AND p_channel_key <> ('dm:' || p_subject_id || ':' || v_seat::text) THEN
        RETURN jsonb_build_object('ok', false, 'msg', 'لا يمكنك الكتابة في محادثة طالب آخر');
      END IF;
    END IF;

    -- Check temporary mute on group channels
    IF p_channel_type IN ('subject', 'cohort') AND v_student.chat_muted_until IS NOT NULL AND v_student.chat_muted_until > now() THEN
      RETURN jsonb_build_object(
        'ok', false,
        'msg', 'أنت مكتوم مؤقتاً عن الشات الجماعي حتى ' || to_char(v_student.chat_muted_until AT TIME ZONE 'Africa/Cairo', 'YYYY-MM-DD HH24:MI')
      );
    END IF;

    -- Load channel_settings (lock, slow_mode_sec, student_hourly_limit)
    SELECT * INTO v_settings FROM public.channel_settings WHERE channel_key = p_channel_key;

    IF FOUND AND v_settings.is_locked THEN
      RETURN jsonb_build_object(
        'ok', false,
        'msg', COALESCE(NULLIF(v_settings.locked_reason, ''), 'الشات مغلق حالياً للقراءة والإعلانات فقط')
      );
    END IF;

    -- Slow mode check
    IF FOUND AND v_settings.slow_mode_sec > 0 THEN
      SELECT created_at INTO v_last_sent
      FROM public.messages
      WHERE channel_key = p_channel_key
        AND sender_role = 'student'
        AND sender_id = v_seat::text
        AND deleted_at IS NULL
      ORDER BY created_at DESC
      LIMIT 1;

      IF v_last_sent IS NOT NULL AND EXTRACT(EPOCH FROM (now() - v_last_sent)) < v_settings.slow_mode_sec THEN
        RETURN jsonb_build_object(
          'ok', false,
          'msg', 'وضع التهدئة مفعّل، انتظر ' || CEIL(v_settings.slow_mode_sec - EXTRACT(EPOCH FROM (now() - v_last_sent)))::int || ' ثانية قبل الإرسال'
        );
      END IF;
    END IF;

    -- Hourly limit check (default 10/hour)
    SELECT COUNT(*) INTO v_hourly_cnt
    FROM public.messages
    WHERE channel_key = p_channel_key
      AND sender_role = 'student'
      AND sender_id = v_seat::text
      AND created_at >= now() - interval '1 hour';

    IF v_hourly_cnt >= COALESCE(v_settings.student_hourly_limit, 10) THEN
      RETURN jsonb_build_object('ok', false, 'msg', 'تجاوزت الحد المسموح به للرسائل في الساعة، حاول لاحقاً');
    END IF;

    INSERT INTO public.messages (
      class_id, subject_id, sender_role, sender_id, sender_name, recipient_seat,
      kind, body, reply_to, reply_to_id, media_path, read_by_teacher,
      channel_type, channel_key, linked_lesson_no, linked_question_id
    )
    VALUES (
      v_student.class_id,
      CASE WHEN p_channel_type = 'cohort' THEN 'cohort' ELSE p_subject_id END,
      'student',
      v_seat::text,
      v_student.name,
      CASE WHEN p_channel_type = 'private_teacher_student' THEN v_seat ELSE NULL END,
      'reply',
      v_body,
      p_reply_to_id,
      p_reply_to_id,
      v_media,
      false,
      p_channel_type,
      p_channel_key,
      p_linked_lesson_no,
      p_linked_question_id
    )
    RETURNING * INTO v_inserted;

    RETURN jsonb_build_object('ok', true, 'message', to_jsonb(v_inserted));
  END IF;

  -- ================= STAFF PATH =================
  IF private.is_active_staff() THEN
    SELECT teacher_id, name, role INTO v_staff
    FROM public.staff_users
    WHERE teacher_id = private.jwt_teacher_id() AND is_active = true;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false, 'msg', 'حساب المعلم غير نشط');
    END IF;

    IF p_channel_type = 'admin_broadcast' THEN
      IF v_staff.role NOT IN ('owner', 'general_supervisor') THEN
        RETURN jsonb_build_object('ok', false, 'msg', 'البث الإداري متاح لمدير النظام والمشرف العام فقط');
      END IF;
    ELSIF p_channel_type = 'cohort' THEN
      IF NOT private.staff_can_access_class(p_class_id) THEN
        RETURN jsonb_build_object('ok', false, 'msg', 'لا تملك صلاحية الكتابة في هذه الفرقة');
      END IF;
    ELSE
      IF NOT private.staff_can_access_subject(p_subject_id) THEN
        RETURN jsonb_build_object('ok', false, 'msg', 'لا تملك صلاحية الكتابة في هذه المادة');
      END IF;
    END IF;

    INSERT INTO public.messages (
      class_id, subject_id, sender_role, sender_id, sender_name, recipient_seat,
      kind, body, reply_to, reply_to_id, media_path, read_by_teacher,
      channel_type, channel_key, linked_lesson_no, linked_question_id
    )
    VALUES (
      COALESCE(NULLIF(p_class_id, ''), 'all'),
      CASE WHEN p_channel_type IN ('cohort', 'admin_broadcast') THEN p_channel_type ELSE p_subject_id END,
      'staff',
      v_staff.teacher_id,
      v_staff.name,
      p_recipient_seat,
      'msg',
      v_body,
      p_reply_to_id,
      p_reply_to_id,
      v_media,
      true,
      p_channel_type,
      p_channel_key,
      p_linked_lesson_no,
      p_linked_question_id
    )
    RETURNING * INTO v_inserted;

    -- Notify recipient or class
    IF p_channel_type = 'private_teacher_student' AND p_recipient_seat IS NOT NULL THEN
      INSERT INTO public.notifications (recipient_type, recipient_id, class_id, subject_id, kind, title, body, target_tab)
      VALUES ('student', p_recipient_seat::text, p_class_id, p_subject_id, 'msg', 'رسالة من أ/ ' || v_staff.name, left(v_body, 140), 'teacher');
    ELSIF p_channel_type IN ('subject', 'cohort') THEN
      INSERT INTO public.notifications (recipient_type, recipient_id, class_id, subject_id, kind, title, body, target_tab)
      VALUES ('class', p_class_id, p_class_id, p_subject_id, 'msg', 'رسالة جديدة في المجموعة من أ/ ' || v_staff.name, left(v_body, 140), 'teacher');
    ELSIF p_channel_type = 'admin_broadcast' THEN
      INSERT INTO public.notifications (recipient_type, recipient_id, kind, title, body, target_tab)
      VALUES ('all', 'all', 'msg', 'تعميم إداري من ' || v_staff.name, left(v_body, 140), 'messages');
    END IF;

    RETURN jsonb_build_object('ok', true, 'message', to_jsonb(v_inserted));
  END IF;

  RETURN jsonb_build_object('ok', false, 'msg', 'غير مصرح لك بالإرسال');
END;
$$;

REVOKE ALL ON FUNCTION public.send_chat_message(text, text, text, text, text, integer, uuid, integer, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_chat_message(text, text, text, text, text, integer, uuid, integer, text, text) TO authenticated;

-- 8) Enable Supabase Realtime on channel_settings (messages already in publication)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'channel_settings'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.channel_settings;
  END IF;
END $$;
