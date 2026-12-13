import { db } from '@/db/client';
import { eventDefinitions, splitSets } from '@/db/schema';
import { eq } from 'drizzle-orm';
import { SPLIT_PROFILES } from '@/lib/desk-library';

export const dynamic = 'force-dynamic';

export default async function SplitSetsPage({ searchParams }: { searchParams: Promise<{ event?: string; track?: string }> }) {
  const { event, track } = await searchParams;
  const rows = await db.select({
    id: splitSets.id, eventId: splitSets.eventId, profile: splitSets.profile, name: splitSets.name, version: splitSets.version,
    isActive: splitSets.isActive, config: splitSets.config, updatedAt: splitSets.updatedAt,
    eventName: eventDefinitions.name, sortOrder: eventDefinitions.sortOrder,
  }).from(splitSets).innerJoin(eventDefinitions, eq(splitSets.eventId, eventDefinitions.id))
    .orderBy(eventDefinitions.sortOrder, splitSets.name);
  const shown = rows.filter((r) => (!event || r.eventId === event) && (!track || r.profile === track));
  const known = new Set<string>(SPLIT_PROFILES.map((p) => p.id));
  const sections = [...SPLIT_PROFILES.map((p) => ({ id: p.id as string, label: p.label as string })), { id: '', label: 'Other' }]
    .map((p) => ({ ...p, rows: shown.filter((r) => (p.id ? r.profile === p.id : !known.has(r.profile))) }))
    .filter((s) => s.rows.length > 0);
  const chip = (href: string, label: string, on: boolean) => (
    <a key={href} href={href} className={`px-3 py-1 rounded-full text-sm border ${on ? 'bg-blue-500/10 border-blue-500/40 text-blue-300' : 'border-gray-700 text-gray-400 hover:bg-gray-800'}`}>{label}</a>
  );
  const q = (t?: string) => {
    const p = new URLSearchParams();
    if (event) p.set('event', event);
    if (t) p.set('track', t);
    const s = p.toString();
    return s ? `/split-sets?${s}` : '/split-sets';
  };

  return (
    <div>
      <div className="flex items-start justify-between mb-4">
        <div>
          <h1 className="text-2xl font-bold">Split sets</h1>
          <p className="text-sm text-gray-500 mt-1 max-w-3xl">
            The stock split sets: where the splits fall for each running event on each kind of track. Every track desk pulls these and
            lists them beside the sets made on that desk. A change here reaches a desk at its next sync; a meet already set up keeps the
            splits it has until the operator takes the newer set.
          </p>
        </div>
        <a href="/split-sets/new" className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-sm rounded-lg whitespace-nowrap">New split set</a>
      </div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        {chip(q(), 'All tracks', !track)}
        {SPLIT_PROFILES.map((p) => chip(q(p.id), p.label, track === p.id))}
        {event && <a href={track ? `/split-sets?track=${track}` : '/split-sets'} className="ml-2 text-sm text-gray-400 hover:text-gray-200">Showing {event} only · show all events</a>}
      </div>
      {sections.map((s) => (
        <div key={s.label} className="mb-5">
          <h2 className="text-xs uppercase tracking-wider text-gray-500 mb-1.5">{s.label} <span className="text-gray-600">{s.rows.length}</span></h2>
          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
            <table className="w-full">
              <thead>
                <tr className="text-left text-xs text-gray-500 uppercase tracking-wider border-b border-gray-800">
                  <th className="px-4 py-2 w-56">Event</th><th className="px-4 py-2">Splits</th>
                  <th className="px-4 py-2 w-20 text-right">Count</th><th className="px-4 py-2 w-20 text-right">Version</th><th className="px-4 py-2 w-32">Changed</th>
                </tr>
              </thead>
              <tbody>
                {s.rows.map((r) => (
                  <tr key={r.id} className={`border-b border-gray-800/50 hover:bg-gray-800/30 ${r.isActive ? '' : 'opacity-50'}`}>
                    <td className="px-4 py-2 text-sm">
                      <a href={`/split-sets/${encodeURIComponent(r.id)}`} className="font-medium text-blue-400 hover:text-blue-300">{r.eventName}</a>
                      {!r.isActive && <span className="ml-2 text-xs text-amber-400">withdrawn</span>}
                    </td>
                    <td className="px-4 py-2 text-sm text-gray-400 truncate max-w-0">{r.config.splitList.join(' · ')}</td>
                    <td className="px-4 py-2 text-sm text-gray-300 text-right tabular-nums">{r.config.splitList.length}</td>
                    <td className="px-4 py-2 text-sm text-gray-300 text-right tabular-nums">{r.version}</td>
                    <td className="px-4 py-2 text-sm text-gray-500">{r.updatedAt ? r.updatedAt.toISOString().slice(0, 10) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      {sections.length === 0 && <div className="text-sm text-gray-500 py-8 text-center">No split set matches that.</div>}
    </div>
  );
}
