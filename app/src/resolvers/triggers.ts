/**
 * The collapsed panel badge, and the hourly recheck.
 *
 * `dynamicProperties` runs every time the panel collapses, so it reads what the last recheck stored
 * instead of calling Jira. The hourly trigger is what catches a promise going late because a date
 * passed while nobody opened anything.
 */
import { panelSummary } from '../core/rollups';
import type { PromiseEntry } from '../core/rollups';
import { promiseStatus } from '../core/status';
import type { Forecast } from '../core/types';
import { recompute, today, workItemsWithPromises } from '../engine/recompute';
import { listForecasts, listPromises, promisesForWorkItem, setState } from '../db/store';

/** Work items per hourly run. Each batch is one JQL search; the function has 300 seconds. */
const HOURLY_BATCH = 20;

interface DynamicPropertiesPayload {
  extension?: { issue?: { key?: string } };
}

/**
 * The lozenge on the collapsed panel: "2 promises · $180k · At risk". The handler receives the
 * payload directly, not wrapped in `{ payload }`.
 */
export const panelProperties = async (payload: DynamicPropertiesPayload) => {
  const workItemKey = payload?.extension?.issue?.key;
  if (!workItemKey) return {};
  try {
    const promises = await promisesForWorkItem(workItemKey);
    if (promises.length === 0) return {};
    const stored = (await listForecasts()).get(workItemKey)?.forecast;
    const asOf = today();
    const fallback: Forecast = {
      key: workItemKey,
      delivered: false,
      confidence: 'LOW',
      reasons: [],
      slipSignals: [],
      openWorkItems: 0,
      computedAt: asOf,
    };
    const forecast = stored ?? fallback;
    const entries: PromiseEntry[] = promises.map((promise) => ({
      promise,
      result: promiseStatus(promise, forecast, asOf),
    }));
    const badge = panelSummary(entries);
    if (!badge) return {};
    return { status: { type: 'lozenge', value: { label: badge.label, type: badge.appearance } } };
  } catch (error) {
    console.error(`Promise Keeper could not build the panel badge for ${workItemKey}:`, error);
    return {};
  }
};

/**
 * The hourly recheck. It exists so a promise turns late on the day it becomes late, without anyone
 * opening the panel. Work items are rechecked in batches, oldest check first.
 */
export const hourly = async () => {
  try {
    const promises = await listPromises();
    const keys = workItemsWithPromises(promises);
    if (keys.length === 0) {
      console.log('Promise Keeper hourly recheck: no promises recorded, nothing to do.');
      return;
    }
    const stored = await listForecasts();
    const stalestFirst = [...keys].sort((a, b) => (stored.get(a)?.computedAt ?? '').localeCompare(stored.get(b)?.computedAt ?? ''));
    let checked = 0;
    let posted = 0;
    for (let start = 0; start < stalestFirst.length; start += HOURLY_BATCH) {
      const batch = stalestFirst.slice(start, start + HOURLY_BATCH);
      const result = await recompute('app', batch, { promises });
      checked += result.forecasts.size;
      posted += result.posted.length;
      for (const problem of result.problems) console.warn('Promise Keeper hourly recheck:', problem.message);
    }
    await setState('lastRecheck', { at: new Date().toISOString(), workItems: checked, comments: posted });
    console.log(`Promise Keeper hourly recheck: ${checked} work items, ${posted} comments posted.`);
  } catch (error) {
    // A scheduled trigger is not retried, so say exactly what failed; the next hour tries again.
    console.error('Promise Keeper hourly recheck failed:', error instanceof Error ? error.message : String(error));
  }
};
