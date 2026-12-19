-- =============================================================================
-- Migration 008: Server-Side File Size & MIME Limits on Supabase Storage Buckets
-- Strictly safe additive UPDATE with WHERE id = '...' (no-op if bucket absent).
-- =============================================================================

UPDATE storage.buckets
SET
  file_size_limit = 5242880, -- 5 MB
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf']
WHERE id = 'exam-files';

UPDATE storage.buckets
SET
  file_size_limit = 5242880 -- 5 MB
WHERE id = 'message-media';

UPDATE storage.buckets
SET
  file_size_limit = 15728640 -- 15 MB
WHERE id = 'course-assets';
