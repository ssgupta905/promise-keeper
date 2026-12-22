/**
 * One recheck: read the work items, forecast them, score every promise on them, record a delivery
 * the first time the work is seen done, and comment once when a promise newly turns at risk or late.
 *
 * Everything that decides anything lives in `src/core`. This file only moves data between Jira,
 * Forge SQL and the core, and it never changes anyone's work.
 */
import { forecast } from '../core/forecast';
import { riskComment } from '../core/messages';
import { notificationKey, postOnce } from '../core/notify';
import { deliveryToRecord, promiseStatus, shouldNotify } from '../core/status';
import type { Customer, Forecast, StatusResult } from '../core/types';
import type { PromiseEntry } from '../core/rollups';
import { postRiskComment } from '../jira/comment';
import { loadForecastInputs } from '../jira/read';
import type { Actor } from '../jira/api';
import {
  claimNotification,
  listCustomers,
  listPromises,
  logEvent,
  releaseNotification,
  promisesForWorkItem,
  saveForecast,
  setPromiseStatus,
  updatePromiseDates,
} from '../db/store';
import type { StoredPromise } from '../db/store';

export const COMMENT_FOOTER =
  'Posted by Promise Keeper. Nothing was sent to the customer. Open the Promise Keeper panel on this work item to draft an update.';

/** Today as an ISO calendar date, in UTC, so the same day is used everywhere in one run. */
export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export interface RecomputeResult {
  asOf: string;
  entries: PromiseEntry[];
  forecasts: Map<string, Forecast>;
  summaries: Map<string, string>;
  /** Work item keys the caller asked about that Jira did not return. */
  missing: string[];
  /** Comments actually posted in this run. */
  posted: Array<{ promiseId: string; workItemKey: string; text: string; commentId: string }>;
  /** What went wrong, per work item, when something did. The UI shows these; nothing is swallowed. */
  problems: Array<{ workItemKey?: string; message: string }>;
}

interface RecomputeOptions {
  /** Post the owner comment when a promise newly turns at risk. Off for read-only previews. */
  notify?: boolean;
  /** Promises to score. Defaults to every promise on the work items given. */
  promises?: StoredPromise[];
  customers?: Customer[];
  asOf?: string;
  /** Swapped out in tests. In the app these are the `pk_notifications` claim and its release. */
  claim?: (key: string) => Promise<boolean>;
  release?: (key: string) => Promise<void>;
}

/**
 * Rechecks a batch of work items. One JQL search covers them all, so a batch of ten costs about the
 * same as a batch of one.
 */
export async function recompute(
  as: Actor,
  workItemKeys: readonly string[],
  options: RecomputeOptions = {},
): Promise<RecomputeResult> {
  const asOf = options.asOf ?? today();
  const notify = options.notify !== false;
  const keys = [...new Set(workItemKeys)].filter(Boolean);
  const result: RecomputeResult = {
    asOf,
    entries: [],
    forecasts: new Map(),
    summaries: new Map(),
    missing: [],
    posted: [],
    problems: [],
  };
  if (keys.length === 0) return result;

  const promises = options.promises ?? (keys.length === 1 ? await promisesForWorkItem(keys[0] as string) : await listPromises());
  const customers = options.customers ?? (await listCustomers());
  const customerById = new Map(customers.map((c) => [c.id, c]));

  const { inputs, missing } = await loadForecastInputs(as, keys, asOf);
  result.missing = missing;

  for (const key of keys) {
    const input = inputs.get(key);
    if (!input) continue;
    const fc = forecast(input);
    result.forecasts.set(key, fc);
    result.summaries.set(key, input.item.summary);
    try {
      await saveForecast(fc, input.item.summary);
    } catch (error) {
      result.problems.push({
        workItemKey: key,
        message: `The forecast for ${key} could not be saved: ${error instanceof Error ? error.message : String(error)}`,
      });
    }

    for (const promise of promises.filter((p) => p.workItemKey === key)) {
      let scored = promise;
      const delivery = deliveryToRecord(promise, fc);
      if (delivery) {
        scored = { ...promise, deliveredAt: delivery };
        try {
          await updatePromiseDates(promise.id, { deliveredAt: delivery });
          await logEvent({ kind: 'delivered', promiseId: promise.id, workItemKey: key, detail: `Delivered on ${delivery}.` });
        } catch (error) {
          result.problems.push({
            workItemKey: key,
            message: `The delivery date for this promise could not be recorded: ${error instanceof Error ? error.message : String(error)}`,
          });
        }
      }

      const status: StatusResult = promiseStatus(scored, fc, asOf);
      result.entries.push({ promise: scored, result: status });

      const mustComment = notify && shouldNotify(promise.notifiedStatus, status.status);
      try {
        if (mustComment) {
          const customer = customerById.get(promise.customerId) ?? { id: promise.customerId, name: promise.customerId };
          const comment = riskComment({
            promise: scored,
            customer,
            itemSummary: input.item.summary,
            forecast: fc,
            result: status,
            asOf,
          });
          if (comment) {
            // Claimed before it is posted. Every path that can notice this change - hourly,
            // Recheck now, Simulate slip, opening the panel or the page, and the work-item-updated
            // event - comes through here, and only the invocation that wins the claim comments.
            const commentId = await postOnce({
              key: notificationKey(promise.id, promise.notifiedStatus, status.status),
              claim: options.claim ?? claimNotification,
              release: options.release ?? releaseNotification,
              post: async () =>
                postRiskComment(as, key, {
                  mentionAccountId: comment.mentionAccountId,
                  text: comment.text,
                  footer: COMMENT_FOOTER,
                }),
            });
            if (commentId === undefined) {
              // Another invocation got there first; record the status and say nothing.
              await setPromiseStatus(promise.id, status.status, status.status);
            } else {
              await setPromiseStatus(promise.id, status.status, status.status);
              await logEvent({
                kind: 'risk_raised',
                promiseId: promise.id,
                workItemKey: key,
                commentId,
                detail: comment.text,
              });
              result.posted.push({ promiseId: promise.id, workItemKey: key, text: comment.text, commentId });
            }
          } else {
            await setPromiseStatus(promise.id, status.status);
          }
        } else {
          await setPromiseStatus(promise.id, status.status);
        }
      } catch (error) {
        result.problems.push({
          workItemKey: key,
          message: `The owner could not be told about this promise: ${error instanceof Error ? error.message : String(error)}`,
        });
      }
    }
  }

  for (const key of missing) {
    result.problems.push({
      workItemKey: key,
      message: `${key} could not be read from Jira. It may have been deleted, or you may not have permission to see it.`,
    });
  }
  return result;
}

/** Every work item that has at least one promise on it. */
export function workItemsWithPromises(promises: readonly StoredPromise[]): string[] {
  return [...new Set(promises.map((p) => p.workItemKey))];
}
