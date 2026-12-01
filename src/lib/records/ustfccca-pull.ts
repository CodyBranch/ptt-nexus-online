/**
 * Pull the USTFCCCA records lists from their public API and apply them.
 *
 * Run by the daily cron and by "Pull now" on the Records page. Each list is
 * read, checked, and applied in its own transaction, so one list failing
 * leaves the others; a list whose records are the same as the last time it
 * was read is not applied again (their API sends no ETag, so this run hashes
 * what it read). Every run is logged in record_pulls.
 *
 * Their terms: free for non-commercial use with credit; PrimeTime has the
 * USTFCCCA's go-ahead (Tom, 2026-11-30). They ask for server-side use and
 * about 600 requests a minute at most; a pull is 15 requests, one at a time.
 */

import { createHash } from 'crypto';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { recordPulls, type RecordPullList } from '@/db/schema';
import { USTFCCCA_API, USTFCCCA_LISTS, USTFCCCA_SUBLIST, type UstfcccaList } from './ustfccca-lists';
import { parseUstfcccaList, importUstfcccaList } from './ustfccca';

const USER_AGENT = 'PTT-Nexus-Online/1.0 (+https://primetime-nexus.com; records sync)';

export interface RecordPullOutcome {
  status: 'ok' | 'partial' | 'failed';
  lists: RecordPullList[];
  error?: string;
}

/**
 * Where server calls go. Their Cloudflare puts a browser check in front of
 * www.ustfccca.org for anything that is not a browser or curl, Node's fetch
 * included; for the rankings feed the USTFCCCA added a rule letting server
 * calls through on web4.ustfccca.org. Once they do the same for the records
 * API, USTFCCCA_RECORDS_API names that address (no trailing slash).
 */
const apiBase = () => process.env.USTFCCCA_RECORDS_API?.replace(/\/+$/, '') || USTFCCCA_API;

/** One list, as JSON. Throws with something a person can read. */
export async function fetchUstfcccaList(list: number, sublist: number, signal?: AbortSignal): Promise<unknown> {
  const res = await fetch(`${apiBase()}/atb-lists/${list}/records?sublist=${sublist}`, {
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    cache: 'no-store',
    signal,
  });
  if (res.headers.get('cf-mitigated') === 'challenge') {
    throw new Error("the USTFCCCA's Cloudflare answered with a browser check; server calls to the records API need to be let through on their side");
  }
  if (!res.ok) throw new Error(`the USTFCCCA answered ${res.status}${res.status === 429 ? ' (too many requests)' : ''}`);
  if (!/json/i.test(res.headers.get('content-type') ?? '')) throw new Error('the USTFCCCA answered with a page, not a list');
  return res.json();
}

/** What a list says, for "has it changed": the records only, not when it was made. */
export function listHash(json: unknown): string {
  const recs = (json as { records?: unknown[] } | null)?.records ?? [];
  return createHash('sha256').update(JSON.stringify(recs)).digest('hex').slice(0, 32);
}

/** The hash each list had the last time it was read and applied (or found unchanged). */
async function lastHashes(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  try {
    const rows = await db.select({ lists: recordPulls.lists }).from(recordPulls)
      .orderBy(desc(recordPulls.startedAt)).limit(40);
    for (const r of rows) {
      for (const l of r.lists ?? []) {
        const k = `${l.list}/${l.sublist}`;
        if (!out.has(k) && l.hash && (l.status === 'applied' || l.status === 'unchanged')) out.set(k, l.hash);
      }
    }
  } catch (e) {
    console.error('[records] could not read the last pulls:', e);
  }
  return out;
}

export interface PullOptions {
  /** Apply every list even if it has not changed (Pull now). */
  force?: boolean;
  /** Stop starting new lists after this long; the rest wait for the next run. */
  budgetMs?: number;
  /** Who made the changes, for the history: the admin's email, or 'USTFCCCA (daily pull)'. */
  changedBy?: string;
  /** Only these lists (tests). */
  lists?: UstfcccaList[];
  /** Instead of fetch (tests). */
  fetchList?: (list: number, sublist: number) => Promise<unknown>;
}

export async function pullUstfcccaRecords(trigger: 'cron' | 'manual', opts: PullOptions = {}): Promise<RecordPullOutcome> {
  const started = Date.now();
  const budget = opts.budgetMs ?? 45_000;
  const changedBy = opts.changedBy ?? 'USTFCCCA (daily pull)';
  const fetchList = opts.fetchList ?? ((list: number, sublist: number) => fetchUstfcccaList(list, sublist, AbortSignal.timeout(20_000)));
  const lists = opts.lists ?? USTFCCCA_LISTS;

  // Written now and finished at the end, so a pull cut short shows as
  // still running rather than leaving no trace.
  let logId: string | null = null;
  try {
    const [row] = await db.insert(recordPulls).values({ trigger, status: 'running' }).returning({ id: recordPulls.id });
    logId = row?.id ?? null;
  } catch (e) {
    console.error('[records] could not log the pull:', e);
  }

  const known = opts.force ? new Map<string, string>() : await lastHashes();
  const done: RecordPullList[] = [];
  for (const l of lists) {
    const base = { list: l.list, sublist: USTFCCCA_SUBLIST, label: l.label, season: l.season };
    if (Date.now() - started > budget) { done.push({ ...base, status: 'later' }); continue; }
    try {
      const json = await fetchList(l.list, USTFCCCA_SUBLIST);
      const hash = listHash(json);
      if (known.get(`${l.list}/${USTFCCCA_SUBLIST}`) === hash) { done.push({ ...base, status: 'unchanged', hash }); continue; }
      const parsed = parseUstfcccaList(json);
      if (parsed.list !== l.list || parsed.sublist !== USTFCCCA_SUBLIST) {
        throw new Error(`asked for list ${l.list}/${USTFCCCA_SUBLIST}, got ${parsed.list}/${parsed.sublist}`);
      }
      if (parsed.season && parsed.season !== l.season) throw new Error(`expected the ${l.season} list, got ${parsed.season}`);
      const o = await db.transaction((tx) => importUstfcccaList(tx, parsed, changedBy));
      done.push({
        ...base, status: 'applied', hash, setId: o.setId,
        created: o.created, updated: o.updated, removed: o.removed, skipped: o.skipped,
      });
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      console.error(`[records] ${l.label} ${l.season} (list ${l.list}):`, error);
      done.push({ ...base, status: 'failed', error });
    }
  }

  const failed = done.filter((d) => d.status === 'failed').length;
  const outcome: RecordPullOutcome = {
    status: failed === 0 ? 'ok' : failed === done.length ? 'failed' : 'partial',
    lists: done,
    error: failed ? `${failed} of ${done.length} lists failed` : undefined,
  };
  try {
    const row = { trigger, status: outcome.status, lists: done, error: outcome.error ?? null, finishedAt: new Date() };
    if (logId) await db.update(recordPulls).set(row).where(eq(recordPulls.id, logId));
    else await db.insert(recordPulls).values(row);
  } catch (e) {
    console.error('[records] could not log the pull:', e);
  }
  return outcome;
}

/** The last few pulls, newest first, for the Records page. */
export async function recentRecordPulls(limit = 5) {
  try {
    return await db.select().from(recordPulls).orderBy(desc(recordPulls.startedAt)).limit(limit);
  } catch {
    // The table not there yet (migration not run): no pulls to show.
    return [];
  }
}
