/** Shared types for Promise Keeper's core. Dates are ISO calendar dates (YYYY-MM-DD). */

export type StatusCategory = 'TODO' | 'IN_PROGRESS' | 'DONE';

/** A Jira sprint as read from the Agile REST API. `velocityPoints` = points completed (closed sprints). */
export interface Sprint {
  id: number;
  name: string;
  state: 'closed' | 'active' | 'future';
  startDate?: string;
  endDate?: string;
  velocityPoints?: number;
}

export interface Version {
  id: string;
  name: string;
  releaseDate?: string;
  released: boolean;
}

/** One work item, normalised from the Jira REST API by the Forge layer. */
export interface WorkItem {
  key: string;
  summary: string;
  statusCategory: StatusCategory;
  resolutionDate?: string;
  dueDate?: string;
  fixVersionIds: string[];
  /** Every sprint the item has been in, as Jira's sprint field lists them (closed ones included). */
  sprintIds: number[];
  storyPoints?: number;
  priority?: string;
  flagged?: boolean;
  blocked?: boolean;
}

/** One changelog entry. Sprint values are comma-separated sprint ids; due dates are ISO dates. */
export interface ChangeEvent {
  key: string;
  at: string;
  field: 'duedate' | 'sprint' | 'priority' | 'fixVersion';
  from?: string;
  to?: string;
}

export interface ForecastInput {
  asOf: string;
  item: WorkItem;
  children: WorkItem[];
  sprints: Sprint[];
  versions: Version[];
  changes: ChangeEvent[];
  sprintLengthDays?: number;
}

export type Confidence = 'HIGH' | 'MEDIUM' | 'LOW';

export type ReasonCode =
  | 'DELIVERED'
  | 'ALL_CHILDREN_DONE'
  | 'VERSION'
  | 'DUE_DATE'
  | 'SPRINT'
  | 'ESTIMATE'
  | 'NO_ESTIMATES'
  | 'NO_VELOCITY'
  | 'NO_DATES'
  | 'PLAN_PASSED';

/** One line of "why", with the work items behind it. */
export interface Reason {
  code: ReasonCode;
  text: string;
  keys: string[];
  date?: string;
}

export type SlipCode = 'DUE_DATE_PUSHED' | 'REMOVED_FROM_SPRINT' | 'PRIORITY_LOWERED' | 'VERSION_REMOVED' | 'FLAGGED';

export interface SlipSignal {
  code: SlipCode;
  text: string;
  /** Short form for comments: "2 work items moved to Sprint 15". */
  phrase: string;
  keys: string[];
  at?: string;
}

export interface Forecast {
  key: string;
  delivered: boolean;
  deliveredAt?: string;
  /** Undefined when nothing says when the work will land. */
  date?: string;
  confidence: Confidence;
  reasons: Reason[];
  /** The reason that set the date (the latest candidate), if any. */
  driver?: Reason;
  slipSignals: SlipSignal[];
  openWorkItems: number;
  computedAt: string;
}

export type ValueType = 'NEW_DEAL' | 'RENEWAL' | 'EXPANSION';
export type Strength = 'COMMITMENT' | 'ROADMAP' | 'INTENT';

export type PromiseStatus =
  | 'ON_TRACK'
  | 'AT_RISK'
  | 'LATE'
  | 'KEPT'
  | 'KEPT_LATE'
  | 'BROKEN'
  | 'RENEGOTIATED'
  | 'WITHDRAWN';

/** A commitment made to a customer ("Promise" is a reserved global name in TypeScript). */
export interface CustomerPromise {
  id: string;
  customerId: string;
  workItemKey: string;
  wording: string;
  promisedDate: string;
  valueAmount?: number;
  currency?: string;
  valueType: ValueType;
  strength: Strength;
  ownerAccountId: string;
  promisedByAccountId?: string;
  evidenceUrl?: string;
  /** The date before the last renegotiation, if any. */
  renegotiatedFrom?: string;
  /**
   * Delivery date recorded when the work was first seen done. Once set it wins over the work
   * item's current state, so reopening an epic never rewrites history (and seeded history works).
   */
  deliveredAt?: string;
  /** Closed by people: CANT_DELIVER counts as broken, NOT_NEEDED as withdrawn. */
  withdrawn?: { at: string; reason: 'CANT_DELIVER' | 'NOT_NEEDED' };
  createdAt?: string;
  simulated?: boolean;
}

export interface Customer {
  id: string;
  name: string;
  jsmOrganizationId?: string;
  renewalDate?: string;
}

export interface StatusResult {
  status: PromiseStatus;
  /** Days the forecast (or today) is past the promised date; 0 when not late. */
  daysLate: number;
  /** Days from today to the promised date (negative once passed). */
  daysUntil: number;
  reasons: string[];
  /** Sorting weight only: value × lateness × strength. Never shown as money. */
  severity: number;
  /** When a closed promise closed (delivered, withdrawn, or 30 days past the date). */
  closedAt?: string;
  /** "Can't tell yet" when confidence is LOW and nothing is late. */
  label: string;
  appearance: 'default' | 'inprogress' | 'moved' | 'new' | 'removed' | 'success';
}
