import { notFound } from 'next/navigation';
import { db } from '@/db/client';
import { eventDefinitions, splitSets } from '@/db/schema';
import { eq, not, like } from 'drizzle-orm';
import SplitSetEditor from './SplitSetEditor';

export const dynamic = 'force-dynamic';

export default async function SplitSetPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string }> }) {
  const id = decodeURIComponent((await params).id);
  const { from } = await searchParams;
  const events = (await db.select({ id: eventDefinitions.id, name: eventDefinitions.name, category: eventDefinitions.category })
    .from(eventDefinitions).where(not(like(eventDefinitions.id, 'XC-%'))).orderBy(eventDefinitions.sortOrder))
    .filter((e) => e.category !== 'FIELD' && e.category !== 'COMBINED');
  // "new" starts empty, or from a copy of another set (?from=).
  const sourceId = id === 'new' ? from : id;
  const [row] = sourceId ? await db.select().from(splitSets).where(eq(splitSets.id, sourceId)) : [];
  if (id !== 'new' && !row) notFound();

  return (
    <div>
      <a href="/split-sets" className="text-sm text-gray-500 hover:text-gray-300">← Split sets</a>
      <SplitSetEditor
        events={events.map((e) => ({ id: e.id, name: e.name }))}
        start={row ? {
          id: id === 'new' ? null : row.id, eventId: row.eventId, profile: row.profile,
          name: id === 'new' ? `${row.name} (copy)` : row.name, description: row.description, isActive: row.isActive, config: row.config,
        } : null}
        version={id === 'new' || !row ? null : row.version}
      />
    </div>
  );
}
