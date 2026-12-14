import { notFound } from 'next/navigation';
import { getRecordSet, getRecords, getEventDefinitions, getRecordSetHistory, getSetCourses, getSetAnchor } from '../actions';
import RecordSetDetail from './RecordSetDetail';
import DeleteSetButton from './DeleteSetButton';
import { RECORD_SCOPES } from '@/types';
import { readWithRetry } from '@/db/client';
import { appliesToGap, appliesToLabel, appliesToOf } from '@/lib/records/applies-to';
import { Flag } from '../NationalitySelect';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ id: string }>;
}

function scopeLabel(scope: string) {
  return RECORD_SCOPES.find((s) => s.value === scope)?.label ?? scope;
}

/** Says which read failed, so the page can name it. */
async function named<T>(label: string, read: Promise<T>): Promise<T> {
  try { return await read; } catch (e) { throw new Error(`${label}: ${e instanceof Error ? e.message : String(e)}`); }
}

/**
 * Everything the page shows. A read that fails comes back as a message the page prints,
 * instead of the blank "Application error" screen, which says nothing about what went wrong.
 */
async function loadPage(id: string) {
  // What has answered and what is being waited on, so a failure can say where it stopped.
  const answered: string[] = [];
  let waitingOn = 'the set';
  const step = async <T,>(label: string, read: () => Promise<T>): Promise<T> => {
    waitingOn = label;
    const a = Date.now();
    const r = await named(label, read());
    answered.push(`${label} ${Date.now() - a} ms`);
    return r;
  };
  try {
    const recordSet = await step('the set', () => getRecordSet(id));
    if (!recordSet) return { kind: 'missing' as const };
    // One at a time, the way the desk routes read (which do not hang), and one guard round the
    // lot: if the connection has died they are tried once more on a fresh one.
    const [records, eventDefs, history, setCourses, anchor] = await readWithRetry("the set's records", async () => {
      const records = await step('its records', () => getRecords(id));
      const eventDefs = await step('the event list', () => getEventDefinitions(recordSet.season ? { venueFilter: recordSet.season } : undefined));
      const history = await step('its history', () => getRecordSetHistory(id));
      const setCourses = await step('its courses', () => getSetCourses(id));
      const anchor = await step('its venue', () => getSetAnchor(id));
      return [records, eventDefs, history, setCourses, anchor] as const;
    });
    return { kind: 'ok' as const, recordSet, records, eventDefs, history, setCourses, anchor };
  } catch (e) {
    console.error('[records] set page', id, e);
    const where = `answered: ${answered.join(', ') || 'nothing'}; was waiting on: ${waitingOn}`;
    return { kind: 'failed' as const, error: `${e instanceof Error ? e.message : String(e)}\n${where}` };
  }
}

function LoadFailed({ id, message }: { id: string; message: string }) {
  return (
    <div className="bg-gray-900 border border-red-900 rounded-xl p-5 max-w-2xl" data-testid="set-load-failed">
      <h1 className="text-lg font-semibold mb-1">This record set did not load</h1>
      <p className="text-sm text-gray-400 mb-3">Nothing was changed. Try again; if it keeps happening, send this line to whoever looks after Nexus Online.</p>
      <pre className="text-xs text-red-300 whitespace-pre-wrap break-words bg-gray-950 border border-gray-800 rounded-lg p-3 mb-4">{message}</pre>
      <a href={`/records/${id}`} className="px-3 py-1.5 text-sm bg-blue-600 hover:bg-blue-500 text-white rounded-lg">Try again</a>
    </div>
  );
}

export default async function RecordSetPage({ params }: PageProps) {
  const { id } = await params;
  const loaded = await loadPage(id);
  if (loaded.kind === 'failed') return <LoadFailed id={id} message={loaded.error} />;
  if (loaded.kind === 'missing') {
    notFound();
  }
  const { recordSet, records, eventDefs, history, setCourses, anchor } = loaded;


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
            <span className="text-gray-200 inline-flex items-center gap-1.5"><Flag code={who.nationality} />{appliesToLabel(who)}</span>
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
