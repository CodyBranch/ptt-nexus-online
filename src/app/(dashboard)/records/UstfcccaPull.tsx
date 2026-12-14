'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { pullUstfcccaNow } from './actions';
import { USTFCCCA_LISTS, ustfcccaListPage } from '@/lib/records/ustfccca-lists';
import type { RecordPullList } from '@/db/schema';

interface Pull {
  id: string;
  trigger: string;
  status: string;
  lists: RecordPullList[] | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');

const STATUS: Record<string, string> = {
  ok: 'worked', partial: 'some lists failed', failed: 'failed', running: 'still running, or cut short',
};

function ListLine({ l }: { l: RecordPullList }) {
  const name = `${l.label} ${l.season}`;
  if (l.status === 'failed') return <li className="text-red-400">{name}: {l.error}</li>;
  if (l.status === 'later') return <li className="text-amber-400">{name}: not reached this time; the next pull does it</li>;
  if (l.status === 'unchanged') return <li className="text-gray-500">{name}: no change</li>;
  return (
    <li>
      {l.setId ? <a href={`/records/${l.setId}`} className="text-blue-400 hover:text-blue-300">{name}</a> : name}
      : {l.created ?? 0} added, {l.updated ?? 0} changed, {l.removed ?? 0} removed
      {l.skipped && l.skipped.length > 0 && (
        <span className="block text-gray-500">
          Not loaded ({l.skipped.length}): {l.skipped.map((s) => `${s.label} (${s.reason})`).join('; ')}
        </span>
      )}
    </li>
  );
}

/**
 * The USTFCCCA's records lists: pulled from their API every morning into
 * watch-only sets, or now. Shows the last pull and what each list did.
 */
export default function UstfcccaPull({ pulls }: { pulls: Pull[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const last = pulls[0];
  const lastOk = pulls.find((p) => p.status === 'ok');

  const pull = (again = false) => {
    setError(null);
    start(async () => {
      try {
        await pullUstfcccaNow(again);
        router.refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    });
  };

  return (
    <div className="mb-6 bg-gray-900 border border-gray-800 rounded-xl p-4">
      <button onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between gap-3 text-left" aria-expanded={open}>
        <span className="font-semibold text-gray-200">USTFCCCA records lists</span>
        <span className={`text-sm ${last && last.status !== 'ok' ? 'text-amber-400' : 'text-gray-500'}`}>
          {last ? `Last pull ${when(last.finishedAt ?? last.startedAt)}: ${STATUS[last.status] ?? last.status}` : 'Not pulled yet'}
        </span>
      </button>
      {open && (
        <div className="mt-3 space-y-3 text-sm">
          <p className="text-gray-400">
            Collegiate and division records, indoor and outdoor, pulled from the USTFCCCA every morning into watch-only sets:
            desks check marks against them and never change them. A list that has changed since the last pull updates its set,
            and every change is in the set&apos;s history.
            {lastOk && last?.status !== 'ok' && <> The last pull that fully worked was {when(lastOk.finishedAt)}.</>}
          </p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {USTFCCCA_LISTS.map((l) => (
              <li key={l.list}>
                <a href={ustfcccaListPage(l.list)} target="_blank" rel="noreferrer" className="text-blue-400 hover:text-blue-300">
                  {l.label} {l.season}
                </a>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-3">
            <button onClick={() => pull()} disabled={pending}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-lg">
              {pending ? 'Pulling…' : 'Pull now'}
            </button>
            <button onClick={() => pull(true)} disabled={pending} title="Apply every list again, changed or not"
              className="px-3 py-1.5 bg-gray-700 hover:bg-gray-600 text-white disabled:opacity-40 rounded-lg">
              Pull all again
            </button>
            {error && <span className="text-red-400">{error}</span>}
          </div>
          {last && (
            <div>
              <p className="font-medium text-gray-300">
                {last.trigger === 'cron' ? 'Daily pull' : 'Pulled by hand'}, {when(last.startedAt)}
                {last.error ? ` — ${last.error}` : ''}
              </p>
              <ul className="mt-1 space-y-0.5">
                {(last.lists ?? []).map((l) => <ListLine key={`${l.list}/${l.sublist}`} l={l} />)}
              </ul>
            </div>
          )}
          <p className="text-xs text-gray-500">
            Records from <a href="https://www.ustfccca.org/iz/records-lists" target="_blank" rel="noreferrer" className="hover:underline">USTFCCCA Records &amp; Lists</a>,
            used with their permission and credited wherever shown.
          </p>
        </div>
      )}
    </div>
  );
}
