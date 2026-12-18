-- =============================================================================
-- Migration 005: SECURITY DEFINER helper private.student_belongs_to_class
-- Allows coordinator RLS WITH CHECK on study_reminders & attendance_records
-- to verify classmate membership WITHOUT exposing public.students directly.
-- =============================================================================

CREATE OR REPLACE FUNCTION private.student_belongs_to_class(p_seat int, p_class_id text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.students st
    WHERE st.seat = p_seat
      AND st.class_id = p_class_id
      AND st.is_active = true
  );
$$;

DROP POLICY IF EXISTS "study_reminders_coordinator_all" ON public.study_reminders;
CREATE POLICY "study_reminders_coordinator_all" ON public.study_reminders
  FOR ALL TO authenticated
  USING (private.is_class_coordinator(class_id))
  WITH CHECK (
    private.is_class_coordinator(class_id)
    AND private.student_belongs_to_class(study_reminders.student_seat, study_reminders.class_id)
  );

DROP POLICY IF EXISTS "attendance_records_coordinator_insert" ON public.attendance_records;
CREATE POLICY "attendance_records_coordinator_insert" ON public.attendance_records
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.attendance_sessions s
      WHERE s.id = attendance_records.session_id
        AND private.is_class_coordinator(s.class_id)
        AND private.student_belongs_to_class(attendance_records.seat, s.class_id)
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
      SELECT 1 FROM public.attendance_sessions s
      WHERE s.id = attendance_records.session_id
        AND private.is_class_coordinator(s.class_id)
        AND private.student_belongs_to_class(attendance_records.seat, s.class_id)
    )
  );
