import { addDays } from '../core/dates';
import { applyDemoSlip, buildDemoWorkspace, demoCustomers, demoForecastInputs, demoKeys, demoPromises, demoVelocity } from '../core/demo/demoWorkspace';
import { forecast } from '../core/forecast';
import { customerUpdateFacts, riskComment } from '../core/messages';
import { atRiskSoon, formatMoney, keptVsBroken, openTotals, panelSummary, promisesForCustomer, revenueByWorkItem, sortForAttention, valueLabel } from '../core/rollups';
import type { PromiseEntry } from '../core/rollups';
import { promiseStatus, shouldNotify } from '../core/status';
import type { ChangeEvent, Forecast } from '../core/types';

const AS_OF = '2026-12-10';
const ws = buildDemoWorkspace(AS_OF);
const keys = demoKeys(ws);
const customers = demoCustomers(ws);

function evaluate(changes: ChangeEvent[] = [], workspace = ws) {
  const forecasts = new Map<string, Forecast>();
  for (const [ref, inp] of demoForecastInputs(workspace, changes)) forecasts.set(keys.get(ref) as string, forecast(inp));
  const entries: PromiseEntry[] = demoPromises(ws, 'owner-1').map((p) => ({ promise: p, result: promiseStatus(p, forecasts.get(p.workItemKey) as Forecast, AS_OF) }));
  return { forecasts, entries, status: (id: string) => entries.find((e) => e.promise.id === id)?.result };
}

const before = evaluate();
const slipped = applyDemoSlip(ws);
const after = evaluate(slipped.changes, slipped.workspace);

describe('demo workspace before the slip', () => {
  it('keys epics then stories in creation order', () => {
    expect(keys.get('SSO')).toBe('PROM-1');
    expect(keys.get('CSV-1')).toBe('PROM-8');
    expect(keys.size).toBe(ws.epics.length + ws.stories.length);
  });

  it('gets its velocity from real done stories in the closed sprints', () => {
    expect(['S10', 'S11', 'S12'].map((s) => demoVelocity(ws, s))).toEqual([21, 24, 27]);
    expect(demoVelocity(ws, 'S13')).toBe(0);
  });

  it('has $1.1M riding on four epics, with Audit log export carrying three promises', () => {
    expect(openTotals(before.entries)).toEqual({ promises: 7, value: 1_100_000, workItems: 4 });
    expect(revenueByWorkItem(before.entries).map((r) => [r.workItemKey, r.total, r.promises])).toEqual([
      ['PROM-3', 365_000, 1],
      ['PROM-2', 330_000, 3],
      ['PROM-1', 240_000, 1],
      ['PROM-4', 165_000, 2],
    ]);
  });

  it('has Brightline on track, Orbis already at risk, and offline mode unknown', () => {
    expect(before.status('P1')).toMatchObject({ status: 'ON_TRACK', label: 'On track' });
    expect(before.status('P2')).toMatchObject({ status: 'AT_RISK', daysLate: 10 });
    expect(before.status('P4')).toMatchObject({ status: 'ON_TRACK' });
    expect(before.forecasts.get('PROM-3')).toMatchObject({ date: addDays(AS_OF, 70), confidence: 'MEDIUM' });
    expect(before.status('P6')?.label).toBe("Can't tell yet");
    expect(before.status('P7')?.label).toBe("Can't tell yet");
    expect(atRiskSoon(before.entries)).toEqual({ amount: 180_000, promiseIds: ['P2'] });
  });

  it('has a history of kept, kept late and broken promises', () => {
    expect([before.status('H1')?.status, before.status('H2')?.status, before.status('H3')?.status]).toEqual(['KEPT', 'KEPT_LATE', 'BROKEN']);
    expect(keptVsBroken(before.entries)).toEqual([
      { month: '2026-10', kept: 1, keptLate: 1, broken: 0 },
      { month: '2026-11', kept: 0, keptLate: 0, broken: 1 },
    ]);
  });
});

describe('simulate slip', () => {
  it('moves two SSO stories to Sprint 15, as Jira would log it', () => {
    expect(slipped.changes.map((c) => [c.key, c.field, c.from, c.to])).toEqual([
      ['PROM-19', 'sprint', '104', '105'],
      ['PROM-20', 'sprint', '104', '105'],
    ]);
  });

  it('turns the Brightline promise at risk by 14 days, with $420k now at risk', () => {
    expect(after.forecasts.get('PROM-1')).toMatchObject({ date: addDays(AS_OF, 34), confidence: 'HIGH' });
    expect(after.status('P1')).toMatchObject({ status: 'AT_RISK', daysLate: 14 });
    expect(shouldNotify(before.status('P1')?.status, after.status('P1')?.status ?? 'ON_TRACK')).toBe(true);
    expect(shouldNotify(before.status('P2')?.status, after.status('P2')?.status ?? 'ON_TRACK')).toBe(false);
    expect(atRiskSoon(after.entries).amount).toBe(420_000);
  });

  it('writes exactly one comment for the owner, naming the evidence', () => {
    const changed = after.entries.filter((e) => shouldNotify(before.status(e.promise.id)?.status, e.result.status));
    expect(changed.map((e) => e.promise.id)).toEqual(['P1']);
    const p1 = changed[0] as PromiseEntry;
    const comment = riskComment({
      promise: p1.promise,
      customer: customers.find((c) => c.id === 'BRIGHTLINE') as (typeof customers)[number],
      itemSummary: 'Single sign-on (SSO)',
      forecast: after.forecasts.get('PROM-1') as Forecast,
      result: p1.result,
      asOf: AS_OF,
    });
    expect(comment).toEqual({
      mentionAccountId: 'owner-1',
      text: 'The forecast for Single sign-on (SSO) moved past your promise to Brightline Freight (30 Dec → 13 Jan 2027): 2 work items moved to PROM Sprint 15 (PROM-19, PROM-20). Their renewal is on 16 Jan 2027.',
    });
  });

  it('gives the agent honest options for the customer update', () => {
    const p1 = after.entries.find((e) => e.promise.id === 'P1') as PromiseEntry;
    const facts = customerUpdateFacts({
      promise: p1.promise,
      customer: customers[0] as (typeof customers)[number],
      forecast: after.forecasts.get('PROM-1') as Forecast,
      result: p1.result,
      asOf: AS_OF,
    });
    expect(facts).toMatchObject({ customer: 'Brightline Freight', value: '$240k renewal', forecastDate: '2027-01-13', daysLate: 14, statusLabel: 'At risk' });
    expect(facts.options.map((o) => o.kind)).toEqual(['NEW_DATE', 'SPLIT_SCOPE', 'INTERIM_WORKAROUND']);
    expect(facts.options[1]).toMatchObject({ firstDate: '2026-12-30', firstKeys: ['PROM-17', 'PROM-18', 'PROM-21'], restKeys: ['PROM-19', 'PROM-20'] });
    expect(facts.guidance.join(' ')).toContain('Never blame a person');
  });
});

describe('roll-ups and labels', () => {
  it('formats money the way people read it, always with its type', () => {
    expect([formatMoney(240_000), formatMoney(1_100_000), formatMoney(1_500), formatMoney(900), formatMoney(45_000, 'EUR'), formatMoney(2_000_000, 'SEK')]).toEqual([
      '$240k', '$1.1M', '$1.5k', '$900', '€45k', 'SEK 2M',
    ]);
    expect(valueLabel({ valueAmount: 180_000, valueType: 'NEW_DEAL' })).toBe('$180k new deal');
    expect(valueLabel({ valueType: 'EXPANSION' })).toBe('No amount (expansion)');
  });

  it('summarises a work item for the collapsed panel', () => {
    expect(panelSummary(after.entries.filter((e) => e.promise.workItemKey === 'PROM-2'))).toEqual({ label: '3 promises · $330k · At risk', appearance: 'moved' });
    expect(panelSummary(before.entries.filter((e) => e.promise.workItemKey === 'PROM-4'))).toEqual({ label: "2 promises · $165k · Can't tell yet", appearance: 'default' });
    expect(panelSummary(before.entries.filter((e) => e.promise.workItemKey === 'PROM-5'))).toEqual({ label: '1 closed promise · $30k · Kept', appearance: 'success' });
    expect(panelSummary([])).toBeUndefined();
  });

  it('lists what was promised to a customer, open first', () => {
    expect(promisesForCustomer('BRIGHTLINE', after.entries).map((e) => e.promise.id)).toEqual(['P1', 'P5', 'H3']);
    expect(sortForAttention(after.entries).map((e) => e.promise.id).slice(0, 2)).toEqual(['P1', 'P2']);
  });

  it('tells the same story on any day', () => {
    const later = buildDemoWorkspace('2027-01-20');
    const k = demoKeys(later);
    const f = new Map([...demoForecastInputs(later)].map(([ref, inp]) => [k.get(ref) as string, forecast(inp)]));
    const statuses = demoPromises(later, 'o').map((p) => promiseStatus(p, f.get(p.workItemKey) as Forecast, '2027-01-20').status);
    expect(statuses).toEqual(before.entries.map((e) => e.result.status));
  });
});
