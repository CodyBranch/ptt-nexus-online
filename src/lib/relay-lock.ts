/**
 * When a coach can no longer change a relay lineup: once the event has
 * started. Finalizing does not lock it; a coach can edit and finalize again
 * until then.
 *
 * "Started" comes from the meet desk: it marks an event started when its
 * first heat goes In Progress or gets a result (and un-marks it if that is
 * undone). The scheduled time only counts as a backstop when the desk has
 * gone quiet: a desk that is connected checks in every 30 seconds, and while
 * it does, a meet running behind or a weather delay never locks a lineup
 * early. If the desk has not been heard from for DESK_QUIET_MS and the
 * scheduled time has passed, the event locks.
 *
 * One team's lineup also locks when the clerk confirms its legs at check-in
 * (relay_online_entries.confirmed_at, set by the desk); the rest of the event
 * stays open.
 */

export const DESK_QUIET_MS = 10 * 60_000;

export interface LockableRelayEvent {
  id: string;
  scheduledTime?: string | null;
  /** Set by the desk (POST /api/relay/[meetToken]/started). */
  startedAt?: string | null;
}

export type RelayLockReason = 'started' | 'scheduled';

export function relayEventLock(
  ev: LockableRelayEvent,
  deskSeenAt: Date | null,
  now: Date = new Date(),
): { locked: boolean; reason: RelayLockReason | null } {
  if (ev.startedAt) return { locked: true, reason: 'started' };
  const scheduled = ev.scheduledTime ? new Date(ev.scheduledTime) : null;
  if (scheduled && !Number.isNaN(scheduled.getTime()) && scheduled <= now) {
    const deskQuiet = !deskSeenAt || now.getTime() - deskSeenAt.getTime() > DESK_QUIET_MS;
    if (deskQuiet) return { locked: true, reason: 'scheduled' };
  }
  return { locked: false, reason: null };
}

export const RELAY_LOCKED_MESSAGE = 'This event has started, so the lineup is locked. Contact the meet director to make a change.';
export const RELAY_CONFIRMED_MESSAGE = 'This lineup was confirmed at check-in, so it is locked. Contact the meet director to make a change.';
export const RELAY_SCRATCHED_MESSAGE = 'This relay team is scratched. Undo the scratch to change its lineup.';
