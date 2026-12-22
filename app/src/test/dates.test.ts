import { formatMoment } from '../core/dates';

describe('formatMoment', () => {
  it('writes a UTC instant as a date and time a person reads, and labels the zone', () => {
    expect(formatMoment('2026-12-22T09:05:12Z')).toBe('22 Dec 2026, 09:05 UTC');
    expect(formatMoment('2027-01-02T00:00:00Z')).toBe('2 Jan 2027, 00:00 UTC');
    expect(formatMoment('2026-12-22T23:59:00Z', 'utc')).toBe('22 Dec 2026, 23:59 UTC');
  });

  it('does not label the reader\u2019s own clock as UTC', () => {
    expect(formatMoment('2026-12-22T09:05:12Z', 'local')).not.toMatch(/UTC$/);
    expect(formatMoment('2026-12-22T09:05:12Z', 'local')).toMatch(/^\d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2}$/);
  });

  it('returns what it was given rather than showing "Invalid Date"', () => {
    expect(formatMoment('not a date')).toBe('not a date');
    expect(formatMoment('')).toBe('');
  });
});
