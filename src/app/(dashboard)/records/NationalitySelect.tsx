'use client';

import { useEffect, useRef, useState } from 'react';
import countries from '@/lib/records/countries.json';

const LIST = countries as Array<{ code: string; name: string }>;

/** A nation's flag (public/flags, the meet desk's files). Hidden when there is none for the code. */
export function Flag({ code }: { code: string | null | undefined }) {
  if (!code) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/flags/${code.toUpperCase()}.svg`} alt="" className="w-5 h-3.5 inline-block rounded-[1px] object-cover shrink-0"
      onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
  );
}

export function countryName(code: string | null | undefined): string | null {
  const c = (code ?? '').toUpperCase();
  return LIST.find((x) => x.code === c)?.name ?? null;
}

/**
 * A nationality, chosen from the meet desk's list of nations, with flags:
 * type to find one by name or code. A code already kept that is not in the
 * list stays shown as it is.
 */
export default function NationalitySelect({ value, onChange, className }: {
  value: string | null; onChange: (code: string | null) => void; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);

  const code = (value ?? '').toUpperCase();
  const q = query.trim().toLowerCase();
  const shown = q ? LIST.filter((c) => `${c.code} ${c.name}`.toLowerCase().includes(q)) : LIST;
  const pick = (c: string | null) => { onChange(c); setOpen(false); setQuery(''); };

  return (
    <div ref={box} className="relative" data-testid="set-nationality" data-value={code}>
      <button type="button" onClick={() => { setOpen(!open); setQuery(''); setTimeout(() => input.current?.focus(), 0); }}
        className={`${className ?? ''} flex items-center gap-2 text-left`}>
        {code ? <><Flag code={code} /><span className="truncate">{countryName(code) ?? code}</span><span className="text-gray-500">{code}</span></> : <span className="text-gray-500">Any</span>}
        <span className="ml-auto text-gray-500">▾</span>
      </button>
      {open && (
        <div className="absolute z-30 mt-1 w-full min-w-[16rem] bg-gray-900 border border-gray-700 rounded-lg shadow-xl">
          <div className="p-2 border-b border-gray-800">
            <input ref={input} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a nation…" aria-label="Find a nation"
              onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); if (e.key === 'Enter') { e.preventDefault(); if (shown.length === 1) pick(shown[0].code); } }}
              className="w-full px-2 py-1.5 bg-gray-950 border border-gray-700 rounded text-sm text-gray-200" />
          </div>
          <div className="max-h-64 overflow-y-auto">
            {code && <button type="button" onClick={() => pick(null)} className="w-full text-left px-3 py-1.5 text-sm italic text-gray-400 hover:bg-gray-800">Any</button>}
            {shown.length === 0 && <div className="px-3 py-2 text-sm text-gray-500">No nation matches</div>}
            {shown.map((c) => (
              <button key={c.code} type="button" onClick={() => pick(c.code)} data-code={c.code}
                className={`w-full text-left px-3 py-1.5 text-sm flex items-center gap-2 hover:bg-gray-800 ${c.code === code ? 'text-blue-300 bg-blue-600/10' : 'text-gray-200'}`}>
                <Flag code={c.code} />
                <span className="flex-1 min-w-0 truncate">{c.name}</span>
                <span className="text-gray-500 font-mono text-xs">{c.code}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
