/**
 * Noticing a slip when it happens, instead of when someone next opens the app.
 *
 * Before this, a due date pushed past a promise was caught by the hourly recheck, by Recheck now, or
 * by opening the panel - so the account owner could hear up to an hour late. Now Jira tells us.
 *
 * The trigger itself does no work: a product event has to be handled quickly and cannot be retried
 * usefully, so it puts the work item on a queue and returns. The consumer does the recheck, through
 * the same `recompute` every other path uses, and can be retried safely because the owner comment is
 * claimed exactly once (see `src/core/notify.ts`).
 *
 * `ignoreSelf: true` in the manifest keeps the app's own edits out of this: Load demo workspace,
 * Simulate slip and Reset all write to Jira as the app, and none of them fires this trigger. The
 * filmed path runs exactly as it did before.
 */
import { Queue } from '@forge/events';
import { recompute, today, workItemsWithPromises } from '../engine/recompute';
import { getIssue } from '../jira/api';
import { listPromises, setState } from '../db/store';

interface RecheckJob extends Record<string, unknown> {
  workItemKey: string;
  /** The parent as the event gave it, when it gave one. Saves a read in the common case. */
  parentKey?: string;
}

const queue = new Queue<RecheckJob>({ key: 'promise-recheck' });

interface IssueUpdatedEvent {
  issue?: { key?: string; fields?: { parent?: { key?: string } } };
}

/**
 * Jira says a work item changed. Put it on the queue and get out; everything else happens in the
 * consumer, where a failure can be retried.
 */
export const onWorkItemUpdated = async (event: IssueUpdatedEvent): Promise<void> => {
  const workItemKey = event?.issue?.key;
  if (!workItemKey) return;
  const parentKey = event?.issue?.fields?.parent?.key;
  try {
    await queue.push({ body: { workItemKey, ...(parentKey ? { parentKey } : {}) } });
  } catch (error) {
    // Nothing is lost that matters: the hourly recheck still catches this within the hour.
    console.error(
      `Promise Keeper could not queue a recheck for ${workItemKey}:`,
      error instanceof Error ? error.message : String(error),
    );
  }
};

/**
 * Rechecks only what this work item can affect: a promise on the work item itself, or a promise on
 * its parent, because a child's due date is what moves an epic's forecast.
 *
 * Most edits on a site have nothing to do with a promise. Those are dropped at the first lookup,
 * before any call to Jira, so an app installed on a busy site costs almost nothing per edit.
 */
export const recheckQueued = async (event: { body?: RecheckJob }): Promise<void> => {
  const workItemKey = event?.body?.workItemKey;
  if (!workItemKey) return;

  try {
    const promises = await listPromises();
    const promised = new Set(workItemsWithPromises(promises));
    if (promised.size === 0) {
      console.log(`Promise Keeper: ${workItemKey} changed, but no promises are recorded. Dropped.`);
      return;
    }

    const targets = new Set<string>();
    if (promised.has(workItemKey)) targets.add(workItemKey);

    // A child moving is the usual way an epic's forecast moves, so the parent is checked too. The
    // event carries the parent when it can; otherwise it costs one small read.
    let parentKey = event?.body?.parentKey;
    if (!parentKey && !targets.has(workItemKey)) {
      try {
        const issue = await getIssue('app', workItemKey, 'parent');
        parentKey = issue.fields?.parent?.key;
      } catch (error) {
        console.warn(
          `Promise Keeper could not read the parent of ${workItemKey}:`,
          error instanceof Error ? error.message : String(error),
        );
      }
    }
    if (parentKey && promised.has(parentKey)) targets.add(parentKey);

    if (targets.size === 0) {
      console.log(`Promise Keeper: ${workItemKey} changed, but no promise depends on it. Dropped.`);
      return;
    }

    const result = await recompute('app', [...targets], { promises, asOf: today() });
    for (const problem of result.problems) console.warn('Promise Keeper event recheck:', problem.message);
    await setState('lastRecheck', {
      at: new Date().toISOString(),
      workItems: result.forecasts.size,
      comments: result.posted.length,
      because: `${workItemKey} changed`,
    });
    console.log(
      `Promise Keeper event recheck: ${workItemKey} changed, rechecked ${[...targets].join(', ')}, ` +
        `${result.posted.length} comment(s) posted.`,
    );
  } catch (error) {
    // Thrown on purpose: the queue retries, and the comment claim means a retry cannot double-post.
    console.error(
      `Promise Keeper event recheck failed for ${workItemKey}:`,
      error instanceof Error ? error.message : String(error),
    );
    throw error;
  }
};
