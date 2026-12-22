import { OPEN_STATUSES } from './status';
import type { CustomerPromise, PromiseStatus, StatusResult, ValueType } from './types';

export interface PromiseEntry {
  promise: CustomerPromise;
  result: StatusResult;
}

const CURRENCY_SYMBOL: Record<string, string> = { USD: '$', EUR: '€', GBP: '£', INR: '₹', AUD: 'A$', CAD: 'C$', JPY: '¥' };
const VALUE_TYPE_LABEL: Record<ValueType, string> = { NEW_DEAL: 'new deal', RENEWAL: 'renewal', EXPANSION: 'expansion' };

/** "$240k", "$1.1M", "€900". Money is always what the account owner entered. */
export function formatMoney(amount: number, currency = 'USD'): string {
  const symbol = CURRENCY_SYMBOL[currency] ?? `${currency} `;
  const abs = Math.abs(amount);
  const trim = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ''));
  let body: string;
  if (abs >= 1_000_000) body = `${trim(Math.round(abs / 100_000) / 10)}M`;
  else if (abs >= 10_000) body = `${Math.round(abs / 1000)}k`;
  else if (abs >= 1000) body = `${trim(Math.round(abs / 100) / 10)}k`;
  else body = String(Math.round(abs));
  return `${amount < 0 ? '-' : ''}${symbol}${body}`;
}

/** "$240k renewal": money is always labelled with its type. */
export function valueLabel(promise: Pick<CustomerPromise, 'valueAmount' | 'valueType' | 'currency'>): string {
  const type = VALUE_TYPE_LABEL[promise.valueType];
  return promise.valueAmount === undefined ? `No amount (${type})` : `${formatMoney(promise.valueAmount, promise.currency)} ${type}`;
}

export function isOpen(entry: PromiseEntry): boolean {
  return OPEN_STATUSES.has(entry.result.status);
}

const isAtRisk = (e: PromiseEntry) => e.result.status === 'AT_RISK' || e.result.status === 'LATE';

export interface WorkItemRevenue {
  workItemKey: string;
  promises: number;
  total: number;
  atRisk: number;
  byType: Record<ValueType, number>;
  promiseIds: string[];
}

/** Revenue riding on each work item: open promises only, biggest first. */
export function revenueByWorkItem(entries: readonly PromiseEntry[]): WorkItemRevenue[] {
  const out = new Map<string, WorkItemRevenue>();
  for (const e of entries.filter(isOpen)) {
    const key = e.promise.workItemKey;
    const row = out.get(key) ?? { workItemKey: key, promises: 0, total: 0, atRisk: 0, byType: { NEW_DEAL: 0, RENEWAL: 0, EXPANSION: 0 }, promiseIds: [] };
    const value = e.promise.valueAmount ?? 0;
    row.promises += 1;
    row.total += value;
    row.byType[e.promise.valueType] += value;
    if (isAtRisk(e)) row.atRisk += value;
    row.promiseIds.push(e.promise.id);
    out.set(key, row);
  }
  return [...out.values()].sort((a, b) => b.total - a.total || b.promises - a.promises || a.workItemKey.localeCompare(b.workItemKey));
}

/** Money at risk soon: AT_RISK promises due within `days`, plus every LATE one. */
export function atRiskSoon(entries: readonly PromiseEntry[], days = 30): { amount: number; promiseIds: string[] } {
  const hit = entries.filter(
    (e) => e.result.status === 'LATE' || (e.result.status === 'AT_RISK' && e.result.daysUntil >= 0 && e.result.daysUntil <= days),
  );
  return { amount: hit.reduce((s, e) => s + (e.promise.valueAmount ?? 0), 0), promiseIds: hit.map((e) => e.promise.id) };
}

export function openTotals(entries: readonly PromiseEntry[]): { promises: number; value: number; workItems: number } {
  const open = entries.filter(isOpen);
  return {
    promises: open.length,
    value: open.reduce((s, e) => s + (e.promise.valueAmount ?? 0), 0),
    workItems: new Set(open.map((e) => e.promise.workItemKey)).size,
  };
}

/** Open promises sorted for attention: worst status, then severity, then soonest date. */
export function sortForAttention(entries: readonly PromiseEntry[]): PromiseEntry[] {
  const rank: Partial<Record<PromiseStatus, number>> = { LATE: 0, AT_RISK: 1, RENEGOTIATED: 2, ON_TRACK: 3 };
  return entries
    .filter(isOpen)
    .sort(
      (a, b) =>
        (rank[a.result.status] ?? 9) - (rank[b.result.status] ?? 9) ||
        b.result.severity - a.result.severity ||
        a.promise.promisedDate.localeCompare(b.promise.promisedDate) ||
        a.promise.id.localeCompare(b.promise.id),
    );
}

/** Kept, kept late and broken promises per month they closed, oldest first. Counts work, not people. */
export function keptVsBroken(entries: readonly PromiseEntry[]): Array<{ month: string; kept: number; keptLate: number; broken: number }> {
  const months = new Map<string, { month: string; kept: number; keptLate: number; broken: number }>();
  for (const e of entries) {
    const { status, closedAt } = e.result;
    if (!closedAt || !(status === 'KEPT' || status === 'KEPT_LATE' || status === 'BROKEN')) continue;
    const month = closedAt.slice(0, 7);
    const row = months.get(month) ?? { month, kept: 0, keptLate: 0, broken: 0 };
    if (status === 'KEPT') row.kept += 1;
    else if (status === 'KEPT_LATE') row.keptLate += 1;
    else row.broken += 1;
    months.set(month, row);
  }
  return [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/** Everything promised to one customer: open first (soonest date), then closed (latest first). */
export function promisesForCustomer(customerId: string, entries: readonly PromiseEntry[]): PromiseEntry[] {
  const mine = entries.filter((e) => e.promise.customerId === customerId);
  const open = mine.filter(isOpen).sort((a, b) => a.promise.promisedDate.localeCompare(b.promise.promisedDate));
  const closed = mine.filter((e) => !isOpen(e)).sort((a, b) => (b.result.closedAt ?? '').localeCompare(a.result.closedAt ?? ''));
  return [...open, ...closed];
}

/** The collapsed panel Lozenge: "2 promises · $240k · At risk". Undefined when there are none. */
export function panelSummary(entries: readonly PromiseEntry[], currency = 'USD'): { label: string; appearance: StatusResult['appearance'] } | undefined {
  if (entries.length === 0) return undefined;
  const open = sortForAttention(entries);
  const shown = open.length > 0 ? open : [...entries];
  const worst = shown[0] as PromiseEntry;
  const value = shown.reduce((s, e) => s + (e.promise.valueAmount ?? 0), 0);
  const count = `${shown.length} ${open.length > 0 ? '' : 'closed '}promise${shown.length === 1 ? '' : 's'}`;
  return { label: `${count} · ${formatMoney(value, currency)} · ${worst.result.label}`, appearance: worst.result.appearance };
}
