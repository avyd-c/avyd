-- Dedupe guard for the media library: one stored file, one row.
-- A retried upload that races its own first insert now collides on this
-- constraint (P2002) instead of recording the same path twice, which is what
-- let the old 409 reference guard miss the second row. Pre-existing duplicate
-- paths (if any) must be merged before this runs; the runner applies each
-- migration once, so idempotency is not assumed.
ALTER TABLE "media" ADD CONSTRAINT "media_path_key" UNIQUE ("path");
