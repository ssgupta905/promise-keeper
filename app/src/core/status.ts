import { addDays, daysBetween, formatDay } from './dates';
import type { CustomerPromise, Forecast, PromiseStatus, StatusResult, Strength } from './types';

export const STRENGTH_WEIGHT: Record<Strength, number> = { COMMITMENT: 1, ROADMAP: 0.6, INTENT: 0.3 };
export const LOW_CONFIDENCE_RISK_DAYS = 21;
export const SLIP_RISK_DAYS = 14;
export const BROKEN_AFTER_DAYS = 30;
/** Lateness factor for risk that has no date yet (low confidence or a slip signal). */
export const UNDATED_RISK_FACTOR = 0.25;

export const OPEN_STATUSES: ReadonlySet<PromiseStatus> = new Set<PromiseStatus>(['ON_TRACK', 'AT_RISK', 'LATE', 'RENEGOTIATED']);

const DISPLAY: Record<PromiseStatus, Pick<StatusResult, 'label' | 'appearance'>> = {
  ON_TRACK: { label: 'On track', appearance: 'success' },
  AT_RISK: { label: 'At risk', appearance: 'moved' },
  LATE: { label: 'Late', appearance: 'removed' },
  KEPT: { label: 'Kept', appearance: 'success' },
  KEPT_LATE: { label: 'Kept late', appearance: 'default' },
  BROKEN: { label: 'Broken', appearance: 'removed' },
  RENEGOTIATED: { label: 'Renegotiated', appearance: 'new' },
  WITHDRAWN: { label: 'Withdrawn', appearance: 'default' },
};

export function statusDisplay(status: PromiseStatus): Pick<StatusResult, 'label' | 'appearance'> {
  return DISPLAY[status];
}

/**
 * The status of one promise against the forecast of its work item. Dates and work are scored,
 * never people. LOW confidence never says "late": it says "can't tell yet".
 */
export function promiseStatus(promise: CustomerPromise, fc: Forecast, asOf: string): StatusResult {
  const promised = promise.promisedDate;
  const daysUntil = daysBetween(asOf, promised);
  const value = promise.valueAmount ?? 0;
  const weight = STRENGTH_WEIGHT[promise.strength];
  const result = (status: PromiseStatus, daysLate: number, reasons: string[], lateness: number, closedAt?: string): StatusResult => {
    const display = DISPLAY[status];
    const cantTell = (status === 'ON_TRACK' || status === 'RENEGOTIATED') && fc.confidence === 'LOW';
    return {
      ...(closedAt ? { closedAt } : {}),
      status,
      daysLate,
      daysUntil,
      reasons,
      severity: value * Math.min(1, lateness) * weight,
      label: cantTell ? "Can't tell yet" : display.label,
      appearance: cantTell ? 'default' : display.appearance,
    };
  };

  if (promise.withdrawn) {
    return promise.withdrawn.reason === 'CANT_DELIVER'
      ? result('BROKEN', 0, [`Withdrawn on ${formatDay(promise.withdrawn.at, asOf)}: we can't deliver it.`], 0, promise.withdrawn.at)
      : result('WITHDRAWN', 0, [`Withdrawn on ${formatDay(promise.withdrawn.at, asOf)}: no longer needed.`], 0, promise.withdrawn.at);
  }

  const deliveredAt = promise.deliveredAt ?? (fc.delivered ? fc.deliveredAt : undefined);
  if (deliveredAt) {
    const late = Math.max(0, daysBetween(promised, deliveredAt));
    return late === 0
      ? result('KEPT', 0, [`Delivered on ${formatDay(deliveredAt, asOf)}, on or before ${formatDay(promised, asOf)}.`], 0, deliveredAt)
      : result('KEPT_LATE', late, [`Delivered on ${formatDay(deliveredAt, asOf)}, ${late} day${late === 1 ? '' : 's'} after ${formatDay(promised, asOf)}.`], 0, deliveredAt);
  }

  if (daysUntil < 0) {
    const late = -daysUntil;
    const lateness = Math.max(late, fc.date ? daysBetween(promised, fc.date) : late) / 30;
    if (late > BROKEN_AFTER_DAYS) {
      return result('BROKEN', late, [`Still not delivered ${late} days after ${formatDay(promised, asOf)}.`], lateness, addDays(promised, BROKEN_AFTER_DAYS + 1));
    }
    return result('LATE', late, [`${formatDay(promised, asOf)} has passed and the work isn't done.`], lateness);
  }

  const reasons: string[] = [];
  // A planned date already past the promise is risk whatever the confidence: work can't land before it.
  if (fc.date && fc.date > promised) {
    const late = daysBetween(promised, fc.date);
    reasons.push(`Forecast ${formatDay(fc.date, asOf)} is ${late} day${late === 1 ? '' : 's'} after the promised ${formatDay(promised, asOf)}.`);
    if (fc.driver) reasons.push(fc.driver.text);
    fc.slipSignals.forEach((s) => reasons.push(s.text));
    return result('AT_RISK', late, reasons, late / 30);
  }
  if (fc.confidence === 'LOW' && daysUntil <= LOW_CONFIDENCE_RISK_DAYS) {
    reasons.push(`Can't tell when this will land, and the promise is ${daysUntil} day${daysUntil === 1 ? '' : 's'} away.`);
    fc.reasons.filter((r) => !r.date).forEach((r) => reasons.push(r.text));
    return result('AT_RISK', 0, reasons, UNDATED_RISK_FACTOR);
  }
  if (fc.slipSignals.length > 0 && daysUntil <= SLIP_RISK_DAYS) {
    reasons.push(`Signs of slipping, ${daysUntil} day${daysUntil === 1 ? '' : 's'} before the promise.`);
    fc.slipSignals.forEach((s) => reasons.push(s.text));
    return result('AT_RISK', 0, reasons, UNDATED_RISK_FACTOR);
  }
  if (fc.confidence === 'LOW') {
    fc.reasons.filter((r) => !r.date).forEach((r) => reasons.push(r.text));
  } else if (fc.date) {
    reasons.push(`Forecast ${formatDay(fc.date, asOf)}, promised ${formatDay(promised, asOf)}.`);
  }
  return result(promise.renegotiatedFrom ? 'RENEGOTIATED' : 'ON_TRACK', 0, reasons, 0);
}

/** The delivery date to record on a promise the first time its work is seen done. */
export function deliveryToRecord(promise: CustomerPromise, fc: Forecast): string | undefined {
  return !promise.deliveredAt && !promise.withdrawn && fc.delivered ? fc.deliveredAt : undefined;
}

/** One comment per change: when a promise newly turns AT_RISK or LATE. */
export function shouldNotify(previous: PromiseStatus | undefined, next: PromiseStatus): boolean {
  return (next === 'AT_RISK' || next === 'LATE') && previous !== next;
}

/** Records a renegotiated date: the old date is kept for history; the status is recomputed. */
export function renegotiate(promise: CustomerPromise, newDate: string): CustomerPromise {
  return { ...promise, renegotiatedFrom: promise.renegotiatedFrom ?? promise.promisedDate, promisedDate: newDate };
}
