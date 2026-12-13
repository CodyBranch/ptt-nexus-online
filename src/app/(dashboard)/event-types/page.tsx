import { db } from '@/db/client';
import { eventDefinitions } from '@/db/schema';
import { not, like } from 'drizzle-orm';
import { splitSetCounts } from '@/lib/desk-library';
import EventTypesTable, { type EventRow } from './EventTypesTable';

export const dynamic = 'force-dynamic';

export default async function EventTypesPage() {
  const rows = await db.select().from(eventDefinitions)
    .where(not(like(eventDefinitions.id, 'XC-%')))
    .orderBy(eventDefinitions.sortOrder, eventDefinitions.id);
  const counts = await splitSetCounts();
  const events: EventRow[] = rows.map((e) => ({
    id: e.id, name: e.name, shortName: e.shortName, eventType: e.eventType, category: e.category, indRel: e.indRel,
    distance: e.distance, units: e.units, venueFilter: e.venueFilter, sortOrder: e.sortOrder,
    hytekEvent: e.hytekEvent ?? '', hytekStroke: e.hytekStroke ?? '', isActive: e.isActive,
    splitSets: counts.get(e.id) ?? 0,
  }));

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Event types</h1>
        <p className="text-sm text-gray-500 mt-1 max-w-3xl">
          The stock list of track and field events. Every track desk pulls this list and offers these events when a meet is set up;
          events made on a desk stay on that desk. Records are filed under the same codes, so a code is never changed once it is in use.
        </p>
      </div>
      <EventTypesTable events={events} />
    </div>
  );
}
