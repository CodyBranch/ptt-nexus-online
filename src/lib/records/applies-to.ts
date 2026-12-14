/**
 * Who a record set is for, in plain terms, and the eligibility rules that say
 * so (record_sets.eligibility_rules). The same shapes the meet desks read and
 * write: a school is `organization_id` (with the school's name as `label`), a
 * college division `college_division`, any college `is_collegiate`, plus a
 * nationality and an age group, which combine (a national U20 record). An
 * area record (African, NACAC...) is `area`: only athletes of that World
 * Athletics area's member federations (wa-areas.ts).
 * Rules this does not manage are kept as they are.
 */
import { waArea } from './wa-areas';

export const COLLEGE_DIVISIONS: Array<{ value: string; label: string }> = [
  { value: 'ncaa_d1', label: 'NCAA Division I' },
  { value: 'ncaa_d2', label: 'NCAA Division II' },
  { value: 'ncaa_d3', label: 'NCAA Division III' },
  { value: 'naia', label: 'NAIA' },
  { value: 'njcaa', label: 'NJCAA' },
  { value: 'njcaa_d1', label: 'NJCAA Division I' },
  { value: 'njcaa_d3', label: 'NJCAA Division III' },
];

export interface SetRule { type: string; value?: unknown; label?: string }

export type SetFor =
  | { kind: 'anyone' }
  | { kind: 'school'; organizationId: string; name: string }
  | { kind: 'college' }
  | { kind: 'division'; division: string }
  | { kind: 'high_school' };

export interface AppliesTo {
  for: SetFor; nationality: string | null; ageGroup: string | null;
  /** A World Athletics area (wa-areas.ts key): only athletes of its member federations. */
  area?: string | null;
}

const MANAGED = new Set(['any', 'organization_id', 'is_collegiate', 'college_division', 'is_high_school', 'nationality', 'age_group', 'area']);

export function parseRules(rules: unknown): SetRule[] {
  let r: unknown = rules;
  if (typeof r === 'string') { try { r = JSON.parse(r); } catch { r = []; } }
  return Array.isArray(r) ? (r.filter((x) => x && typeof x === 'object' && typeof (x as SetRule).type === 'string') as SetRule[]) : [];
}

export function appliesToOf(rules: unknown): AppliesTo {
  const list = parseRules(rules);
  const get = (t: string) => list.find((r) => r.type === t);
  const text = (r: SetRule | undefined) => (r && r.value != null && String(r.value).trim() ? String(r.value).trim() : null);
  let f: SetFor = { kind: 'anyone' };
  const org = get('organization_id'); const div = get('college_division');
  if (text(org)) f = { kind: 'school', organizationId: text(org)!, name: org!.label ?? '' };
  else if (text(div)) f = { kind: 'division', division: text(div)! };
  else if (get('is_collegiate')) f = { kind: 'college' };
  else if (get('is_high_school')) f = { kind: 'high_school' };
  return { for: f, nationality: text(get('nationality'))?.toUpperCase() ?? null, ageGroup: text(get('age_group'))?.toUpperCase() ?? null, area: waArea(text(get('area')))?.key ?? null };
}

export function rulesFor(a: AppliesTo, keep?: unknown): SetRule[] {
  const out: SetRule[] = [];
  const f = a.for;
  if (f.kind === 'school') out.push({ type: 'organization_id', value: f.organizationId, label: f.name });
  else if (f.kind === 'college') out.push({ type: 'is_collegiate', value: true });
  else if (f.kind === 'division') out.push({ type: 'college_division', value: f.division });
  else if (f.kind === 'high_school') out.push({ type: 'is_high_school', value: true });
  if (a.nationality && a.nationality.trim()) out.push({ type: 'nationality', value: a.nationality.trim().toUpperCase() });
  if (waArea(a.area)) out.push({ type: 'area', value: waArea(a.area)!.key });
  if (a.ageGroup && a.ageGroup.trim()) out.push({ type: 'age_group', value: a.ageGroup.trim().toUpperCase().replace(/\s+/g, '') });
  return out.concat(parseRules(keep).filter((r) => !MANAGED.has(r.type)));
}

export function appliesToLabel(a: AppliesTo): string {
  const f = a.for;
  const who =
    f.kind === 'school' ? `${f.name || 'One school'} athletes`
    : f.kind === 'college' ? 'College athletes of linked schools'
    : f.kind === 'division' ? `${COLLEGE_DIVISIONS.find((d) => d.value === f.division)?.label ?? f.division} schools`
    : f.kind === 'high_school' ? 'High school athletes'
    : 'Anyone';
  const area = waArea(a.area);
  const extra = [a.nationality ? `nationality ${a.nationality}` : null, area ? `the ${area.label} area` : null, a.ageGroup ? a.ageGroup : null].filter(Boolean).join(', ');
  return extra ? (f.kind === 'anyone' ? `Anyone of ${extra}` : `${who}, ${extra}`) : who;
}

/** What a set of this scope is missing to be held to its own athletes, or null. */
export function appliesToGap(scope: string, a: AppliesTo): string | null {
  if (scope === 'school' && a.for.kind !== 'school') return 'Not linked to a school: any athlete can break these records';
  if (scope === 'collegiate' && a.for.kind !== 'college' && a.for.kind !== 'division') return 'Not held to college teams: any athlete can break these records';
  if (scope === 'national' && !a.nationality && a.for.kind !== 'high_school') return 'No nationality set: an athlete of any country can break these records';
  if (scope === 'area' && !a.area) return 'No area set: an athlete of any country can break these records';
  return null;
}
