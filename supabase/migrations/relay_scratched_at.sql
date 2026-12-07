-- Relay coach portal: a coach can scratch a relay team.
--
-- When the coach scratched this (team, event, letter) on the portal; null
-- while the team is running. The desk reads it from the relay status and sync
-- routes and scratches the team in the meet.
--
-- Run BEFORE deploying the code that reads it: the relay routes select this
-- column, so without it they fail.

ALTER TABLE relay_online_entries ADD COLUMN IF NOT EXISTS scratched_at timestamptz;
