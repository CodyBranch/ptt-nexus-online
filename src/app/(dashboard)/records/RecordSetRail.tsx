'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { RECORD_SCOPES } from '@/types';
import { appliesToGap, appliesToOf } from '@/lib/records/applies-to';

export interface RailSet {
  id: string; name: string; abbreviation: string; scope: string; season: string | null;
  recordCount: number; anchorName: string | null; organizationName: string | null; eligibilityRules: unknown;
}

/** The sections of the list, in this order (the desk's); a scope not named here follows them. */
const SECTION_ORDER: string[] = ['meet', 'facility', 'school', 'conference', 'state', 'national', 'collegiate', 'area', 'world', 'custom'];
const scopeLabel = (scope: string) => RECORD_SCOPES.find((s) => s.value === scope)?.label ?? scope;

/** Every record set, in sections by kind, with a search. The set that is open is marked. */
export default function RecordSetRail({ sets }: { sets: RailSet[] }) {
  const pathname = usePathname();
  const openId = /^\/records\/([^/]+)/.exec(pathname ?? '')?.[1] ?? null;
  const [find, setFind] = useState('');
  const shown = useMemo(() => {
    const f = find.trim().toLowerCase();
    return f ? sets.filter((s) => `${s.name} ${s.abbreviation} ${s.anchorName ?? ''} ${s.organizationName ?? ''}`.toLowerCase().includes(f)) : sets;
  }, [sets, find]);
  const scopes = SECTION_ORDER.filter((x) => shown.some((s) => s.scope === x))
    .concat([...new Set(shown.map((s) => s.scope))].filter((x) => !SECTION_ORDER.includes(x)));

  return (
    <aside className="w-72 shrink-0 sticky top-6 self-start max-h-[calc(100vh-3rem)] flex flex-col bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
      <div className="p-3 border-b border-gray-800">
        <div className="flex items-center justify-between mb-2">
          <Link href="/records" prefetch={false} className="text-sm font-semibold text-gray-200 hover:text-white">Record sets <span className="text-gray-600 font-normal">{sets.length}</span></Link>
          <Link href="/records/new" prefetch={false} className="px-2 py-1 text-xs bg-blue-600 hover:bg-blue-500 text-white rounded-md">+ New</Link>
        </div>
        <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a set"
          className="w-full px-2.5 py-1.5 bg-gray-800 border border-gray-700 rounded-md text-sm text-gray-200 placeholder-gray-500 focus:outline-none focus:border-blue-500" />
      </div>
      <div className="overflow-y-auto py-1">
        {sets.length === 0 && <div className="px-3 py-6 text-sm text-gray-600 text-center">No record sets yet.</div>}
        {sets.length > 0 && shown.length === 0 && <div className="px-3 py-6 text-sm text-gray-500 text-center">No set matches that.</div>}
        {scopes.map((scope) => (
          <div key={scope} className="mb-1">
            <div className="px-3 pt-2 pb-1 text-[10px] uppercase tracking-wider text-gray-500">{scopeLabel(scope)}</div>
            {shown.filter((s) => s.scope === scope).map((s) => {
              const open = s.id === openId;
              const gap = appliesToGap(s.scope, appliesToOf(s.eligibilityRules));
              return (
                <Link key={s.id} href={`/records/${s.id}`} prefetch={false} title={gap ?? undefined}
                  className={`flex items-start gap-2 px-3 py-1.5 border-l-2 ${open ? 'border-blue-500 bg-blue-500/10' : 'border-transparent hover:bg-gray-800/60'}`}>
                  <span className="mt-0.5 w-9 shrink-0 text-[10px] font-mono text-gray-400 text-center bg-gray-800 border border-gray-700 rounded px-1 py-0.5 truncate">{s.abbreviation}</span>
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm leading-snug ${open ? 'text-white' : 'text-gray-300'}`}>{s.name}</span>
                    <span className="block text-[11px] text-gray-500">
                      {s.recordCount} record{s.recordCount === 1 ? '' : 's'}
                      {s.season ? ` · ${s.season === 'indoor' ? 'Indoor' : 'Outdoor'}` : ''}
                      {gap && <span className="text-amber-400"> · open to anyone</span>}
                    </span>
                  </span>
                </Link>
              );
            })}
          </div>
        ))}
      </div>
    </aside>
  );
}
