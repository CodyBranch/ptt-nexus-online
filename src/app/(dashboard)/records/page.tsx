import { getRecordSets } from './actions';
import RecordSetsList from './RecordSetsList';
import UstfcccaPull from './UstfcccaPull';
import { recentRecordPulls } from '@/lib/records/ustfccca-pull';

export const dynamic = 'force-dynamic';
// "Pull now" runs here as a server action: up to 50 s of pulling (ustfccca-pull.ts).
export const maxDuration = 60;

export default async function RecordsPage() {
  const [recordSets, pulls] = await Promise.all([getRecordSets(), recentRecordPulls(5)]);

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold">Record Sets</h1>
        <a
          href="/records/new"
          className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm rounded-lg transition-colors"
        >
          + New Record Set
        </a>
      </div>

      <UstfcccaPull pulls={JSON.parse(JSON.stringify(pulls))} />

      <RecordSetsList recordSets={recordSets} />
    </div>
  );
}
