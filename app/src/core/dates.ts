/** Calendar-date helpers on ISO YYYY-MM-DD strings, in UTC so results never depend on the server's time zone. */

const DAY_MS = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function toUtcMs(date: string): number {
  const ms = Date.parse(`${date.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(ms)) throw new Error(`Invalid date: ${date}`);
  return ms;
}

export function addDays(date: string, days: number): string {
  return new Date(toUtcMs(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (positive when `to` is later). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / DAY_MS);
}

export function maxDate(dates: ReadonlyArray<string | undefined>): string | undefined {
  return dates.reduce<string | undefined>((m, d) => (d !== undefined && (m === undefined || d > m) ? d : m), undefined);
}

/** "29 Mar", or "29 Mar 2027" when the year differs from `asOf`'s. Unambiguous in every locale. */
export function formatDay(date: string, asOf?: string): string {
  const [y, m, d] = date.slice(0, 10).split('-');
  const base = `${Number(d)} ${MONTHS[Number(m) - 1]}`;
  return asOf && asOf.slice(0, 4) === y ? base : `${base} ${y}`;
}
