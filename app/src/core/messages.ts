import { formatDay } from './dates';
import { sortKeys } from './forecast';
import { valueLabel } from './rollups';
import type { Confidence, Customer, CustomerPromise, Forecast, PromiseStatus, StatusResult } from './types';

/**
 * Text the app drafts. It never sends anything to a customer: comments go to the account owner
 * inside Jira, and customer updates are facts for the agent to draft and the owner to send.
 */

function stripPeriod(s: string): string {
  return s.replace(/\.$/, '');
}

function keysNote(keys: readonly string[]): string {
  return keys.length ? ` (${keys.join(', ')})` : '';
}

export interface RiskComment {
  /** Account to @mention at the start of the comment (the promise owner). */
  mentionAccountId: string;
  text: string;
}

/**
 * The one comment posted when a promise turns AT_RISK or LATE. Names the evidence, never a person.
 * Returns null for any other status.
 */
export function riskComment(args: {
  promise: CustomerPromise;
  customer: Customer;
  itemSummary: string;
  forecast: Forecast;
  result: StatusResult;
  asOf: string;
}): RiskComment | null {
  const { promise, customer, itemSummary, forecast: fc, result, asOf } = args;
  const day = (d: string) => formatDay(d, asOf);
  let text: string;
  if (result.status === 'LATE') {
    text = `${itemSummary} has passed the date promised to ${customer.name} (${day(promise.promisedDate)}) and isn't done yet.`;
  } else if (result.status !== 'AT_RISK') {
    return null;
  } else if (fc.date && fc.date > promise.promisedDate) {
    const cause = fc.slipSignals.length
      ? fc.slipSignals.map((s) => `${s.phrase}${keysNote(s.keys)}`).join('; ')
      : fc.driver
        ? `${stripPeriod(fc.driver.text)}${keysNote(fc.driver.keys)}`
        : 'the plan changed';
    text = `The forecast for ${itemSummary} moved past your promise to ${customer.name} (${day(promise.promisedDate)} → ${day(fc.date)}): ${cause}.`;
  } else if (fc.confidence === 'LOW') {
    const why = fc.reasons.find((r) => !r.date);
    text = `We can't tell yet whether ${itemSummary} will land by your promise to ${customer.name} on ${day(promise.promisedDate)}${why ? `: ${stripPeriod(why.text)}${keysNote(why.keys)}` : ''}.`;
  } else {
    const phrases = fc.slipSignals.map((s) => `${s.phrase}${keysNote(s.keys)}`).join('; ');
    text = `${itemSummary} shows signs of slipping, ${result.daysUntil} day${result.daysUntil === 1 ? '' : 's'} before your promise to ${customer.name}: ${phrases}.`;
  }
  if (customer.renewalDate && customer.renewalDate >= asOf) text += ` Their renewal is on ${day(customer.renewalDate)}.`;
  return { mentionAccountId: promise.ownerAccountId, text };
}

export type UpdateOption =
  | { kind: 'NEW_DATE'; date: string; confidence: Confidence; note: string }
  | { kind: 'SPLIT_SCOPE'; firstDate: string; firstKeys: string[]; restDate?: string; restKeys: string[]; note: string }
  | { kind: 'INTERIM_WORKAROUND'; note: string };

export interface CustomerUpdateFacts {
  customer: string;
  wording: string;
  value: string;
  promisedDate: string;
  renegotiatedFrom?: string;
  status: PromiseStatus;
  statusLabel: string;
  forecastDate?: string;
  confidence: Confidence;
  daysLate: number;
  reasons: Array<{ text: string; keys: string[] }>;
  options: UpdateOption[];
  /** Instructions for the agent's draft. */
  guidance: string[];
}

/**
 * Facts for `draft-customer-update`: the original date, the new forecast, the reasons, and options
 * (a new date, splitting scope, an interim workaround). The agent drafts; the owner edits and sends.
 */
export function customerUpdateFacts(args: {
  promise: CustomerPromise;
  customer: Customer;
  forecast: Forecast;
  result: StatusResult;
  asOf: string;
}): CustomerUpdateFacts {
  const { promise, customer, forecast: fc, result, asOf } = args;
  const day = (d: string) => formatDay(d, asOf);
  const options: UpdateOption[] = [];
  if (fc.date && !fc.delivered) {
    options.push({
      kind: 'NEW_DATE',
      date: fc.date,
      confidence: fc.confidence,
      note:
        fc.confidence === 'HIGH'
          ? `Offer ${day(fc.date)}: every open work item is planned.`
          : fc.confidence === 'MEDIUM'
            ? `Offer ${day(fc.date)} or a little later: part of it is an estimate.`
            : `Don't commit to ${day(fc.date)} yet: the plan is incomplete.`,
    });
  }
  const planned = fc.reasons.filter((r) => r.code === 'SPRINT' && r.date);
  const early = planned.filter((r) => (r.date as string) <= promise.promisedDate);
  const late = fc.reasons.filter((r) => (r.code === 'SPRINT' || r.code === 'ESTIMATE') && r.date && r.date > promise.promisedDate);
  if (early.length > 0 && late.length > 0) {
    const firstDate = early.map((r) => r.date as string).sort().at(-1) as string;
    const restDate = late.map((r) => r.date as string).sort().at(-1);
    options.push({
      kind: 'SPLIT_SCOPE',
      firstDate,
      firstKeys: sortKeys(early.flatMap((r) => r.keys)),
      ...(restDate ? { restDate } : {}),
      restKeys: sortKeys(late.flatMap((r) => r.keys)),
      note: `Deliver what is planned by ${day(firstDate)} on time, and the rest by ${restDate ? day(restDate) : 'a later date'}.`,
    });
  }
  options.push({ kind: 'INTERIM_WORKAROUND', note: 'Offer an interim workaround until it ships. The account owner knows what fits this customer.' });

  const facts: CustomerUpdateFacts = {
    customer: customer.name,
    wording: promise.wording,
    value: valueLabel(promise),
    promisedDate: promise.promisedDate,
    status: result.status,
    statusLabel: result.label,
    confidence: fc.confidence,
    daysLate: result.daysLate,
    reasons: [...fc.slipSignals.map((s) => ({ text: s.text, keys: s.keys })), ...fc.reasons.map((r) => ({ text: r.text, keys: r.keys }))],
    options,
    guidance: [
      "Write in the account owner's voice, short and honest: what we promised, what changed, the new date or option.",
      'Never blame a person or team, and never mention internal work item keys or sprint names to the customer.',
      "Don't promise anything the options above don't support.",
      'This is a draft: the account owner edits it and sends it.',
    ],
  };
  if (promise.renegotiatedFrom) facts.renegotiatedFrom = promise.renegotiatedFrom;
  if (fc.date) facts.forecastDate = fc.date;
  return facts;
}
