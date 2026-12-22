/**
 * The Promise Clerk's three actions. Each one returns facts, not prose: the agent writes the words,
 * and every date, amount and status it says comes from one of these results.
 *
 * Nothing here sends anything to a customer. `draft-customer-update` returns the facts and the
 * rules for a draft; the account owner edits it and sends it.
 */
import { looksLikeWorkItemKey } from '../core/capture';
import { formatDay } from '../core/dates';
import { customerUpdateFacts } from '../core/messages';
import { formatMoney, promisesForCustomer, sortForAttention, valueLabel } from '../core/rollups';
import type { PromiseEntry } from '../core/rollups';
import { promiseStatus } from '../core/status';
import type { Customer, Forecast } from '../core/types';
import { recompute, today, workItemsWithPromises } from '../engine/recompute';
import { searchJql } from '../jira/api';
import { getPromise, listCustomers, listPromises, promisesForWorkItem } from '../db/store';
import type { StoredPromise } from '../db/store';

interface AgentContext {
  entries: PromiseEntry[];
  forecasts: Map<string, Forecast>;
  summaries: Map<string, string>;
  customers: Customer[];
  asOf: string;
  problems: string[];
}

/** One recheck of everything a promise hangs on, shared by all three actions. */
async function load(limitWorkItems = 40): Promise<AgentContext> {
  const promises = await listPromises();
  const customers = await listCustomers();
  const result = await recompute('user', workItemsWithPromises(promises).slice(0, limitWorkItems), {
    promises,
    customers,
    notify: false,
  });
  return {
    entries: result.entries,
    forecasts: result.forecasts,
    summaries: result.summaries,
    customers,
    asOf: result.asOf,
    problems: result.problems.map((p) => p.message),
  };
}

function matchCustomer(customers: readonly Customer[], query: string): Customer | undefined {
  const needle = query.trim().toLowerCase();
  if (!needle) return undefined;
  return (
    customers.find((c) => c.name.toLowerCase() === needle) ??
    customers.find((c) => c.name.toLowerCase().includes(needle)) ??
    customers.find((c) => needle.includes(c.name.toLowerCase()))
  );
}

function describe(entry: PromiseEntry, ctx: AgentContext) {
  const { promise, result } = entry;
  return {
    promiseId: promise.id,
    customer: ctx.customers.find((c) => c.id === promise.customerId)?.name ?? promise.customerId,
    promised: promise.wording,
    promisedDate: formatDay(promise.promisedDate, ctx.asOf),
    value: valueLabel(promise),
    strength: promise.strength,
    status: result.label,
    whyThisStatus: result.reasons,
    workItem: {
      key: promise.workItemKey,
      summary: ctx.summaries.get(promise.workItemKey) ?? promise.workItemKey,
      forecast: ctx.forecasts.get(promise.workItemKey)?.date
        ? formatDay(ctx.forecasts.get(promise.workItemKey)?.date as string, ctx.asOf)
        : 'no date yet',
      confidence: ctx.forecasts.get(promise.workItemKey)?.confidence ?? 'LOW',
      workItemsBehindTheDate: ctx.forecasts.get(promise.workItemKey)?.driver?.keys ?? [],
    },
    ...(promise.deliveredAt ? { deliveredOn: formatDay(promise.deliveredAt, ctx.asOf) } : {}),
    ...(promise.renegotiatedFrom ? { dateWasMovedFrom: formatDay(promise.renegotiatedFrom, ctx.asOf) } : {}),
  };
}

export const promisesForCustomerAction = async (payload: Record<string, any>) => {
  const query = String(payload?.customer ?? '').trim();
  const ctx = await load();
  if (ctx.entries.length === 0) {
    return { found: false, message: 'There are no promises recorded yet. Add one from the Promise Keeper panel on the work item that delivers it.' };
  }
  const customer = matchCustomer(ctx.customers, query);
  if (!customer) {
    return {
      found: false,
      message: `No customer matching "${query}" has a promise recorded.`,
      customersWithPromises: [...new Set(ctx.entries.map((e) => ctx.customers.find((c) => c.id === e.promise.customerId)?.name ?? e.promise.customerId))],
    };
  }
  const mine = promisesForCustomer(customer.id, ctx.entries);
  const openValue = mine
    .filter((e) => ['ON_TRACK', 'AT_RISK', 'LATE', 'RENEGOTIATED'].includes(e.result.status))
    .reduce((sum, e) => sum + (e.promise.valueAmount ?? 0), 0);
  return {
    found: true,
    customer: customer.name,
    ...(customer.renewalDate ? { renewalDate: formatDay(customer.renewalDate, ctx.asOf) } : {}),
    openValue: formatMoney(openValue),
    promises: mine.map((entry) => describe(entry, ctx)),
    ...(ctx.problems.length ? { problems: ctx.problems } : {}),
  };
};

export const promiseRiskAction = async (payload: Record<string, any>) => {
  const parsed = Number(String(payload?.limit ?? '').replace(/[^0-9]/g, ''));
  const limit = Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 25) : 10;
  const ctx = await load();
  const open = sortForAttention(ctx.entries);
  if (open.length === 0) {
    return { found: false, message: 'There are no open promises recorded.' };
  }
  const needingAttention = open.filter((e) => e.result.status === 'AT_RISK' || e.result.status === 'LATE');
  return {
    found: true,
    openPromises: open.length,
    needingAttention: needingAttention.length,
    valueAtRisk: formatMoney(needingAttention.reduce((sum, e) => sum + (e.promise.valueAmount ?? 0), 0)),
    promises: open.slice(0, limit).map((entry) => describe(entry, ctx)),
    note: 'Sorted worst first. The order scores dates and work, never people.',
    ...(ctx.problems.length ? { problems: ctx.problems } : {}),
  };
};

export const draftCustomerUpdateAction = async (payload: Record<string, any>) => {
  const promiseId = String(payload?.promiseId ?? '').trim();
  const customerQuery = String(payload?.customer ?? '').trim();
  const ctx = await load();

  let promise: StoredPromise | undefined;
  if (promiseId) promise = await getPromise(promiseId);
  if (!promise && customerQuery) {
    const customer = matchCustomer(ctx.customers, customerQuery);
    if (customer) {
      const mine = sortForAttention(ctx.entries.filter((e) => e.promise.customerId === customer.id));
      promise = mine[0]?.promise as StoredPromise | undefined;
    }
  }
  if (!promise) {
    return {
      found: false,
      message: 'Name the customer, or give the promise id from promises-for-customer or promise-risk.',
    };
  }

  const forecastMap = ctx.forecasts.get(promise.workItemKey);
  const forecast =
    forecastMap ?? (await recompute('user', [promise.workItemKey], { notify: false, promises: [promise] })).forecasts.get(promise.workItemKey);
  if (!forecast) {
    return { found: false, message: `${promise.workItemKey} could not be read from Jira, so there are no facts to draft from.` };
  }
  const customer: Customer = ctx.customers.find((c) => c.id === promise.customerId) ?? { id: promise.customerId, name: promise.customerId };
  const result = promiseStatus(promise, forecast, ctx.asOf);
  const facts = customerUpdateFacts({ promise, customer, forecast, result, asOf: ctx.asOf });
  return {
    found: true,
    promiseId: promise.id,
    facts: {
      ...facts,
      promisedDate: formatDay(facts.promisedDate, ctx.asOf),
      ...(facts.forecastDate ? { forecastDate: formatDay(facts.forecastDate, ctx.asOf) } : {}),
      ...(facts.renegotiatedFrom ? { renegotiatedFrom: formatDay(facts.renegotiatedFrom, ctx.asOf) } : {}),
    },
    reminder: 'Write the draft from these facts only. The account owner edits it and sends it; Promise Keeper never contacts a customer.',
  };
};

/**
 * Everything promised on one work item, for when the Promise Clerk is brought in from the Agents
 * button on a work item rather than from chat.
 *
 * The message the agent gets there carries the work item's summary and description but not its key,
 * so this accepts either: a key is used as given, a title is searched for. It only reads - `notify`
 * is off, so opening the agent on a work item never posts a comment to anyone.
 */
export const promisesOnWorkItemAction = async (payload: Record<string, any>) => {
  const asked = String(payload?.workItem ?? '').trim();
  if (!asked) {
    return { found: false, problem: 'no_work_item', message: 'Say which work item, by key or by title.' };
  }

  let workItemKey = asked.toUpperCase();
  if (!looksLikeWorkItemKey(asked)) {
    const phrase = asked.replace(/["\\\r\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
    try {
      const found = await searchJql('user', `text ~ "${phrase}" ORDER BY updated DESC`, {
        fields: 'summary',
        maxResults: 5,
        maxPages: 1,
      });
      const exact = found.find((issue) => String(issue.fields?.summary ?? '').trim().toLowerCase() === asked.toLowerCase());
      const match = exact ?? found[0];
      if (!match) {
        return {
          found: false,
          problem: 'work_item_not_found',
          message: `No work item matching "${asked}" could be found. Ask which work item is meant.`,
        };
      }
      workItemKey = match.key;
    } catch (error) {
      return {
        found: false,
        problem: 'search_failed',
        message: `Jira could not be searched: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  const promises = await promisesForWorkItem(workItemKey);
  const customers = await listCustomers();
  const result = await recompute('user', [workItemKey], { promises, customers, notify: false });
  const forecast = result.forecasts.get(workItemKey);
  const summary = result.summaries.get(workItemKey) ?? workItemKey;
  const asOf = result.asOf;

  if (promises.length === 0) {
    return {
      found: true,
      workItem: { key: workItemKey, summary },
      promiseCount: 0,
      message: `No promise is recorded against ${workItemKey} (${summary}).`,
      ...(result.problems.length ? { problems: result.problems.map((p) => p.message) } : {}),
    };
  }

  const ctx: AgentContext = {
    entries: result.entries,
    forecasts: result.forecasts,
    summaries: result.summaries,
    customers,
    asOf,
    problems: result.problems.map((p) => p.message),
  };
  const needingAttention = result.entries.filter((e) => e.result.status === 'AT_RISK' || e.result.status === 'LATE');

  return {
    found: true,
    workItem: { key: workItemKey, summary },
    promiseCount: result.entries.length,
    openValue: formatMoney(
      result.entries
        .filter((e) => ['ON_TRACK', 'AT_RISK', 'LATE', 'RENEGOTIATED'].includes(e.result.status))
        .reduce((sum, e) => sum + (e.promise.valueAmount ?? 0), 0),
    ),
    forecast: {
      date: forecast?.date ? formatDay(forecast.date, asOf) : 'no date yet',
      confidence: forecast?.confidence ?? 'LOW',
      why: forecast?.reasons.map((r) => r.text) ?? [],
      workItemsBehindTheDate: forecast?.driver?.keys ?? [],
      ...(forecast?.slipSignals.length ? { warnings: forecast.slipSignals.map((s) => s.text) } : {}),
    },
    needsAttention: needingAttention.length,
    promises: sortForAttention(result.entries).map((entry) => describe(entry, ctx)),
    ...(ctx.problems.length ? { problems: ctx.problems } : {}),
  };
};

/** Exposed for the panel's Modal, which uses the same facts without Rovo. */
export { load as loadAgentContext, today };
