-- USTFCCCA records lists, pulled from their public API (2026-11-30).
--
--   record_pulls  each pull of the lists (the daily cron, or "Pull now" on
--                 the Records page), failures included, with what each list
--                 did and the hash of what was read, so an unchanged list is
--                 not applied again.
--
-- The record sets themselves need nothing new: they are ordinary watch-only
-- collegiate sets (records_event_spec_break_policy.sql adds break_policy and
-- event_spec, and runs first).
--
-- Idempotent, one transaction. Run BEFORE the deploy that reads it. Needs
-- Cody's OK, like every production migration.

BEGIN;

CREATE TABLE IF NOT EXISTS "record_pulls" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  -- 'cron' | 'manual'
  "trigger" text NOT NULL,
  -- 'running' | 'ok' | 'partial' | 'failed'
  "status" text NOT NULL,
  "lists" jsonb DEFAULT '[]'::jsonb,
  "error" text,
  "started_at" timestamp with time zone DEFAULT now(),
  "finished_at" timestamp with time zone
);
CREATE INDEX IF NOT EXISTS "idx_record_pulls_started" ON "record_pulls" ("started_at");

-- Read and written by the server only (service role), like ranking_pulls.
ALTER TABLE "record_pulls" ENABLE ROW LEVEL SECURITY;

COMMIT;
