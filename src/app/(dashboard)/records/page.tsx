import { getRecordSets } from './actions';
import { RECORD_SCOPES } from '@/types';
import { appliesToGap, appliesToOf } from '@/lib/records/applies-to';

export const dynamic = 'force-dynamic';

export default async function RecordsPage() {
  const sets = await getRecordSets();
  const open = sets.filter((s) => appliesToGap(s.scope, appliesToOf(s.eligibilityRules)));
  const empty = sets.filter((s) => Number(s.recordCount) === 0);
  const kinds = RECORD_SCOPES.map((k) => ({ ...k, n: sets.filter((s) => s.scope === k.value).length })).filter((k) => k.n > 0);

  return (
    <div>
      <h1 className="text-2xl font-bold">Records</h1>
      <p className="text-sm text-gray-500 mt-1 max-w-3xl">
        Pick a set on the left to see and change its records. Desks pull these sets into a meet and send back the records broken there.
        The collegiate sets are kept up to date from USTFCCCA: see <a href="/record-sources" className="text-blue-400 hover:text-blue-300">Record sources</a>.
      </p>

      <div className="flex flex-wrap gap-2 mt-5">
        {kinds.map((k) => (
          <div key={k.value} className="px-4 py-3 bg-gray-900 border border-gray-800 rounded-xl">
            <div className="text-xl font-semibold tabular-nums">{k.n}</div>
            <div className="text-xs text-gray-500">{k.label}</div>
          </div>
        ))}
        {sets.length === 0 && <div className="text-sm text-gray-600">No record sets yet. <a href="/records/new" className="text-blue-400 hover:text-blue-300">Create the first one</a>.</div>}
      </div>

      {open.length > 0 && (
        <section className="mt-8">
          <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-wider mb-1">Open to anyone <span className="text-gray-600 font-normal">{open.length}</span></h2>
          <p className="text-xs text-gray-500 mb-2">These sets do not say whose they are, so a desk lets any athlete break them. Open one and press Edit Set to say who can.</p>
          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden divide-y divide-gray-800/60">
            {open.map((s) => (
              <a key={s.id} href={`/records/${s.id}`} className="flex items-center justify-between px-4 py-2.5 hover:bg-gray-800/40">
                <span className="text-sm text-blue-400">{s.name}</span>
                <span className="text-xs text-amber-400">{appliesToGap(s.scope, appliesToOf(s.eligibilityRules))}</span>
              </a>
            ))}
          </div>
        </section>
      )}

      {empty.length > 0 && (
        <section className="mt-8">
          <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-wider mb-2">No records yet <span className="text-gray-600 font-normal">{empty.length}</span></h2>
          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden divide-y divide-gray-800/60">
            {empty.map((s) => (
              <a key={s.id} href={`/records/${s.id}`} className="block px-4 py-2.5 text-sm text-blue-400 hover:bg-gray-800/40">{s.name}</a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
