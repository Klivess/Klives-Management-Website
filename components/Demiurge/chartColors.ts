/** The chart colours of Analytics and Costs. Checked for colour blindness against the page background.
 *  Apart from the charts themselves, so a page that only needs a colour does not load Chart.js. */
export const DCH = { main: '#8f80ff', good: '#2f9e73', bad: '#d9596c', quiet: '#6b7189', faint: '#444a60', page: '#0b0c11' };
export interface DchLabels { full: string[]; short: string[] }
export interface DchSet { label: string; values: (number | null)[]; color: string; dashed?: boolean; fill?: boolean }
