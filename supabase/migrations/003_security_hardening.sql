-- =============================================================================
-- Migration 003: Drop stale legacy Dec-11 prototype functions & tighten RPC grants
-- =============================================================================
DROP FUNCTION IF EXISTS public.auth_app_role() CASCADE;
DROP FUNCTION IF EXISTS public.auth_seat() CASCADE;
DROP FUNCTION IF EXISTS public.check_and_hit_rate_limit(text, int, int, int) CASCADE;
DROP FUNCTION IF EXISTS public.start_exam_tx(text, int, boolean) CASCADE;
DROP FUNCTION IF EXISTS public.get_teacher_dashboard_stats(int) CASCADE;
DROP FUNCTION IF EXISTS public.get_teacher_dashboard_stats(int, uuid, uuid) CASCADE;

REVOKE ALL ON FUNCTION public.get_class_leaderboard(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_class_leaderboard(text, text) TO authenticated;
