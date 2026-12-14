'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { importRecordFile } from '../actions';
import type { RecordImportOutcome } from '@/lib/records/import-apply';

const KIND: Record<string, { label: string; cls: string }> = {
  create: { label: 'Add', cls: 'text-green-400' },
  update: { label: 'Update', cls: 'text-blue-400' },
  same: { label: 'No change', cls: 'text-gray-500' },
  delete: { label: 'Remove', cls: 'text-red-400' },
  keep: { label: 'Left alone', cls: 'text-amber-400' },
};

/** A record book typed up as a file, into this set: paste or choose it, look at what it would do, then import. */
export default function ImportRecords({ recordSetId, onClose }: { recordSetId: string; onClose: () => void }) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [replace, setReplace] = useState(false);
  const [clearBlank, setClearBlank] = useState(false);
  const [outcome, setOutcome] = useState<RecordImportOutcome | null>(null);
  const [error, setError] = useState('');
  const [isPending, startTransition] = useTransition();

  const run = (apply: boolean) => {
    setError('');
    startTransition(async () => {
      try {
        const r = await importRecordFile(recordSetId, text, { apply, replace, clearBlank });
        setOutcome(r);
        if (apply) router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : 'The import failed; nothing was changed');
      }
    });
  };

  const changes = outcome ? outcome.created + outcome.updated + outcome.deleted : 0;
  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl p-5 mb-4" data-testid="import-records">
      <div className="flex items-center justify-between mb-2">
        <h3 className="text-sm font-semibold text-gray-300">Import records from a file</h3>
        <button onClick={onClose} className="text-xs text-gray-500 hover:text-gray-300">Close</button>
      </div>
      <p className="text-xs text-gray-500 mb-3">
        A CSV with a heading row: <code className="text-gray-400">Gender, Event, Athlete, School, Mark, Date, Notes</code> (Meet and Wind too, if you have them).
        Marks as record books print them: 7.43, 1:45.19, 2.33m, 2.33m/7&apos;-7.75&quot;, 6,415 points. A tie is a line for each holder; the same athlete
        with the same mark on two dates is two lines. Importing a file again adds nothing twice: it updates the lines already here with the file&apos;s date, school, meet, wind and notes. A date can be just a year (2004).
      </p>
      <div className="flex items-center gap-3 mb-2">
        <input type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" className="text-xs text-gray-400"
          onChange={async (e) => { const f = e.target.files?.[0]; if (f) { setText(await f.text()); setOutcome(null); } }} />
        <span className="text-xs text-gray-600">or paste it below</span>
      </div>
      <textarea value={text} onChange={(e) => { setText(e.target.value); setOutcome(null); }} rows={6} spellCheck={false}
        placeholder={'Gender,Event,Athlete,School,Mark,Date,Notes\nM,60m,Terrence Jones,Texas Tech,6.45,1/15/22,'}
        className="w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-xs font-mono text-gray-200 placeholder-gray-600 focus:outline-none focus:border-blue-500" />
      <label className="mt-2 flex items-center gap-2 text-xs text-gray-400">
        <input type="checkbox" checked={replace} onChange={(e) => { setReplace(e.target.checked); setOutcome(null); }} className="rounded border-gray-600" />
        The file is the record: where its mark differs from the one here, replace the one here
      </label>
      <label className="mt-1 flex items-center gap-2 text-xs text-gray-400">
        <input type="checkbox" checked={clearBlank} onChange={(e) => { setClearBlank(e.target.checked); setOutcome(null); }} className="rounded border-gray-600" data-testid="import-clear-blank" />
        A blank cell empties the field: where the file has a column but leaves a cell blank, clear what is here
      </label>
      <div className="flex items-center gap-3 mt-3">
        <button onClick={() => run(false)} disabled={isPending || !text.trim()}
          className="px-3 py-1.5 text-sm bg-gray-700 hover:bg-gray-600 text-white rounded-lg disabled:opacity-50">{isPending && !outcome ? 'Reading…' : 'Preview'}</button>
        {outcome && !outcome.applied && (
          <button onClick={() => run(true)} disabled={isPending || changes === 0}
            className="px-3 py-1.5 text-sm bg-blue-600 hover:bg-blue-500 text-white rounded-lg disabled:opacity-50">
            {isPending ? 'Importing…' : changes === 0 ? 'Nothing to import' : `Import ${changes} change${changes === 1 ? '' : 's'}`}
          </button>
        )}
        {error && <span className="text-xs text-red-400">{error}</span>}
      </div>
      {outcome && (
        <div className="mt-4">
          <p className="text-sm text-gray-300 mb-2" data-testid="import-summary">
            {outcome.applied ? 'Imported: ' : 'This would: '}
            add {outcome.created}, update {outcome.updated}{outcome.deleted ? `, remove ${outcome.deleted}` : ''}; {outcome.unchanged} already there
            {outcome.kept ? `; ${outcome.kept} left alone` : ''}{outcome.problems.length ? `; ${outcome.problems.length} line${outcome.problems.length === 1 ? '' : 's'} not read` : ''}.
          </p>
          {outcome.problems.length > 0 && (
            <ul className="mb-3 text-xs text-red-400 space-y-0.5">
              {outcome.problems.map((p) => <li key={p.line}>Line {p.line}: {p.why} <span className="text-gray-600">({p.text})</span></li>)}
            </ul>
          )}
          <div className="max-h-72 overflow-y-auto border border-gray-800 rounded-lg">
            <table className="w-full text-xs">
              <thead className="text-gray-500 sticky top-0 bg-gray-900"><tr>
                <th className="text-left px-2 py-1">Line</th><th className="text-left px-2 py-1">What</th><th className="text-left px-2 py-1">Event</th>
                <th className="text-left px-2 py-1">Mark</th><th className="text-left px-2 py-1">Holder</th><th className="text-left px-2 py-1">Date</th><th className="text-left px-2 py-1">Note</th>
              </tr></thead>
              <tbody>
                {outcome.lines.filter((l) => l.kind !== 'same').concat(outcome.lines.filter((l) => l.kind === 'same')).map((l, i) => (
                  <tr key={i} className="border-t border-gray-800/60">
                    <td className="px-2 py-1 text-gray-600">{l.line || ''}</td>
                    <td className={`px-2 py-1 ${KIND[l.kind].cls}`}>{KIND[l.kind].label}</td>
                    <td className="px-2 py-1 text-gray-300">{l.gender} {l.event}</td>
                    <td className="px-2 py-1 text-gray-200 font-mono">{l.mark}</td>
                    <td className="px-2 py-1 text-gray-300">{l.athlete}</td>
                    <td className="px-2 py-1 text-gray-500">{l.date}</td>
                    <td className="px-2 py-1 text-gray-500">{l.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
