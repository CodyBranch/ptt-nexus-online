-- Track records on Nexus Online (2026-11-27): the hurdle height or implement
-- as part of a record's key, masters as a level, timing and altitude kept,
-- and a break policy on each record set.
--
--   * records.event_spec ('33in', '4kg', '12lb'): a 30in race never shares a
--     33in record. Null for events without one: every XC record, and every
--     record that exists today, so their keys do not change.
--   * records_key_unique gains event_spec (still NULLS NOT DISTINCT).
--   * record_sets.break_policy: 'auto' | 'confirm' | 'watch'. Every existing
--     set becomes 'auto' and stays writable by desks; /sync/up refuses desk
--     changes to a 'watch' set (world, national), naming the set.
--   * Five track events the desk sends that event_definitions did not have
--     (1600m, 3200m, 300mH, 55m, 55mH), so a claim on them is compared the
--     right way; an unknown code is now refused rather than guessed.
--   * 'masters' needs no SQL: level is free text, checked in the app.
--   * auto_timed and altitude_adjusted already exist; the app now writes and
--     returns them.
--
-- Idempotent, and one transaction: all of it or none. Run BEFORE the deploy
-- that reads it: drizzle selects every column. Needs Cody's OK, like every
-- production migration.
--
-- A set is made watch only from the dashboard (Edit Record Set → Desks).

BEGIN;

ALTER TABLE "records" ADD COLUMN IF NOT EXISTS "event_spec" text;

ALTER TABLE "record_sets" ADD COLUMN IF NOT EXISTS "break_policy" text DEFAULT 'auto' NOT NULL;
DO $$ BEGIN
  ALTER TABLE "record_sets" ADD CONSTRAINT "record_sets_break_policy_check"
    CHECK ("break_policy" IN ('auto', 'confirm', 'watch'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- The key, now with the event spec (dropped and added in this transaction,
-- so there is never a moment without it).
ALTER TABLE "records" DROP CONSTRAINT IF EXISTS "records_key_unique";
ALTER TABLE "records" ADD CONSTRAINT "records_key_unique"
  UNIQUE NULLS NOT DISTINCT ("record_set_id","event_code","gender","course_id","level","division_key","event_spec","holder_no");

INSERT INTO event_definitions (id, name, short_name, event_type, category, ind_rel, distance, units, venue_filter, sort_order, is_wind_affected, lower_is_better, mark_format, event_code, gender_neutral_name) VALUES
  ('1600m', '1600 Meters', '1600m', 'track_middle', 'RUN', 'I', 1600, 'M', 'both', 895, false, true, 'time', '1600m', '1600 Meters'),
  ('3200m', '3200 Meters', '3200m', 'track_distance', 'RUN', 'I', 3200, 'M', 'both', 1105, false, true, 'time', '3200m', '3200 Meters'),
  ('300mH', '300 Meter Hurdles', '300mH', 'track_hurdles', 'RUN', 'I', 300, 'M', 'outdoor', 1450, false, true, 'time', '300mH', '300 Meter Hurdles'),
  ('55m', '55 Meters', '55m', 'track_sprint', 'STRAIGHT', 'I', 55, 'M', 'indoor', 790, true, true, 'time', '55m', '55 Meters'),
  ('55mH', '55 Meter Hurdles', '55mH', 'track_hurdles', 'STRAIGHT', 'I', 55, 'M', 'indoor', 1380, true, true, 'time', '55mH', '55 Meter Hurdles')
ON CONFLICT (id) DO NOTHING;

COMMIT;
