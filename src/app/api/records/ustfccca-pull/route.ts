import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { pullUstfcccaRecords } from '@/lib/records/ustfccca-pull';

/**
 * The daily pull of the USTFCCCA records lists, run by Vercel Cron.
 *
 * Vercel sends `Authorization: Bearer <CRON_SECRET>`. Without CRON_SECRET set
 * this refuses everyone. "Pull now" on the Records page is a server action and
 * does not come through here.
 */
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const got = Buffer.from(request.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function GET(request: NextRequest) {
  if (!authorized(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const outcome = await pullUstfcccaRecords('cron');
  return NextResponse.json(outcome, { status: outcome.status === 'failed' ? 502 : 200 });
}
