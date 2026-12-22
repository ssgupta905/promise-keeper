/**
 * Recording a promise from a conversation, and finding the work item it hangs on.
 *
 * These are the Promise Clerk's two write-side helpers. The agent reads an email, a call note or a
 * chat message and works out who was promised what, by when and how firmly; this file checks every
 * field through the same `validatePromise` the Add promise form uses, so the agent cannot store
 * something the form would have refused. Nothing is stored unless it passes, and nothing is ever
 * sent to a customer.
 *
 * The person asking is the owner, and the work item is read `asUser`, so Jira's own permission check
 * decides whether they may record a promise against it.
 */
import {
  customerIdFromName,
  findAlreadyRecorded,
  matchCustomerByName,
  missingFields,
  readAmount,
  readStrength,
  readValueType,
} from '../core/capture';
import { formatDay } from '../core/dates';
import { valueLabel } from '../core/rollups';
import { validatePromise } from '../core/validate';
import type { PromiseDraft } from '../core/validate';
import type { CustomerPromise } from '../core/types';
import { recompute, today } from '../engine/recompute';
import { getIssue, searchJql } from '../jira/api';
import { listCustomers, logEvent, promisesForWorkItem, savePromise, saveCustomer } from '../db/store';

interface ActionContext {
  principal?: { accountId?: string };
}

function newId(): string {
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** A phrase is put into JQL as a quoted string, so the quote and escape characters come out first. */
function jqlPhrase(phrase: string): string {
  return phrase.replace(/["\\\r\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
}

const STATUS_WORDS: Record<string, string> = { new: 'To do', indeterminate: 'In progress', done: 'Done' };

/**
 * `find-work-items`: a phrase in, up to five work items the person can see out. The agent uses this
 * when the email only says "SSO" and it needs the key of the work item that delivers it.
 */
export const findWorkItemsAction = async (payload: Record<string, any>) => {
  const phrase = jqlPhrase(String(payload?.phrase ?? ''));
  if (!phrase) {
    return { found: false, problem: 'no_phrase', message: 'Say what to search for, for example "audit log export".' };
  }
  try {
    const issues = await searchJql('user', `text ~ "${phrase}" ORDER BY updated DESC`, {
      fields: 'summary,status,duedate',
      maxResults: 5,
      maxPages: 1,
    });
    if (issues.length === 0) {
      return {
        found: false,
        problem: 'nothing_matched',
        message: `No work item you can see matches "${phrase}". Ask which work item delivers the promise.`,
      };
    }
    const asOf = today();
    return {
      found: true,
      phrase,
      workItems: issues.slice(0, 5).map((issue) => ({
        key: issue.key,
        summary: issue.fields?.summary ?? issue.key,
        status: STATUS_WORDS[String(issue.fields?.status?.statusCategory?.key ?? 'new')] ?? 'To do',
        dueDate: issue.fields?.duedate ? formatDay(String(issue.fields.duedate).slice(0, 10), asOf) : 'no due date',
      })),
      note: 'If more than one of these could be the work item the promise hangs on, ask which one before recording anything.',
    };
  } catch (error) {
    return {
      found: false,
      problem: 'search_failed',
      message: `Jira could not be searched: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
};

/**
 * `record-promise`: stores one promise against one work item, after the person has confirmed it.
 *
 * The order matters. The work item is checked first, because a promise against a work item the
 * person cannot see is not a promise we can keep track of. Then the customer, then every field
 * through the validator, then the duplicate guard, and only then the write.
 */
export const recordPromiseAction = async (payload: Record<string, any>, context?: ActionContext) => {
  const accountId = String(context?.principal?.accountId ?? '');
  if (!accountId) {
    return {
      recorded: false,
      problem: 'no_account',
      message: 'Promise Keeper could not tell who is asking, so it did not record anything.',
    };
  }

  const asOf = today();
  const workItemKey = String(payload?.workItemKey ?? '').trim().toUpperCase();
  const customerName = String(payload?.customer ?? '').trim();
  const wording = String(payload?.wording ?? '').trim();
  const promisedDate = String(payload?.promisedDate ?? '').trim().slice(0, 10);
  const evidenceUrl = String(payload?.evidenceUrl ?? '').trim();

  // The work item has to exist and be visible to the person asking. Read as them, not as the app.
  let summary = workItemKey;
  if (/^[A-Z][A-Z0-9_]*-\d+$/.test(workItemKey)) {
    try {
      const issue = await getIssue('user', workItemKey, 'summary');
      summary = issue.fields?.summary ?? workItemKey;
    } catch (error) {
      return {
        recorded: false,
        problem: 'work_item_not_found',
        message: `${workItemKey} could not be read. It may not exist, or you may not have permission to see it. Use find-work-items to find the right one.`,
        detail: error instanceof Error ? error.message : String(error),
      };
    }
  }

  // The customer: an existing one when the name fits one, a new row when it fits none.
  const customers = await listCustomers();
  const match = matchCustomerByName(customers, customerName);
  if (match.kind === 'ambiguous') {
    return {
      recorded: false,
      problem: 'customer_ambiguous',
      message: `"${customerName}" matches more than one customer on record. Ask which one is meant.`,
      candidates: match.candidates.map((c) => c.name),
    };
  }
  const customerIsNew = match.kind === 'none';
  const customerId = customerIsNew ? customerIdFromName(customerName) : match.customer.id;
  const resolvedCustomerName = customerIsNew ? customerName : match.customer.name;

  const draft: PromiseDraft = {
    customerId: customerName ? customerId : '',
    workItemKey,
    wording,
    promisedDate,
    valueType: readValueType(payload?.valueType) as PromiseDraft['valueType'],
    strength: readStrength(payload?.strength) as PromiseDraft['strength'],
    ...(readAmount(payload?.valueAmount) !== undefined ? { valueAmount: readAmount(payload?.valueAmount) } : {}),
    ...(evidenceUrl ? { evidenceUrl } : {}),
  };

  // One validation path: exactly the checks the Add promise form runs, reported field by field so
  // the agent can ask for what is missing instead of starting again.
  const check = validatePromise(draft, asOf);
  if (!check.ok) {
    return {
      recorded: false,
      problem: 'incomplete',
      message: 'Nothing was recorded. Ask the person for what is missing, then call this action again.',
      missing: missingFields(check.errors),
    };
  }

  // The same promise twice is not two promises.
  const existing = await promisesForWorkItem(workItemKey);
  const duplicate = findAlreadyRecorded(existing, {
    customerId,
    workItemKey,
    promisedDate: draft.promisedDate as string,
    wording: draft.wording as string,
  });
  if (duplicate) {
    return {
      recorded: false,
      problem: 'already_recorded',
      message: 'This promise is already recorded, so nothing was stored again.',
      promise: {
        promiseId: duplicate.id,
        customer: resolvedCustomerName,
        promised: duplicate.wording,
        promisedDate: formatDay(duplicate.promisedDate, asOf),
        value: valueLabel(duplicate),
        workItem: { key: duplicate.workItemKey, summary },
      },
    };
  }

  if (customerIsNew) await saveCustomer({ id: customerId, name: resolvedCustomerName });

  const promise: CustomerPromise = {
    id: newId(),
    customerId,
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
    detail: `${valueLabel(promise)} promised for ${promise.promisedDate}, recorded by Promise Clerk.`,
  });

  // The same recheck the Add promise form triggers, so the agent can say the status and the date.
  const result = await recompute('user', [workItemKey], { promises: [{ ...promise }] });
  const forecast = result.forecasts.get(workItemKey);
  const scored = result.entries.find((entry) => entry.promise.id === promise.id);

  return {
    recorded: true,
    promiseId: promise.id,
    customer: resolvedCustomerName,
    ...(customerIsNew ? { customerCreated: `"${resolvedCustomerName}" was not on record, so it was added as a new customer.` } : {}),
    promised: promise.wording,
    promisedDate: formatDay(promise.promisedDate, asOf),
    value: valueLabel(promise),
    valueType: promise.valueType,
    strength: promise.strength,
    workItem: { key: workItemKey, summary },
    status: scored?.result.label ?? 'not scored yet',
    whyThisStatus: scored?.result.reasons ?? [],
    forecast: {
      date: forecast?.date ? formatDay(forecast.date, asOf) : 'no date yet',
      confidence: forecast?.confidence ?? 'LOW',
      workItemsBehindTheDate: forecast?.driver?.keys ?? [],
    },
    note: 'Recorded against the work item. It is now on that work item’s Promise Keeper panel and on the Promises page.',
    ...(result.problems.length ? { problems: result.problems.map((p) => p.message) } : {}),
  };
};
