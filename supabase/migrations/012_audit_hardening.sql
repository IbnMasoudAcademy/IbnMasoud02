-- ============================================================================
-- Migration 012: Full-Stack Audit Hardening (V4.3.2-hotfix)
-- 1) Tighten storage.objects policy `course_assets_staff_manage`
--    (exclude `assistant` and enforce `private.staff_can_access_subject`)
-- 2) Fix `public.get_class_leaderboard` denominator & progress scope to
--    count ONLY questions belonging to unlocked lessons
-- 3) Revoke public/anon/authenticated EXECUTE on `public.rls_auto_enable()`
-- 4) Add missing foreign-key covering indexes on hot tables
-- NOTE: Does NOT drop `audio_url`, `interactive_pack_path`, or
--       `interactive_pack_version` (zero destructive schema changes).
-- ============================================================================

-- 1) Tighten storage policy for course-assets
DROP POLICY IF EXISTS course_assets_staff_manage ON storage.objects;
CREATE POLICY course_assets_staff_manage ON storage.objects
  FOR ALL
  TO authenticated
  USING (
    bucket_id = 'course-assets'
    AND private.is_active_staff()
    AND private.jwt_role() <> 'assistant'
    AND private.staff_can_access_subject((storage.foldername(name))[1])
  )
  WITH CHECK (
    bucket_id = 'course-assets'
    AND private.is_active_staff()
    AND private.jwt_role() <> 'assistant'
    AND private.staff_can_access_subject((storage.foldername(name))[1])
  );

-- 2) Fix leaderboard denominator (and numerator consistency) to unlocked lessons ONLY
CREATE OR REPLACE FUNCTION public.get_class_leaderboard(
  p_class_id text,
  p_subject_id text DEFAULT NULL::text
)
RETURNS TABLE(
  rank_no bigint,
  display_name text,
  mastered_count bigint,
  streak_days integer,
  overall_pct numeric,
  is_me boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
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
      AND EXISTS (
        SELECT 1
        FROM public.lessons l
        WHERE l.subject_id = q.subject_id
          AND l.lesson_no = q.lesson_no
          AND (
            l.is_unlocked = true
            OR (l.unlock_at IS NOT NULL AND l.unlock_at <= now())
          )
      )
  ),
  prog AS (
    SELECT
      st.seat,
      array_to_string((regexp_split_to_array(trim(st.name), '\s+'))[1:2], ' ') AS dname,
      COUNT(sp.question_id) FILTER (WHERE sp.box >= 4) AS mastered,
      COALESCE(SUM(sp.box::numeric / 5.0), 0) AS score_pts
    FROM public.students st
    LEFT JOIN public.student_progress sp
      ON sp.seat = st.seat
      AND (p_subject_id IS NULL OR sp.subject_id = p_subject_id)
      AND EXISTS (
        SELECT 1
        FROM public.lessons l
        WHERE l.subject_id = sp.subject_id
          AND l.lesson_no = sp.lesson_no
          AND (
            l.is_unlocked = true
            OR (l.unlock_at IS NOT NULL AND l.unlock_at <= now())
          )
      )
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
    LEAST(100.0, ROUND((p.score_pts / tq.cnt) * 100.0, 1)) AS overall_pct,
    (p.seat = v_seat) AS is_me
  FROM prog p
  CROSS JOIN total_q tq
  LEFT JOIN days_cnt d ON d.seat = p.seat
  ORDER BY rank_no ASC
  LIMIT 15;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_class_leaderboard(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_class_leaderboard(text, text) TO authenticated;

-- 3) Revoke EXECUTE on event trigger helper from PUBLIC, anon, authenticated
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;

-- 4) Missing FK covering indexes on hot operational tables
CREATE INDEX IF NOT EXISTS idx_exams_subject_id
  ON public.exams(subject_id);

CREATE INDEX IF NOT EXISTS idx_student_progress_question_id
  ON public.student_progress(question_id);

CREATE INDEX IF NOT EXISTS idx_attendance_sessions_subject_id
  ON public.attendance_sessions(subject_id);
