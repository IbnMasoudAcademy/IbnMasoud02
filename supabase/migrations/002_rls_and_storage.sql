-- =============================================================================
-- Migration 002: Strict Row Level Security (RLS), Private Auth Helpers,
-- Leaderboard RPC, and Private Storage Buckets with Storage RLS
-- =============================================================================

GRANT USAGE ON SCHEMA private TO authenticated, anon;

-- Helper functions reading strictly from JWT app_metadata (NEVER user_metadata)
CREATE OR REPLACE FUNCTION private.jwt_role()
RETURNS text
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT auth.jwt() -> 'app_metadata' ->> 'role'), '');
$$;

CREATE OR REPLACE FUNCTION private.jwt_seat()
RETURNS int
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT NULLIF((SELECT auth.jwt() -> 'app_metadata' ->> 'seat'), '')::int;
$$;

CREATE OR REPLACE FUNCTION private.jwt_teacher_id()
RETURNS text
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT auth.jwt() -> 'app_metadata' ->> 'teacher_id'), '');
$$;

CREATE OR REPLACE FUNCTION private.jwt_class_id()
RETURNS text
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE((SELECT auth.jwt() -> 'app_metadata' ->> 'class_id'), '');
$$;

-- Instant deactivation enforcement (live DB check, SECURITY DEFINER in private schema)
CREATE OR REPLACE FUNCTION private.is_active_student()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.jwt_role() = 'student'
    AND EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.seat = private.jwt_seat() AND s.is_active = true
    );
$$;

CREATE OR REPLACE FUNCTION private.is_active_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.jwt_role() IN ('owner', 'general_supervisor', 'class_supervisor', 'teacher', 'assistant')
    AND EXISTS (
      SELECT 1 FROM public.staff_users u
      WHERE u.teacher_id = private.jwt_teacher_id() AND u.is_active = true
    );
$$;

CREATE OR REPLACE FUNCTION private.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.jwt_role() IN ('owner', 'general_supervisor')
    AND EXISTS (
      SELECT 1 FROM public.staff_users u
      WHERE u.teacher_id = private.jwt_teacher_id()
        AND u.is_active = true
        AND u.role IN ('owner', 'general_supervisor')
    );
$$;

CREATE OR REPLACE FUNCTION private.staff_can_access_class(p_class_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.is_active_staff() AND (
    private.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.staff_assignments a
      WHERE a.teacher_id = private.jwt_teacher_id()
        AND (a.class_id = '*' OR a.class_id = p_class_id)
    )
  );
$$;

CREATE OR REPLACE FUNCTION private.staff_can_access_subject(p_subject_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.is_active_staff() AND (
    private.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.staff_assignments a
      JOIN public.subjects sub ON sub.subject_id = p_subject_id
      WHERE a.teacher_id = private.jwt_teacher_id()
        AND (
          a.subject_id = p_subject_id
          OR (a.subject_id = '*' AND (a.class_id = '*' OR a.class_id = sub.class_id))
        )
    )
  );
$$;

-- Safe Leaderboard RPC (never exposes phone numbers, PINs, or other students' PII)
CREATE OR REPLACE FUNCTION public.get_class_leaderboard(p_class_id text, p_subject_id text DEFAULT NULL)
RETURNS TABLE (
  rank_no bigint,
  display_name text,
  mastered_count bigint,
  streak_days int,
  overall_pct numeric,
  is_me boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_seat int := private.jwt_seat();
  v_allowed boolean := false;
BEGIN
  IF private.is_active_staff() AND private.staff_can_access_class(p_class_id) THEN
    v_allowed := true;
  ELSIF private.is_active_student() AND private.jwt_class_id() = p_class_id THEN
    v_allowed := true;
  END IF;

  IF NOT v_allowed THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH total_q AS (
    SELECT GREATEST(COUNT(*), 1)::numeric AS cnt
    FROM public.questions q
    JOIN public.subjects s ON s.subject_id = q.subject_id
    WHERE s.class_id = p_class_id
      AND (p_subject_id IS NULL OR q.subject_id = p_subject_id)
      AND q.is_active = true
      AND q.is_reserve = false
      AND q.is_exam_only = false
  ),
  prog AS (
    SELECT
      st.seat,
      -- Show first two words of student name for privacy
      array_to_string((regexp_split_to_array(trim(st.name), '\s+'))[1:2], ' ') AS dname,
      COUNT(sp.question_id) FILTER (WHERE sp.box >= 4) AS mastered,
      COALESCE(SUM(sp.box::numeric / 5.0), 0) AS score_pts
    FROM public.students st
    LEFT JOIN public.student_progress sp
      ON sp.seat = st.seat
      AND (p_subject_id IS NULL OR sp.subject_id = p_subject_id)
    WHERE st.class_id = p_class_id AND st.is_active = true
    GROUP BY st.seat, st.name
  ),
  days_cnt AS (
    SELECT seat, COUNT(*)::int AS dcnt
    FROM public.student_study_days
    GROUP BY seat
  )
  SELECT
    ROW_NUMBER() OVER (ORDER BY p.score_pts DESC, p.mastered DESC, p.seat ASC) AS rank_no,
    p.dname AS display_name,
    p.mastered AS mastered_count,
    COALESCE(d.dcnt, 0) AS streak_days,
    ROUND((p.score_pts / tq.cnt) * 100.0, 1) AS overall_pct,
    (p.seat = v_seat) AS is_me
  FROM prog p
  CROSS JOIN total_q tq
  LEFT JOIN days_cnt d ON d.seat = p.seat
  ORDER BY rank_no ASC
  LIMIT 15;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_class_leaderboard(text, text) TO authenticated;

-- =============================================================================
-- Enable RLS on EVERY single table in public schema
-- =============================================================================
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mind_maps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diagrams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.students ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registration_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_study_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_bookmarks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_lesson_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mock_exam_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exam_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manual_grades ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.global_banners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- =============================================================================
-- RLS Policies
-- =============================================================================

-- app_settings: safe public config keys readable on login screen; all keys for authenticated
CREATE POLICY "app_settings_public_read" ON public.app_settings
  FOR SELECT TO anon, authenticated
  USING (key IN ('course_name','course_code','app_title','signature','app_url','wa_group_url','admin_wa_phone','show_leaderboard','daily_size','mastery_goal','home_figure','guide_student_url','guide_teacher_url','guide_supervisor_url'));

CREATE POLICY "app_settings_staff_read_all" ON public.app_settings
  FOR SELECT TO authenticated
  USING (private.is_active_staff());

-- classes: readable by anon (for registration class picker) and authenticated
CREATE POLICY "classes_read" ON public.classes
  FOR SELECT TO anon, authenticated
  USING (is_active = true OR private.is_admin());

-- subjects: students see subjects of their own class; staff see assigned subjects; anon sees active for registration info
CREATE POLICY "subjects_student_read" ON public.subjects
  FOR SELECT TO authenticated
  USING (
    (private.is_active_student() AND class_id = private.jwt_class_id() AND is_active = true)
    OR private.staff_can_access_subject(subject_id)
  );

-- sources: readable by any active authenticated user
CREATE POLICY "sources_read" ON public.sources
  FOR SELECT TO authenticated
  USING (private.is_active_student() OR private.is_active_staff());

-- lessons: students see lessons of their class subjects (lock state visible so UI renders locked cards); staff see assigned
CREATE POLICY "lessons_read" ON public.lessons
  FOR SELECT TO authenticated
  USING (
    (private.is_active_student() AND EXISTS (
      SELECT 1 FROM public.subjects s
      WHERE s.subject_id = lessons.subject_id AND s.class_id = private.jwt_class_id() AND s.is_active = true
    ))
    OR private.staff_can_access_subject(subject_id)
  );

-- mind_maps: students see mind maps of unlocked lessons in their class only; staff see assigned
CREATE POLICY "mind_maps_read" ON public.mind_maps
  FOR SELECT TO authenticated
  USING (
    (private.is_active_student() AND EXISTS (
      SELECT 1 FROM public.subjects s
      WHERE s.subject_id = mind_maps.subject_id AND s.class_id = private.jwt_class_id() AND s.is_active = true
    ) AND (
      mind_maps.lesson_no IS NULL OR EXISTS (
        SELECT 1 FROM public.lessons l
        WHERE l.subject_id = mind_maps.subject_id
          AND l.lesson_no = mind_maps.lesson_no
          AND (l.is_unlocked = true OR (l.unlock_at IS NOT NULL AND l.unlock_at <= now()))
      )
    ))
    OR private.staff_can_access_subject(subject_id)
  );

-- diagrams: lazy-loaded SVG diagrams for authenticated active users
CREATE POLICY "diagrams_read" ON public.diagrams
  FOR SELECT TO authenticated
  USING (private.is_active_student() OR private.is_active_staff());

-- questions: STRICT ISOLATION!
-- Students NEVER see is_reserve=true, NEVER see is_exam_only=true, NEVER see locked lessons, NEVER see other classes.
CREATE POLICY "questions_student_read" ON public.questions
  FOR SELECT TO authenticated
  USING (
    private.is_active_student()
    AND is_active = true
    AND is_reserve = false
    AND is_exam_only = false
    AND EXISTS (
      SELECT 1 FROM public.subjects s
      WHERE s.subject_id = questions.subject_id
        AND s.class_id = private.jwt_class_id()
        AND s.is_active = true
    )
    AND EXISTS (
      SELECT 1 FROM public.lessons l
      WHERE l.subject_id = questions.subject_id
        AND l.lesson_no = questions.lesson_no
        AND (l.is_unlocked = true OR (l.unlock_at IS NOT NULL AND l.unlock_at <= now()))
    )
  );

CREATE POLICY "questions_staff_read" ON public.questions
  FOR SELECT TO authenticated
  USING (private.staff_can_access_subject(subject_id));

-- staff_users: staff see themselves; admins see all staff (never exposed to students or anon)
CREATE POLICY "staff_users_read" ON public.staff_users
  FOR SELECT TO authenticated
  USING (
    private.is_admin()
    OR (private.is_active_staff() AND teacher_id = private.jwt_teacher_id())
  );

-- staff_assignments: staff see their own assignments; admins see all
CREATE POLICY "staff_assignments_read" ON public.staff_assignments
  FOR SELECT TO authenticated
  USING (
    private.is_admin()
    OR (private.is_active_staff() AND teacher_id = private.jwt_teacher_id())
  );

-- students: strict isolation — student sees ONLY their own row; staff see students in assigned classes
CREATE POLICY "students_self_read" ON public.students
  FOR SELECT TO authenticated
  USING (private.is_active_student() AND seat = private.jwt_seat());

CREATE POLICY "students_staff_read" ON public.students
  FOR SELECT TO authenticated
  USING (private.staff_can_access_class(class_id));

-- auth_credentials & login_attempts: ZERO client policies (100% locked to service_role Edge Functions)

-- registration_requests: admins & class supervisors can view pending requests for their classes
CREATE POLICY "registration_requests_staff_read" ON public.registration_requests
  FOR SELECT TO authenticated
  USING (
    private.is_admin()
    OR (private.jwt_role() = 'class_supervisor' AND class_id IS NOT NULL AND private.staff_can_access_class(class_id))
  );

-- student_progress: student reads/writes ONLY own rows; staff read assigned classes
CREATE POLICY "student_progress_self_all" ON public.student_progress
  FOR ALL TO authenticated
  USING (private.is_active_student() AND seat = private.jwt_seat())
  WITH CHECK (private.is_active_student() AND seat = private.jwt_seat());

CREATE POLICY "student_progress_staff_read" ON public.student_progress
  FOR SELECT TO authenticated
  USING (private.staff_can_access_subject(subject_id));

-- student_study_days: student owns; staff read assigned classes
CREATE POLICY "student_study_days_self_all" ON public.student_study_days
  FOR ALL TO authenticated
  USING (private.is_active_student() AND seat = private.jwt_seat())
  WITH CHECK (private.is_active_student() AND seat = private.jwt_seat());

CREATE POLICY "student_study_days_staff_read" ON public.student_study_days
  FOR SELECT TO authenticated
  USING (
    private.is_active_staff() AND EXISTS (
      SELECT 1 FROM public.students st
      WHERE st.seat = student_study_days.seat AND private.staff_can_access_class(st.class_id)
    )
  );

-- student_bookmarks: student owns exclusively
CREATE POLICY "student_bookmarks_self_all" ON public.student_bookmarks
  FOR ALL TO authenticated
  USING (private.is_active_student() AND seat = private.jwt_seat())
  WITH CHECK (private.is_active_student() AND seat = private.jwt_seat());

-- student_lesson_notes: student owns exclusively
CREATE POLICY "student_lesson_notes_self_all" ON public.student_lesson_notes
  FOR ALL TO authenticated
  USING (private.is_active_student() AND seat = private.jwt_seat())
  WITH CHECK (private.is_active_student() AND seat = private.jwt_seat());

-- mock_exam_results: student reads/inserts own; staff read assigned subjects
CREATE POLICY "mock_exam_results_self_all" ON public.mock_exam_results
  FOR ALL TO authenticated
  USING (private.is_active_student() AND seat = private.jwt_seat())
  WITH CHECK (private.is_active_student() AND seat = private.jwt_seat());

CREATE POLICY "mock_exam_results_staff_read" ON public.mock_exam_results
  FOR SELECT TO authenticated
  USING (private.staff_can_access_subject(subject_id));

-- attendance_sessions & attendance_records
CREATE POLICY "attendance_sessions_student_read" ON public.attendance_sessions
  FOR SELECT TO authenticated
  USING (private.is_active_student() AND class_id = private.jwt_class_id());

CREATE POLICY "attendance_sessions_staff_read" ON public.attendance_sessions
  FOR SELECT TO authenticated
  USING (private.staff_can_access_subject(subject_id));

CREATE POLICY "attendance_records_student_read" ON public.attendance_records
  FOR SELECT TO authenticated
  USING (private.is_active_student() AND seat = private.jwt_seat());

CREATE POLICY "attendance_records_staff_read" ON public.attendance_records
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.attendance_sessions s
      WHERE s.id = attendance_records.session_id AND private.staff_can_access_subject(s.subject_id)
    )
  );

-- exams: students see active non-deleted exams in their class whose publish_at has arrived; staff see assigned
CREATE POLICY "exams_student_read" ON public.exams
  FOR SELECT TO authenticated
  USING (
    private.is_active_student()
    AND class_id = private.jwt_class_id()
    AND is_active = true
    AND is_deleted = false
    AND (publish_at IS NULL OR publish_at <= now())
  );

CREATE POLICY "exams_staff_read" ON public.exams
  FOR SELECT TO authenticated
  USING (private.staff_can_access_subject(subject_id) AND is_deleted = false);

-- exam_attempts: student reads ONLY own non-preview attempts; staff read assigned subject attempts
CREATE POLICY "exam_attempts_student_read" ON public.exam_attempts
  FOR SELECT TO authenticated
  USING (private.is_active_student() AND seat = private.jwt_seat() AND is_preview = false);

CREATE POLICY "exam_attempts_staff_read" ON public.exam_attempts
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.exams e
      WHERE e.id = exam_attempts.exam_id AND private.staff_can_access_subject(e.subject_id)
    )
  );

-- manual_grades: student reads own; staff read assigned subjects
CREATE POLICY "manual_grades_student_read" ON public.manual_grades
  FOR SELECT TO authenticated
  USING (private.is_active_student() AND seat = private.jwt_seat());

CREATE POLICY "manual_grades_staff_read" ON public.manual_grades
  FOR SELECT TO authenticated
  USING (private.staff_can_access_subject(subject_id));

-- messages: student reads broadcast or own messages in their class & can insert replies; staff read assigned
CREATE POLICY "messages_student_read" ON public.messages
  FOR SELECT TO authenticated
  USING (
    private.is_active_student()
    AND is_deleted = false
    AND is_preview = false
    AND class_id = private.jwt_class_id()
    AND (recipient_seat IS NULL OR recipient_seat = private.jwt_seat() OR (sender_role = 'student' AND sender_id = private.jwt_seat()::text))
  );

CREATE POLICY "messages_student_insert_reply" ON public.messages
  FOR INSERT TO authenticated
  WITH CHECK (
    private.is_active_student()
    AND class_id = private.jwt_class_id()
    AND sender_role = 'student'
    AND sender_id = private.jwt_seat()::text
    AND kind = 'reply'
    AND is_preview = false
  );

CREATE POLICY "messages_staff_read" ON public.messages
  FOR SELECT TO authenticated
  USING (private.staff_can_access_subject(subject_id) AND is_deleted = false);

-- notifications: users read & mark-read their own or broadcast notifications
CREATE POLICY "notifications_student_read" ON public.notifications
  FOR SELECT TO authenticated
  USING (
    private.is_active_student() AND (
      (recipient_type = 'student' AND recipient_id = private.jwt_seat()::text)
      OR (recipient_type = 'class' AND recipient_id = private.jwt_class_id())
      OR recipient_type = 'all'
    )
  );

CREATE POLICY "notifications_student_update_read" ON public.notifications
  FOR UPDATE TO authenticated
  USING (private.is_active_student() AND recipient_type = 'student' AND recipient_id = private.jwt_seat()::text)
  WITH CHECK (private.is_active_student() AND recipient_type = 'student' AND recipient_id = private.jwt_seat()::text);

CREATE POLICY "notifications_staff_read" ON public.notifications
  FOR SELECT TO authenticated
  USING (
    private.is_active_staff() AND (
      (recipient_type = 'staff' AND recipient_id = private.jwt_teacher_id())
      OR recipient_type = 'all'
      OR (private.is_admin() AND recipient_type = 'staff' AND recipient_id = 'admins')
    )
  );

CREATE POLICY "notifications_staff_update_read" ON public.notifications
  FOR UPDATE TO authenticated
  USING (private.is_active_staff() AND recipient_type = 'staff' AND recipient_id = private.jwt_teacher_id())
  WITH CHECK (private.is_active_staff() AND recipient_type = 'staff' AND recipient_id = private.jwt_teacher_id());

-- global_banners: active scheduled banners visible to all active users matching target_class_id; admins see all
CREATE POLICY "global_banners_read" ON public.global_banners
  FOR SELECT TO authenticated
  USING (
    private.is_admin()
    OR (
      (private.is_active_student() OR private.is_active_staff())
      AND is_active = true
      AND (starts_at IS NULL OR starts_at <= now())
      AND (ends_at IS NULL OR ends_at >= now())
      AND (target_class_id = 'all' OR target_class_id = private.jwt_class_id() OR private.is_active_staff())
    )
  );

-- audit_logs: strictly owner & general_supervisor ONLY
CREATE POLICY "audit_logs_admin_read" ON public.audit_logs
  FOR SELECT TO authenticated
  USING (private.is_admin());

-- =============================================================================
-- Private Storage Buckets & Storage RLS
-- =============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('exam-files', 'exam-files', false, 1048576, ARRAY['image/jpeg','image/png','image/webp','application/pdf']),
  ('message-media', 'message-media', false, 5242880, ARRAY['image/jpeg','image/png','image/webp','audio/mpeg','audio/mp4','audio/webm','audio/ogg','application/pdf']),
  ('course-assets', 'course-assets', false, 20971520, ARRAY['image/jpeg','image/png','image/webp','image/svg+xml','audio/mpeg','audio/mp4','application/pdf'])
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Drop old storage policies if re-running
DROP POLICY IF EXISTS "exam_files_staff_manage" ON storage.objects;
DROP POLICY IF EXISTS "exam_files_student_read_own" ON storage.objects;
DROP POLICY IF EXISTS "message_media_staff_manage" ON storage.objects;
DROP POLICY IF EXISTS "message_media_auth_read" ON storage.objects;
DROP POLICY IF EXISTS "course_assets_staff_manage" ON storage.objects;
DROP POLICY IF EXISTS "course_assets_auth_read" ON storage.objects;

-- exam-files: path convention "<class_id>/<seat>/<filename>"
CREATE POLICY "exam_files_staff_manage" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'exam-files' AND private.is_active_staff())
  WITH CHECK (bucket_id = 'exam-files' AND private.is_active_staff());

CREATE POLICY "exam_files_student_read_own" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'exam-files'
    AND private.is_active_student()
    AND (storage.foldername(name))[2] = private.jwt_seat()::text
  );

-- message-media: path convention "<class_id>/<subject_id>/<filename>"
CREATE POLICY "message_media_staff_manage" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'message-media' AND private.is_active_staff())
  WITH CHECK (bucket_id = 'message-media' AND private.is_active_staff());

CREATE POLICY "message_media_auth_read" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'message-media'
    AND (
      private.is_active_staff()
      OR (private.is_active_student() AND (storage.foldername(name))[1] = private.jwt_class_id())
    )
  );

-- course-assets: path convention "<subject_id>/<filename>"
CREATE POLICY "course_assets_staff_manage" ON storage.objects
  FOR ALL TO authenticated
  USING (bucket_id = 'course-assets' AND private.is_active_staff())
  WITH CHECK (bucket_id = 'course-assets' AND private.is_active_staff());

CREATE POLICY "course_assets_auth_read" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'course-assets'
    AND (private.is_active_student() OR private.is_active_staff())
  );
