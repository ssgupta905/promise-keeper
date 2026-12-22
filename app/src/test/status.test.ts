import { addDays } from '../core/dates';
import { deliveryToRecord, promiseStatus, renegotiate, shouldNotify } from '../core/status';
import type { CustomerPromise, Forecast, PromiseStatus } from '../core/types';

const AS_OF = '2026-12-10';
const promise = (extra: Partial<CustomerPromise> = {}): CustomerPromise => ({
  id: 'P1',
  customerId: 'C1',
  workItemKey: 'E-1',
  wording: 'SSO',
  promisedDate: addDays(AS_OF, 20),
  valueAmount: 240_000,
  valueType: 'RENEWAL',
  strength: 'COMMITMENT',
  ownerAccountId: 'owner',
  ...extra,
});
const fc = (extra: Partial<Forecast> = {}): Forecast => ({
  key: 'E-1',
  delivered: false,
  date: addDays(AS_OF, 15),
  confidence: 'HIGH',
  reasons: [],
  slipSignals: [],
  openWorkItems: 3,
  computedAt: AS_OF,
  ...extra,
});
const signal = { code: 'REMOVED_FROM_SPRINT' as const, text: '2 work items moved to Sprint 15 in the last 30 days.', phrase: '2 work items moved to Sprint 15', keys: ['S-1', 'S-2'] };

describe('promiseStatus', () => {
  it('is on track when the forecast is on or before the promise', () => {
    expect(promiseStatus(promise(), fc(), AS_OF)).toMatchObject({ status: 'ON_TRACK', label: 'On track', appearance: 'success', severity: 0, daysUntil: 20 });
    expect(promiseStatus(promise(), fc({ date: addDays(AS_OF, 20) }), AS_OF).status).toBe('ON_TRACK');
  });

  it('is at risk when the forecast passes the promise, with the evidence and a severity', () => {
    const driver = { code: 'SPRINT' as const, text: 'Sprint 15 ends on 13 Jan 2027, with 2 open work items.', keys: ['S-1', 'S-2'], date: addDays(AS_OF, 34) };
    const r = promiseStatus(promise(), fc({ date: addDays(AS_OF, 34), driver, slipSignals: [signal] }), AS_OF);
    expect(r).toMatchObject({ status: 'AT_RISK', daysLate: 14, label: 'At risk', appearance: 'moved' });
    expect(r.reasons).toEqual(['Forecast 13 Jan 2027 is 14 days after the promised 30 Dec.', driver.text, signal.text]);
    expect(r.severity).toBeCloseTo(240_000 * (14 / 30) * 1, 6);
  });

  it('weights severity by strength and caps lateness at 30 days', () => {
    const r = promiseStatus(promise({ strength: 'INTENT' }), fc({ date: addDays(AS_OF, 90) }), AS_OF);
    expect(r.severity).toBeCloseTo(240_000 * 1 * 0.3, 6);
  });

  it("says can't tell yet for low confidence far out, and at risk within 21 days", () => {
    const low = fc({ date: undefined, confidence: 'LOW', reasons: [{ code: 'NO_DATES', text: 'No sprint, release or due date says when this will land.', keys: ['E-1'] }] });
    expect(promiseStatus(promise({ promisedDate: addDays(AS_OF, 22) }), low, AS_OF)).toMatchObject({ status: 'ON_TRACK', label: "Can't tell yet", appearance: 'default' });
    const near = promiseStatus(promise({ promisedDate: addDays(AS_OF, 21) }), low, AS_OF);
    expect(near).toMatchObject({ status: 'AT_RISK', daysLate: 0 });
    expect(near.reasons[0]).toBe("Can't tell when this will land, and the promise is 21 days away.");
    expect(near.severity).toBeCloseTo(240_000 * 0.25, 6);
  });

  it('treats a planned date already past the promise as risk, even with low confidence', () => {
    const r = promiseStatus(promise(), fc({ date: addDays(AS_OF, 30), confidence: 'LOW' }), AS_OF);
    expect(r).toMatchObject({ status: 'AT_RISK', daysLate: 10 });
  });

  it('raises risk on slip signals within 14 days only', () => {
    expect(promiseStatus(promise({ promisedDate: addDays(AS_OF, 14) }), fc({ date: AS_OF, slipSignals: [signal] }), AS_OF).status).toBe('AT_RISK');
    expect(promiseStatus(promise({ promisedDate: addDays(AS_OF, 15) }), fc({ date: AS_OF, slipSignals: [signal] }), AS_OF).status).toBe('ON_TRACK');
  });

  it('is late once the date passes, and broken after 30 days', () => {
    expect(promiseStatus(promise({ promisedDate: addDays(AS_OF, -1) }), fc(), AS_OF)).toMatchObject({ status: 'LATE', daysLate: 1, label: 'Late' });
    expect(promiseStatus(promise({ promisedDate: addDays(AS_OF, -30) }), fc(), AS_OF).status).toBe('LATE');
    expect(promiseStatus(promise({ promisedDate: addDays(AS_OF, -31) }), fc(), AS_OF)).toMatchObject({ status: 'BROKEN', closedAt: AS_OF });
  });

  it('is kept or kept late on delivery', () => {
    const done = (d: string) => fc({ delivered: true, deliveredAt: d, date: d });
    expect(promiseStatus(promise({ promisedDate: '2026-12-01' }), done('2026-12-01'), AS_OF)).toMatchObject({ status: 'KEPT', closedAt: '2026-12-01' });
    expect(promiseStatus(promise({ promisedDate: '2026-11-21' }), done('2026-12-01'), AS_OF)).toMatchObject({ status: 'KEPT_LATE', daysLate: 10, label: 'Kept late' });
  });

  it('keeps a recorded delivery even if the work item is reopened', () => {
    const p = promise({ promisedDate: '2026-12-01', deliveredAt: '2026-11-28' });
    expect(promiseStatus(p, fc(), AS_OF)).toMatchObject({ status: 'KEPT', closedAt: '2026-11-28' });
    const done = fc({ delivered: true, deliveredAt: '2026-12-05', date: '2026-12-05' });
    expect(deliveryToRecord(promise(), done)).toBe('2026-12-05');
    expect(deliveryToRecord(p, done)).toBeUndefined();
    expect(deliveryToRecord(promise(), fc())).toBeUndefined();
  });

  it('separates broken from withdrawn', () => {
    expect(promiseStatus(promise({ withdrawn: { at: '2026-12-01', reason: 'CANT_DELIVER' } }), fc(), AS_OF)).toMatchObject({ status: 'BROKEN', closedAt: '2026-12-01' });
    expect(promiseStatus(promise({ withdrawn: { at: '2026-12-01', reason: 'NOT_NEEDED' } }), fc(), AS_OF)).toMatchObject({ status: 'WITHDRAWN', label: 'Withdrawn' });
  });

  it('shows a renegotiated promise as renegotiated while on track, and at risk if it slips again', () => {
    const p = renegotiate(promise(), addDays(AS_OF, 40));
    expect(p).toMatchObject({ promisedDate: addDays(AS_OF, 40), renegotiatedFrom: addDays(AS_OF, 20) });
    expect(promiseStatus(p, fc({ date: addDays(AS_OF, 34) }), AS_OF)).toMatchObject({ status: 'RENEGOTIATED', label: 'Renegotiated', appearance: 'new' });
    expect(promiseStatus(p, fc({ date: addDays(AS_OF, 45) }), AS_OF).status).toBe('AT_RISK');
    expect(renegotiate(p, addDays(AS_OF, 60)).renegotiatedFrom).toBe(addDays(AS_OF, 20));
  });
});

describe('shouldNotify', () => {
  it.each([
    [undefined, 'AT_RISK', true],
    ['ON_TRACK', 'AT_RISK', true],
    ['AT_RISK', 'AT_RISK', false],
    ['AT_RISK', 'LATE', true],
    ['LATE', 'LATE', false],
    ['AT_RISK', 'ON_TRACK', false],
    ['ON_TRACK', 'KEPT', false],
  ] as Array<[PromiseStatus | undefined, PromiseStatus, boolean]>)('%s → %s: %s', (prev, next, expected) => {
    expect(shouldNotify(prev, next)).toBe(expected);
  });
});
