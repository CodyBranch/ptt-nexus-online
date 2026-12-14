/**
 * World Athletics' six areas and their member federations, for area records
 * (African, Asian, European, NACAC, Oceanian, South American): an area record
 * can be broken only by an athlete of a federation in that area.
 *
 * Codes are World Athletics' three-letter federation codes, as a meet desk
 * keeps them on the athlete. 214 federations in all. The same list as the
 * desk's (ptt-nexus-manager src/shared/records/wa-areas.ts): keep them alike.
 */
export interface WaArea { key: string; label: string; adjective: string; members: string[] }

export const WA_AREAS: WaArea[] = [
  { key: 'africa', label: 'Africa', adjective: 'African', members: 'ALG ANG BEN BOT BUR BDI CMR CPV CAF CHA COM CGO COD CIV DJI EGY GEQ ERI SWZ ETH GAB GAM GHA GUI GBS KEN LES LBR LBA MAD MAW MLI MTN MRI MAR MOZ NAM NIG NGR RWA STP SEN SEY SLE SOM RSA SSD SUD TAN TOG TUN UGA ZAM ZIM'.split(' ') },
  { key: 'asia', label: 'Asia', adjective: 'Asian', members: 'AFG BRN BAN BHU BRU CAM CHN TPE HKG IND INA IRI IRQ JPN JOR KAZ PRK KOR KUW KGZ LAO LBN MAC MAS MDV MGL MYA NEP OMA PAK PLE PHI QAT KSA SGP SRI SYR TJK THA TLS TKM UAE UZB VIE YEM'.split(' ') },
  { key: 'europe', label: 'Europe', adjective: 'European', members: 'ALB AND ARM AUT AZE BLR BEL BIH BUL CRO CYP CZE DEN EST FIN FRA GEO GER GIB GBR GRE HUN ISL IRL ISR ITA KOS LAT LIE LTU LUX MLT MDA MON MNE NED MKD NOR POL POR ROU RUS SMR SRB SVK SLO ESP SWE SUI TUR UKR'.split(' ') },
  { key: 'nacac', label: 'NACAC', adjective: 'NACAC', members: 'AIA ANT ARU BAH BAR BIZ BER IVB CAN CAY CRC CUB DMA DOM ESA GRN GUA HAI HON JAM MEX MSR NCA PUR SKN LCA VIN TTO TKS USA ISV'.split(' ') },
  { key: 'oceania', label: 'Oceania', adjective: 'Oceanian', members: 'ASA AUS COK FIJ PYF GUM KIR MHL FSM NRU NZL NFI NMI PLW PNG SAM SOL TGA TUV VAN'.split(' ') },
  { key: 'south_america', label: 'South America', adjective: 'South American', members: 'ARG BOL BRA CHI COL ECU GUY PAN PAR PER SUR URU VEN'.split(' ') },
];

/** Other spellings of a federation's code seen in entries (IOC or ISO forms) -> World Athletics'. */
const ALIASES: Record<string, string> = {
  LIB: 'LBN', SIN: 'SGP', TAH: 'PYF', FPO: 'PYF', NMA: 'NMI', TCA: 'TKS', BVI: 'IVB', VIR: 'ISV', SWA: 'SWZ', ROM: 'ROU',
  DEU: 'GER', NLD: 'NED', CHE: 'SUI', ZAF: 'RSA', NGA: 'NGR', KEN: 'KEN', JPN: 'JPN', PRT: 'POR', GRC: 'GRE', DNK: 'DEN',
};

const BY_CODE = new Map<string, string>();
for (const a of WA_AREAS) for (const m of a.members) BY_CODE.set(m, a.key);

export function waArea(key: string | null | undefined): WaArea | null {
  const k = (key ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return WA_AREAS.find((a) => a.key === k) ?? null;
}

/** The area a federation belongs to ("KEN" -> "africa"), or null when the code is not a member's. */
export function areaOfNationality(code: string | null | undefined): string | null {
  const c = (code ?? '').trim().toUpperCase();
  if (!c) return null;
  return BY_CODE.get(ALIASES[c] ?? c) ?? null;
}

/** True when an athlete of this nationality can hold that area's records. */
export function nationalityInArea(code: string | null | undefined, areaKey: string): boolean {
  const a = waArea(areaKey);
  return !!a && areaOfNationality(code) === a.key;
}

/** The area a set's name is for ("African Records", "NACAC Indoor Records", "Area Record - Europe"), or null. */
export function areaOfSetName(name: string): string | null {
  const n = ` ${name.toLowerCase()} `;
  if (/south americ|consudatle/.test(n)) return 'south_america';
  if (/\bnacac\b|north americ|central americ/.test(n)) return 'nacac';
  if (/\bafric/.test(n)) return 'africa';
  if (/\basia/.test(n)) return 'asia';
  if (/\beurop/.test(n)) return 'europe';
  if (/\boceani/.test(n)) return 'oceania';
  return null;
}
