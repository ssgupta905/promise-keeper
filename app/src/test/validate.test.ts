import { validatePromise } from '../core/validate';

const AS_OF = '2026-12-10';
const good = { customerId: 'BRIGHTLINE', workItemKey: 'PROM-1', wording: 'SSO before renewal', promisedDate: '2026-12-30', valueAmount: 240000, valueType: 'RENEWAL' as const, strength: 'COMMITMENT' as const };

describe('validatePromise', () => {
  it('accepts a complete promise', () => {
    expect(validatePromise(good, AS_OF)).toEqual({ ok: true, errors: {} });
    expect(validatePromise({ ...good, valueAmount: undefined }, AS_OF).ok).toBe(true);
  });

  it('says what to fix, field by field', () => {
    const r = validatePromise({ workItemKey: 'prom 1', promisedDate: '2026-02-30x', valueAmount: -5, evidenceUrl: 'http://x' }, AS_OF);
    expect(Object.keys(r.errors).sort()).toEqual(['customerId', 'evidenceUrl', 'promisedDate', 'strength', 'valueAmount', 'valueType', 'wording', 'workItemKey']);
    expect(r.ok).toBe(false);
  });

  it('refuses a past date unless recording history', () => {
    expect(validatePromise({ ...good, promisedDate: '2026-12-01' }, AS_OF).errors.promisedDate).toContain('has passed');
    expect(validatePromise({ ...good, promisedDate: '2026-12-01' }, AS_OF, { allowPastDate: true }).ok).toBe(true);
  });
});
