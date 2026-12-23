-- =============================================================================
-- Migration 011: Interactive Book Lesson Packs (`V4.3.2`)
-- Safe additive-only migration:
--   1) Allows `application/json` in `course-assets` Storage bucket (5 MB limit)
--   2) Adds `interactive_pack_path` & `interactive_pack_version` to `public.subjects`
--   3) Does NOT touch or drop `audio_url` or any existing questions/diagrams/mind_maps
-- =============================================================================

UPDATE storage.buckets
SET
  file_size_limit = 5242880, -- 5 MB max per interactive JSON pack
  allowed_mime_types = ARRAY[
    'application/json',
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/svg+xml'
  ]
WHERE id = 'course-assets';

ALTER TABLE public.subjects
  ADD COLUMN IF NOT EXISTS interactive_pack_path text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS interactive_pack_version integer NOT NULL DEFAULT 0;
