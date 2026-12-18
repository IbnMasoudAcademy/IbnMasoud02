-- =============================================================================
-- Migration 004: V1.1 Golden Resources, Next Prep Lesson / Weekly Plan,
-- and Class Coordinator (is_coordinator) + Remind Brothers (Realtime)
-- STRICTLY ADDITIVE: zero DROP TABLE, zero TRUNCATE, preserves all 16,827 Qs.
-- =============================================================================

-- 1) Subject Resource Links (YouTube Playlist + NotebookLM alongside existing book_url PDF)
ALTER TABLE public.subjects
  ADD COLUMN IF NOT EXISTS youtube_playlist_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS notebooklm_url text NOT NULL DEFAULT '';

-- 2) Next Prep Lesson & Weekly Plan fields on lessons
ALTER TABLE public.lessons
  ADD COLUMN IF NOT EXISTS is_next_prep boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS prep_marked_at timestamptz,
  ADD COLUMN IF NOT EXISTS prep_marked_by text,
  ADD COLUMN IF NOT EXISTS assigned_week_start date;

CREATE INDEX IF NOT EXISTS idx_lessons_next_prep
  ON public.lessons (subject_id, is_next_prep)
  WHERE is_next_prep = true;

CREATE INDEX IF NOT EXISTS idx_lessons_week_start
  ON public.lessons (subject_id, assigned_week_start)
  WHERE assigned_week_start IS NOT NULL;

-- 3) Class Coordinator flag on students
ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS is_coordinator boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_students_coordinator
  ON public.students (class_id, is_coordinator)
  WHERE is_coordinator = true;

-- Allow student coordinators to record attendance sessions without violating staff_users FK
ALTER TABLE public.attendance_sessions
  ALTER COLUMN teacher_id DROP NOT NULL;

ALTER TABLE public.attendance_sessions
  ADD COLUMN IF NOT EXISTS recorded_by_seat integer REFERENCES public.students(seat);

-- 4) Live DB Security Helper: private.is_class_coordinator(p_class_id)
-- Checks live public.students so revoking is_coordinator takes effect IMMEDIATELY without waiting for JWT expiry!
CREATE OR REPLACE FUNCTION private.is_class_coordinator(p_class_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT private.jwt_role() = 'student'
    AND EXISTS (
      SELECT 1 FROM public.students s
      WHERE s.seat = private.jwt_seat()
        AND s.is_active = true
        AND s.is_coordinator = true
        AND s.class_id = p_class_id
    );
$$;

-- 5) Safe Coordinator Roster RPC (SECURITY DEFINER)
-- Returns ONLY (seat, name, phone, class_id) of active classmates in the coordinator's OWN class.
-- Never exposes grades, exam_attempts, manual_grades, student_progress, or any other class!
CREATE OR REPLACE FUNCTION public.get_coordinator_roster()
RETURNS TABLE (
  seat int,
  name text,
  phone text,
  class_id text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_seat int := private.jwt_seat();
  v_class text;
BEGIN
  IF private.jwt_role() <> 'student' OR v_seat IS NULL THEN
    RETURN;
  END IF;

  SELECT s.class_id INTO v_class
  FROM public.students s
  WHERE s.seat = v_seat
    AND s.is_active = true
    AND s.is_coordinator = true;

  IF v_class IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT st.seat, st.name, st.phone, st.class_id
  FROM public.students st
  WHERE st.class_id = v_class
    AND st.is_active = true
  ORDER BY st.seat ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_coordinator_roster() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_coordinator_roster() TO authenticated;

-- 6) Coordinator Attendance RLS Policies (strictly scoped to own class_id; zero access to other tables/grades)
DROP POLICY IF EXISTS "attendance_sessions_coordinator_write" ON public.attendance_sessions;
CREATE POLICY "attendance_sessions_coordinator_write" ON public.attendance_sessions
  FOR INSERT TO authenticated
  WITH CHECK (private.is_class_coordinator(class_id));

DROP POLICY IF EXISTS "attendance_sessions_coordinator_update" ON public.attendance_sessions;
CREATE POLICY "attendance_sessions_coordinator_update" ON public.attendance_sessions
  FOR UPDATE TO authenticated
  USING (private.is_class_coordinator(class_id))
  WITH CHECK (private.is_class_coordinator(class_id));

DROP POLICY IF EXISTS "attendance_records_coordinator_select" ON public.attendance_records;
CREATE POLICY "attendance_records_coordinator_select" ON public.attendance_records
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.attendance_sessions s
      WHERE s.id = attendance_records.session_id
        AND private.is_class_coordinator(s.class_id)
    )
  );

DROP POLICY IF EXISTS "attendance_records_coordinator_insert" ON public.attendance_records;
CREATE POLICY "attendance_records_coordinator_insert" ON public.attendance_records
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.attendance_sessions s
      JOIN public.students st ON st.seat = attendance_records.seat
      WHERE s.id = attendance_records.session_id
        AND st.class_id = s.class_id
        AND private.is_class_coordinator(s.class_id)
    )
  );

DROP POLICY IF EXISTS "attendance_records_coordinator_update" ON public.attendance_records;
CREATE POLICY "attendance_records_coordinator_update" ON public.attendance_records
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.attendance_sessions s
      WHERE s.id = attendance_records.session_id
        AND private.is_class_coordinator(s.class_id)
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.attendance_sessions s
      JOIN public.students st ON st.seat = attendance_records.seat
      WHERE s.id = attendance_records.session_id
        AND st.class_id = s.class_id
        AND private.is_class_coordinator(s.class_id)
    )
  );

-- 7) Reminder Templates Table ("ذكّر إخوانك")
CREATE TABLE IF NOT EXISTS public.reminder_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id text,
  title text NOT NULL,
  body text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.reminder_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reminder_templates_read" ON public.reminder_templates;
CREATE POLICY "reminder_templates_read" ON public.reminder_templates
  FOR SELECT TO authenticated
  USING (
    private.is_active_staff()
    OR (class_id IS NULL AND private.is_class_coordinator(private.jwt_class_id()))
    OR (class_id IS NOT NULL AND private.is_class_coordinator(class_id))
  );

DROP POLICY IF EXISTS "reminder_templates_manage_staff" ON public.reminder_templates;
CREATE POLICY "reminder_templates_manage_staff" ON public.reminder_templates
  FOR ALL TO authenticated
  USING (private.is_active_staff() AND (class_id IS NULL OR private.staff_can_access_class(class_id)))
  WITH CHECK (private.is_active_staff() AND (class_id IS NULL OR private.staff_can_access_class(class_id)));

-- Seed 2 ready Arabic templates (idempotent)
INSERT INTO public.reminder_templates (class_id, title, body, is_default, updated_by)
SELECT NULL,
       'تذكير ودي قبل يوم الدراسة',
       E'السلام عليكم ورحمة الله وبركاته يا {name}،\nنذكّركم بموعد مجلس العلم يوم {day} الموافق {date} الساعة {time}.\nمواد اللقاء: {subjects}\nنسعد بحضوركم ونتعاون معاً على البر والتقوى 🌿\nأكاديمية ابن مسعود للعلوم الشرعية',
       true,
       'system'
WHERE NOT EXISTS (SELECT 1 FROM public.reminder_templates WHERE title = 'تذكير ودي قبل يوم الدراسة');

INSERT INTO public.reminder_templates (class_id, title, body, is_default, updated_by)
SELECT NULL,
       'تذكير مختصر وسريع',
       E'السلام عليكم يا {name} 🌿\nغداً بإذن الله يوم {day} ({date}) موعدنا الساعة {time} في أكاديمية ابن مسعود.\nالمواد: {subjects}\nلا تنس مراجعة درس التحضير القادم على التطبيق، بارك الله في همتكم!',
       false,
       'system'
WHERE NOT EXISTS (SELECT 1 FROM public.reminder_templates WHERE title = 'تذكير مختصر وسريع');

-- 8) Study Reminders Table ("ذكّر إخوانك" — live Realtime sync across coordinators & staff)
CREATE TABLE IF NOT EXISTS public.study_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id text NOT NULL REFERENCES public.classes(class_id) ON DELETE CASCADE,
  target_study_date date NOT NULL,
  student_seat integer NOT NULL REFERENCES public.students(seat) ON DELETE CASCADE,
  whatsapp_reminded_at timestamptz,
  whatsapp_reminded_by integer,
  called_at timestamptz,
  called_by integer,
  contact_status text NOT NULL DEFAULT 'pending' CHECK (contact_status IN ('pending', 'reminded', 'called', 'both', 'no_answer')),
  note text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (class_id, target_study_date, student_seat)
);

CREATE INDEX IF NOT EXISTS idx_study_reminders_class_date
  ON public.study_reminders (class_id, target_study_date, contact_status);

ALTER TABLE public.study_reminders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "study_reminders_coordinator_all" ON public.study_reminders;
CREATE POLICY "study_reminders_coordinator_all" ON public.study_reminders
  FOR ALL TO authenticated
  USING (private.is_class_coordinator(class_id))
  WITH CHECK (
    private.is_class_coordinator(class_id)
    AND EXISTS (
      SELECT 1 FROM public.students st
      WHERE st.seat = study_reminders.student_seat AND st.class_id = study_reminders.class_id
    )
  );

DROP POLICY IF EXISTS "study_reminders_staff_all" ON public.study_reminders;
CREATE POLICY "study_reminders_staff_all" ON public.study_reminders
  FOR ALL TO authenticated
  USING (private.staff_can_access_class(class_id))
  WITH CHECK (
    private.staff_can_access_class(class_id)
    AND EXISTS (
      SELECT 1 FROM public.students st
      WHERE st.seat = study_reminders.student_seat AND st.class_id = study_reminders.class_id
    )
  );

-- Enable Supabase Realtime on study_reminders
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'study_reminders'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.study_reminders;
  END IF;
END $$;
