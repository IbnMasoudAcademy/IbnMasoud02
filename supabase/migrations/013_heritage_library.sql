-- ============================================================================
-- Migration 013: Heritage Library (V4.3.3 — Additive & Idempotent ONLY)
-- 1) Add `allow_free_search` toggle per class on `public.classes`
-- 2) Create lightweight curated mapping table `public.curated_library_books`
--    (ZERO book texts stored in PostgreSQL; links to turath.io book IDs only)
-- 3) Strict RLS: authenticated active users can SELECT; ONLY owner &
--    general_supervisor (`private.is_admin()`) can INSERT / UPDATE / DELETE.
-- ============================================================================

-- 1) Per-class toggle for free heritage search & browsing
ALTER TABLE public.classes
  ADD COLUMN IF NOT EXISTS allow_free_search boolean NOT NULL DEFAULT true;

-- 2) Lightweight curated library books per class (primary & supplementary)
CREATE TABLE IF NOT EXISTS public.curated_library_books (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turath_book_id text NOT NULL CHECK (turath_book_id ~ '^[0-9]+$'),
  title text NOT NULL,
  author text NOT NULL DEFAULT '',
  class_id text NOT NULL REFERENCES public.classes(class_id) ON DELETE CASCADE,
  subject_id text NULL REFERENCES public.subjects(subject_id) ON DELETE SET NULL,
  tier text NOT NULL DEFAULT 'primary' CHECK (tier IN ('primary', 'supplementary')),
  director_note text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  created_by text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT curated_library_books_class_book_unique UNIQUE (class_id, turath_book_id)
);

CREATE INDEX IF NOT EXISTS idx_curated_library_books_class_tier_sort
  ON public.curated_library_books(class_id, tier, sort_order);

CREATE INDEX IF NOT EXISTS idx_curated_library_books_subject_id
  ON public.curated_library_books(subject_id);

-- 3) Strict RLS Policies (separate INSERT/UPDATE/DELETE to avoid duplicate SELECT policies)
ALTER TABLE public.curated_library_books ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'curated_library_books'
      AND policyname = 'curated_library_books_auth_read'
  ) THEN
    CREATE POLICY curated_library_books_auth_read ON public.curated_library_books
      FOR SELECT
      TO authenticated
      USING (private.is_active_student() OR private.is_active_staff());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'curated_library_books'
      AND policyname = 'curated_library_books_admin_insert'
  ) THEN
    CREATE POLICY curated_library_books_admin_insert ON public.curated_library_books
      FOR INSERT
      TO authenticated
      WITH CHECK (private.is_admin());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'curated_library_books'
      AND policyname = 'curated_library_books_admin_update'
  ) THEN
    CREATE POLICY curated_library_books_admin_update ON public.curated_library_books
      FOR UPDATE
      TO authenticated
      USING (private.is_admin())
      WITH CHECK (private.is_admin());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'curated_library_books'
      AND policyname = 'curated_library_books_admin_delete'
  ) THEN
    CREATE POLICY curated_library_books_admin_delete ON public.curated_library_books
      FOR DELETE
      TO authenticated
      USING (private.is_admin());
  END IF;
END
$$;
