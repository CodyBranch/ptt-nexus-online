-- Desk library: Nexus Online holds the stock event types and split sets
-- (2026-12-13).
--
-- Until now each desk carried its own event catalog in the installer and
-- built its stock split sets by rule, so a new event or a corrected split set
-- waited for a desk release. With this the list lives here: desks pull it
-- (GET /api/desk-library) and keep the events and split sets made on the desk
-- beside it.
--
-- event_definitions already existed for records; it gains what a desk needs
-- to offer the event at a meet. split_sets is new.
--
-- Idempotent. Run BEFORE the deploy that reads these columns, then run
-- desk_library_seed.sql. Needs Cody's OK, like every production migration.

ALTER TABLE event_definitions ADD COLUMN IF NOT EXISTS hytek_event text;
ALTER TABLE event_definitions ADD COLUMN IF NOT EXISTS hytek_stroke text;
ALTER TABLE event_definitions ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
ALTER TABLE event_definitions ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now();

CREATE TABLE IF NOT EXISTS split_sets (
  id text PRIMARY KEY,
  event_id text NOT NULL REFERENCES event_definitions(id),
  profile text NOT NULL,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  venue_type text NOT NULL,
  is_tracking boolean NOT NULL DEFAULT false,
  config jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_split_sets_event ON split_sets(event_id);
CREATE INDEX IF NOT EXISTS idx_split_sets_profile ON split_sets(profile);

-- Closed to the public REST API, like every table (lock_down_public_tables.sql):
-- row level security on, no policy. The application reads through DATABASE_URL.
ALTER TABLE split_sets ENABLE ROW LEVEL SECURITY;
