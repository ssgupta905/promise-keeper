/**
 * The pure parts of recording a promise someone read out of an email, a call note or a chat message.
 *
 * Capture is the weak point of the product: nobody fills in a form after every call. Reading who was
 * promised what, by when and how firmly is language work, so the Promise Clerk does it. Everything
 * that *decides* anything is here, deterministic and tested: which customer the name refers to,
 * whether this promise is already recorded, and what is still missing from it.
 *
 * There is one definition of a complete promise, `validatePromise`, and both the Add promise form and
 * the agent go through it. Nothing in this file talks to Jira or to the database.
 */
import type { Customer, CustomerPromise, Strength, ValueType } from './types';

/** Case and surrounding spaces never distinguish two customers, and neither does doubled whitespace. */
export function normaliseName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export type CustomerMatch =
  | { kind: 'exact'; customer: Customer }
  /** The name was part of exactly one stored customer's name: "Brightline" -> Brightline Freight. */
  | { kind: 'partial'; customer: Customer }
  /** The name fits more than one stored customer, so the agent has to ask which. */
  | { kind: 'ambiguous'; candidates: Customer[] }
  | { kind: 'none' };

/**
 * Finds the customer a name refers to.
 *
 * An exact match (ignoring case and spaces) always wins. Otherwise a name that is part of exactly
 * one stored customer's name is accepted, because an email says "Brightline" where the record says
 * "Brightline Freight", and silently creating a second customer would split that customer's money
 * across two rows. When the name fits several, nothing is chosen: the agent asks.
 */
export function matchCustomerByName(customers: readonly Customer[], name: string): CustomerMatch {
  const needle = normaliseName(name);
  if (!needle) return { kind: 'none' };

  const exact = customers.find((c) => normaliseName(c.name) === needle);
  if (exact) return { kind: 'exact', customer: exact };

  const containing = customers.filter((c) => {
    const stored = normaliseName(c.name);
    return stored.includes(needle) || needle.includes(stored);
  });
  if (containing.length === 1) return { kind: 'partial', customer: containing[0] as Customer };
  if (containing.length > 1) return { kind: 'ambiguous', candidates: containing };
  return { kind: 'none' };
}

/** The id the Add promise form gives a customer typed in for the first time. Kept in one place so
 * the form and the agent create the same row for the same name. */
export function customerIdFromName(name: string): string {
  return `c-${name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)}`;
}

/**
 * What makes two promises the same promise: the same customer, the same work item, the same date and
 * the same words. Wording is compared with case, whitespace and trailing punctuation ignored, so
 * pasting the same email twice does not record it twice.
 */
export function promiseFingerprint(promise: {
  customerId: string;
  workItemKey: string;
  promisedDate: string;
  wording: string;
}): string {
  const wording = promise.wording
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.,;:!?'"‘’“”]+$/g, '');
  return [
    promise.customerId.trim().toLowerCase(),
    promise.workItemKey.trim().toUpperCase(),
    promise.promisedDate.slice(0, 10),
    wording,
  ].join('|');
}

/** The promise already on record that this one would duplicate, if there is one. */
export function findAlreadyRecorded<T extends Pick<CustomerPromise, 'customerId' | 'workItemKey' | 'promisedDate' | 'wording'>>(
  existing: readonly T[],
  candidate: Pick<CustomerPromise, 'customerId' | 'workItemKey' | 'promisedDate' | 'wording'>,
): T | undefined {
  const target = promiseFingerprint(candidate);
  return existing.find((p) => promiseFingerprint(p) === target);
}

/**
 * Promises whose work item Jira would not give us back: deleted, moved, or not visible to this
 * person. They score to nothing, so they vanish from every total and every list, and until there is
 * a way to remove them the page can only warn about them for ever. Listing them is what makes the
 * warning something a person can act on.
 */
export function promisesOnMissingWorkItems<T extends Pick<CustomerPromise, 'workItemKey'>>(
  promises: readonly T[],
  missingWorkItemKeys: readonly string[],
): T[] {
  if (missingWorkItemKeys.length === 0) return [];
  const missing = new Set(missingWorkItemKeys);
  return promises.filter((promise) => missing.has(promise.workItemKey));
}

/**
 * Does this look like a Jira work item key, or like a title?
 *
 * When the Promise Clerk is brought in from the Agents button on a work item, the message it gets
 * carries the work item's summary and description but not its key, so whatever it passes us could be
 * either. "PROM-162" is a key; "Single sign-on (SSO)" has to be searched for.
 */
export function looksLikeWorkItemKey(text: string): boolean {
  return /^[A-Z][A-Z0-9_]*-\d+$/.test(text.trim().toUpperCase()) && /^\S+$/.test(text.trim());
}

/** The words the agent is told to use, mapped to what the engine stores. */
const VALUE_TYPE_WORDS: Record<string, ValueType> = {
  new_deal: 'NEW_DEAL',
  'new deal': 'NEW_DEAL',
  new: 'NEW_DEAL',
  newbusiness: 'NEW_DEAL',
  'new business': 'NEW_DEAL',
  renewal: 'RENEWAL',
  renew: 'RENEWAL',
  expansion: 'EXPANSION',
  upsell: 'EXPANSION',
};

const STRENGTH_WORDS: Record<string, Strength> = {
  commitment: 'COMMITMENT',
  committed: 'COMMITMENT',
  commit: 'COMMITMENT',
  roadmap: 'ROADMAP',
  planned: 'ROADMAP',
  intent: 'INTENT',
  intention: 'INTENT',
  aspiration: 'INTENT',
};

/** "Expansion", "EXPANSION" and "expansion " are all the same answer. Anything else is left unset,
 * so `validatePromise` asks for it rather than the app guessing. */
export function readValueType(input: unknown): ValueType | undefined {
  return VALUE_TYPE_WORDS[normaliseName(String(input ?? ''))];
}

export function readStrength(input: unknown): Strength | undefined {
  return STRENGTH_WORDS[normaliseName(String(input ?? ''))];
}

/** An amount written as "$60k", "60,000" or "60000". Undefined when there is no number in it, which
 * is different from zero: the agent is told to leave the amount out rather than invent one. */
export function readAmount(input: unknown): number | undefined {
  if (input === undefined || input === null) return undefined;
  if (typeof input === 'number') return Number.isFinite(input) ? input : undefined;
  const text = String(input).trim().toLowerCase();
  if (!text) return undefined;
  const match = /^[^0-9]*([0-9][0-9,\s]*(?:\.[0-9]+)?)\s*([km])?/.exec(text);
  if (!match) return undefined;
  const digits = Number((match[1] as string).replace(/[,\s]/g, ''));
  if (!Number.isFinite(digits)) return undefined;
  const scale = match[2] === 'k' ? 1_000 : match[2] === 'm' ? 1_000_000 : 1;
  return digits * scale;
}

/** What the agent should ask the person for, in the order the form asks for it. */
const FIELD_TITLES: Array<{ field: string; title: string }> = [
  { field: 'customerId', title: 'customer' },
  { field: 'workItemKey', title: 'work item' },
  { field: 'wording', title: 'wording' },
  { field: 'promisedDate', title: 'promised date' },
  { field: 'valueAmount', title: 'value amount' },
  { field: 'valueType', title: 'value type' },
  { field: 'strength', title: 'strength' },
  { field: 'evidenceUrl', title: 'evidence link' },
];

export interface MissingField {
  field: string;
  title: string;
  message: string;
}

/**
 * Turns the validator's field errors into a list the agent can read out, so it asks for exactly what
 * is missing instead of starting the whole conversation again.
 */
export function missingFields(errors: Record<string, string>): MissingField[] {
  const known = FIELD_TITLES.filter((f) => errors[f.field] !== undefined).map((f) => ({
    field: f.field,
    title: f.title,
    message: errors[f.field] as string,
  }));
  const extras = Object.keys(errors)
    .filter((field) => !FIELD_TITLES.some((f) => f.field === field))
    .map((field) => ({ field, title: field, message: errors[field] as string }));
  return [...known, ...extras];
}
