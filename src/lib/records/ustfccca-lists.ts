/** The USTFCCCA records lists we load, and their addresses (no server code: the Records page shows these). */
export const USTFCCCA_LISTS: Array<{ label: string; list: number; sublist: number }> = [
  { label: 'Collegiate', list: 1, sublist: 1 },
  { label: 'NCAA Division I', list: 33, sublist: 1 },
  { label: 'NCAA Division II', list: 8, sublist: 1 },
  { label: 'NCAA Division III', list: 9, sublist: 1 },
  { label: 'NAIA', list: 86, sublist: 1 },
  { label: 'NJCAA', list: 10, sublist: 1 },
];

export const ustfcccaListUrl = (list: number, sublist: number) =>
  `https://www.ustfccca.org/iz/records-lists/api/v1/atb-lists/${list}/records?sublist=${sublist}`;
