import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db/client';
import { meetRelaySessions, teamRelayAccess, relayOnlineEntries } from '@/db/schema';
import { eq, and } from 'drizzle-orm';
import { checkRelayAuth } from '@/lib/relay-auth';

// ── GET /api/relay/[meetToken]/sync?eventId=... ─────────────────────────────
// Desktop pulls all coach-submitted relay entries for a meet (optionally filtered
// to one event). Returns data needed to apply legs to local relay_team_members.

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ meetToken: string }> }
) {
  if (!await checkRelayAuth(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { meetToken } = await params;
    const { searchParams } = new URL(request.url);
    const eventIdFilter = searchParams.get('eventId');

    // Resolve session
    const [session] = await db
      .select()
      .from(meetRelaySessions)
      .where(eq(meetRelaySessions.meetToken, meetToken))
      .limit(1);

    if (!session) {
      return NextResponse.json({ error: 'Meet session not found' }, { status: 404 });
    }

    // Fetch all team access rows for this session
    const teams = await db
      .select()
      .from(teamRelayAccess)
      .where(eq(teamRelayAccess.meetSessionId, session.id));

    const teamMap = new Map(teams.map((t) => [t.id, t]));

    // Fetch entries — optionally filtered by eventId
    const conditions = [eq(relayOnlineEntries.meetSessionId, session.id)];
    if (eventIdFilter) {
      conditions.push(eq(relayOnlineEntries.eventId, eventIdFilter));
    }

    const entries = await db
      .select()
      .from(relayOnlineEntries)
      .where(and(...conditions));

    // Group by eventId → teams (one entry per teamAccessId + teamLetter)
    const eventMap = new Map<string, {
      eventId: string;
      eventName: string;
      teams: Array<{
        teamId: string | null;
        teamName: string;
        teamLetter: string;
        legs: unknown;
        updatedAt: Date | null;
        finalizedAt: string | null;
        coachSaved: boolean;
        confirmedAt: string | null;
        scratchedAt: string | null;
      }>;
    }>();

    for (const entry of entries) {
      const team = teamMap.get(entry.teamAccessId);
      const key = entry.eventId;
      if (!eventMap.has(key)) {
        eventMap.set(key, { eventId: entry.eventId, eventName: entry.eventName, teams: [] });
      }
      eventMap.get(key)!.teams.push({
        teamId: team?.teamId ?? null,
        teamName: team?.teamName ?? 'Unknown',
        teamLetter: entry.teamLetter,
        legs: JSON.parse(entry.legsJson),
        updatedAt: entry.updatedAt,
        finalizedAt: entry.finalizedAt?.toISOString() ?? null,
        coachSaved: !entry.seededByDesktop,
        confirmedAt: entry.confirmedAt?.toISOString() ?? null,
        scratchedAt: entry.scratchedAt?.toISOString() ?? null,
      });
    }

    return NextResponse.json({
      meetToken,
      meetName: session.meetName,
      events: Array.from(eventMap.values()),
    });
  } catch (error) {
    console.error('Relay sync error:', error);
    return NextResponse.json({ error: 'Failed to sync relay entries' }, { status: 500 });
  }
}
