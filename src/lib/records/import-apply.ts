/**
 * A record book typed up as a file, brought into a set (the Records page's
 * "Import from a file"). The reading and the plan are import-file.ts; this
 * applies the plan through the same writes as a hand edit, so every line is in
 * the set's history and can be put back.
 */
import { db } from '@/db/client';
import { records, recordSets, eventDefinitions } from '@/db/schema';
import { and, eq, isNotNull, isNull, like, or } from 'drizzle-orm';
import { validateFields, findByKey, writeRecord, logChange, loadSnapshot, deleteRecordLogged, fieldsOf, type RecordFields } from '@/lib/record-changes';
import { parseRecordsFile, planImport, type FileProblem, type Holder } from './import-file';

export interface RecordImportLine {
  line: number; kind: 'create' | 'update' | 'same' | 'delete' | 'keep';
  gender: string; event: string; athlete: string | null; mark: string; date: string | null; note: string;
}
export interface RecordImportOutcome {
  applied: boolean;
  created: number; updated: number; unchanged: number; deleted: number; kept: number;
  lines: RecordImportLine[];
  problems: FileProblem[];
}

/**
 * A record book typed up as a file, into a set. `apply` false: only what it
 * would do (the preview). `replace`: where the file's mark disagrees with the
 * record there, the file is the record. Every change is in the set's history,
 * so a line can be put back.
 */
export async function runRecordImport(recordSetId: string, text: string, opts: { apply: boolean; replace: boolean; clearBlank?: boolean }, changedBy: string): Promise<RecordImportOutcome> {
  // A cross country set's records are keyed by course, level and XC event (XC-5000);
  // this file has none of those, and an XC desk would skip what it made. A set
  // is cross country when it already holds such a record.
  const [set] = await db.select({ id: recordSets.id }).from(recordSets).where(eq(recordSets.id, recordSetId)).limit(1);
  if (!set) throw new Error('Record set not found');
  const [xc] = await db.select({ id: records.id }).from(records)
    .where(and(eq(records.recordSetId, recordSetId), or(isNotNull(records.courseId), like(records.eventCode, 'XC-%')))).limit(1);
  if (xc) throw new Error('This set holds cross country records. The file import is for track and field sets; add cross country records one at a time, with their course and level.');
  const codes = new Set((await db.select({ code: eventDefinitions.id }).from(eventDefinitions)).map((e) => e.code));
  const { rows, problems, columns } = parseRecordsFile(text, codes);
  const outcome = await db.transaction(async (tx) => {
    // A record book's own lines: no course, level or race.
    const there = await tx.select({
      id: records.id, eventCode: records.eventCode, gender: records.gender, holderNo: records.holderNo,
      mark: records.mark, markSortable: records.markSortable, athleteName: records.athleteName, recordDate: records.recordDate,
      teamName: records.teamName, meetName: records.meetName, wind: records.wind, notes: records.notes,
    }).from(records).where(and(eq(records.recordSetId, recordSetId), isNull(records.courseId), isNull(records.level), isNull(records.divisionKey)));
    const ops = planImport(there as Holder[], rows, opts.replace, { columns, clearBlank: !!opts.clearBlank });
    const lines: RecordImportLine[] = ops.map((o) => o.kind === 'delete'
      ? { line: 0, kind: o.kind, gender: o.holder.gender, event: o.holder.eventCode, athlete: o.holder.athleteName, mark: o.holder.mark, date: o.holder.recordDate, note: o.note }
      : { line: o.row.line, kind: o.kind, gender: o.row.gender, event: o.row.eventCode, athlete: o.row.athleteName, mark: o.row.mark, date: o.row.recordDate, note: o.kind === 'same' ? 'already there' : o.note });
    if (opts.apply) {
      const meta = { changedBy, source: 'manual_edit' as const };
      // Deletes first: a holder that goes frees its place for the file's.
      for (const o of ops) if (o.kind === 'delete') await deleteRecordLogged(tx, o.id, meta);
      for (const o of ops) {
        if (o.kind !== 'create' && o.kind !== 'update') continue;
        const r = o.row;
        const fromFile = {
          mark: r.mark, markSortable: r.markSortable, athleteName: r.athleteName, teamName: r.teamName,
          recordDate: r.recordDate, ...(r.meetName ? { meetName: r.meetName } : {}), ...(r.wind != null ? { wind: r.wind } : {}), ...(r.notes ? { notes: r.notes } : {}),
        };
        if (o.kind === 'create') {
          const fields: RecordFields = { recordSetId, eventCode: r.eventCode, gender: r.gender, holderNo: o.holderNo, ...fromFile, source: 'file_import' };
          const bad = await validateFields(tx, fields);
          if (bad) throw new Error(`Line ${r.line}: ${bad}`);
          if (await findByKey(tx, fields)) throw new Error(`Line ${r.line}: ${r.eventCode} already has a holder ${o.holderNo}; import again`);
          await logChange(tx, 'created', null, await writeRecord(tx, null, fields), meta);
        } else {
          const before = await loadSnapshot(tx, o.id);
          if (!before) continue;
          // The mark and holder as the file has them; of the details, only what the plan found different.
          const fields: RecordFields = { ...fieldsOf(before), mark: r.mark, markSortable: r.markSortable, athleteName: r.athleteName ?? before.athleteName, ...o.changes };
          const bad = await validateFields(tx, fields);
          if (bad) throw new Error(`Line ${r.line}: ${bad}`);
          await logChange(tx, 'edited', before, await writeRecord(tx, o.id, fields, before.revision), meta);
        }
      }
    }
    const n = (k: string) => lines.filter((l) => l.kind === k).length;
    return { applied: opts.apply, created: n('create'), updated: n('update'), unchanged: n('same'), deleted: n('delete'), kept: n('keep'), lines, problems };
  });
  return outcome;
}
