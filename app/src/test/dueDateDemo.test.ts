/**
 * The demo workspace Promise Keeper seeds, proved end to end: the four open parents carry $1.1M,
 * $180k is at risk within 30 days before Simulate slip and $420k after it, and the slip produces
 * exactly one comment, naming the two work items whose due date moved.
 */
import { addDays, formatDay } from '../core/dates';
import { forecast } from '../core/forecast';
import { riskComment } from '../core/messages';
import { atRiskSoon, openTotals, panelSummary, revenueByWorkItem, sortForAttention, keptVsBroken, formatMoney } from '../core/rollups';
import type { PromiseEntry } from '../core/rollups';
import { promiseStatus, shouldNotify } from '../core/status';
import type { Customer, CustomerPromise, Forecast } from '../core/types';
import {
  applyDueDateSlip,
  buildDueDateWorkspace,
  dueDateCustomers,
  dueDateForecastInputs,
  dueDateKeys,
  dueDatePromises,
} from '../core/demo/dueDateWorkspace';

const ASOF = '2026-12-22';
const OWNER = '712020:owner-account-id';

const ws = buildDueDateWorkspace(ASOF);
const keys = dueDateKeys(ws);
const customers = dueDateCustomers(ws);
const promises = dueDatePromises(ws, OWNER, keys);

function forecasts(changes = [] as Parameters<typeof applyDueDateSlip>[0] extends never ? never : any[], workspace = ws) {
  const byRef = dueDateForecastInputs(workspace, changes, keys);
  const byKey = new Map<string, Forecast>();
  for (const input of byRef.values()) byKey.set(input.item.key, forecast(input));
  return byKey;
}

function entries(byKey: Map<string, Forecast>, list: CustomerPromise[] = promises): PromiseEntry[] {
  return list.map((promise) => ({
    promise,
    result: promiseStatus(promise, byKey.get(promise.workItemKey) as Forecast, ASOF),
  }));
}

const labelOf = (es: PromiseEntry[], id: string) => es.find((e) => e.promise.id === id)?.result.label;

describe('demo workspace before Simulate slip', () => {
  const byKey = forecasts();
  const es = entries(byKey);

  test('each parent forecasts from the due dates on its own work', () => {
    expect(byKey.get(keys.get('SSO') as string)).toMatchObject({ date: addDays(ASOF, 20), confidence: 'HIGH' });
    expect(byKey.get(keys.get('AUDIT') as string)).toMatchObject({ date: addDays(ASOF, 20), confidence: 'HIGH' });
    expect(byKey.get(keys.get('EU') as string)).toMatchObject({ date: addDays(ASOF, 70), confidence: 'HIGH' });
    // Offline mode has no due dates and no estimates, so nothing says when it lands.
    const offline = byKey.get(keys.get('OFFLINE') as string) as Forecast;
    expect(offline.date).toBeUndefined();
    expect(offline.confidence).toBe('LOW');
    expect(offline.reasons.map((r) => r.code)).toContain('NO_ESTIMATES');
  });

  test('the forecast names the work items behind the date', () => {
    const sso = byKey.get(keys.get('SSO') as string) as Forecast;
    expect(sso.driver?.code).toBe('DUE_DATE');
    expect(sso.driver?.keys).toEqual([keys.get('SSO'), keys.get('SSO-3'), keys.get('SSO-4')]);
  });

  test('the seven open promises read as the demo script says', () => {
    expect(labelOf(es, 'P1')).toBe('On track');
    expect(labelOf(es, 'P2')).toBe('At risk');
    expect(labelOf(es, 'P3')).toBe('On track');
    expect(labelOf(es, 'P4')).toBe('On track');
    expect(labelOf(es, 'P5')).toBe('On track');
    expect(labelOf(es, 'P6')).toBe("Can't tell yet");
    expect(labelOf(es, 'P7')).toBe("Can't tell yet");
  });

  test('$1.1M of open promises rides on four parents', () => {
    const totals = openTotals(es);
    expect(totals).toEqual({ promises: 7, value: 1_100_000, workItems: 4 });
    expect(formatMoney(totals.value)).toBe('$1.1M');
  });

  test('$180k is at risk within 30 days', () => {
    const risk = atRiskSoon(es, 30);
    expect(risk.amount).toBe(180_000);
    expect(risk.promiseIds).toEqual(['P2']);
  });

  test('money riding on each work item, biggest first', () => {
    const rows = revenueByWorkItem(es);
    expect(rows.map((r) => [r.workItemKey, r.total, r.atRisk])).toEqual([
      [keys.get('AUDIT'), 330_000, 180_000],
      [keys.get('SSO'), 240_000, 0],
      [keys.get('EU'), 365_000, 0],
      [keys.get('OFFLINE'), 165_000, 0],
    ].sort((a, b) => (b[1] as number) - (a[1] as number)));
  });

  test('history counts one kept, one kept late and one broken', () => {
    const closed = es.filter((e) => ['H1', 'H2', 'H3'].includes(e.promise.id));
    expect(closed.map((e) => e.result.status)).toEqual(['KEPT', 'KEPT_LATE', 'BROKEN']);
    const months = keptVsBroken(es);
    expect(months.reduce((s, m) => s + m.kept, 0)).toBe(1);
    expect(months.reduce((s, m) => s + m.keptLate, 0)).toBe(1);
    expect(months.reduce((s, m) => s + m.broken, 0)).toBe(1);
  });

  test('the collapsed panel on Audit log export reads "3 promises · $330k · At risk"', () => {
    const audit = es.filter((e) => e.promise.workItemKey === keys.get('AUDIT'));
    expect(panelSummary(audit)).toEqual({ label: '3 promises · $330k · At risk', appearance: 'moved' });
  });

  test('nothing is at risk on Single sign-on yet, so no comment is due', () => {
    const p1 = es.find((e) => e.promise.id === 'P1') as PromiseEntry;
    expect(shouldNotify(undefined, p1.result.status)).toBe(false);
  });
});

describe('after Simulate slip', () => {
  const { workspace, changes } = applyDueDateSlip(ws, keys);
  const byKey = forecasts(changes, workspace);
  const es = entries(byKey);

  test('two due dates move, so the forecast for Single sign-on moves to +34', () => {
    expect(changes.map((c) => [c.key, c.from, c.to])).toEqual([
      [keys.get('SSO-3'), addDays(ASOF, 20), addDays(ASOF, 34)],
      [keys.get('SSO-4'), addDays(ASOF, 20), addDays(ASOF, 34)],
    ]);
    expect(byKey.get(keys.get('SSO') as string)).toMatchObject({ date: addDays(ASOF, 34), confidence: 'HIGH' });
  });

  test("Brightline's promise turns At risk by 14 days", () => {
    const p1 = es.find((e) => e.promise.id === 'P1') as PromiseEntry;
    expect(p1.result.status).toBe('AT_RISK');
    expect(p1.result.daysLate).toBe(14);
  });

  test('$420k is now at risk within 30 days', () => {
    const risk = atRiskSoon(es, 30);
    expect(risk.amount).toBe(420_000);
    expect(risk.promiseIds.sort()).toEqual(['P1', 'P2']);
  });

  test('exactly one comment is posted, naming the two work items that moved', () => {
    const before = entries(forecasts());
    const due = es.filter((e) => shouldNotify(before.find((b) => b.promise.id === e.promise.id)?.result.status, e.result.status));
    expect(due.map((e) => e.promise.id)).toEqual(['P1']);

    const entry = due[0] as PromiseEntry;
    const comment = riskComment({
      promise: entry.promise,
      customer: customers.find((c) => c.id === entry.promise.customerId) as Customer,
      itemSummary: 'Single sign-on (SSO)',
      forecast: byKey.get(entry.promise.workItemKey) as Forecast,
      result: entry.result,
      asOf: ASOF,
    });
    expect(comment).not.toBeNull();
    expect(comment?.mentionAccountId).toBe(OWNER);
    expect(comment?.text).toBe(
      `The forecast for Single sign-on (SSO) moved past your promise to Brightline Freight (${formatDay(addDays(ASOF, 20), ASOF)} → ${formatDay(addDays(ASOF, 34), ASOF)}): the due date was pushed later 2 times (${keys.get('SSO-3')}, ${keys.get('SSO-4')}). Their renewal is on ${formatDay(addDays(ASOF, 37), ASOF)}.`,
    );
    expect(comment?.text).toContain(keys.get('SSO-3') as string);
    expect(comment?.text).toContain(keys.get('SSO-4') as string);
  });

  test('a second recheck posts no second comment', () => {
    const p1 = es.find((e) => e.promise.id === 'P1') as PromiseEntry;
    expect(shouldNotify('AT_RISK', p1.result.status)).toBe(false);
  });

  test("Brightline's promise now leads the attention list", () => {
    expect(sortForAttention(es).slice(0, 2).map((e) => e.promise.id)).toEqual(['P1', 'P2']);
  });
});
