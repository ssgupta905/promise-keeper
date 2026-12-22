/**
 * The demo workspace Promise Keeper actually seeds: one Jira space, parents with children, and
 * due dates instead of sprints. Dates are offsets from `asOf`, so the story reads the same on any
 * day. Customer names are invented.
 *
 * Why due dates and not sprints: the shipped app reads only `read:jira-work` and `write:jira-work`,
 * so it never calls the Agile REST API. A work item with a due date is planned by that date, which
 * is all the forecast needs. `demoWorkspace.ts` keeps the sprint-and-velocity version for the
 * forecast fixtures.
 *
 * Planted story (asOf = today):
 *  - Single sign-on (SSO): four open children due by +20 -> forecast +20, high confidence.
 *    Brightline Freight's $240k renewal promised for +20 is On track. `dueDateSlip()` pushes two of
 *    those children to +34 -> forecast +34 -> At risk by 14 days, and the owner gets one comment.
 *  - Audit log export: children due by +20. Orbis Health's $180k promise for +10 is already At risk.
 *  - EU data residency: children due by +70. Maple Grid Energy's $365k promise for +75 is On track.
 *  - Offline mode: no due dates and no estimates -> "Can't tell yet" for both its promises.
 *  - Open promises total $1.1M on four parents. At risk within 30 days: $180k, and $420k after the slip.
 *  - History: one kept, one kept late, one broken, with the delivery dates stored on the promises.
 */
import { addDays } from '../dates';
import type { ChangeEvent, Customer, CustomerPromise, ForecastInput, StatusCategory, Strength, ValueType, WorkItem } from '../types';

export const DEMO_SPACE_KEY = 'PROM';

export interface DemoParent {
  ref: string;
  summary: string;
  description: string;
  /** Due date offset in days from `asOf`. */
  dueOffset?: number;
  /** History only: the parent is already finished, so the seeder tries to transition it to done. */
  resolvedOffset?: number;
}

export interface DemoChild {
  ref: string;
  parentRef: string;
  summary: string;
  dueOffset?: number;
  status?: StatusCategory;
}

export interface DemoCustomerRow {
  ref: string;
  name: string;
  renewalOffset?: number;
}

export interface DemoPromiseRow {
  ref: string;
  customerRef: string;
  parentRef: string;
  wording: string;
  promisedOffset: number;
  valueAmount: number;
  valueType: ValueType;
  strength: Strength;
  withdrawn?: { offset: number; reason: 'CANT_DELIVER' | 'NOT_NEEDED' };
  /** History only: the recorded delivery date (Jira cannot backdate a resolution when seeding). */
  deliveredOffset?: number;
}

export interface DueDateWorkspace {
  asOf: string;
  parents: DemoParent[];
  children: DemoChild[];
  customers: DemoCustomerRow[];
  promises: DemoPromiseRow[];
}

export function buildDueDateWorkspace(asOf: string): DueDateWorkspace {
  return {
    asOf,
    parents: [
      {
        ref: 'SSO',
        summary: 'Single sign-on (SSO)',
        description: 'SAML single sign-on with just-in-time provisioning, enforced for every member of a workspace.',
        dueOffset: 20,
      },
      {
        ref: 'AUDIT',
        summary: 'Audit log export',
        description: 'Export audit events as CSV, filterable by date range, with a scheduled export for compliance teams.',
        dueOffset: 20,
      },
      {
        ref: 'EU',
        summary: 'EU data residency',
        description: 'Store and back up customer data in the EU region, with a settings page to pin a workspace to a region.',
        dueOffset: 70,
      },
      {
        ref: 'OFFLINE',
        summary: 'Offline mode',
        description: 'Read records offline and queue edits until the device reconnects. Not planned or estimated yet.',
      },
      {
        ref: 'CSV',
        summary: 'CSV import',
        description: 'Import records from a CSV file with field mapping and a validation report. Delivered.',
        resolvedOffset: -40,
      },
      {
        ref: 'RATE',
        summary: 'Higher API rate limits',
        description: 'Raise the API rate limit for integration accounts. Delivered, ten days after the date we gave.',
        resolvedOffset: -70,
      },
      {
        ref: 'REPORTS',
        summary: 'Custom fields on reports',
        description: 'Show custom fields on standard reports. Withdrawn: the reporting engine cannot carry custom fields.',
      },
    ],
    children: [
      { ref: 'SSO-1', parentRef: 'SSO', summary: 'SAML login flow', dueOffset: 6 },
      { ref: 'SSO-2', parentRef: 'SSO', summary: 'Upload identity provider metadata', dueOffset: 13 },
      { ref: 'SSO-3', parentRef: 'SSO', summary: 'Just-in-time user provisioning', dueOffset: 20 },
      { ref: 'SSO-4', parentRef: 'SSO', summary: 'Enforce SSO for every member', dueOffset: 20 },
      { ref: 'AUD-1', parentRef: 'AUDIT', summary: 'Export audit events as CSV', dueOffset: 10 },
      { ref: 'AUD-2', parentRef: 'AUDIT', summary: 'Filter the export by date range', dueOffset: 16 },
      { ref: 'AUD-3', parentRef: 'AUDIT', summary: 'Scheduled export to storage', dueOffset: 20 },
      { ref: 'EU-1', parentRef: 'EU', summary: 'Region-pinned storage for attachments', dueOffset: 40 },
      { ref: 'EU-2', parentRef: 'EU', summary: 'Data residency settings page', dueOffset: 55 },
      { ref: 'EU-3', parentRef: 'EU', summary: 'Migrate existing workspaces to the EU region', dueOffset: 70 },
      { ref: 'OFF-1', parentRef: 'OFFLINE', summary: 'Read-only offline cache' },
      { ref: 'OFF-2', parentRef: 'OFFLINE', summary: 'Queue edits while offline' },
      { ref: 'OFF-3', parentRef: 'OFFLINE', summary: 'Resolve conflicts on reconnect' },
    ],
    customers: [
      { ref: 'BRIGHTLINE', name: 'Brightline Freight', renewalOffset: 37 },
      { ref: 'ORBIS', name: 'Orbis Health', renewalOffset: 95 },
      { ref: 'KESTREL', name: 'Kestrel Labs' },
      { ref: 'MAPLE', name: 'Maple Grid Energy', renewalOffset: 150 },
    ],
    promises: [
      {
        ref: 'P1',
        customerRef: 'BRIGHTLINE',
        parentRef: 'SSO',
        wording: 'SAML single sign-on, enforced for every user, live before their renewal.',
        promisedOffset: 20,
        valueAmount: 240_000,
        valueType: 'RENEWAL',
        strength: 'COMMITMENT',
      },
      {
        ref: 'P2',
        customerRef: 'ORBIS',
        parentRef: 'AUDIT',
        wording: 'Audit log export to CSV, filterable by date, for their compliance review.',
        promisedOffset: 10,
        valueAmount: 180_000,
        valueType: 'NEW_DEAL',
        strength: 'COMMITMENT',
      },
      {
        ref: 'P3',
        customerRef: 'KESTREL',
        parentRef: 'AUDIT',
        wording: 'Scheduled audit log exports.',
        promisedOffset: 40,
        valueAmount: 90_000,
        valueType: 'EXPANSION',
        strength: 'ROADMAP',
      },
      {
        ref: 'P4',
        customerRef: 'MAPLE',
        parentRef: 'EU',
        wording: 'All their data stored and backed up in the EU.',
        promisedOffset: 75,
        valueAmount: 365_000,
        valueType: 'NEW_DEAL',
        strength: 'COMMITMENT',
      },
      {
        ref: 'P5',
        customerRef: 'BRIGHTLINE',
        parentRef: 'AUDIT',
        wording: 'Audit log export for their admins.',
        promisedOffset: 45,
        valueAmount: 60_000,
        valueType: 'EXPANSION',
        strength: 'INTENT',
      },
      {
        ref: 'P6',
        customerRef: 'ORBIS',
        parentRef: 'OFFLINE',
        wording: 'Field teams can view records offline.',
        promisedOffset: 60,
        valueAmount: 120_000,
        valueType: 'RENEWAL',
        strength: 'ROADMAP',
      },
      {
        ref: 'P7',
        customerRef: 'KESTREL',
        parentRef: 'OFFLINE',
        wording: 'Offline mode is on the roadmap for next year.',
        promisedOffset: 90,
        valueAmount: 45_000,
        valueType: 'EXPANSION',
        strength: 'INTENT',
      },
      {
        ref: 'H1',
        customerRef: 'KESTREL',
        parentRef: 'CSV',
        wording: 'CSV import with field mapping.',
        promisedOffset: -35,
        valueAmount: 30_000,
        valueType: 'EXPANSION',
        strength: 'COMMITMENT',
        deliveredOffset: -40,
      },
      {
        ref: 'H2',
        customerRef: 'MAPLE',
        parentRef: 'RATE',
        wording: 'Double the API rate limit for their integration.',
        promisedOffset: -80,
        valueAmount: 25_000,
        valueType: 'RENEWAL',
        strength: 'COMMITMENT',
        deliveredOffset: -70,
      },
      {
        ref: 'H3',
        customerRef: 'BRIGHTLINE',
        parentRef: 'REPORTS',
        wording: 'Custom fields on standard reports.',
        promisedOffset: -30,
        valueAmount: 20_000,
        valueType: 'EXPANSION',
        strength: 'ROADMAP',
        withdrawn: { offset: -20, reason: 'CANT_DELIVER' },
      },
    ],
  };
}

/** Simulate slip: two open SSO children have their due date pushed from +20 to +34. Real Jira edits. */
export function dueDateSlip(): Array<{ childRef: string; fromOffset: number; toOffset: number }> {
  return [
    { childRef: 'SSO-3', fromOffset: 20, toOffset: 34 },
    { childRef: 'SSO-4', fromOffset: 20, toOffset: 34 },
  ];
}

/** Work item keys in creation order (parents, then children): PROM-1, PROM-2, ... */
export function dueDateKeys(ws: DueDateWorkspace, start = 1, spaceKey = DEMO_SPACE_KEY): Map<string, string> {
  const refs = [...ws.parents.map((p) => p.ref), ...ws.children.map((c) => c.ref)];
  return new Map(refs.map((ref, i) => [ref, `${spaceKey}-${start + i}`]));
}

/** The workspace after the slip, plus the changelog entries Jira records for it. */
export function applyDueDateSlip(
  ws: DueDateWorkspace,
  keys = dueDateKeys(ws),
): { workspace: DueDateWorkspace; changes: ChangeEvent[] } {
  const moves = dueDateSlip();
  const children = ws.children.map((c) => {
    const m = moves.find((x) => x.childRef === c.ref);
    return m ? { ...c, dueOffset: m.toOffset } : c;
  });
  const changes: ChangeEvent[] = moves.map((m) => ({
    key: keys.get(m.childRef) as string,
    at: ws.asOf,
    field: 'duedate',
    from: addDays(ws.asOf, m.fromOffset),
    to: addDays(ws.asOf, m.toOffset),
  }));
  return { workspace: { ...ws, children }, changes };
}

/** The same data the Forge layer reads back from Jira, for tests and previews. Keyed by parent ref. */
export function dueDateForecastInputs(
  ws: DueDateWorkspace,
  changes: ChangeEvent[] = [],
  keys = dueDateKeys(ws),
): Map<string, ForecastInput> {
  const d = (n: number) => addDays(ws.asOf, n);
  const out = new Map<string, ForecastInput>();
  for (const p of ws.parents) {
    const item: WorkItem = {
      key: keys.get(p.ref) as string,
      summary: p.summary,
      statusCategory: p.resolvedOffset !== undefined ? 'DONE' : 'TODO',
      fixVersionIds: [],
      sprintIds: [],
    };
    if (p.dueOffset !== undefined) item.dueDate = d(p.dueOffset);
    if (p.resolvedOffset !== undefined) item.resolutionDate = d(p.resolvedOffset);
    const children: WorkItem[] = ws.children
      .filter((c) => c.parentRef === p.ref)
      .map((c) => {
        const w: WorkItem = {
          key: keys.get(c.ref) as string,
          summary: c.summary,
          statusCategory: c.status ?? 'TODO',
          fixVersionIds: [],
          sprintIds: [],
        };
        if (c.dueOffset !== undefined) w.dueDate = d(c.dueOffset);
        return w;
      });
    out.set(p.ref, { asOf: ws.asOf, item, children, sprints: [], versions: [], changes });
  }
  return out;
}

export function dueDateCustomers(ws: DueDateWorkspace): Customer[] {
  return ws.customers.map((c) => ({
    id: c.ref,
    name: c.name,
    ...(c.renewalOffset !== undefined ? { renewalDate: addDays(ws.asOf, c.renewalOffset) } : {}),
  }));
}

export function dueDatePromises(ws: DueDateWorkspace, ownerAccountId: string, keys = dueDateKeys(ws)): CustomerPromise[] {
  return ws.promises.map((p) => ({
    id: p.ref,
    customerId: p.customerRef,
    workItemKey: keys.get(p.parentRef) as string,
    wording: p.wording,
    promisedDate: addDays(ws.asOf, p.promisedOffset),
    valueAmount: p.valueAmount,
    currency: 'USD',
    valueType: p.valueType,
    strength: p.strength,
    ownerAccountId,
    simulated: true,
    ...(p.withdrawn ? { withdrawn: { at: addDays(ws.asOf, p.withdrawn.offset), reason: p.withdrawn.reason } } : {}),
    ...(p.deliveredOffset !== undefined ? { deliveredAt: addDays(ws.asOf, p.deliveredOffset) } : {}),
  }));
}
