'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createRecordSet, updateRecordSet, searchRecordOrganizations } from './actions';
import { WA_AREAS } from '@/lib/records/wa-areas';
import NationalitySelect from './NationalitySelect';
import { COLLEGE_DIVISIONS, appliesToGap, appliesToLabel, appliesToOf, rulesFor, type AppliesTo } from '@/lib/records/applies-to';
import { RECORD_SCOPES } from '@/types';
import type { RecordCondition } from '@/types';

interface RecordSetData {
  id: string;
  name: string;
  abbreviation: string;
  description: string | null;
  scope: string;
  gender: string | null;
  season: string | null;
  organizationId: string | null;
  venueId?: string | null;
  meetSeriesId?: string | null;
  eligibilityRules: unknown;
  isPublic: boolean | null;
  notes: string | null;
  breakPolicy?: string | null;
}

interface AnchorOptions {
  venues: Array<{ id: string; name: string; state: string | null }>;
  meetSeries: Array<{ id: string; name: string; venueId: string | null }>;
}

interface Props {
  recordSet?: RecordSetData | null;
  anchors: AnchorOptions;
}

export default function RecordSetForm({ recordSet, anchors }: Props) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState('');
  const isEdit = !!recordSet;

  const [name, setName] = useState(recordSet?.name ?? '');
  const [abbreviation, setAbbreviation] = useState(recordSet?.abbreviation ?? '');
  const [description, setDescription] = useState(recordSet?.description ?? '');
  const [scope, setScope] = useState(recordSet?.scope ?? 'facility');
  const [gender, setGender] = useState(recordSet?.gender ?? '');
  const [season, setSeason] = useState(recordSet?.season ?? '');
  const [isPublic, setIsPublic] = useState(recordSet?.isPublic ?? true);
  const [breakPolicy, setBreakPolicy] = useState(recordSet?.breakPolicy ?? 'auto');
  const [notes, setNotes] = useState(recordSet?.notes ?? '');
  // What the set belongs to: a venue (course and facility records) or a meet
  // series (meet and race records). One or the other, or neither.
  const [anchor, setAnchor] = useState(
    recordSet?.venueId ? `venue:${recordSet.venueId}` : recordSet?.meetSeriesId ? `series:${recordSet.meetSeriesId}` : ''
  );

  // Who can break it (lib/records/applies-to): a school, a college division, a
  // nationality, an age group. The rules themselves stay editable under Advanced.
  const existingRules = (recordSet?.eligibilityRules as RecordCondition[]) ?? [];
  const [who, setWho] = useState<AppliesTo>(() => appliesToOf(existingRules));
  const [advanced, setAdvanced] = useState(false);
  const [rulesJson, setRulesJson] = useState(JSON.stringify(existingRules, null, 2));
  const [orgQuery, setOrgQuery] = useState('');
  const [orgHits, setOrgHits] = useState<Array<{ id: string; name: string; state: string | null; kind: string | null }>>([]);
  const builtRules = rulesFor(who, existingRules);
  const forValue = who.for.kind === 'division' ? `division:${who.for.division}` : who.for.kind;
  const setFor = (v: string) => setWho({
    ...who,
    for: v === 'school' ? (who.for.kind === 'school' ? who.for : { kind: 'school', organizationId: '', name: '' })
      : v === 'college' ? { kind: 'college' } : v === 'high_school' ? { kind: 'high_school' }
      : v.startsWith('division:') ? { kind: 'division', division: v.slice(9) } : { kind: 'anyone' },
  });
  const findOrgs = async (q: string) => {
    setOrgQuery(q);
    setOrgHits(q.trim().length >= 2 ? await searchRecordOrganizations(q) : []);
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !abbreviation.trim()) {
      setError('Name and abbreviation are required');
      return;
    }

    let parsedRules: unknown[] = builtRules;
    if (advanced) {
      try {
        parsedRules = JSON.parse(rulesJson);
        if (!Array.isArray(parsedRules)) throw new Error('Rules must be an array');
      } catch {
        setError('Invalid eligibility rules JSON');
        return;
      }
    }
    if (!advanced && who.for.kind === 'school' && !who.for.organizationId) {
      setError('Choose the school these records belong to');
      return;
    }
    // A school's set is the school's: the organization it is filed under.
    const school = appliesToOf(parsedRules).for;

    setError('');

    const data = {
      name: name.trim(),
      abbreviation: abbreviation.trim().toUpperCase(),
      description: description.trim() || undefined,
      scope,
      gender: gender || undefined,
      season: season || undefined,
      eligibilityRules: parsedRules,
      organizationId: (school.kind === 'school' ? school.organizationId : null) as unknown as string,
      venueId: anchor.startsWith('venue:') ? anchor.slice(6) : null,
      meetSeriesId: anchor.startsWith('series:') ? anchor.slice(7) : null,
      isPublic,
      notes: notes.trim() || undefined,
      breakPolicy,
    };

    startTransition(async () => {
      try {
        if (isEdit && recordSet) {
          await updateRecordSet(recordSet.id, data);
        } else {
          await createRecordSet(data);
        }
        router.push('/records');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Something went wrong');
      }
    });
  }

  const inputClass = 'w-full px-3 py-2 bg-gray-800 border border-gray-700 rounded-lg text-sm text-gray-200 placeholder-gray-500 focus:outline-none focus:border-blue-500';
  const labelClass = 'block text-xs text-gray-400 mb-1';

  return (
    <form onSubmit={handleSubmit} className="max-w-2xl space-y-6">
      {error && (
        <div className="px-4 py-3 bg-red-500/10 border border-red-500/20 rounded-lg text-sm text-red-400">
          {error}
        </div>
      )}

      {/* Identity */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl p-6">
        <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-wider mb-4">Identity</h2>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className={labelClass}>Name *</label>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)}
              placeholder="SEC Indoor Conference Records" className={inputClass} />
          </div>
          <div>
            <label className={labelClass}>Abbreviation *</label>
            <input type="text" value={abbreviation} onChange={(e) => setAbbreviation(e.target.value)}
              placeholder="SEC-IR" className={inputClass} maxLength={10} />
          </div>
          <div className="col-span-2">
            <label className={labelClass}>Description</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)}
              rows={2} className={inputClass} placeholder="Optional description..." />
          </div>
        </div>
      </div>

      {/* Scope & Filters */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl p-6">
        <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-wider mb-4">Scope & Filters</h2>
        <div className="grid grid-cols-3 gap-4">
          <div>
            <label className={labelClass}>Scope *</label>
            <select value={scope} onChange={(e) => setScope(e.target.value)} className={inputClass}>
              {RECORD_SCOPES.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>Gender</label>
            <select value={gender} onChange={(e) => setGender(e.target.value)} className={inputClass}>
              <option value="">Both (M & F)</option>
              <option value="M">Men</option>
              <option value="F">Women</option>
            </select>
          </div>
          <div>
            <label className={labelClass}>Season</label>
            <select value={season} onChange={(e) => setSeason(e.target.value)} className={inputClass}>
              <option value="">Both</option>
              <option value="indoor">Indoor</option>
              <option value="outdoor">Outdoor</option>
            </select>
          </div>
        </div>
        <div className="mt-4">
          <label className={labelClass}>Belongs to</label>
          <select value={anchor} onChange={(e) => setAnchor(e.target.value)} className={inputClass}>
            <option value="">Nothing in particular (state, conference, school, national)</option>
            {anchors.venues.length > 0 && (
              <optgroup label="A venue: its course or facility records">
                {anchors.venues.map((v) => (
                  <option key={v.id} value={`venue:${v.id}`}>{v.name}{v.state ? `, ${v.state}` : ''}</option>
                ))}
              </optgroup>
            )}
            {anchors.meetSeries.length > 0 && (
              <optgroup label="A meet series: its meet and race records">
                {anchors.meetSeries.map((m) => (
                  <option key={m.id} value={`series:${m.id}`}>{m.name}</option>
                ))}
              </optgroup>
            )}
          </select>
          <p className="mt-1 text-xs text-gray-600">
            Venues and meet series are added under <a href="/venues" className="text-blue-400 hover:text-blue-300">Venues</a>, or by a desk saving a course.
          </p>
        </div>
        <div className="mt-4">
          <label className="flex items-center gap-2 text-sm text-gray-400">
            <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)}
              className="rounded border-gray-600" />
            Publicly visible
          </label>
        </div>
        <div className="mt-4">
          <label className="block text-xs text-gray-400 mb-1">Desks</label>
          <select value={breakPolicy} onChange={(e) => setBreakPolicy(e.target.value)} className={inputClass}>
            <option value="auto">Desks update it when a record is broken</option>
            <option value="confirm">Desks update it after the desk confirms a break</option>
            <option value="watch">Watch only: desks show it, never change it</option>
          </select>
          <p className="mt-1 text-xs text-gray-600">
            Watch only is for sets kept by the body that owns them (world, national, state): a meet desk shows a mark under one,
            and Nexus Online refuses any change a desk sends to it. Edits here still work.
          </p>
        </div>
      </div>

      {/* Who can break it */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl p-6">
        <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-wider mb-2">Can be broken by</h2>
        <p className="text-xs text-gray-500 mb-4">
          Whose records these are. A meet desk only lets an athlete who fits break one: a school&apos;s by its own athletes,
          a division&apos;s by teams matched to a school in it, a national record by that nationality, an area record by the countries of that area, an age group by birth date.
        </p>
        {!advanced && (
          <>
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
              <div>
                <label className={labelClass}>For</label>
                <select value={forValue} onChange={(e) => setFor(e.target.value)} className={inputClass}>
                  <option value="anyone">Anyone</option>
                  <option value="school">One school</option>
                  <option value="college">Any college (teams matched to a school)</option>
                  {COLLEGE_DIVISIONS.map((d) => <option key={d.value} value={`division:${d.value}`}>{d.label} schools</option>)}
                  <option value="high_school">High school athletes</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>Nationality</label>
                <NationalitySelect value={who.nationality} onChange={(c) => setWho({ ...who, nationality: c })} className={inputClass} />
              </div>
              <div>
                <label className={labelClass}>Area (African, NACAC…)</label>
                <select value={who.area ?? ''} onChange={(e) => setWho({ ...who, area: e.target.value || null })} className={inputClass} data-testid="set-area">
                  <option value="">Any</option>
                  {WA_AREAS.map((a) => <option key={a.key} value={a.key}>{a.label} ({a.members.length} federations)</option>)}
                </select>
              </div>
              <div>
                <label className={labelClass}>Age group (U20, M35…)</label>
                <input type="text" value={who.ageGroup ?? ''} maxLength={4} placeholder="Any"
                  onChange={(e) => setWho({ ...who, ageGroup: e.target.value.toUpperCase() || null })} className={`${inputClass} uppercase`} />
              </div>
            </div>
            {who.for.kind === 'school' && (
              <div className="mt-4">
                <label className={labelClass}>School</label>
                {who.for.organizationId ? (
                  <div className="flex items-center gap-3 text-sm text-gray-200">
                    <span>{who.for.name || 'The school it is linked to'}</span>
                    <button type="button" onClick={() => setWho({ ...who, for: { kind: 'school', organizationId: '', name: '' } })} className="text-xs text-blue-400 hover:text-blue-300">Change</button>
                  </div>
                ) : (
                  <>
                    <input type="text" value={orgQuery} onChange={(e) => void findOrgs(e.target.value)} placeholder="Search organizations by name…" className={inputClass} />
                    {orgHits.length > 0 && (
                      <div className="mt-1 max-h-48 overflow-y-auto border border-gray-700 rounded-lg divide-y divide-gray-800">
                        {orgHits.map((o) => (
                          <button type="button" key={o.id} onClick={() => { setWho({ ...who, for: { kind: 'school', organizationId: o.id, name: o.name } }); setOrgHits([]); setOrgQuery(''); }}
                            className="w-full text-left px-3 py-1.5 text-sm text-gray-200 hover:bg-gray-800">
                            {o.name}<span className="text-xs text-gray-500 ml-2">{[o.state, o.kind].filter(Boolean).join(' · ')}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
            <p className="mt-3 text-sm text-gray-300">{appliesToLabel(who)}</p>
            {appliesToGap(scope, who) && <p className="mt-1 text-xs text-amber-400">{appliesToGap(scope, who)}</p>}
          </>
        )}
        <label className="mt-3 flex items-center gap-2 text-xs text-gray-500">
          <input type="checkbox" checked={advanced} className="rounded border-gray-600"
            onChange={(e) => { if (e.target.checked) setRulesJson(JSON.stringify(builtRules, null, 2)); else { try { setWho(appliesToOf(JSON.parse(rulesJson))); } catch { /* keep the builder's */ } } setAdvanced(e.target.checked); }} />
          Advanced: edit the rules as JSON
        </label>
        {advanced && (
          <textarea value={rulesJson} onChange={(e) => setRulesJson(e.target.value)} rows={6}
            className={`${inputClass} font-mono text-xs mt-2`} spellCheck={false} />
        )}
      </div>

      {/* Notes */}
      <div className="bg-gray-900 border border-gray-800 rounded-xl p-6">
        <h2 className="text-sm font-semibold text-gray-300 uppercase tracking-wider mb-4">Notes</h2>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          className={inputClass}
          placeholder="Internal notes..."
        />
      </div>

      {/* Actions */}
      <div className="flex items-center gap-3 pt-2">
        <button
          type="submit"
          disabled={isPending}
          className="px-6 py-2.5 bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-50"
        >
          {isPending ? 'Saving...' : isEdit ? 'Save Changes' : 'Create Record Set'}
        </button>
        <button
          type="button"
          onClick={() => router.push('/records')}
          className="px-6 py-2.5 bg-gray-700 hover:bg-gray-600 text-white text-sm rounded-lg transition-colors"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
