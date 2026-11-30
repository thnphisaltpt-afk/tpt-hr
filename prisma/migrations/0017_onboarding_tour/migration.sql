-- First-run tour: when the user finished or skipped it. NULL = not seen yet, so every existing user sees it once.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tour_seen_at" TIMESTAMPTZ;
