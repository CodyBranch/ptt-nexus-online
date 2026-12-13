'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { updateVenue } from '../actions';

const input = 'px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-gray-200 placeholder-gray-500 focus:outline-none focus:border-blue-500';

/** The venue's own facts, with an Edit that opens them in place. */
export default function VenueFacts({ id, name, city, state, setting, notes, organizationName, hasCourses }: {
  id: string; name: string; city: string | null; state: string | null; setting: string | null; notes: string | null;
  organizationName: string | null; hasCourses: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name, city: city ?? '', state: state ?? '', setting: setting ?? '', notes: notes ?? '' });
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const kinds = [setting === 'indoor' ? 'Indoor track' : setting === 'outdoor' ? 'Outdoor track' : null, hasCourses ? 'Cross country venue' : null].filter(Boolean) as string[];

  if (!open) {
    return (
      <div>
        <div className="flex items-center gap-3 mt-1">
          <h1 className="text-2xl font-bold">{name}</h1>
          {kinds.map((k) => <span key={k} className="px-2 py-0.5 text-xs rounded-full bg-blue-500/10 text-blue-300 border border-blue-500/30">{k}</span>)}
          {kinds.length === 0 && <span className="px-2 py-0.5 text-xs rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/30">Kind not set</span>}
          <button onClick={() => setOpen(true)} className="ml-auto text-sm text-blue-400 hover:text-blue-300">Edit</button>
        </div>
        <p className="text-sm text-gray-500">
          {[[city, state].filter(Boolean).join(', '), organizationName ? `Home of ${organizationName}` : null].filter(Boolean).join(' · ') || 'No city set'}
        </p>
        {notes && <p className="text-sm text-gray-400 mt-2 max-w-3xl whitespace-pre-line">{notes}</p>}
      </div>
    );
  }
  return (
    <form
      className="bg-gray-900 border border-gray-700 rounded-xl p-4 mt-2 flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError('');
        start(async () => {
          try {
            await updateVenue(id, { name: f.name, city: f.city, state: f.state, notes: f.notes, setting: f.setting || null });
            setOpen(false);
            router.refresh();
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save the venue');
          }
        });
      }}
    >
      <label className="block flex-1 min-w-64"><span className="block text-xs text-gray-400 mb-1">Name</span>
        <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={`${input} w-full`} /></label>
      <label className="block"><span className="block text-xs text-gray-400 mb-1">City</span>
        <input value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} className={`${input} w-44`} /></label>
      <label className="block"><span className="block text-xs text-gray-400 mb-1">State</span>
        <input value={f.state} maxLength={2} onChange={(e) => setF({ ...f, state: e.target.value })} className={`${input} w-16 uppercase`} /></label>
      <label className="block"><span className="block text-xs text-gray-400 mb-1">Track</span>
        <select value={f.setting} onChange={(e) => setF({ ...f, setting: e.target.value })} className={input}>
          <option value="">No track here</option><option value="indoor">Indoor track</option><option value="outdoor">Outdoor track</option>
        </select></label>
      <label className="block w-full"><span className="block text-xs text-gray-400 mb-1">Notes</span>
        <textarea value={f.notes} rows={2} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="200m banked, 6 lanes; altitude 3,202 ft" className={`${input} w-full`} /></label>
      {error && <div className="w-full text-sm text-red-400">{error}</div>}
      <button type="submit" disabled={pending || !f.name.trim()} className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm rounded-lg disabled:opacity-50">{pending ? 'Saving…' : 'Save'}</button>
      <button type="button" onClick={() => setOpen(false)} className="px-4 py-2 border border-gray-700 text-gray-300 hover:bg-gray-800 text-sm rounded-lg">Cancel</button>
    </form>
  );
}
