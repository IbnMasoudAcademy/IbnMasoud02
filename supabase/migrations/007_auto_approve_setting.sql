-- =============================================================================
-- Migration 007: Optional Auto-Approve Students Setting (Additive Only)
-- Default is 'لا' (manual admin review required).
-- Never touches questions or existing student records.
-- =============================================================================

INSERT INTO public.app_settings (key, value, updated_at)
VALUES ('auto_approve_students', 'لا', now())
ON CONFLICT (key) DO NOTHING;
