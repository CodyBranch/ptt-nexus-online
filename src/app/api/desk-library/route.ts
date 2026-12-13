import { NextRequest, NextResponse } from 'next/server';
import { checkRelayAuth } from '@/lib/relay-auth';
import { deskLibrary } from '@/lib/desk-library';

export const dynamic = 'force-dynamic';

/**
 * GET /api/desk-library[?since=<syncTimestamp>]
 *
 * The stock event types and split sets, for a track desk. With `since` equal
 * to the last answer's syncTimestamp and nothing changed since, the answer is
 * { unchanged: true } with empty lists.
 */
export async function GET(request: NextRequest) {
  if (!await checkRelayAuth(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const since = new URL(request.url).searchParams.get('since');
    return NextResponse.json(await deskLibrary(since));
  } catch (error) {
    console.error('Desk library error:', error);
    return NextResponse.json({ error: 'Failed to read the desk library' }, { status: 500 });
  }
}
