/**
 * The work item panel's backend: what is promised on this work item, when the work will really land,
 * and the four things a person can do about it (add a promise, draft an update, record a new date,
 * remove a promise).
 *
 * Every call recomputes from Jira, so a panel never shows a number a warm instance remembered.
 */
import Resolver from '@forge/resolver';
import { customerIdFromName } from '../core/capture';
import { formatDay } from '../core/dates';
import { customerUpdateFacts } from '../core/messages';
import { panelSummary, valueLabel } from '../core/rollups';
import type { PromiseEntry } from '../core/rollups';
import { promiseStatus, renegotiate } from '../core/status';
import { validatePromise } from '../core/validate';
import type { PromiseDraft } from '../core/validate';
import type { Customer, CustomerPromise, Forecast } from '../core/types';
import { recompute, today } from '../engine/recompute';
import {
  deletePromise,
  getPromise,
  listCustomers,
  logEvent,
  saveCustomer,
  savePromise,
  updatePromiseDates,
} from '../db/store';
import { toForecastView, toPromiseView } from '../shared/view';
import type { DraftView, PanelView } from '../shared/view';

const resolver = new Resolver();

function issueKeyFrom(payload: Record<string, any>, context: Record<string, any>): string {
  const key = payload?.issueKey ?? context?.extension?.issue?.key;
  if (!key) throw new Error('This panel could not tell which work item it is on. Reload the work item.');
  return String(key);
}

function newId(): string {
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Builds the whole panel from one recheck of one work item. */
export async function buildPanel(workItemKey: string): Promise<PanelView> {
  const result = await recompute('user', [workItemKey]);
  const customers = await listCustomers();
  const names = new Map(customers.map((c) => [c.id, c.name]));
  const forecast = result.forecasts.get(workItemKey);
  const summary = result.summaries.get(workItemKey) ?? workItemKey;
  const entries: PromiseEntry[] = result.entries;
  const badge = panelSummary(entries);

  return {
    asOf: result.asOf,
    workItemKey,
    ...(forecast ? { forecast: toForecastView(forecast, summary, result.asOf) } : {}),
    promises: entries
      .map((entry) => toPromiseView(entry, names.get(entry.promise.customerId) ?? entry.promise.customerId, summary, result.asOf))
      .sort((a, b) => a.promisedDate.localeCompare(b.promisedDate)),
    ...(badge ? { summary: badge } : {}),
    customers: customers.map((c) => ({
      id: c.id,
      name: c.name,
      ...(c.renewalDate ? { renewalDateLabel: formatDay(c.renewalDate, result.asOf) } : {}),
    })),
    problems: result.problems.map((p) => p.message),
    posted: result.posted.map((p) => ({ promiseId: p.promiseId, text: p.text })),
  };
}

resolver.define('getPanel', async ({ payload, context }) => buildPanel(issueKeyFrom(payload as any, context as any)));

resolver.define('addPromise', async ({ payload, context }) => {
  const workItemKey = issueKeyFrom(payload as any, context as any);
  const input = (payload as any)?.draft ?? {};
  const accountId = String((context as any)?.accountId ?? '');
  const asOf = today();

  // A customer typed in for the first time becomes a customer row, so the agent can find it by name.
  let customerId = String(input.customerId ?? '').trim();
  const newCustomerName = String(input.newCustomerName ?? '').trim();
  if (!customerId && newCustomerName) {
    customerId = customerIdFromName(newCustomerName);
    await saveCustomer({ id: customerId, name: newCustomerName });
  }

  const amount = String(input.valueAmount ?? '').replace(/[^0-9.]/g, '');
  const draft: PromiseDraft = {
    customerId,
    workItemKey,
    wording: String(input.wording ?? '').trim(),
    promisedDate: String(input.promisedDate ?? '').slice(0, 10),
    valueType: input.valueType,
    strength: input.strength,
    ...(amount ? { valueAmount: Number(amount) } : {}),
    ...(input.evidenceUrl ? { evidenceUrl: String(input.evidenceUrl).trim() } : {}),
  };
  const check = validatePromise(draft, asOf);
  if (!check.ok) return { ok: false, errors: check.errors };
  if (!accountId) {
    return { ok: false, errors: { customerId: 'Promise Keeper could not tell who you are. Reload the work item.' } };
  }

  const promise: CustomerPromise = {
    id: newId(),
    customerId: draft.customerId as string,
    workItemKey,
    wording: draft.wording as string,
    promisedDate: draft.promisedDate as string,
    currency: 'USD',
    valueType: draft.valueType as CustomerPromise['valueType'],
    strength: draft.strength as CustomerPromise['strength'],
    ownerAccountId: accountId,
    ...(draft.valueAmount !== undefined ? { valueAmount: draft.valueAmount } : {}),
    ...(draft.evidenceUrl ? { evidenceUrl: draft.evidenceUrl } : {}),
    createdAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
  };
  await savePromise(promise);
  await logEvent({
    kind: 'promise_added',
    promiseId: promise.id,
    workItemKey,
    detail: `${valueLabel(promise)} promised for ${promise.promisedDate}.`,
  });
  return { ok: true, panel: await buildPanel(workItemKey) };
});

resolver.define('removePromise', async ({ payload }) => {
  const promiseId = String((payload as any)?.promiseId ?? '');
  const workItemKey = String((payload as any)?.issueKey ?? '');
  const existing = await getPromise(promiseId);
  if (!existing) return { ok: false, error: 'That promise is already gone.' };
  await deletePromise(promiseId);
  await logEvent({ kind: 'promise_removed', promiseId, workItemKey, detail: existing.wording.slice(0, 200) });
  return { ok: true, panel: await buildPanel(workItemKey || existing.workItemKey) };
});

resolver.define('recordNewDate', async ({ payload }) => {
  const promiseId = String((payload as any)?.promiseId ?? '');
  const newDate = String((payload as any)?.newDate ?? '').slice(0, 10);
  const existing = await getPromise(promiseId);
  if (!existing) return { ok: false, error: 'That promise is no longer there.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate)) return { ok: false, error: 'Pick the new date you agreed with the customer.' };
  const updated = renegotiate(existing, newDate);
  await updatePromiseDates(promiseId, {
    promisedDate: updated.promisedDate,
    ...(updated.renegotiatedFrom ? { renegotiatedFrom: updated.renegotiatedFrom } : {}),
  });
  await logEvent({
    kind: 'renegotiated',
    promiseId,
    workItemKey: existing.workItemKey,
    detail: `${existing.promisedDate} -> ${newDate}`,
  });
  return { ok: true, panel: await buildPanel(existing.workItemKey) };
});

/**
 * The facts behind a customer update, and a plain draft built from them. The agent writes a better
 * one; this exists so the journey works with Rovo switched off. The account owner sends it, not us.
 */
export async function buildDraft(promiseId: string): Promise<DraftView> {
  const promise = await getPromise(promiseId);
  if (!promise) throw new Error('That promise is no longer there.');
  const asOf = today();
  const result = await recompute('user', [promise.workItemKey], { notify: false, promises: [promise] });
  const forecast = result.forecasts.get(promise.workItemKey) as Forecast | undefined;
  if (!forecast) throw new Error(`${promise.workItemKey} could not be read from Jira, so there are no facts to draft from.`);
  const customers = await listCustomers();
  const customer: Customer = customers.find((c) => c.id === promise.customerId) ?? { id: promise.customerId, name: promise.customerId };
  const status = promiseStatus(promise, forecast, asOf);
  const facts = customerUpdateFacts({ promise, customer, forecast, result: status, asOf });

  const day = (d?: string) => (d ? formatDay(d, asOf) : undefined);
  const newDate = facts.options.find((o) => o.kind === 'NEW_DATE');
  const lines: string[] = [`Hi there,`, ''];
  lines.push(`When we spoke, we said: ${promise.wording}`);
  if (status.status === 'AT_RISK' || status.status === 'LATE') {
    lines.push('');
    lines.push(
      newDate && newDate.kind === 'NEW_DATE' && newDate.confidence !== 'LOW'
        ? `That date has moved. Our current plan has it ready by ${day(newDate.date)}, and I wanted you to hear it from me rather than find out later.`
        : `That date is at risk and I do not yet have a date I would be willing to commit to. I would rather tell you that now than give you a date I cannot keep.`,
    );
  } else if (status.status === 'KEPT' || status.status === 'KEPT_LATE') {
    lines.push('');
    lines.push(`That is now delivered, on ${day(promise.deliveredAt)}.`);
  } else {
    lines.push('');
    lines.push(`We are still on track for ${day(promise.promisedDate)}.`);
  }
  lines.push('');
  lines.push('Happy to talk it through whenever suits you.');

  const itemSummary = result.summaries.get(promise.workItemKey) ?? promise.workItemKey;
  return {
    promiseId,
    customerName: customer.name,
    subject: `Update on ${itemSummary}`,
    body: lines.join('\n'),
    facts: facts.reasons,
    options: facts.options.map((o) => o.note),
    guidance: facts.guidance,
  };
}

resolver.define('draftCustomerUpdate', async ({ payload }) => buildDraft(String((payload as any)?.promiseId ?? '')));

export const handler = resolver.getDefinitions();
