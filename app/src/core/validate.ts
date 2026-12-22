import type { CustomerPromise, Strength, ValueType } from './types';

export type PromiseDraft = Partial<Pick<CustomerPromise, 'customerId' | 'workItemKey' | 'wording' | 'promisedDate' | 'valueAmount' | 'valueType' | 'strength' | 'evidenceUrl'>>;

const VALUE_TYPES: readonly ValueType[] = ['NEW_DEAL', 'RENEWAL', 'EXPANSION'];
const STRENGTHS: readonly Strength[] = ['COMMITMENT', 'ROADMAP', 'INTENT'];

/**
 * Checks a new promise from the Add promise form or the agent's record action. Messages are
 * sentence case and say what to do next.
 */
export function validatePromise(draft: PromiseDraft, asOf: string, options: { allowPastDate?: boolean } = {}): { ok: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!draft.customerId?.trim()) errors.customerId = 'Pick the customer.';
  if (!draft.workItemKey || !/^[A-Z][A-Z0-9_]*-\d+$/.test(draft.workItemKey)) errors.workItemKey = 'Pick the work item that delivers it.';
  if (!draft.wording?.trim()) errors.wording = 'Write down what was promised, in the words used with the customer.';
  else if (draft.wording.length > 500) errors.wording = 'Keep the wording under 500 characters.';
  if (!draft.promisedDate || !/^\d{4}-\d{2}-\d{2}$/.test(draft.promisedDate) || Number.isNaN(Date.parse(draft.promisedDate))) {
    errors.promisedDate = 'Pick the promised date.';
  } else if (!options.allowPastDate && draft.promisedDate < asOf) {
    errors.promisedDate = 'The promised date has passed. Pick today or later, or record it as history.';
  }
  if (draft.valueAmount !== undefined && !(Number.isFinite(draft.valueAmount) && draft.valueAmount >= 0)) {
    errors.valueAmount = 'Enter an amount of 0 or more, or leave it empty.';
  }
  if (!draft.valueType || !VALUE_TYPES.includes(draft.valueType)) errors.valueType = 'Pick new deal, renewal or expansion.';
  if (!draft.strength || !STRENGTHS.includes(draft.strength)) errors.strength = 'Pick commitment, roadmap or intent.';
  if (draft.evidenceUrl && !/^https:\/\//.test(draft.evidenceUrl)) errors.evidenceUrl = 'Use an https link, or leave it empty.';
  return { ok: Object.keys(errors).length === 0, errors };
}
