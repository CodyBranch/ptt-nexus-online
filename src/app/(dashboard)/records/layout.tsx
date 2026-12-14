import { getRecordSets } from './actions';
import RecordSetRail from './RecordSetRail';
import { readWithRetry } from '@/db/client';

export const dynamic = 'force-dynamic';

/** Records: the set list stays on the left, as on the desk; the set that is open is on the right. */
export default async function RecordsLayout({ children }: { children: React.ReactNode }) {
  let sets: Awaited<ReturnType<typeof getRecordSets>> = [];
  let failed: string | null = null;
  try {
    sets = await readWithRetry('the record set list', () => getRecordSets());
  } catch (e) {
    console.error('[records] set list', e);
    failed = e instanceof Error ? e.message : String(e);
  }
  return (
    <div className="flex gap-6 items-start">
      <RecordSetRail sets={sets.map((s) => ({
        id: s.id, name: s.name, abbreviation: s.abbreviation, scope: s.scope, season: s.season,
        recordCount: Number(s.recordCount), anchorName: s.anchorName, organizationName: s.organizationName, eligibilityRules: s.eligibilityRules,
      }))} />
      <div className="min-w-0 flex-1">
        {failed && <p className="mb-4 text-xs text-red-300 bg-gray-900 border border-red-900 rounded-lg px-3 py-2" data-testid="set-list-failed">The list of record sets did not load: {failed}</p>}
        {children}
      </div>
    </div>
  );
}
