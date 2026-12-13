import UstfcccaPull from '../records/UstfcccaPull';
import { recentRecordPulls } from '@/lib/records/ustfccca-pull';

export const dynamic = 'force-dynamic';
// "Pull now" runs here as a server action: up to 50 s of pulling (ustfccca-pull.ts).
export const maxDuration = 60;

export default async function RecordSourcesPage() {
  const pulls = await recentRecordPulls(10);

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Record sources</h1>
        <p className="text-sm text-gray-500 mt-1 max-w-3xl">
          Record sets that are kept up to date from somewhere else. The collegiate sets are read from the USTFCCCA records lists
          once a day; a record that is not in their list is not in the set here. Sets you build or import yourself are on the Records page.
        </p>
      </div>
      <UstfcccaPull pulls={JSON.parse(JSON.stringify(pulls))} />
    </div>
  );
}
