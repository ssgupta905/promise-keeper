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

/**
 * A date and time a person reads: "22 Dec 2026, 14:35". `zone` says which clock the parts were read
 * off, and a UTC reading is labelled so it is never passed off as the reader's own time.
 * An unparseable input is returned unchanged rather than shown as "Invalid Date".
 */
export function formatMoment(iso: string, zone: 'local' | 'utc' = 'utc'): string {
  const when = new Date(iso);
  if (Number.isNaN(when.getTime())) return iso;
  const local = zone === 'local';
  const day = local ? when.getDate() : when.getUTCDate();
  const month = local ? when.getMonth() : when.getUTCMonth();
  const year = local ? when.getFullYear() : when.getUTCFullYear();
  const hours = String(local ? when.getHours() : when.getUTCHours()).padStart(2, '0');
  const minutes = String(local ? when.getMinutes() : when.getUTCMinutes()).padStart(2, '0');
  return `${day} ${MONTHS[month]} ${year}, ${hours}:${minutes}${local ? '' : ' UTC'}`;
}

/** "29 Mar", or "29 Mar 2027" when the year differs from `asOf`'s. Unambiguous in every locale. */
export function formatDay(date: string, asOf?: string): string {
  const [y, m, d] = date.slice(0, 10).split('-');
  const base = `${Number(d)} ${MONTHS[Number(m) - 1]}`;
  return asOf && asOf.slice(0, 4) === y ? base : `${base} ${y}`;
}
