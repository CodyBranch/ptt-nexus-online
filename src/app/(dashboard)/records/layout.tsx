import { getRecordSets } from './actions';
import RecordSetRail from './RecordSetRail';
import { readWithRetry } from '@/db/client';

export const dynamic = 'force-dynamic';

/** Records: the set list stays on the left, as on the desk; the set that is open is on the right. */
export default async function RecordsLayout({ children }: { children: React.ReactNode }) {
  const sets = await readWithRetry('the record set list', () => getRecordSets());
  return (
    <div className="flex gap-6 items-start">
      <RecordSetRail sets={sets.map((s) => ({
        id: s.id, name: s.name, abbreviation: s.abbreviation, scope: s.scope, season: s.season,
        recordCount: Number(s.recordCount), anchorName: s.anchorName, organizationName: s.organizationName, eligibilityRules: s.eligibilityRules,
      }))} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
