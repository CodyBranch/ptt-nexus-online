'use client';

import { useMemo, useState } from 'react';

export interface VenueRow {
  id: string; name: string; city: string | null; state: string | null; setting: string | null;
  organizationName: string | null; courseCount: number; seriesCount: number; recordSetCount: number;
}

/**
 * What kind of place a venue is, from what it holds: a track is one that says
 * indoor or outdoor; a cross country venue is one with courses. One that is
 * both (a campus with a track and a course) is listed under each.
 */
export function venueKinds(v: Pick<VenueRow, 'setting' | 'courseCount'>): Array<'track' | 'xc' | 'none'> {
  const out: Array<'track' | 'xc' | 'none'> = [];
  if (v.setting === 'indoor' || v.setting === 'outdoor') out.push('track');
  if (v.courseCount > 0) out.push('xc');
  return out.length ? out : ['none'];
}

const SECTIONS: Array<{ kind: 'track' | 'xc' | 'none'; label: string; note: string }> = [
  { kind: 'track', label: 'Track and field facilities', note: 'Facility records belong to the venue; meet records to a meet series held there.' },
  { kind: 'xc', label: 'Cross country venues', note: 'Courses are saved from the desk and pulled into every meet at the venue. Venue records are pinned to a course.' },
  { kind: 'none', label: 'Not set up yet', note: 'No track kind and no course. Open one to say what it is.' },
];

export default function VenueList({ venues }: { venues: VenueRow[] }) {
  const [find, setFind] = useState('');
  const shown = useMemo(() => {
    const f = find.trim().toLowerCase();
    return f ? venues.filter((v) => `${v.name} ${v.city ?? ''} ${v.state ?? ''} ${v.organizationName ?? ''}`.toLowerCase().includes(f)) : venues;
  }, [venues, find]);

  return (
    <div className="mt-5">
      <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a venue, city or school"
        className="px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-gray-200 placeholder-gray-500 focus:outline-none focus:border-blue-500 w-80 mb-4" />
      {venues.length === 0 && <div className="text-sm text-gray-600 py-10 text-center">No venues yet. Add one above, or save a course from the desk.</div>}
      {SECTIONS.map((s) => {
        const rows = shown.filter((v) => venueKinds(v).includes(s.kind));
        if (rows.length === 0) return null;
        return (
          <div key={s.kind} className="mb-6">
            <h2 className="text-xs uppercase tracking-wider text-gray-500">{s.label} <span className="text-gray-600">{rows.length}</span></h2>
            <p className="text-xs text-gray-600 mb-1.5">{s.note}</p>
            <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
              <table className="w-full">
                <thead>
                  <tr className="text-left text-xs text-gray-500 uppercase tracking-wider border-b border-gray-800">
                    <th className="px-4 py-2">Venue</th>
                    <th className="px-4 py-2 w-56">Where</th>
                    {s.kind === 'track' && <th className="px-4 py-2 w-24">Track</th>}
                    {s.kind === 'xc' && <th className="px-4 py-2 w-24 text-right">Courses</th>}
                    <th className="px-4 py-2 w-28 text-right">Meet series</th>
                    <th className="px-4 py-2 w-28 text-right">Record sets</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((v) => (
                    <tr key={v.id} className="border-b border-gray-800/50 last:border-0 hover:bg-gray-800/30">
                      <td className="px-4 py-2.5">
                        <a href={`/venues/${v.id}`} className="text-sm font-medium text-blue-400 hover:text-blue-300">{v.name}</a>
                        {v.organizationName && <div className="text-xs text-gray-500">{v.organizationName}</div>}
                      </td>
                      <td className="px-4 py-2.5 text-sm text-gray-400">{[v.city, v.state].filter(Boolean).join(', ') || '-'}</td>
                      {s.kind === 'track' && <td className="px-4 py-2.5 text-sm text-gray-300">{v.setting === 'indoor' ? 'Indoor' : 'Outdoor'}</td>}
                      {s.kind === 'xc' && <td className="px-4 py-2.5 text-sm text-gray-300 text-right tabular-nums">{v.courseCount}</td>}
                      <td className="px-4 py-2.5 text-sm text-gray-300 text-right tabular-nums">{v.seriesCount}</td>
                      <td className="px-4 py-2.5 text-sm text-gray-300 text-right tabular-nums">{v.recordSetCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}
      {venues.length > 0 && shown.length === 0 && <div className="text-sm text-gray-500 py-8 text-center">No venue matches that.</div>}
    </div>
  );
}
