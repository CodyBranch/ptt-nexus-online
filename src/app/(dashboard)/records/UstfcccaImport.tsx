'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { importUstfcccaLists } from './actions';
import { USTFCCCA_LISTS, ustfcccaListUrl } from '@/lib/records/ustfccca-lists';

type Result = Awaited<ReturnType<typeof importUstfcccaLists>>[number];

/**
 * The USTFCCCA's records lists, loaded by hand until we have their API: open
 * each list (it opens as text in the browser), save it, and drop the files
 * here. Each becomes or updates its watch-only set; the set's history shows
 * what each upload changed.
 */
export default function UstfcccaImport() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [results, setResults] = useState<Result[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);

  const upload = () => {
    if (!files.length) return;
    setError(null);
    const fd = new FormData();
    for (const f of files) fd.append('files', f);
    start(async () => {
      try {
        setResults(await importUstfcccaLists(fd));
        setFiles([]);
        if (input.current) input.current.value = '';
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    });
  };

  return (
    <div className="mb-6 rounded-lg border border-gray-200 dark:border-gray-700 p-4">
      <button onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between text-left" aria-expanded={open}>
        <span className="font-semibold">USTFCCCA records lists</span>
        <span className="text-sm text-gray-500">{open ? 'Hide' : 'Load or update'}</span>
      </button>
      {open && (
        <div className="mt-3 space-y-3 text-sm">
          <p className="text-gray-600 dark:text-gray-400">
            Collegiate and division records, kept as watch-only sets: desks check marks against them and never change them.
            Until the USTFCCCA gives us their API, load them by hand: open each list below (it opens as text), save the page
            (Ctrl+S), then choose the saved files here. Loading a list again updates its set; every change is in the set&apos;s history.
          </p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {USTFCCCA_LISTS.map((l) => (
              <li key={l.list}>
                <a href={ustfcccaListUrl(l.list, l.sublist)} target="_blank" rel="noreferrer" className="text-blue-600 hover:underline">{l.label}</a>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <input ref={input} type="file" accept=".json,application/json,.txt,text/plain" multiple
              onChange={(e) => setFiles(Array.from(e.target.files ?? []))} aria-label="Saved USTFCCCA records lists" />
            <button onClick={upload} disabled={pending || !files.length}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded">
              {pending ? 'Loading…' : `Load ${files.length || ''} list${files.length === 1 ? '' : 's'}`}
            </button>
          </div>
          {error && <p className="text-red-600">{error}</p>}
          {results && (
            <ul className="space-y-1">
              {results.map((r, i) => (
                <li key={i} className={r.ok ? '' : 'text-red-600'}>
                  {r.ok && r.outcome ? (
                    <>
                      <a href={`/records/${r.outcome.setId}`} className="font-medium text-blue-600 hover:underline">{r.outcome.setName}</a>
                      {r.outcome.createdSet ? ' (new set)' : ''}: {r.outcome.created} added, {r.outcome.updated} changed,{' '}
                      {r.outcome.removed} removed, {r.outcome.unchanged} unchanged
                      {r.outcome.skipped.length > 0 && (
                        <span className="block text-gray-500">
                          Not loaded ({r.outcome.skipped.length}): {r.outcome.skipped.map((s) => `${s.label} (${s.reason})`).join('; ')}
                        </span>
                      )}
                    </>
                  ) : (
                    <>{r.file}: {r.error}</>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-gray-500">Records from the USTFCCCA Records Lists, attributed to them wherever shown.</p>
        </div>
      )}
    </div>
  );
}
