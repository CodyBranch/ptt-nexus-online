/**
 * A record book typed up as a file (CSV or tab separated), read into rows, and
 * what bringing them into a set would do. Pure: no database, so it is tested
 * as it stands (the Records page previews with it, then applies the same plan).
 *
 * Columns, by their heading in any order: Gender, Event, Athlete (or Holder,
 * Name), School (or Team), Mark, Date, Meet, Wind, Notes. With no heading
 * row: Gender, Event, Athlete, School, Mark, Date, Notes.
 */

export interface FileRow {
  line: number;
  gender: 'M' | 'F';
  eventCode: string;
  eventLabel: string;
  athleteName: string | null;
  teamName: string | null;
  mark: string;
  markSortable: number;
  recordDate: string | null;
  meetName: string | null;
  wind: number | null;
  notes: string | null;
}

export interface FileProblem { line: number; text: string; why: string }

// ── Cells ─────────────────────────────────────────────────────────────────

/** One line of a CSV (quotes, doubled quotes) or of a tab separated file. */
export function splitLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"' && (i + 1 === line.length || line[i + 1] === sep)) quoted = false;
      else cur += c;
    } else if (c === '"' && cur === '') quoted = true;
    else if (c === sep) { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}

export function genderOf(raw: string): 'M' | 'F' | null {
  const g = raw.trim().toLowerCase();
  if (/^(m|men|mens|men's|male|boys?|boy's|boys')$/.test(g)) return 'M';
  if (/^(f|w|women|womens|women's|female|girls?|girl's|girls')$/.test(g)) return 'F';
  return null;
}

/** An event as record books name it -> the catalog's id ("60m Hurdles" -> 60mH). Null: not one this reads. */
export function eventCodeOf(raw: string): string | null {
  const s = raw.trim().toLowerCase().replace(/[.’']/g, '').replace(/\b(mens?|womens?|boys?|girls?)\b/g, '').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const num = (x: string) => x.replace(/,/g, '');
  if (/^(dmr|distance medley( relay)?)$/.test(s)) return 'DMR';
  if (/^(smr|sprint medley( relay)?)$/.test(s)) return 'SMR';
  let m = s.match(/^4 ?x ?(mile|\d+)( ?m| meters?)?( relay)?$/);
  if (m) return m[1] === 'mile' ? '4xMile' : `4x${m[1]}`;
  m = s.match(/^(\d[\d,]*) ?(m|meters?|metres?)? ?(steeple(chase)?|sc)$/);
  if (m) return `${num(m[1])}mSC`;
  if (/^steeple(chase)?$/.test(s)) return '3000mSC';
  m = s.match(/^(\d+) ?(m|meters?|metres?)? ?(h|hh|ih|lh|hurdles?)$/);
  if (m) return `${m[1]}mH`;
  if (/^(1 )?mile( run)?$/.test(s)) return 'Mile';
  if (/^(2|two) miles?( run)?$/.test(s)) return '2Mile';
  m = s.match(/^(\d+) ?(y|yd|yds|yards?)( dash| run)?$/);
  if (m) return `${m[1]}y`;
  m = s.match(/^(\d[\d,]*) ?(m|meters?|metres?)?( dash| run)?$/);
  if (m) return `${num(m[1])}m`;
  const field: Array<[RegExp, string]> = [
    [/^(hj|high jump)$/, 'HJ'], [/^(pv|pole vault)$/, 'PV'], [/^(lj|long jump)$/, 'LJ'], [/^(tj|triple jump)$/, 'TJ'],
    [/^(sp|shot|shot put)$/, 'SP'], [/^(wt|weight|weight throw)$/, 'WT'], [/^(dt|discus( throw)?)$/, 'DT'],
    [/^(ht|hammer( throw)?)$/, 'HT'], [/^(jt|javelin( throw)?)$/, 'JT'],
    [/^(pen|pent|pentathlon)$/, 'Pen'], [/^(hep|hept|heptathlon)$/, 'Hep'], [/^(dec|decathlon)$/, 'Dec'],
  ];
  return field.find(([re]) => re.test(s))?.[1] ?? null;
}

/**
 * A mark as record books print it, down to the one mark kept and what it
 * sorts by: "2.33m/7'-7.75\"" keeps the metric one, "6,415 points" is 6415,
 * "1:45.19" is 105.19 seconds, "21-06.25" (feet-inches alone) is its metres.
 */
export function markOf(raw: string): { mark: string; markSortable: number } | null {
  let s = raw.trim();
  if (!s) return null;
  const pts = s.match(/^(\d{1,2}),?(\d{3})\s*(?:points?|pts?)\.?$/i) ?? s.match(/^(\d{1,2}),(\d{3})$/);
  if (pts) return { mark: pts[1] + pts[2], markSortable: Number(pts[1] + pts[2]) };
  const both = s.match(/^(.+?)\s*(?:\/|\()\s*(.+?)\)?$/);
  if (both) {
    const metric = [both[1], both[2]].map((x) => x.trim()).find((x) => /^\d+(\.\d+)?\s*m$/i.test(x));
    if (metric) s = metric.replace(/\s+/g, '');
  }
  const metres = s.match(/^(\d+(?:\.\d+)?)\s*m$/i);
  if (metres) return { mark: `${metres[1]}m`, markSortable: Number(metres[1]) };
  const feet = s.match(/^(\d+)\s*(?:-|'|ft)\s*(\d+(?:\.\d+)?)\s*(?:"|in)?$/i);
  if (feet && Number(feet[2]) < 12) return { mark: s, markSortable: Math.round((Number(feet[1]) * 12 + Number(feet[2])) * 0.0254 * 1000) / 1000 };
  const t = s.replace(/s$/i, '');
  if (/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(t)) {
    const v = t.split(':').map(Number).reduce((a, n) => a * 60 + n, 0);
    return v > 0 ? { mark: t, markSortable: v } : null;
  }
  return null;
}

/** "1/27/18", "1/27/2018", "2018-01-27" -> 2018-01-27. Null: empty or not a date. */
export function dateOf(raw: string): string | null {
  const s = raw.trim();
  // Just a year: all many record books give.
  if (/^(19|20)\d{2}$/.test(s)) return s;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!m) return null;
  const y = m[3].length === 4 ? Number(m[3]) : Number(m[3]) + (Number(m[3]) <= 39 ? 2000 : 1900);
  if (Number(m[1]) < 1 || Number(m[1]) > 12 || Number(m[2]) < 1 || Number(m[2]) > 31) return null;
  return `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

// ── The file ──────────────────────────────────────────────────────────────

const HEADINGS: Array<[RegExp, string]> = [
  [/^(gender|sex)$/, 'gender'], [/^event/, 'event'], [/^(athlete|holder|name|athletes?\/?relay|relay)/, 'athlete'],
  [/^(school|team|affiliation|club)/, 'team'], [/^(mark|time|performance|result)/, 'mark'], [/^date/, 'date'],
  [/^(meet|competition)/, 'meet'], [/^wind/, 'wind'], [/^(notes?|comments?)/, 'notes'],
];
const DEFAULT_ORDER = ['gender', 'event', 'athlete', 'team', 'mark', 'date', 'notes'];

/** `knownCodes`: the catalog's event codes, when given, so an event it does not have is said so. */
export function parseRecordsFile(text: string, knownCodes?: Set<string>): { rows: FileRow[]; problems: FileProblem[]; columns: string[] } {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  const first = lines.find((l) => l.trim()) ?? '';
  const sep = first.includes('\t') ? '\t' : first.includes(';') && !first.includes(',') ? ';' : ',';
  const head = splitLine(first, sep).map((h) => HEADINGS.find(([re]) => re.test(h.toLowerCase()))?.[1] ?? null);
  const hasHeading = head.filter(Boolean).length >= 3 && head.includes('event') && head.includes('mark');
  const cols = hasHeading ? head : DEFAULT_ORDER;
  const rows: FileRow[] = [];
  const problems: FileProblem[] = [];
  let seenFirst = false;
  lines.forEach((raw, i) => {
    if (!raw.trim()) return;
    if (!seenFirst) { seenFirst = true; if (hasHeading) return; }
    const cells = splitLine(raw, sep);
    const get = (k: string) => { const at = cols.indexOf(k); return at >= 0 ? (cells[at] ?? '').trim() : ''; };
    const bad = (why: string) => problems.push({ line: i + 1, text: raw.trim().slice(0, 120), why });
    const gender = genderOf(get('gender'));
    if (!gender) return bad(`gender "${get('gender')}" is not M or F`);
    const eventCode = eventCodeOf(get('event'));
    if (!eventCode) return bad(`event "${get('event')}" is not one this reads`);
    if (knownCodes && !knownCodes.has(eventCode)) return bad(`Nexus Online has no event ${eventCode} ("${get('event')}")`);
    const mark = markOf(get('mark'));
    if (!mark) return bad(`"${get('mark')}" is not a mark`);
    const dateText = get('date');
    const recordDate = dateText ? dateOf(dateText) : null;
    if (dateText && !recordDate) return bad(`"${dateText}" is not a date`);
    const windText = get('wind');
    rows.push({
      line: i + 1, gender, eventCode, eventLabel: get('event'), athleteName: get('athlete') || null, teamName: get('team') || null,
      mark: mark.mark, markSortable: mark.markSortable, recordDate, meetName: get('meet') || null,
      wind: windText && Number.isFinite(Number(windText)) ? Number(windText) : null, notes: get('notes') || null,
    });
  });
  return { rows, problems, columns: cols.filter((c): c is string => !!c) };
}

// ── What bringing it in would do ──────────────────────────────────────────

export interface Holder {
  id: string; eventCode: string; gender: string; holderNo: number; mark: string; markSortable: number;
  athleteName: string | null; recordDate: string | null;
  teamName?: string | null; meetName?: string | null; wind?: number | null; notes?: string | null;
}

/** How a second import treats the details: which columns the file has, and whether a blank cell empties the field. */
export interface ImportDetail { columns?: string[]; clearBlank?: boolean }

/** The details a row would change on the line there: the file's value where it has one; a blank cell only with `clearBlank`. */
export interface RowChanges { teamName?: string | null; meetName?: string | null; wind?: number | null; notes?: string | null; recordDate?: string | null }

const FIELD_LABEL: Record<keyof RowChanges, string> = { recordDate: 'date', teamName: 'team', meetName: 'meet', wind: 'wind', notes: 'notes' };
const FIELD_COLUMN: Record<keyof RowChanges, string> = { recordDate: 'date', teamName: 'team', meetName: 'meet', wind: 'wind', notes: 'notes' };

export function rowChanges(h: Holder, r: FileRow, detail: ImportDetail = {}): RowChanges {
  const out: RowChanges = {};
  const take = <K extends keyof RowChanges>(k: K, fileValue: RowChanges[K], there: RowChanges[K] | undefined) => {
    // `there` undefined: the caller did not load this field, so it is not compared.
    if (there === undefined) return;
    const blank = fileValue == null || fileValue === '';
    if (blank) {
      if (detail.clearBlank && (detail.columns ?? []).includes(FIELD_COLUMN[k]) && there != null && there !== '') out[k] = null as RowChanges[K];
      return;
    }
    const eq = typeof fileValue === 'number' ? there != null && Math.abs(Number(there) - fileValue) < 1e-9 : there === fileValue;
    if (!eq) out[k] = fileValue;
  };
  take('recordDate', r.recordDate, h.recordDate ?? null);
  take('teamName', r.teamName, h.teamName);
  take('meetName', r.meetName, h.meetName);
  take('wind', r.wind, h.wind);
  take('notes', r.notes, h.notes);
  return out;
}

/** The same day, or a year and a day in that year (a record book's "2004" and the full date found later). */
const sameDate = (a: string | null, b: string | null) => (a ?? null) === (b ?? null)
  || (!!a && !!b && (a.length === 4 || b.length === 4) && a.slice(0, 4) === b.slice(0, 4));

export type ImportOp =
  | { kind: 'create'; row: FileRow; holderNo: number; note: string }
  | { kind: 'update'; row: FileRow; id: string; note: string; changes: RowChanges }
  | { kind: 'same'; row: FileRow; id: string }
  | { kind: 'delete'; id: string; holder: Holder; note: string }
  | { kind: 'keep'; row: FileRow; note: string };

const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const nameKey = (s: string | null) => (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * `existing`: the set's holders with no course, level or race (a record book's
 * own lines). Per event and gender:
 * - the same athlete on the same date (or the athlete's only line): that line is updated,
 *   its mark and whichever of date, team, meet, wind and notes the file gives differently
 *   (a blank cell leaves the field alone, unless `detail.clearBlank`);
 * - the same athlete, same mark, another date: a line of its own (the same bar cleared twice);
 * - another athlete level with the holders there (or with the file's other rows): a co-holder;
 * - a mark that disagrees with the record there: left alone, unless `replace`,
 *   which takes the file as the record (the holders the file does not name go).
 */
export function planImport(existing: Holder[], rows: FileRow[], replace: boolean, detail: ImportDetail = {}): ImportOp[] {
  const ops: ImportOp[] = [];
  const groups = new Map<string, FileRow[]>();
  for (const r of rows) { const k = `${r.gender}|${r.eventCode}`; groups.set(k, [...(groups.get(k) ?? []), r]); }
  for (const [k, fileRows] of groups) {
    const [gender, eventCode] = k.split('|');
    let there = existing.filter((h) => h.gender === gender && h.eventCode === eventCode).sort((a, b) => a.holderNo - b.holderNo);
    const used = new Set<string>();
    let nextNo = there.reduce((n, h) => Math.max(n, h.holderNo), 0) + 1;
    // The record the file gives for this event: its rows are level with each other, or the best of them is not known here; take the first row's mark.
    const fileMark = fileRows[0].markSortable;
    const disagrees = there.length > 0 && !there.some((h) => same(h.markSortable, fileMark));
    if (disagrees && !replace) {
      const mine = (r: FileRow) => there.find((h) => nameKey(h.athleteName) && nameKey(h.athleteName) === nameKey(r.athleteName));
      for (const r of fileRows) {
        const h = mine(r);
        // The holder's own line, corrected (a mark or date typed wrong) is still an update.
        if (h && there.length === 1 && fileRows.length === 1) { ops.push({ kind: 'update', row: r, id: h.id, note: `${h.mark} becomes ${r.mark}`, changes: rowChanges(h, r, detail) }); used.add(h.id); }
        else ops.push({ kind: 'keep', row: r, note: `the set has ${there[0].athleteName ?? 'a record'} at ${there[0].mark}; tick "the file is the record" to replace it` });
      }
      continue;
    }
    if (disagrees && replace) {
      const named = new Set(fileRows.map((r) => nameKey(r.athleteName)).filter(Boolean));
      for (const h of there) if (!named.has(nameKey(h.athleteName))) ops.push({ kind: 'delete', id: h.id, holder: h, note: `${h.athleteName ?? 'The record'} at ${h.mark} is replaced by the file's ${fileRows[0].mark}` });
      there = there.filter((h) => named.has(nameKey(h.athleteName)));
      // Holder numbers start again from the lines that stay.
      nextNo = there.reduce((n, h) => Math.max(n, h.holderNo), 0) + 1;
    }
    for (const r of fileRows) {
      // A line with no name (a relay the book gives only the school for) is found by its school.
      const mine = nameKey(r.athleteName)
        ? there.filter((h) => nameKey(h.athleteName) === nameKey(r.athleteName))
        : there.filter((h) => !nameKey(h.athleteName) && (h.teamName === undefined || nameKey(h.teamName ?? null) === nameKey(r.teamName)));
      const sameDay = mine.find((h) => !used.has(h.id) && (h.recordDate ?? null) === r.recordDate) ?? mine.find((h) => !used.has(h.id) && sameDate(h.recordDate, r.recordDate));
      const anotherDay = !sameDay && !!r.recordDate && mine.length > 0 && mine.every((h) => !!h.recordDate) && mine.some((h) => same(h.markSortable, r.markSortable));
      const target = anotherDay ? undefined : sameDay ?? mine.find((h) => !used.has(h.id));
      if (target) {
        used.add(target.id);
        const changes = rowChanges(target, r, detail);
        const markChanged = !same(target.markSortable, r.markSortable) || target.mark !== r.mark;
        const names = (Object.keys(changes) as Array<keyof RowChanges>).map((k) => (changes[k] == null ? `${FIELD_LABEL[k]} cleared` : FIELD_LABEL[k]));
        const note = [markChanged ? `${target.mark} becomes ${r.mark}` : '', names.length ? `${names.join(', ')} updated`.replace(/cleared updated$/, 'cleared') : ''].filter(Boolean).join('; ');
        ops.push(markChanged || names.length ? { kind: 'update', row: r, id: target.id, note, changes } : { kind: 'same', row: r, id: target.id });
        continue;
      }
      if (!same(r.markSortable, fileMark)) { ops.push({ kind: 'keep', row: r, note: `the file gives ${fileRows[0].mark} for this event on line ${fileRows[0].line}; two marks cannot both be the record` }); continue; }
      const no = there.length === 0 && nextNo === 1 ? 1 : nextNo;
      ops.push({ kind: 'create', row: r, holderNo: no, note: no > 1 ? (anotherDay ? 'the same mark on another day' : 'level with the record: a co-holder') : 'new' });
      nextNo = no + 1;
    }
  }
  return ops;
}
