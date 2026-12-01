import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db/client';
import { meetRelaySessions, teamRelayAccess, relayOnlineEntries } from '@/db/schema';
import { eq, and } from 'drizzle-orm';
import { checkRelayAuth } from '@/lib/relay-auth';

// ── POST /api/relay/[meetToken]/confirmed ───────────────────────────────────
// The meet desk says the clerk confirmed a relay team's legs at check-in (or
// undid it). Confirmed: the lineup becomes the desk's (legs replaced) and is
// locked for the coach; undone: unlocked (the legs stay). A later change at
// the desk to a confirmed team is sent again the same way. Desk only.
//
// Body: { eventId, teamId (the desk's team id), teamLetter, confirmed: boolean,
//         legs?: [{ leg, athleteId, firstName, lastName }] }   (legs with confirmed: true)
// Returns: { eventId, teamId, teamLetter, confirmedAt: string | null }

interface LegPayload { leg: number; athleteId: string; firstName?: string; lastName?: string }

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ meetToken: string }> }
) {
  if (!await checkRelayAuth(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { meetToken } = await params;
    const body = await request.json().catch(() => null) as {
      eventId?: unknown; teamId?: unknown; teamLetter?: unknown; confirmed?: unknown; legs?: unknown;
    } | null;
    const eventId = typeof body?.eventId === 'string' ? body.eventId : '';
    const teamId = typeof body?.teamId === 'string' ? body.teamId : '';
    const teamLetter = typeof body?.teamLetter === 'string' && body.teamLetter ? body.teamLetter : 'A';
    if (!eventId || !teamId || typeof body?.confirmed !== 'boolean') {
      return NextResponse.json({ error: 'eventId, teamId and confirmed (true or false) are required' }, { status: 400 });
    }
    const legs = Array.isArray(body.legs)
      ? (body.legs as LegPayload[]).filter((l) => l && Number.isInteger(l.leg) && typeof l.athleteId === 'string' && l.athleteId)
      : null;

    const [session] = await db.select().from(meetRelaySessions).where(eq(meetRelaySessions.meetToken, meetToken)).limit(1);
    if (!session) return NextResponse.json({ error: 'Session not found' }, { status: 404 });

    const [access] = await db.select().from(teamRelayAccess)
      .where(and(eq(teamRelayAccess.meetSessionId, session.id), eq(teamRelayAccess.teamId, teamId))).limit(1);
    if (!access) return NextResponse.json({ error: 'Team not in this relay session' }, { status: 404 });

    const [existing] = await db.select().from(relayOnlineEntries)
      .where(and(
        eq(relayOnlineEntries.teamAccessId, access.id),
        eq(relayOnlineEntries.eventId, eventId),
        eq(relayOnlineEntries.teamLetter, teamLetter),
      )).limit(1);

    const now = new Date();
    const confirmedAt = body.confirmed ? now : null;
    if (existing) {
      await db.update(relayOnlineEntries)
        .set({
          confirmedAt,
          // The desk's lineup now: not pulled back as a coach's save.
          ...(body.confirmed && legs ? { legsJson: JSON.stringify(legs), updatedAt: now, seededByDesktop: true } : {}),
        })
        .where(eq(relayOnlineEntries.id, existing.id));
    } else if (body.confirmed) {
      const events = JSON.parse(session.eventsJson) as Array<{ id: string; name: string }>;
      await db.insert(relayOnlineEntries).values({
        teamAccessId: access.id,
        meetSessionId: session.id,
        eventId,
        eventName: events.find((e) => e.id === eventId)?.name ?? eventId,
        teamLetter,
        legsJson: JSON.stringify(legs ?? []),
        // The desk's lineup, not the coach's: the desk does not pull it back.
        seededByDesktop: true,
        confirmedAt,
      });
    }

    await db.update(meetRelaySessions).set({ deskSeenAt: now }).where(eq(meetRelaySessions.id, session.id));
    return NextResponse.json({ eventId, teamId, teamLetter, confirmedAt: confirmedAt?.toISOString() ?? null });
  } catch (error) {
    console.error('Relay confirmed error:', error);
    return NextResponse.json({ error: 'Failed to update the lineup' }, { status: 500 });
  }
}
