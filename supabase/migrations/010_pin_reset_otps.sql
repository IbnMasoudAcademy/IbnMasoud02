-- ============================================================================
-- Migration 010: Temporary Email PIN Reset OTPs (`public.pin_reset_otps`)
-- V4.3.1 — Strict Security Rules:
--   - OTP is stored PBKDF2-SHA256 hashed with per-code random salt (NEVER plaintext)
--   - 15-minute expiry + max 5 verification attempts + single-use (`used_at`)
--   - RLS enabled with ZERO client policies (accessible ONLY by service_role in Edge Functions)
-- ============================================================================

create table if not exists public.pin_reset_otps (
  id uuid primary key default gen_random_uuid(),
  account_type text not null check (account_type in ('student', 'staff')),
  account_key text not null,
  email text not null,
  otp_hash text not null,
  otp_salt text not null,
  attempts integer not null default 0,
  max_attempts integer not null default 5,
  expires_at timestamptz not null,
  used_at timestamptz null,
  created_at timestamptz not null default now()
);

create index if not exists idx_pin_reset_otps_email_created
  on public.pin_reset_otps (email, created_at desc);

create index if not exists idx_pin_reset_otps_expires
  on public.pin_reset_otps (expires_at);

alter table public.pin_reset_otps enable row level security;

-- Strictly deny all direct client access; only Edge Functions using service_role may read/write.
revoke all on public.pin_reset_otps from anon, authenticated;
