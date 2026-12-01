-- 600 Yards as an event of its own (2026-12-01).
--
-- The USTFCCCA indoor lists carry a 600 Yards record (548.64 m) beside the
-- 600 Meters; without the event they were left out of the pull, and a desk
-- running a 600 y had only the 600 m record to check against.
--
-- Idempotent. Run BEFORE the deploy that maps "600 Yards" to it. Needs
-- Cody's OK, like every production migration.

INSERT INTO event_definitions (id, name, short_name, event_type, category, ind_rel, distance, units, venue_filter, sort_order, is_wind_affected, lower_is_better, mark_format, event_code, gender_neutral_name) VALUES
  ('600y', '600 Yards', '600y', 'track_middle', 'RUN', 'I', 549, 'E', 'indoor', 872, false, true, 'time', '600y', '600 Yards')
ON CONFLICT (id) DO NOTHING;
