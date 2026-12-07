import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db/client';
import { meetRelaySessions, teamRelayAccess, relayOnlineEntries } from '@/db/schema';
import { eq, and } from 'drizzle-orm';
import { relayEventLock, RELAY_LOCKED_MESSAGE, RELAY_CONFIRMED_MESSAGE, RELAY_SCRATCHED_MESSAGE } from '@/lib/relay-lock';

interface LegPayload {
  leg: number;
  athleteId: string;
  firstName?: string;
  lastName?: string;
}

// ── POST /api/relay/[meetToken]/[teamToken]/entries ─────────────────────────
// Coach submits (or updates) their relay legs for one event + team letter.
// Upserts: if a row exists for (teamAccessId, eventId, teamLetter), update it; else insert.
// Every save goes to the meet: the desk pulls lineups the coach has saved,
// finalized or not. `finalized` is only the coach saying "done" (a later save
// keeps it). Refused (423) once the event has started, or once the clerk has
// confirmed this team's legs at check-in.
//
// `scratched: true` scratches the relay team (the desk pulls it and scratches
// the team in the meet); `scratched: false` takes the scratch back. Under the
// same locks as a lineup. A scratch leaves the lineup as it is (legs are not
// needed in the request), and a lineup cannot be saved while scratched.

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ meetToken: string; teamToken: string }> }
) {
  try {
    const { meetToken, teamToken } = await params;
    const body = await request.json() as {
      eventId: string;
      eventName?: string;
      teamLetter?: string;
      legs?: LegPayload[];
      finalized?: boolean;
      scratched?: boolean;
    };

    const { eventId, eventName, finalized } = body;
    const scratchChange = typeof body.scratched === 'boolean' ? body.scratched : null;
    const legs: LegPayload[] = Array.isArray(body.legs) ? body.legs : [];
    // Default to 'A' for backward compatibility with older coach page versions
    const teamLetter = body.teamLetter ?? 'A';

    if (!eventId || (scratchChange === null && !Array.isArray(body.legs))) {
      return NextResponse.json({ error: 'eventId and legs[] are required' }, { status: 400 });
    }

    // Resolve session
    const [session] = await db
      .select()
      .from(meetRelaySessions)
      .where(eq(meetRelaySessions.meetToken, meetToken))
      .limit(1);

    if (!session) {
      return NextResponse.json({ error: 'Meet not found' }, { status: 404 });
    }

    // Resolve team access
    const [teamAccess] = await db
      .select()
      .from(teamRelayAccess)
      .where(
        and(
          eq(teamRelayAccess.meetSessionId, session.id),
          eq(teamRelayAccess.teamToken, teamToken)
        )
      )
      .limit(1);

    if (!teamAccess) {
      return NextResponse.json({ error: 'Team access not found' }, { status: 404 });
    }

    // Validate that athlete IDs are in the roster
    const roster = JSON.parse(teamAccess.rosterJson) as { id: string }[];
    const rosterIds = new Set(roster.map((a) => a.id));
    const invalidLegs = legs.filter((l) => l.athleteId && !rosterIds.has(l.athleteId));
    if (invalidLegs.length > 0) {
      return NextResponse.json(
        { error: `Athlete IDs not in roster: ${invalidLegs.map((l) => l.athleteId).join(', ')}` },
        { status: 400 }
      );
    }

    // Validate that this (eventId, teamLetter) combo is in the team's enteredTeams list
    if (teamAccess.enteredTeamsJson) {
      const enteredTeams = JSON.parse(teamAccess.enteredTeamsJson) as Array<{ eventId: string; teamLetter: string }>;
      const allowed = enteredTeams.some(et => et.eventId === eventId && et.teamLetter === teamLetter);
      if (!allowed) {
        return NextResponse.json(
          { error: `Team is not entered in event ${eventId} as ${teamLetter}-team` },
          { status: 403 }
        );
      }
    }

    // Determine event name from session events if not provided
    const events = JSON.parse(session.eventsJson) as Array<{ id: string; name: string; scheduledTime?: string; startedAt?: string | null }>;
    const sessionEvent = events.find((e) => e.id === eventId);
    const resolvedEventName = eventName ?? sessionEvent?.name ?? eventId;

    if (sessionEvent && relayEventLock(sessionEvent, session.deskSeenAt ?? null).locked) {
      return NextResponse.json({ error: RELAY_LOCKED_MESSAGE, locked: true }, { status: 423 });
    }

    // Check for existing entry to decide insert vs. update
    const [existing] = await db
      .select()
      .from(relayOnlineEntries)
      .where(
        and(
          eq(relayOnlineEntries.teamAccessId, teamAccess.id),
          eq(relayOnlineEntries.eventId, eventId),
          eq(relayOnlineEntries.teamLetter, teamLetter)
        )
      )
      .limit(1);

    if (existing?.confirmedAt) {
      return NextResponse.json({ error: RELAY_CONFIRMED_MESSAGE, locked: true, confirmed: true }, { status: 423 });
    }

    const now = new Date();

    if (scratchChange !== null) {
      if (existing) {
        await db
          .update(relayOnlineEntries)
          .set({ scratchedAt: scratchChange ? now : null, updatedAt: now })
          .where(eq(relayOnlineEntries.id, existing.id));
      } else if (scratchChange) {
        // No lineup yet: a row to carry the scratch. Not a lineup the coach saved.
        await db.insert(relayOnlineEntries).values({
          teamAccessId: teamAccess.id,
          meetSessionId: session.id,
          eventId,
          eventName: resolvedEventName,
          teamLetter,
          legsJson: '[]',
          seededByDesktop: true,
          scratchedAt: now,
        });
      }
      return NextResponse.json({ ok: true, scratchedAt: scratchChange ? now.toISOString() : null });
    }

    if (existing?.scratchedAt) {
      return NextResponse.json({ error: RELAY_SCRATCHED_MESSAGE, scratched: true }, { status: 409 });
    }

    // Marked final now, or kept final from before. The desk goes by updatedAt.
    const finalizedAt = finalized || existing?.finalizedAt ? now : undefined;

    if (existing) {
      await db
        .update(relayOnlineEntries)
        .set({
          legsJson: JSON.stringify(legs),
          updatedAt: now,
          seededByDesktop: false, // coach has taken ownership — protect from future TD overwrites
          ...(finalizedAt !== undefined ? { finalizedAt } : {}),
        })
        .where(eq(relayOnlineEntries.id, existing.id));
    } else {
      await db.insert(relayOnlineEntries).values({
        teamAccessId: teamAccess.id,
        meetSessionId: session.id,
        eventId,
        eventName: resolvedEventName,
        teamLetter,
        legsJson: JSON.stringify(legs),
        seededByDesktop: false, // created fresh by the coach
        ...(finalizedAt !== undefined ? { finalizedAt } : {}),
      });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Relay entries submit error:', error);
    return NextResponse.json({ error: 'Failed to submit relay entries' }, { status: 500 });
  }
}
