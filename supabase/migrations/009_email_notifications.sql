-- =============================================================================
-- Migration 009: Automatic Email Delivery of Login Credentials (Additive Only)
-- Uses ADD COLUMN IF NOT EXISTS only. Never touches questions or existing rows.
-- Privacy:
--   - public.students: readable only by self (seat = jwt_seat) or scoped staff/supervisor/admin.
--   - public.registration_requests: readable only by admins or scoped class_supervisor.
--   - public.staff_users: readable only by self or admins.
--   - Excluded from get_coordinator_roster() and get_class_leaderboard().
-- =============================================================================

ALTER TABLE public.registration_requests
  ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT '';

ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT '';

ALTER TABLE public.staff_users
  ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT '';
