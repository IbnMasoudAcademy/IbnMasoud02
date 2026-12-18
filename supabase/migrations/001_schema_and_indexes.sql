-- =============================================================================
-- Migration 001: Ibn Masoud Academy V4 — Unified Schema, Indexes & Realtime
-- Cleanly replaces legacy prototype tables with normalized production schema.
-- =============================================================================

-- Clean up legacy Dec-11 prototype tables (safe idempotent drop)
DROP TABLE IF EXISTS public.activity_logs CASCADE;
DROP TABLE IF EXISTS public.admins CASCADE;
DROP TABLE IF EXISTS public.academic_years CASCADE;
DROP TABLE IF EXISTS public.attendance_records CASCADE;
DROP TABLE IF EXISTS public.attendance_sessions CASCADE;
DROP TABLE IF EXISTS public.audit_logs CASCADE;
DROP TABLE IF EXISTS public.auth_credentials CASCADE;
DROP TABLE IF EXISTS public.classes CASCADE;
DROP TABLE IF EXISTS public.diagrams CASCADE;
DROP TABLE IF EXISTS public.exam_attempts CASCADE;
DROP TABLE IF EXISTS public.exams CASCADE;
DROP TABLE IF EXISTS public.global_banners CASCADE;
DROP TABLE IF EXISTS public.lessons CASCADE;
DROP TABLE IF EXISTS public.login_attempts CASCADE;
DROP TABLE IF EXISTS public.manual_grades CASCADE;
DROP TABLE IF EXISTS public.messages CASCADE;
DROP TABLE IF EXISTS public.mind_maps CASCADE;
DROP TABLE IF EXISTS public.mock_exam_results CASCADE;
DROP TABLE IF EXISTS public.mock_exams CASCADE;
DROP TABLE IF EXISTS public.notifications CASCADE;
DROP TABLE IF EXISTS public.push_subscriptions CASCADE;
DROP TABLE IF EXISTS public.questions CASCADE;
DROP TABLE IF EXISTS public.rate_limits CASCADE;
DROP TABLE IF EXISTS public.registration_requests CASCADE;
DROP TABLE IF EXISTS public.sources CASCADE;
DROP TABLE IF EXISTS public.staff_assignments CASCADE;
DROP TABLE IF EXISTS public.staff_users CASCADE;
DROP TABLE IF EXISTS public.student_bookmarks CASCADE;
DROP TABLE IF EXISTS public.student_lesson_notes CASCADE;
DROP TABLE IF EXISTS public.student_progress CASCADE;
DROP TABLE IF EXISTS public.student_state CASCADE;
DROP TABLE IF EXISTS public.student_study_days CASCADE;
DROP TABLE IF EXISTS public.students CASCADE;
DROP TABLE IF EXISTS public.subjects CASCADE;
DROP TABLE IF EXISTS public.teacher_subjects CASCADE;
DROP TABLE IF EXISTS public.teachers CASCADE;
DROP TABLE IF EXISTS public.timed_exams CASCADE;
DROP TABLE IF EXISTS public.trees CASCADE;
DROP TABLE IF EXISTS public.app_settings CASCADE;

-- Private schema for internal RLS helper functions (not exposed by PostgREST)
CREATE SCHEMA IF NOT EXISTS private;

-- 1) App Settings
CREATE TABLE public.app_settings (
  key text PRIMARY KEY,
  value text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2) Academic Classes (الفرق: prep, y1, y2, y3)
CREATE TABLE public.classes (
  class_id text PRIMARY KEY,
  name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3) Subjects (المواد: 26 subjects across 4 classes)
CREATE TABLE public.subjects (
  subject_id text PRIMARY KEY,
  class_id text NOT NULL REFERENCES public.classes(class_id) ON DELETE CASCADE,
  name text NOT NULL,
  short_name text NOT NULL DEFAULT '',
  kind text NOT NULL DEFAULT 'علمي' CHECK (kind IN ('علمي', 'تلاوة')),
  term text NOT NULL DEFAULT '1 و 2',
  is_active boolean NOT NULL DEFAULT true,
  daily_size int NOT NULL DEFAULT 15,
  mastery_goal numeric(4,2) NOT NULL DEFAULT 0.80,
  mock_blueprint jsonb,
  book_url text NOT NULL DEFAULT '',
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4) Sources (المصادر: 35 references)
CREATE TABLE public.sources (
  code text PRIMARY KEY,
  name text NOT NULL
);

-- 5) Lessons (الدروس: 287 lessons, composite PK (subject_id, lesson_no) + scheduled unlock_at)
CREATE TABLE public.lessons (
  subject_id text NOT NULL REFERENCES public.subjects(subject_id) ON DELETE CASCADE,
  lesson_no int NOT NULL,
  name text NOT NULL,
  is_unlocked boolean NOT NULL DEFAULT true,
  unlock_at timestamptz,
  audio_url text NOT NULL DEFAULT '',
  pdf_url text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (subject_id, lesson_no)
);

-- 6) Mind Maps (المشجرات: 264 interactive JSON trees)
CREATE TABLE public.mind_maps (
  id text PRIMARY KEY,
  subject_id text NOT NULL REFERENCES public.subjects(subject_id) ON DELETE CASCADE,
  lesson_no int,
  title text NOT NULL,
  tree_json jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 7) Diagrams (الصور: 1,116 SVG diagrams, lazy-loaded by key)
CREATE TABLE public.diagrams (
  key text PRIMARY KEY,
  width int NOT NULL DEFAULT 600,
  height int NOT NULL DEFAULT 340,
  svg_data text NOT NULL
);

-- 8) Questions (الأسئلة + احتياطي: 11,099 primary + 5,728 reserve)
CREATE TABLE public.questions (
  id text PRIMARY KEY,
  subject_id text NOT NULL REFERENCES public.subjects(subject_id) ON DELETE CASCADE,
  lesson_no int NOT NULL,
  type text NOT NULL CHECK (type IN ('card', 'tf', 'mcq', 'multi', 'cmp', 'sc', 'ord', 'dia')),
  question text NOT NULL,
  answer text NOT NULL DEFAULT '',
  correction text NOT NULL DEFAULT '',
  wrong_options text NOT NULL DEFAULT '',
  explanation text NOT NULL DEFAULT '',
  source_codes text[] NOT NULL DEFAULT '{}',
  is_trap boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  is_exam_only boolean NOT NULL DEFAULT false,
  is_reserve boolean NOT NULL DEFAULT false,
  data_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  added_by text NOT NULL DEFAULT 'البنك',
  source_meta text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 9) Staff Users (المعلمون والمشرفون ومدير النظام — pin hashes stored separately in auth_credentials)
CREATE TABLE public.staff_users (
  teacher_id text PRIMARY KEY,
  auth_user_id uuid UNIQUE,
  name text NOT NULL,
  phone text NOT NULL DEFAULT '',
  role text NOT NULL DEFAULT 'teacher' CHECK (role IN ('owner', 'general_supervisor', 'class_supervisor', 'teacher', 'assistant')),
  is_active boolean NOT NULL DEFAULT true,
  last_login_at timestamptz,
  login_count int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 10) Staff Assignments (إسناد المعلمين والمشرفين)
CREATE TABLE public.staff_assignments (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  teacher_id text NOT NULL REFERENCES public.staff_users(teacher_id) ON DELETE CASCADE,
  class_id text NOT NULL,
  subject_id text NOT NULL DEFAULT '*',
  role text NOT NULL DEFAULT 'teacher' CHECK (role IN ('owner', 'general_supervisor', 'class_supervisor', 'teacher', 'assistant')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (teacher_id, class_id, subject_id)
);

-- 11) Students (الطلاب — pin hashes stored separately in auth_credentials)
CREATE TABLE public.students (
  seat int PRIMARY KEY,
  auth_user_id uuid UNIQUE,
  name text NOT NULL,
  class_id text NOT NULL REFERENCES public.classes(class_id),
  phone text NOT NULL DEFAULT '',
  is_active boolean NOT NULL DEFAULT true,
  added_by text NOT NULL DEFAULT 'الإدارة',
  last_login_at timestamptz,
  login_count int NOT NULL DEFAULT 0,
  msgs_seen_at timestamptz,
  notifs_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 12) Auth Credentials (LOCKED: zero client RLS policies; Edge Functions via service_role only)
CREATE TABLE public.auth_credentials (
  account_type text NOT NULL CHECK (account_type IN ('student', 'staff')),
  account_key text NOT NULL,
  pin_hash text NOT NULL,
  pin_salt text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_type, account_key)
);

-- 13) Login Attempts (5 failures -> 15-minute lockout; Edge Functions only)
CREATE TABLE public.login_attempts (
  identifier text PRIMARY KEY,
  failed_count int NOT NULL DEFAULT 0,
  first_failed_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 14) Self-Registration Requests (طلبات الانضمام للطلاب والمعلمين)
CREATE TABLE public.registration_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_type text NOT NULL CHECK (request_type IN ('student', 'teacher')),
  name text NOT NULL,
  phone text NOT NULL,
  class_id text REFERENCES public.classes(class_id),
  subject_note text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by text,
  reviewed_at timestamptz,
  assigned_seat int,
  assigned_teacher_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 15) Student SRS Progress
CREATE TABLE public.student_progress (
  seat int NOT NULL REFERENCES public.students(seat) ON DELETE CASCADE,
  question_id text NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  subject_id text NOT NULL,
  lesson_no int NOT NULL,
  box smallint NOT NULL DEFAULT 0 CHECK (box BETWEEN 0 AND 5),
  due_day int NOT NULL DEFAULT 0,
  attempts int NOT NULL DEFAULT 0,
  score_sum numeric(8,2) NOT NULL DEFAULT 0,
  last_day int NOT NULL DEFAULT 0,
  last_score numeric(4,2) NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (seat, question_id)
);

-- 16) Student Study Days (Streaks)
CREATE TABLE public.student_study_days (
  seat int NOT NULL REFERENCES public.students(seat) ON DELETE CASCADE,
  day_num int NOT NULL,
  answers_count int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (seat, day_num)
);

-- 17) Student Bookmarks (المفضلة)
CREATE TABLE public.student_bookmarks (
  seat int NOT NULL REFERENCES public.students(seat) ON DELETE CASCADE,
  question_id text NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  subject_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (seat, question_id)
);

-- 18) Student Lesson Notes & Audio Position (كراسة الملاحظات الشخصية وموضع الصوت)
CREATE TABLE public.student_lesson_notes (
  seat int NOT NULL REFERENCES public.students(seat) ON DELETE CASCADE,
  subject_id text NOT NULL,
  lesson_no int NOT NULL,
  content text NOT NULL DEFAULT '',
  audio_pos_sec numeric(10,2) NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (seat, subject_id, lesson_no)
);

-- 19) Mock Exam Results (الامتحانات التجريبية)
CREATE TABLE public.mock_exam_results (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seat int NOT NULL REFERENCES public.students(seat) ON DELETE CASCADE,
  subject_id text NOT NULL,
  score numeric(6,2) NOT NULL,
  max_score numeric(6,2) NOT NULL,
  minutes int NOT NULL DEFAULT 0,
  sections_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 20) Attendance Sessions (جلسات الحضور)
CREATE TABLE public.attendance_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_date date NOT NULL,
  class_id text NOT NULL REFERENCES public.classes(class_id),
  subject_id text NOT NULL REFERENCES public.subjects(subject_id),
  teacher_id text NOT NULL REFERENCES public.staff_users(teacher_id),
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_date, class_id, subject_id)
);

-- 21) Attendance Records + Quran/Tilawah Oral Evaluations
CREATE TABLE public.attendance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.attendance_sessions(id) ON DELETE CASCADE,
  seat int NOT NULL REFERENCES public.students(seat) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'present' CHECK (status IN ('present', 'excused', 'absent')),
  portion text NOT NULL DEFAULT '',
  tajweed_grade numeric(5,2),
  hifz_grade numeric(5,2),
  note text NOT NULL DEFAULT '',
  voice_media_path text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, seat)
);

-- 22) Timed Exams (with publish_at scheduling, deadline_at, reveal_mode)
CREATE TABLE public.exams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  class_id text NOT NULL REFERENCES public.classes(class_id),
  subject_id text NOT NULL REFERENCES public.subjects(subject_id),
  question_ids text[] NOT NULL DEFAULT '{}',
  duration_min int NOT NULL DEFAULT 30,
  publish_at timestamptz,
  deadline_at timestamptz,
  reveal_mode text NOT NULL DEFAULT 'now' CHECK (reveal_mode IN ('now', 'after')),
  is_active boolean NOT NULL DEFAULT true,
  is_deleted boolean NOT NULL DEFAULT false,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 23) Exam Attempts (server clock, single attempt, is_preview isolation)
CREATE TABLE public.exam_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_id uuid NOT NULL REFERENCES public.exams(id) ON DELETE CASCADE,
  seat int NOT NULL,
  student_name text NOT NULL DEFAULT '',
  is_preview boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'submitted', 'submitted_late')),
  started_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  score numeric(7,2) NOT NULL DEFAULT 0,
  max_score numeric(7,2) NOT NULL DEFAULT 0,
  pct numeric(5,2) NOT NULL DEFAULT 0,
  minutes int NOT NULL DEFAULT 0,
  is_late boolean NOT NULL DEFAULT false,
  details_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  answers_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (exam_id, seat, is_preview)
);

-- 24) Manual Grades & Student Exam Files (الدرجات اليدوية ومرفقات أوراق الامتحان)
CREATE TABLE public.manual_grades (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  grade_date date NOT NULL DEFAULT current_date,
  class_id text NOT NULL REFERENCES public.classes(class_id),
  subject_id text NOT NULL REFERENCES public.subjects(subject_id),
  teacher_id text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('تحريري', 'شفوي', 'تطبيق عملي')),
  title text NOT NULL,
  max_score numeric(6,2) NOT NULL DEFAULT 20,
  seat int NOT NULL REFERENCES public.students(seat) ON DELETE CASCADE,
  score numeric(6,2) NOT NULL,
  note text NOT NULL DEFAULT '',
  file_path text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 25) Messages (التوجيهات المثبتة، رسائل المعلم، الردود، المرفقات)
CREATE TABLE public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  class_id text NOT NULL,
  subject_id text NOT NULL,
  sender_role text NOT NULL CHECK (sender_role IN ('staff', 'student')),
  sender_id text NOT NULL,
  sender_name text NOT NULL DEFAULT '',
  recipient_seat int,
  kind text NOT NULL CHECK (kind IN ('pin', 'msg', 'reply', 'exam')),
  body text NOT NULL,
  reply_to uuid REFERENCES public.messages(id) ON DELETE SET NULL,
  media_path text NOT NULL DEFAULT '',
  read_by_teacher boolean NOT NULL DEFAULT false,
  is_preview boolean NOT NULL DEFAULT false,
  is_deleted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 26) Notifications (Supabase Realtime enabled)
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_type text NOT NULL CHECK (recipient_type IN ('student', 'staff', 'class', 'all')),
  recipient_id text NOT NULL,
  class_id text,
  subject_id text,
  kind text NOT NULL CHECK (kind IN ('exam', 'msg', 'reply', 'lesson', 'grade', 'banner', 'registration', 'system')),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  target_tab text NOT NULL DEFAULT 'home',
  is_read boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 27) Global Banners (الإعلانات العامة أعلى الشاشة)
CREATE TABLE public.global_banners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  tone text NOT NULL DEFAULT 'info' CHECK (tone IN ('info', 'success', 'warning', 'urgent')),
  target_class_id text NOT NULL DEFAULT 'all',
  is_active boolean NOT NULL DEFAULT true,
  starts_at timestamptz,
  ends_at timestamptz,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 28) Audit Logs (سجل النشاطات الإدارية)
CREATE TABLE public.audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id text NOT NULL,
  actor_name text NOT NULL DEFAULT '',
  actor_role text NOT NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL DEFAULT '',
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- =============================================================================
-- Performance Indexes (per supabase-postgres-best-practices & scale of 16,825 Qs)
-- =============================================================================
CREATE INDEX idx_subjects_class_active ON public.subjects (class_id, is_active, sort_order);
CREATE INDEX idx_lessons_subject_unlocked ON public.lessons (subject_id, lesson_no, is_unlocked);
CREATE INDEX idx_mind_maps_subject_lesson ON public.mind_maps (subject_id, lesson_no);
CREATE INDEX idx_questions_subject_lesson_active_reserve ON public.questions (subject_id, lesson_no, is_active, is_reserve);
CREATE INDEX idx_questions_subject_type ON public.questions (subject_id, type) WHERE is_active = true;
CREATE INDEX idx_questions_reserve_subject ON public.questions (subject_id, is_reserve) WHERE is_reserve = true;

CREATE INDEX idx_staff_assignments_teacher ON public.staff_assignments (teacher_id, class_id, subject_id);
CREATE INDEX idx_staff_assignments_class_subject ON public.staff_assignments (class_id, subject_id);
CREATE INDEX idx_students_class_active ON public.students (class_id, is_active);
CREATE INDEX idx_registration_requests_status ON public.registration_requests (status, created_at DESC);

CREATE INDEX idx_student_progress_seat_question ON public.student_progress (seat, question_id);
CREATE INDEX idx_student_progress_seat_subject ON public.student_progress (seat, subject_id, due_day);
CREATE INDEX idx_student_bookmarks_seat_subject ON public.student_bookmarks (seat, subject_id);
CREATE INDEX idx_student_notes_seat_subject ON public.student_lesson_notes (seat, subject_id);
CREATE INDEX idx_mock_exam_results_seat_subject ON public.mock_exam_results (seat, subject_id, created_at DESC);

CREATE INDEX idx_attendance_sessions_class_subject_date ON public.attendance_sessions (class_id, subject_id, session_date DESC);
CREATE INDEX idx_attendance_records_seat_status ON public.attendance_records (seat, status);
CREATE INDEX idx_attendance_records_session ON public.attendance_records (session_id, seat);

CREATE INDEX idx_exams_class_subject_active ON public.exams (class_id, subject_id, is_active, publish_at) WHERE is_deleted = false;
CREATE INDEX idx_exam_attempts_exam_preview ON public.exam_attempts (exam_id, is_preview, status);
CREATE INDEX idx_exam_attempts_seat ON public.exam_attempts (seat, is_preview);

CREATE INDEX idx_manual_grades_class_subject ON public.manual_grades (class_id, subject_id, grade_date DESC);
CREATE INDEX idx_manual_grades_seat ON public.manual_grades (seat, subject_id);

CREATE INDEX idx_messages_class_subject_created ON public.messages (class_id, subject_id, created_at DESC) WHERE is_deleted = false;
CREATE INDEX idx_notifications_recipient ON public.notifications (recipient_type, recipient_id, is_read, created_at DESC);
CREATE INDEX idx_global_banners_active ON public.global_banners (is_active, target_class_id);
CREATE INDEX idx_audit_logs_created ON public.audit_logs (created_at DESC);
CREATE INDEX idx_audit_logs_entity ON public.audit_logs (entity_type, created_at DESC);

-- =============================================================================
-- Enable Supabase Realtime on live tables
-- =============================================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'notifications'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'global_banners'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.global_banners;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'exams'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.exams;
  END IF;
END $$;
