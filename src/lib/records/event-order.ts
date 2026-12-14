/**
 * The order records are listed in: the way PTT numbers a meet's events on the desk.
 * Women first, then men; inside each, races shortest to longest, then hurdles
 * (steeplechase and walks after them), relays, vertical jumps, horizontal jumps,
 * throws, and combined events last.
 *
 * No server imports: the set page (a client component) uses this.
 */

export interface OrderableEvent {
  id: string;
  eventType: string;
  category?: string | null;
  distance?: number | null;
  sortOrder?: number | null;
}

export const EVENT_GROUPS = ['Races', 'Hurdles', 'Relays', 'Jumps', 'Throws', 'Combined', 'Other'] as const;
export type EventGroup = (typeof EVENT_GROUPS)[number];

const FIELD_ORDER = ['HJ', 'PV', 'LJ', 'TJ', 'SP', 'WT', 'DT', 'HT', 'JT'];
const COMBINED_ORDER = ['Pen', 'Hep', 'Dec'];

/** [block, position inside the block]; lower sorts first. */
export function eventRank(e: OrderableEvent | undefined): [number, number] {
  if (!e) return [9, 0];
  const d = e.distance ?? 0;
  const t = e.eventType;
  if (t === 'track_hurdles') return [1, d];
  if (t === 'track_steeplechase') return [1, 100000 + d];
  if (t === 'race_walk') return [1, 200000 + d];
  if (t === 'track_relay') return [2, d];
  if (t === 'field_jump_v' || t === 'field_jump_h' || t === 'field_throw') {
    const i = FIELD_ORDER.indexOf(e.id);
    const block = t === 'field_jump_v' ? 3 : t === 'field_jump_h' ? 4 : 5;
    return [block, i < 0 ? 99 : i];
  }
  if (t === 'combined') {
    const i = COMBINED_ORDER.indexOf(e.id);
    return [6, i < 0 ? 99 : i];
  }
  if (t.startsWith('track_')) return [0, d];
  // Cross country and anything a desk made up: after the stock list, in the list's own order.
  return [8, e.sortOrder ?? 0];
}

export function eventGroup(e: OrderableEvent | undefined): EventGroup {
  const [b] = eventRank(e);
  return b === 0 ? 'Races' : b === 1 ? 'Hurdles' : b === 2 ? 'Relays' : b === 3 || b === 4 ? 'Jumps' : b === 5 ? 'Throws' : b === 6 ? 'Combined' : 'Other';
}

export function compareEvents(a: OrderableEvent | undefined, b: OrderableEvent | undefined): number {
  const [ab, ap] = eventRank(a);
  const [bb, bp] = eventRank(b);
  return ab - bb || ap - bp || (a?.id ?? '').localeCompare(b?.id ?? '');
}

/** Women, then men, then anything else. */
export function genderRank(g: string | null | undefined): number {
  return g === 'F' ? 0 : g === 'M' ? 1 : 2;
}
