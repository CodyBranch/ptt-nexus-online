import { notFound } from 'next/navigation';
import { getRecordSet, getRecords, getEventDefinitions, getRecordSetHistory, getSetCourses, getSetAnchor } from '../actions';
import RecordSetDetail from './RecordSetDetail';
import DeleteSetButton from './DeleteSetButton';
import { RECORD_SCOPES } from '@/types';
import { readWithRetry } from '@/db/client';
import { appliesToGap, appliesToLabel, appliesToOf } from '@/lib/records/applies-to';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ id: string }>;
}

function scopeLabel(scope: string) {
  return RECORD_SCOPES.find((s) => s.value === scope)?.label ?? scope;
}

export default async function RecordSetPage({ params }: PageProps) {
  const { id } = await params;
  const recordSet = await getRecordSet(id);

  if (!recordSet) {
    notFound();
  }

  // Everything else the page shows, together. One guard round the lot: if the connection has
  // died the reads are tried once more on a fresh one instead of leaving the page waiting.
  const [records, eventDefs, history, setCourses, anchor] = await readWithRetry("the set's records", () => Promise.all([
    getRecords(id),
    getEventDefinitions(
      recordSet.season ? { venueFilter: recordSet.season } : undefined
    ),
    getRecordSetHistory(id),
    getSetCourses(id),
    getSetAnchor(id),
  ]));

  const who = appliesToOf(recordSet.eligibilityRules);
  const whoGap = appliesToGap(recordSet.scope, who);
  const isXc = setCourses.length > 0 || records.some((r) => r.eventCode.startsWith('XC-'));

  return (
    <div>
      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <h1 className="text-2xl font-bold">{recordSet.name}</h1>
            <span className="px-2 py-0.5 text-xs rounded-full bg-gray-800 text-gray-400 border border-gray-700">
              {recordSet.abbreviation}
            </span>
          </div>
          <div className="flex items-center gap-3 text-sm text-gray-500">
            <span>{scopeLabel(recordSet.scope)}</span>
            <span className="text-gray-700">|</span>
            <span>{recordSet.gender === 'M' ? 'Men' : recordSet.gender === 'F' ? 'Women' : 'Both'}</span>
            <span className="text-gray-700">|</span>
            <span>{recordSet.season === 'indoor' ? 'Indoor' : recordSet.season === 'outdoor' ? 'Outdoor' : 'Both seasons'}</span>
            {anchor && (
              <>
                <span className="text-gray-700">|</span>
                <a href={anchor.href} className="text-blue-400 hover:text-blue-300">
                  {anchor.kind === 'venue' ? 'Venue' : 'Meet series'}: {anchor.name}
                </a>
              </>
            )}
          </div>
          <div className="mt-2 text-sm">
            <span className="text-gray-500">Can be broken by </span>
            <span className="text-gray-200">{appliesToLabel(who)}</span>
            {recordSet.breakPolicy === 'watch' && <span className="text-gray-500"> · desks do not change this set</span>}
            {whoGap && <div className="text-xs text-amber-400 mt-0.5">{whoGap}. <a href={`/records/${id}/edit`} className="underline">Edit Set</a> to say who can.</div>}
          </div>
          {recordSet.description && (
            <p className="text-sm text-gray-500 mt-2">{recordSet.description}</p>
          )}
        </div>
        <div className="flex gap-2">
          <a
            href={`/records/${id}/edit`}
            className="px-3 py-1.5 text-sm bg-gray-700 hover:bg-gray-600 text-white rounded-lg transition-colors"
          >
            Edit Set
          </a>
          <DeleteSetButton id={id} name={recordSet.name} />
        </div>
      </div>

      <RecordSetDetail
        recordSetId={id}
        initialRecords={records}
        eventDefinitions={eventDefs}
        courses={setCourses.map((c) => ({ ...c, isActive: c.isActive !== false }))}
        history={history}
        setGender={recordSet.gender}
        showGaps={!isXc}
      />
    </div>
  );
}
