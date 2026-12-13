'use client';

import { useMemo, useState, useTransition } from 'react';
import { saveEventTypeAction } from './actions';

export interface EventRow {
  id: string; name: string; shortName: string; eventType: string; category: string; indRel: string;
  distance: number | null; units: string; venueFilter: string; sortOrder: number;
  hytekEvent: string; hytekStroke: string; isActive: boolean; splitSets: number;
}

const KINDS: Array<[string, string, string]> = [
  // eventType, label, category
  ['track_sprint', 'Sprint', 'STRAIGHT'], ['track_hurdles', 'Hurdles', 'STRAIGHT'], ['track_middle', 'Middle distance', 'RUN'],
  ['track_distance', 'Distance', 'RUN'], ['track_steeplechase', 'Steeplechase', 'RUN'], ['race_walk', 'Race walk', 'RUN'],
  ['track_relay', 'Relay', 'RELAY'], ['field_jump_h', 'Horizontal jump', 'FIELD'], ['field_jump_v', 'Vertical jump', 'FIELD'],
  ['field_throw', 'Throw', 'FIELD'], ['combined', 'Combined event', 'COMBINED'],
];
const SECTIONS: Array<[string, string]> = [['STRAIGHT', 'Straight races'], ['RUN', 'Races on the oval'], ['RELAY', 'Relays'], ['FIELD', 'Field events'], ['COMBINED', 'Combined events']];
const kindLabel = (t: string) => KINDS.find((k) => k[0] === t)?.[1] ?? t;
const input = 'px-2 py-1.5 bg-gray-800 border border-gray-700 rounded-lg text-sm text-gray-200 placeholder-gray-500 focus:outline-none focus:border-blue-500';

const blank: EventRow = { id: '', name: '', shortName: '', eventType: 'track_middle', category: 'RUN', indRel: 'I', distance: null, units: 'M', venueFilter: 'both', sortOrder: 1000, hytekEvent: '', hytekStroke: '', isActive: true, splitSets: 0 };

function EventForm({ start, isNew, onDone }: { start: EventRow; isNew: boolean; onDone: () => void }) {
  const [e, setE] = useState<EventRow>(start);
  const [problems, setProblems] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();
  const set = (patch: Partial<EventRow>) => setE((old) => ({ ...old, ...patch }));
  const field = (label: string, node: React.ReactNode) => (
    <label className="block"><span className="block text-xs text-gray-400 mb-1">{label}</span>{node}</label>
  );
  return (
    <form
      data-testid="event-type-form"
      className="bg-gray-900 border border-gray-700 rounded-xl p-4 my-2"
      onSubmit={(ev) => {
        ev.preventDefault();
        startTransition(async () => {
          try {
            const { splitSets: _n, ...body } = e;
            void _n;
            const out = await saveEventTypeAction(body, isNew);
            setProblems(out);
            if (out.length === 0) onDone();
          } catch (err) {
            setProblems([err instanceof Error ? err.message : 'Could not save the event']);
          }
        });
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        {field('Code', <input value={e.id} disabled={!isNew} onChange={(x) => set({ id: x.target.value })} placeholder="700m" className={`${input} w-28 disabled:opacity-60`} />)}
        {field('Name', <input value={e.name} onChange={(x) => set({ name: x.target.value })} placeholder="700 Meters" className={`${input} w-56`} />)}
        {field('Short name', <input value={e.shortName} onChange={(x) => set({ shortName: x.target.value })} placeholder="700m" className={`${input} w-28`} />)}
        {field('Kind', (
          <select value={e.eventType} className={input} onChange={(x) => {
            const k = KINDS.find((y) => y[0] === x.target.value)!;
            set({ eventType: k[0], category: k[2], indRel: k[2] === 'RELAY' ? 'R' : 'I' });
          }}>
            {KINDS.map((k) => <option key={k[0]} value={k[0]}>{k[1]}</option>)}
          </select>
        ))}
        {field('Distance (m)', <input value={e.distance ?? ''} inputMode="decimal" onChange={(x) => set({ distance: x.target.value.trim() === '' ? null : Number(x.target.value) })} placeholder="700" className={`${input} w-24`} />)}
        {field('Measured in', (
          <select value={e.units} className={input} onChange={(x) => set({ units: x.target.value })}>
            <option value="M">Metric</option><option value="E">English</option>
          </select>
        ))}
        {field('Offered', (
          <select value={e.venueFilter} className={input} onChange={(x) => set({ venueFilter: x.target.value })}>
            <option value="both">Indoor and outdoor</option><option value="indoor">Indoor only</option><option value="outdoor">Outdoor only</option>
          </select>
        ))}
        {field('HY-TEK event', <input value={e.hytekEvent} onChange={(x) => set({ hytekEvent: x.target.value })} placeholder="700" className={`${input} w-24`} />)}
        {field('HY-TEK stroke', <input value={e.hytekStroke} onChange={(x) => set({ hytekStroke: x.target.value })} placeholder="A" maxLength={2} className={`${input} w-16`} />)}
        {field('Sort order', <input value={e.sortOrder} inputMode="numeric" onChange={(x) => set({ sortOrder: Number(x.target.value) || 0 })} className={`${input} w-20`} />)}
        <label className="flex items-center gap-2 text-sm text-gray-300 pb-1.5">
          <input type="checkbox" checked={e.isActive} onChange={(x) => set({ isActive: x.target.checked })} />
          Offered to desks
        </label>
      </div>
      {problems.length > 0 && (
        <ul className="mt-3 text-sm text-red-400 list-disc pl-5" data-testid="event-type-problems">{problems.map((p) => <li key={p}>{p}</li>)}</ul>
      )}
      <div className="mt-3 flex gap-2">
        <button type="submit" disabled={pending} className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-sm rounded-lg disabled:opacity-50">
          {pending ? 'Saving…' : isNew ? 'Add event' : 'Save'}
        </button>
        <button type="button" onClick={onDone} className="px-4 py-1.5 border border-gray-700 text-gray-300 hover:bg-gray-800 text-sm rounded-lg">Cancel</button>
      </div>
    </form>
  );
}

export default function EventTypesTable({ events }: { events: EventRow[] }) {
  const [find, setFind] = useState('');
  const [editing, setEditing] = useState<string | null>(null); // an id, or '+' for a new one
  const shown = useMemo(() => {
    const f = find.trim().toLowerCase();
    return f ? events.filter((e) => `${e.id} ${e.name} ${e.shortName}`.toLowerCase().includes(f)) : events;
  }, [events, find]);
  const known = new Set(SECTIONS.map((s) => s[0]));
  const sections = [...SECTIONS, ['', 'Other'] as [string, string]]
    .map(([cat, label]) => ({ label, rows: shown.filter((e) => (cat ? e.category === cat : !known.has(e.category))) }))
    .filter((s) => s.rows.length > 0);

  return (
    <div>
      <div className="flex items-center gap-3 mb-3">
        <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find an event" className={`${input} w-64`} />
        <span className="text-sm text-gray-500">{events.filter((e) => e.isActive).length} offered to desks</span>
        <button onClick={() => setEditing('+')} className="ml-auto px-4 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-sm rounded-lg">New event</button>
      </div>
      {editing === '+' && <EventForm start={blank} isNew onDone={() => setEditing(null)} />}
      {sections.map((s) => (
        <div key={s.label} className="mb-5">
          <h2 className="text-xs uppercase tracking-wider text-gray-500 mb-1.5">{s.label} <span className="text-gray-600">{s.rows.length}</span></h2>
          <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
            <table className="w-full">
              <thead>
                <tr className="text-left text-xs text-gray-500 uppercase tracking-wider border-b border-gray-800">
                  <th className="px-4 py-2 w-28">Code</th><th className="px-4 py-2">Event</th><th className="px-4 py-2 w-40">Kind</th>
                  <th className="px-4 py-2 w-24 text-right">Distance</th><th className="px-4 py-2 w-28">Offered</th>
                  <th className="px-4 py-2 w-24">HY-TEK</th><th className="px-4 py-2 w-24 text-right">Split sets</th><th className="px-4 py-2 w-16" />
                </tr>
              </thead>
              <tbody>
                {s.rows.map((e) => (editing === e.id ? (
                  <tr key={e.id}><td colSpan={8} className="px-3"><EventForm start={e} isNew={false} onDone={() => setEditing(null)} /></td></tr>
                ) : (
                  <tr key={e.id} className={`border-b border-gray-800/50 hover:bg-gray-800/30 ${e.isActive ? '' : 'opacity-50'}`} data-testid={`event-row-${e.id}`}>
                    <td className="px-4 py-2 text-sm font-mono text-gray-300">{e.id}</td>
                    <td className="px-4 py-2 text-sm text-gray-200">{e.name}{!e.isActive && <span className="ml-2 text-xs text-amber-400">withdrawn</span>}</td>
                    <td className="px-4 py-2 text-sm text-gray-400">{kindLabel(e.eventType)}</td>
                    <td className="px-4 py-2 text-sm text-gray-400 text-right tabular-nums">{e.distance == null ? '' : `${e.distance}m`}</td>
                    <td className="px-4 py-2 text-sm text-gray-400">{e.venueFilter === 'both' ? 'Both' : e.venueFilter === 'indoor' ? 'Indoor' : 'Outdoor'}</td>
                    <td className="px-4 py-2 text-sm text-gray-400 font-mono">{e.hytekEvent ? `${e.hytekEvent} ${e.hytekStroke}` : <span className="text-amber-400 font-sans">none</span>}</td>
                    <td className="px-4 py-2 text-sm text-right tabular-nums">
                      {e.splitSets > 0 ? <a href={`/split-sets?event=${encodeURIComponent(e.id)}`} className="text-blue-400 hover:text-blue-300">{e.splitSets}</a> : <span className="text-gray-600">0</span>}
                    </td>
                    <td className="px-4 py-2 text-right"><button onClick={() => setEditing(e.id)} className="text-sm text-blue-400 hover:text-blue-300">Edit</button></td>
                  </tr>
                )))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
      {sections.length === 0 && <div className="text-sm text-gray-500 py-8 text-center">No event matches that.</div>}
    </div>
  );
}
