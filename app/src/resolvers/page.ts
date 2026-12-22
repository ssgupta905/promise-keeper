/**
 * The Promise Keeper page: the Promises tab (what is at risk, what money is riding on what) and the
 * Get started tab (storage, Load demo workspace, Simulate slip, Reset).
 *
 * Opening the Promises tab rechecks every work item that carries a promise. One JQL search covers
 * them all, so the cost does not grow with the number of promises on the same work items.
 */
import Resolver from '@forge/resolver';
import { promisesOnMissingWorkItems } from '../core/capture';
import { formatDay } from '../core/dates';
import { atRiskSoon, formatMoney, keptVsBroken, openTotals, revenueByWorkItem, sortForAttention, valueLabel } from '../core/rollups';
import type { PromiseEntry } from '../core/rollups';
import { isOpen } from '../core/rollups';
import { DEMO_SPACE_KEY } from '../core/demo/dueDateWorkspace';
import { recompute, today, workItemsWithPromises } from '../engine/recompute';
import { listProjects } from '../jira/api';
import { loadForecastInputs } from '../jira/read';
import { readSeedState, resetStep, seedStep, seededPromiseTargets, simulateSlip, startSeed } from '../jira/seed';
import { deletePromise, getPromise, listCustomers, listForecasts, listPromises, logEvent, setState, storageCounts } from '../db/store';
import { schemaStatus } from '../db/schema';
import { toPromiseView } from '../shared/view';
import type { OverviewView, PromiseView, WorkItemRevenueView } from '../shared/view';

const resolver = new Resolver();

/** How many work items one page load rechecks. Everything beyond this waits for the hourly recheck. */
const RECHECK_LIMIT = 40;

/**
 * Forge SQL hands DATETIME back as "2026-12-22 09:05:12", with no zone marker, and the app writes
 * those in UTC. This makes it an instant the browser can turn into the reader's own clock.
 */
function toInstant(stored: string): string | undefined {
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})/.exec(stored);
  return match ? `${match[1]}T${match[2]}Z` : undefined;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (month: string): string => {
  const [year, m] = month.split('-');
  return `${MONTHS[Number(m) - 1] ?? month} ${year}`;
};

export async function buildOverview(): Promise<OverviewView> {
  const asOf = today();
  const promises = await listPromises();
  const customers = await listCustomers();
  const names = new Map(customers.map((c) => [c.id, c.name]));
  const keys = workItemsWithPromises(promises).slice(0, RECHECK_LIMIT);

  const result = await recompute('user', keys, { promises, customers, asOf });
  const stored = await listForecasts();
  const summaryFor = (key: string) => result.summaries.get(key) ?? stored.get(key)?.summary ?? key;

  const entries: PromiseEntry[] = result.entries;
  const open = sortForAttention(entries);
  const closed = entries.filter((entry) => !isOpen(entry));
  const view = (entry: PromiseEntry): PromiseView =>
    toPromiseView(entry, names.get(entry.promise.customerId) ?? entry.promise.customerId, summaryFor(entry.promise.workItemKey), asOf);

  const totals = openTotals(entries);
  const soon = atRiskSoon(entries, 30);
  const months = keptVsBroken(entries);

  const byWorkItem: WorkItemRevenueView[] = revenueByWorkItem(entries).map((row) => {
    const forecast = result.forecasts.get(row.workItemKey) ?? stored.get(row.workItemKey)?.forecast;
    return {
      workItemKey: row.workItemKey,
      summary: summaryFor(row.workItemKey),
      promises: row.promises,
      total: row.total,
      totalText: formatMoney(row.total),
      ...(row.atRisk > 0 ? { atRiskText: formatMoney(row.atRisk) } : {}),
      forecastLabel: forecast?.delivered
        ? `Delivered ${forecast.deliveredAt ? formatDay(forecast.deliveredAt, asOf) : ''}`.trim()
        : forecast?.date
          ? formatDay(forecast.date, asOf)
          : 'No date yet',
      confidence: forecast?.confidence ?? 'LOW',
    };
  });

  const lastChecked = [...stored.values()].map((s) => s.computedAt).sort().at(-1);
  const lastCheckedIso = lastChecked ? toInstant(String(lastChecked)) : undefined;

  return {
    asOf,
    open: { promises: totals.promises, valueText: formatMoney(totals.value), workItems: totals.workItems },
    atRiskSoon: { valueText: formatMoney(soon.amount), promises: soon.promiseIds.length, days: 30 },
    promises: open.map(view),
    closed: closed.map(view),
    byWorkItem,
    keptVsBroken: {
      kept: months.reduce((s, m) => s + m.kept, 0),
      keptLate: months.reduce((s, m) => s + m.keptLate, 0),
      broken: months.reduce((s, m) => s + m.broken, 0),
      months: months.map((m) => ({ ...m, monthLabel: monthLabel(m.month) })),
    },
    ...(lastCheckedIso ? { lastCheckedIso } : {}),
    problems: result.problems.map((p) => p.message),
    unreadable: promisesOnMissingWorkItems(promises, result.missing).map((promise) => ({
      id: promise.id,
      workItemKey: promise.workItemKey,
      customerName: names.get(promise.customerId) ?? promise.customerId,
      wording: promise.wording,
      promisedDateLabel: formatDay(promise.promisedDate, asOf),
      valueText: valueLabel(promise),
    })),
  };
}

resolver.define('getOverview', async () => buildOverview());

resolver.define('getStarted', async () => {
  const schema = await schemaStatus();
  const counts = schema.ok ? await storageCounts() : { promises: 0, customers: 0, forecasts: 0 };
  const seed = schema.ok ? await readSeedState() : undefined;
  let spaces: Array<{ key: string; name: string }> = [];
  let spacesError: string | undefined;
  try {
    spaces = (await listProjects('user')).map((p) => ({ key: p.key, name: p.name }));
  } catch (error) {
    spacesError = `The list of spaces could not be read: ${error instanceof Error ? error.message : String(error)}`;
  }
  return {
    schema,
    counts,
    spaces,
    ...(spacesError ? { spacesError } : {}),
    suggestedSpace: spaces.find((s) => s.key === DEMO_SPACE_KEY)?.key ?? spaces[0]?.key,
    seed: seed
      ? {
          spaceKey: seed.spaceKey,
          step: seed.step,
          created: seed.created.length,
          notes: seed.notes,
          flat: seed.flat,
          parentTypeName: seed.parentTypeName,
          childTypeName: seed.childTypeName,
          priorityName: seed.priorityName,
          keys: seed.keys,
        }
      : undefined,
  };
});

resolver.define('applySchema', async () => schemaStatus());

resolver.define('startSeed', async ({ payload, context }) => {
  const spaceKey = String((payload as any)?.spaceKey ?? '').trim();
  if (!spaceKey) throw new Error('Choose the space to load the demo workspace into.');
  const accountId = String((context as any)?.accountId ?? '');
  if (!accountId) throw new Error('Promise Keeper could not tell who you are. Reload the page.');
  return startSeed('app', spaceKey, accountId);
});

resolver.define('seedStep', async () => {
  const progress = await seedStep('app');
  if (progress.step === 'done' && progress.state) {
    // The first recheck fills in the forecast and the status on every seeded promise.
    const result = await recompute('app', seededPromiseTargets(progress.state), { notify: false });
    await setState('lastRecheck', { at: new Date().toISOString(), workItems: result.forecasts.size });
  }
  return progress;
});

resolver.define('simulateSlip', async () => {
  const slip = await simulateSlip('app');
  const result = await recompute('app', [slip.workItemKey]);
  return {
    ...slip,
    posted: result.posted.map((p) => ({ workItemKey: p.workItemKey, text: p.text })),
    problems: result.problems.map((p) => p.message),
  };
});

resolver.define('resetStep', async () => resetStep('app'));

/**
 * Removes a promise whose work item Jira will not return. The work item is gone, so the panel that
 * normally removes a promise can never be opened again; this is the only way out of that dead end.
 * It refuses anything whose work item *can* still be read, so it can never be a back door around
 * the panel.
 */
resolver.define('removeUnreadablePromise', async ({ payload }) => {
  const promiseId = String((payload as any)?.promiseId ?? '');
  const existing = await getPromise(promiseId);
  if (!existing) return { ok: false, error: 'That promise is already gone.' };
  const { missing } = await loadForecastInputs('user', [existing.workItemKey], today());
  if (!missing.includes(existing.workItemKey)) {
    return {
      ok: false,
      error: `${existing.workItemKey} can be read after all. Remove this promise from the Promise Keeper panel on that work item.`,
    };
  }
  await deletePromise(promiseId);
  await logEvent({
    kind: 'promise_removed',
    promiseId,
    workItemKey: existing.workItemKey,
    detail: `Removed because ${existing.workItemKey} could not be read from Jira.`,
  });
  return { ok: true, overview: await buildOverview() };
});

resolver.define('recheckAll', async () => {
  const promises = await listPromises();
  const result = await recompute('app', workItemsWithPromises(promises).slice(0, RECHECK_LIMIT), { promises });
  await setState('lastRecheck', { at: new Date().toISOString(), workItems: result.forecasts.size });
  return {
    workItems: result.forecasts.size,
    posted: result.posted.map((p) => ({ workItemKey: p.workItemKey, text: p.text })),
    problems: result.problems.map((p) => p.message),
  };
});

export const handler = resolver.getDefinitions();
