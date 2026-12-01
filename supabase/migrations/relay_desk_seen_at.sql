-- Relay coach portal (both columns are read by the relay routes).
--
-- When the meet desk last checked in (its 30-second status
-- poll, or marking an event started). While the desk is checking in, only the
-- desk's "event started" locks a lineup; the scheduled time locks it only
-- once the desk has gone quiet (src/lib/relay-lock.ts).
--
-- Run BEFORE deploying the code that reads it: the relay routes select this
-- column, so without it they fail.

ALTER TABLE meet_relay_sessions ADD COLUMN IF NOT EXISTS desk_seen_at timestamptz;

-- The clerk confirmed this lineup at check-in on the desk: locked for coaches.
ALTER TABLE relay_online_entries ADD COLUMN IF NOT EXISTS confirmed_at timestamptz;
