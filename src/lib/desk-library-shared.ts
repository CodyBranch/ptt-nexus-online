/**
 * The parts of the desk library that need no database: the lists and the
 * checks. The dashboard forms run them in the browser as you type; the server
 * runs them again before it saves (src/lib/desk-library.ts).
 */
import type { SplitSetConfig } from '@/db/schema';

export const SPLIT_PROFILES = [
  { id: 'outdoor400', label: 'Outdoor · 400m track', venue: 'outdoor', tracking: false },
  { id: 'outdoorTracking', label: 'Outdoor · tracking', venue: 'outdoor', tracking: true },
  { id: 'indoor200', label: 'Indoor · 200m track', venue: 'indoor', tracking: false },
  { id: 'indoor300', label: 'Indoor · 300m track', venue: 'indoor', tracking: false },
  { id: 'indoorTracking', label: 'Indoor · tracking', venue: 'indoor', tracking: true },
] as const;

export const EVENT_TYPES = [
  'track_sprint', 'track_hurdles', 'track_middle', 'track_distance', 'track_steeplechase', 'race_walk',
  'track_relay', 'field_jump_h', 'field_jump_v', 'field_throw', 'combined',
] as const;
export const EVENT_CATEGORIES = ['STRAIGHT', 'RUN', 'RELAY', 'FIELD', 'COMBINED'] as const;

export interface EventTypeInput {
  id: string;
  name: string;
  shortName: string;
  eventType: string;
  category: string;
  indRel: string;
  distance: number | null;
  units: string;
  venueFilter: string;
  sortOrder: number;
  hytekEvent: string;
  hytekStroke: string;
  isActive: boolean;
}

/** What a record needs, worked out from the kind of event (as scripts/seed-events.ts did). */
export function recordTraits(e: Pick<EventTypeInput, 'eventType' | 'category' | 'distance'>) {
  const isWindAffected =
    e.eventType === 'field_jump_h' ||
    (e.eventType === 'track_sprint' && e.distance != null && e.distance <= 200) ||
    (e.eventType === 'track_hurdles' && e.distance != null && e.distance <= 110);
  const lowerIsBetter = e.category !== 'FIELD' && e.category !== 'COMBINED';
  const markFormat =
    e.category === 'COMBINED' ? 'points'
      : e.eventType === 'field_jump_v' ? 'height'
        : e.category === 'FIELD' ? 'distance' : 'time';
  return { isWindAffected, lowerIsBetter, markFormat };
}

export function checkEventType(e: EventTypeInput): string[] {
  const out: string[] = [];
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,23}$/.test(e.id)) out.push('The code is letters, digits, dot, dash or underscore, up to 24, with no spaces');
  if (/^XC-/i.test(e.id)) out.push('Codes starting XC- are cross country events, which are not kept here');
  if (!e.name.trim()) out.push('Give the event a name');
  if (!e.shortName.trim()) out.push('Give the event a short name');
  if (!(EVENT_TYPES as readonly string[]).includes(e.eventType)) out.push('Choose the kind of event');
  if (!(EVENT_CATEGORIES as readonly string[]).includes(e.category)) out.push('Choose the category');
  if (e.indRel !== 'I' && e.indRel !== 'R') out.push('Individual or relay');
  if (e.units !== 'M' && e.units !== 'E') out.push('Metric or English');
  if (!['indoor', 'outdoor', 'both'].includes(e.venueFilter)) out.push('Indoor, outdoor or both');
  if (e.distance != null && !(Number.isFinite(e.distance) && e.distance > 0)) out.push('The distance is a number of metres above 0, or empty');
  if ((e.category === 'RELAY') !== (e.indRel === 'R')) out.push('A relay is in the RELAY category and nothing else is');
  if (!Number.isFinite(e.sortOrder)) out.push('The sort order is a number');
  return out;
}

/**
 * A split set a desk can use. The rule that matters most: FinishLynx knows
 * each split by its countdown (splitLaps), so the countdowns are one per split,
 * never repeated, and the last split is 0.
 */
export function checkSplitConfig(c: SplitSetConfig): string[] {
  const out: string[] = [];
  const isNums = (a: unknown): a is number[] => Array.isArray(a) && a.every((n) => typeof n === 'number' && Number.isFinite(n));
  if (!c || typeof c !== 'object') return ['The split set is not an object'];
  if (!Array.isArray(c.splitList) || c.splitList.length === 0 || !c.splitList.every((s) => typeof s === 'string' && s.trim())) {
    return ['Every split needs a name, and there must be at least one'];
  }
  const n = c.splitList.length;
  if (c.splitCount !== n) out.push(`splitCount is ${c.splitCount} but there are ${n} splits`);
  if (new Set(c.splitList).size !== n) out.push('Two splits have the same name');
  if (!isNums(c.splitLaps) || c.splitLaps.length !== n) out.push('There must be one FinishLynx countdown for each split');
  else {
    if (new Set(c.splitLaps).size !== n) out.push('A FinishLynx countdown is repeated: each split needs its own');
    if (c.splitLaps[n - 1] !== 0) out.push('The last split (the finish) must count down to 0');
    if (c.splitLaps.some((v, i) => i > 0 && v >= c.splitLaps[i - 1])) out.push('The countdowns must go down from the first split to the finish');
  }
  if (c.splitDistances !== undefined) {
    if (!isNums(c.splitDistances) || c.splitDistances.length !== n) out.push('There must be one distance for each split');
    else if (c.splitDistances.some((v, i) => i > 0 && v <= c.splitDistances![i - 1])) out.push('The split distances must go up');
  }
  if (!isNums(c.lapDistances)) out.push('lapDistances must be a list of numbers');
  if (!isNums(c.graphicsTriggers) || !isNums(c.graphicsSplits) || !Array.isArray(c.graphicsTriggerNames)) out.push('The graphics triggers must be lists');
  else {
    if (c.graphicsTriggers.length !== c.graphicsSplits.length || c.graphicsTriggers.length !== c.graphicsTriggerNames.length) out.push('The graphics trigger lists are not the same length');
    if (c.graphicsSplits.some((i) => !Number.isInteger(i) || i < 1 || i > n)) out.push('A graphics trigger points at a split that is not there');
  }
  if (!c.splitSets || typeof c.splitSets !== 'object' || Array.isArray(c.splitSets)) out.push('splitSets must be an object');
  else for (const [k, v] of Object.entries(c.splitSets)) {
    if (!isNums(v) || v.some((i) => !Number.isInteger(i) || i < 1 || i > n)) out.push(`The group "${k}" points at a split that is not there`);
  }
  if (!(typeof c.trackDistance === 'number' && c.trackDistance > 0)) out.push('The track distance must be above 0');
  if (!(typeof c.totalLaps === 'number' && c.totalLaps >= 0)) out.push('totalLaps must be a number');
  if (typeof c.firstLap !== 'number') out.push('firstLap must be a number');
  return out;
}

export interface SplitSetInput {
  id: string | null;
  eventId: string;
  profile: string;
  name: string;
  description: string;
  isActive: boolean;
  config: SplitSetConfig;
}
