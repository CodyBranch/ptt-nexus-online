/**
 * The USTFCCCA records lists we load, and their addresses (no server code:
 * the Records page shows these).
 *
 * One list per division and season: their "All-Dates (Combined)" lists put
 * indoor and outdoor marks together, and an indoor 200m must not be held to
 * an outdoor record. The outdoor lists carry the decathlon and heptathlon.
 *
 * Sublist 3, "All-Dates Legal", is the all-time record. Sublist 1 is
 * in-season marks only and leaves out records set in an Olympic or national
 * meet (Joyner-Kersee's 7.24 long jump, Baylor's 2:55.91 4x400), putting a
 * lesser mark in their place.
 */

/** The desk's teams.college_division value a division's list is for; null for the Collegiate lists (any college athlete). */
export type UstfcccaDivision = 'ncaa_d1' | 'ncaa_d2' | 'ncaa_d3' | 'naia' | 'njcaa' | 'njcaa_d1' | 'njcaa_d3';

export interface UstfcccaList {
  label: string;
  season: 'indoor' | 'outdoor';
  list: number;
  division: UstfcccaDivision | null;
}

export const USTFCCCA_SUBLIST = 3;

export const USTFCCCA_LISTS: UstfcccaList[] = [
  { label: 'Collegiate', season: 'indoor', list: 1, division: null },
  { label: 'Collegiate', season: 'outdoor', list: 3, division: null },
  { label: 'NCAA Division I', season: 'indoor', list: 33, division: 'ncaa_d1' },
  { label: 'NCAA Division I', season: 'outdoor', list: 106, division: 'ncaa_d1' },
  { label: 'NCAA Division II', season: 'indoor', list: 8, division: 'ncaa_d2' },
  { label: 'NCAA Division II', season: 'outdoor', list: 49, division: 'ncaa_d2' },
  { label: 'NCAA Division III', season: 'indoor', list: 9, division: 'ncaa_d3' },
  { label: 'NCAA Division III', season: 'outdoor', list: 36, division: 'ncaa_d3' },
  { label: 'NAIA', season: 'indoor', list: 86, division: 'naia' },
  { label: 'NAIA', season: 'outdoor', list: 89, division: 'naia' },
  { label: 'NJCAA', season: 'indoor', list: 10, division: 'njcaa' },
  { label: 'NJCAA', season: 'outdoor', list: 68, division: 'njcaa' },
  // NJCAA's own divisions. Desks know a school as NJCAA only, not which
  // division, so these sets are shown here but match no athlete on a desk
  // until schools carry their NJCAA division.
  { label: 'NJCAA Division I', season: 'indoor', list: 154, division: 'njcaa_d1' },
  { label: 'NJCAA Division I', season: 'outdoor', list: 156, division: 'njcaa_d1' },
  { label: 'NJCAA Division III', season: 'outdoor', list: 52475, division: 'njcaa_d3' },
];

export const USTFCCCA_API = 'https://www.ustfccca.org/iz/records-lists/api/v1';

/**
 * Where our server reads the lists: web4, the host where the USTFCCCA lets
 * server calls through for the rankings feed. www.ustfccca.org answers
 * Node's fetch (and so Vercel) with a Cloudflare browser check. As of
 * 2026-11-30 their web4 rule covers the rankings path only: the records
 * API on web4 is challenged too (a first request or two got through, then
 * 403 every time), so the pull waits on the USTFCCCA extending the rule.
 */
export const USTFCCCA_SERVER_API = 'https://web4.ustfccca.org/iz/records-lists/api/v1';

export const ustfcccaListUrl = (list: number, sublist: number = USTFCCCA_SUBLIST) =>
  `${USTFCCCA_API}/atb-lists/${list}/records?sublist=${sublist}`;

/** The list's page on their site, for people (the API address answers JSON). */
export const ustfcccaListPage = (list: number) => `https://www.ustfccca.org/iz/records-lists/atb-lists/${list}`;
