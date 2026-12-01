/**
 * USTFCCCA all-time records lists (Collegiate, NCAA DI / DII / DIII, NAIA,
 * NJCAA, indoor and outdoor) into watch-only record sets.
 *
 * The lists come from the USTFCCCA's public records API (ustfccca-pull.ts,
 * daily and on "Pull now"); this file reads a list and makes its set say
 * what the list says.
 *
 * One record set per list, found again by the list it came from (kept in its
 * notes), so a pull updates the set rather than making a second. A watch
 * set: desks pull it and never write to it. Every change is a record_history
 * row like any other, so a pull can be put back.
 *
 * Shown anywhere, these are the USTFCCCA's records lists and are attributed
 * to them.
 */

import { and, eq, like, sql } from 'drizzle-orm';
import { recordSets, records } from '@/db/schema';
import {
  validateFields, findByKey, writeRecord, logChange, loadSnapshot, deleteRecordLogged, lowerIsBetter,
  type RecordFields, type RecordSnapshot, type ChangeMeta,
} from '@/lib/record-changes';

export const USTFCCCA_ATTRIBUTION = 'USTFCCCA Records & Lists';

export { USTFCCCA_LISTS, USTFCCCA_SUBLIST, ustfcccaListUrl } from './ustfccca-lists';
import { USTFCCCA_LISTS, ustfcccaListUrl } from './ustfccca-lists';

// ── As the USTFCCCA sends it ─────────────────────────────────────────────────

interface RawRecord {
  event_name: string;
  gender_label: string;
  athlete_name: string | null;
  team_name: string | null;
  mark: string;
  raw_mark: number;
  wind: string | number | null;
  indiv_relay_team: string;
  is_altitude: boolean;
  is_handtimed: boolean;
  is_enroute: boolean;
  is_oversized?: boolean;
  is_windaided?: boolean;
  meet_name: string | null;
  perf_date: string | null;
  meet_location: string | null;
  is_combined_event?: boolean;
}

interface RawList {
  status?: string;
  list_pk: number;
  group_name: string;
  group_abbreviation: string;
  sport_name: string;
  sublist: number;
  sublist_label: string;
  generated_at?: string;
  records: RawRecord[];
}

// ── Their events to the catalog's ───────────────────────────────────────────

/**
 * Their event name -> our catalog id, and the implement or hurdle height for
 * men and women (the college standard; a record carries it so a 42in record
 * never meets a 39in race). Events the catalog does not have are left out
 * and reported.
 */
const EVENTS: Record<string, { code: string; spec?: { M: string; F: string } }> = {
  '55 Meters': { code: '55m' },
  '60 Meters': { code: '60m' },
  '100 Meters': { code: '100m' },
  '200 Meters': { code: '200m' },
  '300 Meters': { code: '300m' },
  '400 Meters': { code: '400m' },
  '500 Meters': { code: '500m' },
  '600 Meters': { code: '600m' },
  '600 Yards': { code: '600y' },
  '800 Meters': { code: '800m' },
  '1000 Meters': { code: '1000m' },
  '1500 Meters': { code: '1500m' },
  'Mile': { code: 'Mile' },
  '1600 Meters': { code: '1600m' },
  '2000 Meters': { code: '2000m' },
  '3000 Meters': { code: '3000m' },
  '3200 Meters': { code: '3200m' },
  'Two Miles': { code: '2Mile' },
  '5000 Meters': { code: '5000m' },
  '10,000 Meters': { code: '10000m' },
  'Steeplechase': { code: '3000mSC', spec: { M: '36in', F: '30in' } },
  '55 Meter Hurdles': { code: '55mH', spec: { M: '42in', F: '33in' } },
  '60 Meter Hurdles': { code: '60mH', spec: { M: '42in', F: '33in' } },
  '100 Meter Hurdles': { code: '100mH', spec: { M: '33in', F: '33in' } },
  '110 Meter Hurdles': { code: '110mH', spec: { M: '42in', F: '42in' } },
  '400 Meter Hurdles': { code: '400mH', spec: { M: '36in', F: '30in' } },
  '4x100 Relay': { code: '4x100' },
  '4x200 Relay': { code: '4x200' },
  '4x400 Relay': { code: '4x400' },
  '4x800 Relay': { code: '4x800' },
  'Distance Medley Relay': { code: 'DMR' },
  'Sprint Medley Relay': { code: 'SMR' },
  '4xMile Relay': { code: '4xMile' },
  'High Jump': { code: 'HJ' },
  'Pole Vault': { code: 'PV' },
  'Long Jump': { code: 'LJ' },
  'Triple Jump': { code: 'TJ' },
  'Shot Put': { code: 'SP', spec: { M: '16lb', F: '4kg' } },
  'Weight Throw': { code: 'WT', spec: { M: '35lb', F: '20lb' } },
  'Discus': { code: 'DT', spec: { M: '2kg', F: '1kg' } },
  'Hammer': { code: 'HT', spec: { M: '16lb', F: '4kg' } },
  'Javelin': { code: 'JT', spec: { M: '800g', F: '600g' } },
  'Pentathlon': { code: 'Pen' },
  'Heptathlon': { code: 'Hep' },
  'Decathlon': { code: 'Dec' },
  '3000m Race Walk': { code: '3000mRW' },
};

export interface UstfcccaRow {
  /** Where it came from, for reporting: "Men 60 Meters". */
  label: string;
  fields: Omit<RecordFields, 'recordSetId'>;
}

export interface ParsedList {
  list: number;
  sublist: number;
  name: string;
  abbreviation: string;
  season: 'indoor' | 'outdoor' | null;
  sublistLabel: string;
  generatedAt: string | null;
  rows: UstfcccaRow[];
  skipped: Array<{ label: string; reason: string }>;
}

const FIELD = new Set(['HJ', 'PV', 'LJ', 'TJ', 'SP', 'WT', 'DT', 'HT', 'JT']);
const COMBINED = new Set(['Pen', 'Hep', 'Dec']);

/**
 * A relay's runners, names only: the lists write some with class and split
 * ("Zach Shinnick (FR) 46.24, ...", "Kirk Douglas (1:49.90), ..."), most without.
 * A nickname in brackets is kept ("Abbigail (Abbi) Hutchinson").
 */
export function relayRunners(raw: string | null | undefined): string | null {
  const names = String(raw ?? '').split(',').map((n) => n
    .replace(/\s+\(?\d{1,2}(:\d{2})?\.\d{1,2}h?\)?\s*$/i, '')
    .replace(/\s*\((FR|SO|JR|SR|GR|RS|5Y|[1-5]Y)\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim()).filter(Boolean);
  return names.length ? names.join(', ') : null;
}

/** A wind reading, or null: blank, or a stray character (some rows send "
"). */
function windOf(w: string | number | null | undefined): number | null {
  if (typeof w === 'number') return Number.isFinite(w) ? Math.round(w * 10) / 10 : null;
  const t = String(w ?? '').trim();
  if (!/^[+-]?\d+(\.\d+)?$/.test(t)) return null;
  return Math.round(Number(t) * 10) / 10;
}

/** A records list as the API answers it, checked and read into rows. */
export function parseUstfcccaList(input: unknown): ParsedList {
  const j = input as Partial<RawList> | null;
  if (!j || typeof j !== 'object' || !Array.isArray(j.records) || typeof j.list_pk !== 'number' || !j.group_name) {
    throw new Error('That is not a USTFCCCA records list (no list, group or records in it)');
  }
  if (j.status && j.status !== 'success') throw new Error(`The list says "${j.status}", not success`);
  const sport = String(j.sport_name ?? '');
  const season = /indoor/i.test(sport) ? 'indoor' : /outdoor/i.test(sport) ? 'outdoor' : null;
  const rows: UstfcccaRow[] = [];
  const skipped: ParsedList['skipped'] = [];
  for (const r of j.records) {
    const gender = r.gender_label === 'Men' ? 'M' : r.gender_label === 'Women' ? 'F' : null;
    const label = `${r.gender_label ?? '?'} ${r.event_name}`;
    const ev = EVENTS[r.event_name];
    if (!gender) { skipped.push({ label, reason: `gender "${r.gender_label}"` }); continue; }
    if (!ev) { skipped.push({ label, reason: 'not in the Nexus event catalog' }); continue; }
    const raw = Number(r.raw_mark);
    if (!Number.isFinite(raw) || raw <= 0) { skipped.push({ label, reason: `no mark ("${r.mark}")` }); continue; }
    const relay = r.indiv_relay_team !== 'I';
    const combined = COMBINED.has(ev.code);
    const mark = FIELD.has(ev.code) ? `${raw.toFixed(2)}m`
      : combined ? String(Math.round(raw))
        : String(r.mark ?? '').replace(/h$/i, '').trim() || String(raw);
    const notes = [
      relay ? relayRunners(r.athlete_name) : null,
      r.is_enroute ? 'en route' : null,
      r.is_oversized ? 'oversized track' : null,
      r.is_windaided ? 'wind-aided' : null,
    ].filter(Boolean).join(' · ') || null;
    rows.push({
      label,
      fields: {
        eventCode: ev.code,
        gender,
        level: 'college',
        eventSpec: ev.spec ? ev.spec[gender] : null,
        mark,
        markSortable: raw,
        athleteName: relay ? (r.team_name ?? null) : (r.athlete_name ?? null),
        teamName: r.team_name ?? null,
        meetName: r.meet_name ?? null,
        recordDate: r.perf_date && /^\d{4}-\d{2}-\d{2}$/.test(r.perf_date) ? r.perf_date : null,
        location: r.meet_location ?? null,
        // Indoors there is no wind to keep (their indoor rows carry "0" or
        // blanks); a combined event's score has none of its own.
        wind: season === 'outdoor' && !combined ? windOf(r.wind) : null,
        autoTimed: !r.is_handtimed,
        altitudeAdjusted: !!r.is_altitude,
        notes,
        source: 'ustfccca',
      },
    });
  }
  return {
    list: j.list_pk,
    sublist: typeof j.sublist === 'number' ? j.sublist : 1,
    name: `${j.group_name}${season ? ` ${season === 'indoor' ? 'Indoor' : 'Outdoor'}` : ''} Records`,
    abbreviation: String(j.group_abbreviation || j.group_name).slice(0, 12),
    season,
    sublistLabel: String(j.sublist_label ?? ''),
    generatedAt: j.generated_at ?? null,
    rows,
    skipped,
  };
}

// ── Into a record set ────────────────────────────────────────────────────────

/** The notes marker that finds a list's set again. */
const marker = (list: number, sublist: number) => `[ustfccca:${list}/${sublist}]`;
/** Any sublist of the list: a set loaded from another sublist is the same set. */
const listMarker = (list: number) => `[ustfccca:${list}/`;

export interface ImportOutcome {
  setId: string;
  setName: string;
  createdSet: boolean;
  created: number;
  updated: number;
  unchanged: number;
  removed: number;
  skipped: Array<{ label: string; reason: string }>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the Drizzle transaction type, as record-changes takes it
type Tx = any;

const SAME_KEYS: Array<keyof RecordSnapshot & keyof RecordFields> = [
  'mark', 'markSortable', 'athleteName', 'teamName', 'meetName', 'recordDate', 'location', 'wind', 'autoTimed', 'altitudeAdjusted', 'notes',
];
function same(a: RecordSnapshot, f: RecordFields): boolean {
  return SAME_KEYS.every((k) => {
    const x = (a as unknown as Record<string, unknown>)[k] ?? null;
    const y = (f as unknown as Record<string, unknown>)[k] ?? null;
    return typeof x === 'number' && typeof y === 'number' ? Math.abs(x - y) < 1e-9 : x === y;
  });
}

/**
 * Makes the list's set say exactly what the list says: its records created,
 * changed or removed, each change in the history. Ties are co-holders, in the
 * list's order. Runs inside the caller's transaction.
 */
/**
 * Who a list's set is for, as the desk's eligibility rules: the Collegiate
 * list any college athlete; a division's list only athletes of teams linked
 * to a school in that division (the desk's teams.college_division).
 */
export function ustfcccaRules(list: number): Array<{ type: string; value: string | boolean }> {
  const div = USTFCCCA_LISTS.find((l) => l.list === list)?.division;
  return div ? [{ type: 'college_division', value: div }] : [{ type: 'is_collegiate', value: true }];
}

/**
 * A list that comes back with fewer than half the records its set has is
 * not applied: an answer cut short would otherwise delete the rest. Records
 * leave a list one or two at a time.
 */
const SHRINK_GUARD_MIN = 10;

export async function importUstfcccaList(tx: Tx, parsed: ParsedList, changedBy: string): Promise<ImportOutcome> {
  const meta: ChangeMeta = { changedBy, source: 'ustfccca_import' };
  const mark = marker(parsed.list, parsed.sublist);
  const notes = `${USTFCCCA_ATTRIBUTION}: ${parsed.sublistLabel || 'list'} ${mark} ${ustfcccaListUrl(parsed.list, parsed.sublist)}`;

  let [set] = await tx.select().from(recordSets)
    .where(and(like(recordSets.notes, `%${listMarker(parsed.list)}%`), eq(recordSets.isActive, true))).limit(1);
  if (set) {
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(records).where(eq(records.recordSetId, set.id));
    if (n >= SHRINK_GUARD_MIN && parsed.rows.length < n / 2) {
      throw new Error(`${parsed.name}: the list came back with ${parsed.rows.length} records and the set has ${n}; not applied`);
    }
  }
  let createdSet = false;
  if (!set) {
    [set] = await tx.insert(recordSets).values({
      name: parsed.name, abbreviation: parsed.abbreviation, scope: 'collegiate', season: parsed.season,
      breakPolicy: 'watch', isPublic: true, eligibilityRules: ustfcccaRules(parsed.list), notes,
    }).returning();
    createdSet = true;
  } else {
    await tx.update(recordSets).set({ name: parsed.name, abbreviation: parsed.abbreviation, season: parsed.season, breakPolicy: 'watch', eligibilityRules: ustfcccaRules(parsed.list), notes, updatedAt: new Date() })
      .where(eq(recordSets.id, set.id));
  }

  const out: ImportOutcome = { setId: set.id, setName: parsed.name, createdSet, created: 0, updated: 0, unchanged: 0, removed: 0, skipped: [...parsed.skipped] };
  const known = new Map<string, boolean>();
  const keep = new Set<string>();
  const holders = new Map<string, number>();

  for (const row of parsed.rows) {
    if (!known.has(row.fields.eventCode)) known.set(row.fields.eventCode, (await lowerIsBetter(tx, row.fields.eventCode)) != null);
    if (!known.get(row.fields.eventCode)) { out.skipped.push({ label: row.label, reason: `event ${row.fields.eventCode} is not in Nexus Online's catalog` }); continue; }
    const k = `${row.fields.eventCode}|${row.fields.gender}|${row.fields.eventSpec ?? ''}`;
    const holderNo = (holders.get(k) ?? 0) + 1;
    holders.set(k, holderNo);
    const f: RecordFields = { ...row.fields, recordSetId: set.id, holderNo };
    const bad = await validateFields(tx, f);
    if (bad) { out.skipped.push({ label: row.label, reason: bad }); continue; }
    const existing = await findByKey(tx, { recordSetId: set.id, eventCode: f.eventCode, gender: f.gender, level: f.level, eventSpec: f.eventSpec, holderNo });
    if (existing) {
      keep.add(existing.id);
      if (same(existing, f)) { out.unchanged++; continue; }
      const after = await writeRecord(tx, existing.id, f, existing.revision);
      await logChange(tx, existing.markSortable !== f.markSortable ? 'broken' : 'edited', existing, after, meta);
      out.updated++;
    } else {
      const after = await writeRecord(tx, null, f);
      keep.add(after.id);
      await logChange(tx, 'created', null, after, meta);
      out.created++;
    }
  }

  // What the list no longer has: a record superseded, a tie broken.
  const now = await tx.select({ id: records.id }).from(records).where(eq(records.recordSetId, set.id));
  for (const r of now as Array<{ id: string }>) {
    if (keep.has(r.id)) continue;
    const snap = await loadSnapshot(tx, r.id);
    if (!snap) continue;
    await deleteRecordLogged(tx, r.id, meta);
    out.removed++;
  }
  return out;
}
