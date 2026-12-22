/**
 * The contract between the resolvers and the UI. Both sides import these types, so a field the
 * backend stops sending breaks the build rather than the panel.
 *
 * Dates arrive twice: the ISO date for sorting and the words a person reads ("21 Dec 2026").
 */
import { formatDay } from '../core/dates';
import { valueLabel } from '../core/rollups';
import type { PromiseEntry } from '../core/rollups';
import type { Confidence, Forecast, PromiseStatus, StatusResult } from '../core/types';

export interface ReasonView {
  text: string;
  keys: string[];
}

export interface ForecastView {
  workItemKey: string;
  summary: string;
  date?: string;
  dateLabel?: string;
  confidence: Confidence;
  confidenceLabel: string;
  delivered: boolean;
  deliveredAtLabel?: string;
  openWorkItems: number;
  reasons: ReasonView[];
  slipSignals: ReasonView[];
  driverText?: string;
}

export interface PromiseView {
  id: string;
  customerId: string;
  customerName: string;
  workItemKey: string;
  workItemSummary: string;
  wording: string;
  promisedDate: string;
  promisedDateLabel: string;
  renegotiatedFromLabel?: string;
  deliveredAtLabel?: string;
  valueAmount?: number;
  valueText: string;
  valueType: string;
  strength: string;
  status: PromiseStatus;
  statusLabel: string;
  appearance: StatusResult['appearance'];
  reasons: string[];
  daysLate: number;
  daysUntil: number;
  evidenceUrl?: string;
  simulated: boolean;
  ownerAccountId: string;
}

export interface PanelView {
  asOf: string;
  workItemKey: string;
  forecast?: ForecastView;
  promises: PromiseView[];
  /** The collapsed panel badge, which is also what `dynamicProperties` returns. */
  summary?: { label: string; appearance: StatusResult['appearance'] };
  customers: Array<{ id: string; name: string; renewalDateLabel?: string }>;
  problems: string[];
  /** Comments posted during this recheck, so the panel can say what the owner was told. */
  posted: Array<{ promiseId: string; text: string }>;
}

export interface WorkItemRevenueView {
  workItemKey: string;
  summary: string;
  promises: number;
  totalText: string;
  total: number;
  atRiskText?: string;
  forecastLabel: string;
  confidence: Confidence;
}

export interface OverviewView {
  asOf: string;
  open: { promises: number; valueText: string; workItems: number };
  atRiskSoon: { valueText: string; promises: number; days: number };
  promises: PromiseView[];
  closed: PromiseView[];
  byWorkItem: WorkItemRevenueView[];
  keptVsBroken: { kept: number; keptLate: number; broken: number; months: Array<{ month: string; monthLabel: string; kept: number; keptLate: number; broken: number }> };
  /** The last recheck as an instant ("2026-12-22T09:05:12Z"); the UI formats it in the reader's zone. */
  lastCheckedIso?: string;
  problems: string[];
  /**
   * Promises whose work item Jira would not return. They score to nothing, so they appear in no
   * total and no list; without this they could only be warned about, never dealt with.
   */
  unreadable: Array<{
    id: string;
    workItemKey: string;
    customerName: string;
    wording: string;
    promisedDateLabel: string;
    valueText: string;
  }>;
}

const CONFIDENCE_LABEL: Record<Confidence, string> = {
  HIGH: 'All of the work is dated',
  MEDIUM: 'Part of it is an estimate',
  LOW: "Nothing says when this lands",
};

const VALUE_TYPE_LABEL: Record<string, string> = { NEW_DEAL: 'New deal', RENEWAL: 'Renewal', EXPANSION: 'Expansion' };
const STRENGTH_LABEL: Record<string, string> = { COMMITMENT: 'Commitment', ROADMAP: 'Roadmap', INTENT: 'Intent' };

export function toForecastView(forecast: Forecast, summary: string, asOf: string): ForecastView {
  return {
    workItemKey: forecast.key,
    summary,
    ...(forecast.date ? { date: forecast.date, dateLabel: formatDay(forecast.date, asOf) } : {}),
    confidence: forecast.confidence,
    confidenceLabel: CONFIDENCE_LABEL[forecast.confidence],
    delivered: forecast.delivered,
    ...(forecast.deliveredAt ? { deliveredAtLabel: formatDay(forecast.deliveredAt, asOf) } : {}),
    openWorkItems: forecast.openWorkItems,
    reasons: forecast.reasons.map((r) => ({ text: r.text, keys: r.keys })),
    slipSignals: forecast.slipSignals.map((s) => ({ text: s.text, keys: s.keys })),
    ...(forecast.driver ? { driverText: forecast.driver.text } : {}),
  };
}

export function toPromiseView(
  entry: PromiseEntry,
  customerName: string,
  workItemSummary: string,
  asOf: string,
): PromiseView {
  const { promise, result } = entry;
  return {
    id: promise.id,
    customerId: promise.customerId,
    customerName,
    workItemKey: promise.workItemKey,
    workItemSummary,
    wording: promise.wording,
    promisedDate: promise.promisedDate,
    promisedDateLabel: formatDay(promise.promisedDate, asOf),
    ...(promise.renegotiatedFrom ? { renegotiatedFromLabel: formatDay(promise.renegotiatedFrom, asOf) } : {}),
    ...(promise.deliveredAt ? { deliveredAtLabel: formatDay(promise.deliveredAt, asOf) } : {}),
    ...(promise.valueAmount !== undefined ? { valueAmount: promise.valueAmount } : {}),
    valueText: valueLabel(promise),
    valueType: VALUE_TYPE_LABEL[promise.valueType] ?? promise.valueType,
    strength: STRENGTH_LABEL[promise.strength] ?? promise.strength,
    status: result.status,
    statusLabel: result.label,
    appearance: result.appearance,
    reasons: result.reasons,
    daysLate: result.daysLate,
    daysUntil: result.daysUntil,
    ...(promise.evidenceUrl ? { evidenceUrl: promise.evidenceUrl } : {}),
    simulated: Boolean(promise.simulated),
    ownerAccountId: promise.ownerAccountId,
  };
}

/** The draft the Modal shows when Rovo is not in the picture. Plain text, ready to copy. */
export interface DraftView {
  promiseId: string;
  customerName: string;
  subject: string;
  body: string;
  facts: Array<{ text: string; keys: string[] }>;
  options: string[];
  guidance: string[];
}
