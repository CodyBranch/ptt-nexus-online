import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/db/client';
import { meetRelaySessions } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { checkRelayAuth } from '@/lib/relay-auth';

// ── POST /api/relay/[meetToken]/started ─────────────────────────────────────
// The meet desk says a relay event has started (its first heat went In
// Progress or got a result), or that it has not after all (put back to
// Scheduled). From then on coaches can no longer change that event's lineup
// (src/lib/relay-lock.ts). Desk only: same auth as /update.
//
// Body: { eventId: string, started: boolean }
// Returns: { eventId, startedAt: string | null }

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ meetToken: string }> }
) {
  if (!await checkRelayAuth(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { meetToken } = await params;
    const body = await request.json().catch(() => null) as { eventId?: unknown; started?: unknown } | null;
    const eventId = typeof body?.eventId === 'string' ? body.eventId : '';
    if (!eventId || typeof body?.started !== 'boolean') {
      return NextResponse.json({ error: 'eventId and started (true or false) are required' }, { status: 400 });
    }

    const [session] = await db
      .select()
      .from(meetRelaySessions)
      .where(eq(meetRelaySessions.meetToken, meetToken))
      .limit(1);
    if (!session) {
      return NextResponse.json({ error: 'Session not found' }, { status: 404 });
    }

    const events = JSON.parse(session.eventsJson) as Array<{ id: string; startedAt?: string | null }>;
    const ev = events.find((e) => e.id === eventId);
    if (!ev) {
      return NextResponse.json({ error: 'Event not in this relay session' }, { status: 404 });
    }

    // Keep the first time it started; un-marking clears it.
    if (body.started) ev.startedAt = ev.startedAt ?? new Date().toISOString();
    else delete ev.startedAt;

    await db
      .update(meetRelaySessions)
      .set({ eventsJson: JSON.stringify(events), deskSeenAt: new Date() })
      .where(eq(meetRelaySessions.id, session.id));

    return NextResponse.json({ eventId, startedAt: ev.startedAt ?? null });
  } catch (error) {
    console.error('Relay started error:', error);
    return NextResponse.json({ error: 'Failed to update the event' }, { status: 500 });
  }
}
