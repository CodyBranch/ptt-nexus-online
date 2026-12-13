'use client';

import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { SplitSetConfig } from '@/db/schema';
import { SPLIT_PROFILES, checkSplitConfig, type SplitSetInput } from '@/lib/desk-library-shared';
import { saveSplitSetAction } from '../actions';

const input = 'px-2 py-1.5 bg-gray-800 border border-gray-700 rounded-lg text-sm text-gray-200 placeholder-gray-500 focus:outline-none focus:border-blue-500';

interface Row { name: string; distance: string; graphics: boolean; trigger: string }

/** The rows the table edits, from a config. */
function rowsOf(c: SplitSetConfig): Row[] {
  return c.splitList.map((name, i) => {
    const g = c.graphicsSplits.indexOf(i + 1);
    return { name, distance: c.splitDistances?.[i] != null ? String(c.splitDistances[i]) : '', graphics: g >= 0, trigger: g >= 0 ? c.graphicsTriggerNames[g] ?? '' : '' };
  });
}

/**
 * A config from the rows. The FinishLynx countdown is n-1 … 0, one per split,
 * which is the rule every stock set follows. Groups (splitSets) keep the
 * splits that are still there; the rules the set was first built with are
 * dropped, because the rows no longer follow them.
 */
function configOf(rows: Row[], base: SplitSetConfig, track: number): SplitSetConfig {
  const n = rows.length;
  const dist = rows.map((r) => Number(r.distance));
  const haveDist = rows.every((r) => r.distance.trim() !== '' && Number.isFinite(Number(r.distance)));
  const g = rows.map((r, i) => ({ r, i })).filter((x) => x.r.graphics);
  const laps = haveDist ? dist.filter((d) => track > 0 && d % track === 0) : base.lapDistances;
  const groups: Record<string, number[]> = {};
  for (const [k, v] of Object.entries(base.splitSets ?? {})) {
    const kept = v.filter((i) => i >= 1 && i <= n);
    if (kept.length) groups[k] = kept;
  }
  const out: SplitSetConfig = {
    splitCount: n,
    splitList: rows.map((r) => r.name.trim()),
    splitSets: groups,
    splitLaps: rows.map((_, i) => n - 1 - i),
    lapDistances: laps,
    graphicsTriggerNames: g.map((x) => x.r.trigger.trim() || x.r.name.trim()),
    graphicsTriggers: g.map((x) => n - 1 - x.i),
    graphicsSplits: g.map((x) => x.i + 1),
    firstLap: haveDist && n ? dist[0] : base.firstLap,
    trackDistance: track,
    totalLaps: laps.length || base.totalLaps,
  };
  if (haveDist) out.splitDistances = dist;
  return out;
}

const EMPTY: SplitSetConfig = { splitCount: 1, splitList: ['Finish'], splitSets: {}, splitLaps: [0], lapDistances: [], graphicsTriggerNames: ['Finish'], graphicsTriggers: [0], graphicsSplits: [1], firstLap: 0, trackDistance: 400, totalLaps: 1 };

export default function SplitSetEditor({ events, start, version }: {
  events: Array<{ id: string; name: string }>;
  start: SplitSetInput | null;
  version: number | null;
}) {
  const router = useRouter();
  const base = start?.config ?? EMPTY;
  const [eventId, setEventId] = useState(start?.eventId ?? events[0]?.id ?? '');
  const [profile, setProfile] = useState(start?.profile ?? 'outdoor400');
  const [name, setName] = useState(start?.name ?? '');
  const [description, setDescription] = useState(start?.description ?? '');
  const [isActive, setIsActive] = useState(start?.isActive ?? true);
  const [track, setTrack] = useState(String(base.trackDistance));
  const [rows, setRows] = useState<Row[]>(rowsOf(base));
  const [raw, setRaw] = useState<string | null>(null); // the JSON box, when open
  const [problems, setProblems] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();

  const config = useMemo(() => configOf(rows, base, Number(track) || 0), [rows, base, track]);
  const live = useMemo(() => {
    if (raw === null) return checkSplitConfig(config);
    try { return checkSplitConfig(JSON.parse(raw)); } catch { return ['The JSON does not read']; }
  }, [raw, config]);
  const setRow = (i: number, patch: Partial<Row>) => { setSaved(false); setRows((old) => old.map((r, k) => (k === i ? { ...r, ...patch } : r))); };
  const n = rows.length;

  const save = () => startTransition(async () => {
    setSaved(false);
    let cfg = config;
    if (raw !== null) {
      try { cfg = JSON.parse(raw); } catch { setProblems(['The JSON does not read']); return; }
    }
    try {
      const out = await saveSplitSetAction({ id: start?.id ?? null, eventId, profile, name, description, isActive, config: cfg });
      setProblems(out.problems);
      if (out.problems.length === 0) {
        setSaved(true);
        if (!start?.id && out.id) router.push(`/split-sets/${encodeURIComponent(out.id)}`);
        else router.refresh();
      }
    } catch (err) {
      setProblems([err instanceof Error ? err.message : 'Could not save the split set']);
    }
  });

  return (
    <div className="mt-2">
      <div className="flex items-center gap-3 mb-4">
        <h1 className="text-2xl font-bold">{start?.id ? name || 'Split set' : 'New split set'}</h1>
        {version != null && <span className="text-sm text-gray-500">version {version}</span>}
        {start?.id && <a href={`/split-sets/new?from=${encodeURIComponent(start.id)}`} className="ml-auto text-sm text-blue-400 hover:text-blue-300">Copy to a new set</a>}
      </div>

      <div className="bg-gray-900 border border-gray-800 rounded-xl p-4 flex flex-wrap items-end gap-3">
        <label className="block"><span className="block text-xs text-gray-400 mb-1">Event</span>
          <select value={eventId} onChange={(e) => setEventId(e.target.value)} className={input}>
            {events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </label>
        <label className="block"><span className="block text-xs text-gray-400 mb-1">Track</span>
          <select value={profile} onChange={(e) => setProfile(e.target.value)} className={input}>
            {SPLIT_PROFILES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label className="block flex-1 min-w-64"><span className="block text-xs text-gray-400 mb-1">Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="800 Meters — Indoor · 200m track" className={`${input} w-full`} />
        </label>
        <label className="block"><span className="block text-xs text-gray-400 mb-1">Lap (m)</span>
          <input value={track} inputMode="decimal" onChange={(e) => setTrack(e.target.value)} className={`${input} w-20`} disabled={raw !== null} />
        </label>
        <label className="flex items-center gap-2 text-sm text-gray-300 pb-1.5">
          <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
          Offered to desks
        </label>
        <label className="block w-full"><span className="block text-xs text-gray-400 mb-1">Description</span>
          <input value={description} onChange={(e) => setDescription(e.target.value)} className={`${input} w-full`} />
        </label>
      </div>

      {raw === null ? (
        <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden mt-4">
          <table className="w-full" data-testid="split-rows">
            <thead>
              <tr className="text-left text-xs text-gray-500 uppercase tracking-wider border-b border-gray-800">
                <th className="px-4 py-2 w-12">#</th><th className="px-4 py-2">Split</th><th className="px-4 py-2 w-32">Distance (m)</th>
                <th className="px-4 py-2 w-28 text-right">FinishLynx countdown</th><th className="px-4 py-2 w-56">Graphics trigger</th><th className="px-4 py-2 w-24" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-b border-gray-800/50">
                  <td className="px-4 py-1.5 text-sm text-gray-500 tabular-nums">{i + 1}</td>
                  <td className="px-4 py-1.5"><input value={r.name} onChange={(e) => setRow(i, { name: e.target.value })} className={`${input} w-full`} /></td>
                  <td className="px-4 py-1.5"><input value={r.distance} inputMode="decimal" onChange={(e) => setRow(i, { distance: e.target.value })} className={`${input} w-24`} /></td>
                  <td className="px-4 py-1.5 text-sm text-gray-300 text-right tabular-nums">{n - 1 - i}</td>
                  <td className="px-4 py-1.5">
                    <label className="flex items-center gap-2 text-sm text-gray-400">
                      <input type="checkbox" checked={r.graphics} onChange={(e) => setRow(i, { graphics: e.target.checked, trigger: r.trigger || (i === n - 1 ? 'Finish' : r.name) })} />
                      {r.graphics && <input value={r.trigger} onChange={(e) => setRow(i, { trigger: e.target.value })} className={`${input} w-36`} />}
                    </label>
                  </td>
                  <td className="px-4 py-1.5 text-right">
                    {n > 1 && <button onClick={() => { setSaved(false); setRows((old) => old.filter((_, k) => k !== i)); }} className="text-sm text-gray-500 hover:text-red-400">Remove</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="px-4 py-2 flex items-center gap-4">
            <button onClick={() => { setSaved(false); setRows((old) => [...old, { name: '', distance: '', graphics: false, trigger: '' }]); }} className="text-sm text-blue-400 hover:text-blue-300">Add a split at the end</button>
            <span className="text-xs text-gray-500">FinishLynx knows each split by its countdown, so it is set for you: one per split, down to 0 at the finish.</span>
            <button onClick={() => setRaw(JSON.stringify(config, null, 2))} className="ml-auto text-sm text-gray-500 hover:text-gray-300">Advanced: edit as JSON</button>
          </div>
        </div>
      ) : (
        <div className="mt-4">
          <textarea value={raw} onChange={(e) => { setSaved(false); setRaw(e.target.value); }} spellCheck={false} rows={22}
            className="w-full px-3 py-2 bg-gray-900 border border-gray-800 rounded-xl text-xs font-mono text-gray-200 focus:outline-none focus:border-blue-500" />
          <p className="text-xs text-gray-500 mt-1">This is the set exactly as a desk reads it, groups and countdowns included. Reload the page to go back to the table without saving.</p>
        </div>
      )}

      {(problems.length > 0 || live.length > 0) && (
        <ul className="mt-3 text-sm text-red-400 list-disc pl-5" data-testid="split-set-problems">
          {[...new Set([...problems, ...live])].map((p) => <li key={p}>{p}</li>)}
        </ul>
      )}
      <div className="mt-4 flex items-center gap-3">
        <button onClick={save} disabled={pending || live.length > 0 || !name.trim()} className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-sm rounded-lg disabled:opacity-50">
          {pending ? 'Saving…' : start?.id ? 'Save' : 'Add split set'}
        </button>
        {saved && <span className="text-sm text-green-400">Saved. Desks get it at their next sync.</span>}
      </div>
    </div>
  );
}
