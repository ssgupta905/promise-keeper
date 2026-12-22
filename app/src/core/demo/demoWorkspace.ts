/**
 * Deterministic demo workspace: software space PROM, service space PSUP. Dates are relative to
 * `asOf`, so the story reads the same on any day. Customer names are invented.
 *
 * Planted story (asOf = today):
 *  - Sprint 13 is active (ends +6), Sprint 14 ends +20, Sprint 15 ends +34. Done stories in Sprints
 *    10–12 give a recent velocity of 21, 24 and 27 points (see `demoVelocity`).
 *  - SSO: due +20, last stories in Sprint 14 → forecast +20. Brightline's $240k renewal promise for
 *    +20 is On track. `demoSlip()` moves two SSO stories to Sprint 15 → forecast +34 → At risk, 14 days.
 *  - Audit log export: release 1.8 on +20 carries three promises. Orbis's $180k promise for +10 is
 *    already At risk.
 *  - EU data residency: 34 unplanned points → estimate +62, release 2.0 on +70 → On track (medium).
 *  - Offline mode: no sprints, no estimates → "Can't tell yet".
 *  - Open promises total $1.1M on four epics; at risk within 30 days: $180k, then $420k after the slip.
 *  - History: one kept, one kept late, one broken, for the kept-versus-broken view.
 */
import { addDays } from '../dates';
import type { ChangeEvent, Customer, CustomerPromise, ForecastInput, Sprint, StatusCategory, Strength, ValueType, Version, WorkItem } from '../types';

export const SOFTWARE_SPACE_KEY = 'PROM';
export const SERVICE_SPACE_KEY = 'PSUP';

export interface DemoSprint { ref: string; name: string; state: Sprint['state']; startOffset: number; endOffset: number }
export interface DemoVersion { ref: string; name: string; releaseOffset: number }
export interface DemoEpic { ref: string; summary: string; dueOffset?: number; versionRef?: string; resolvedOffset?: number }
export interface DemoStory { ref: string; epicRef: string; summary: string; points?: number; sprintRefs: string[]; status: StatusCategory }
export interface DemoCustomer { ref: string; name: string; renewalOffset?: number }
export interface DemoPromise {
  ref: string;
  customerRef: string;
  epicRef: string;
  wording: string;
  promisedOffset: number;
  valueAmount: number;
  valueType: ValueType;
  strength: Strength;
  withdrawn?: { offset: number; reason: 'CANT_DELIVER' | 'NOT_NEEDED' };
  /** History only: the delivery date recorded on the promise (Jira can't backdate resolutions). */
  deliveredOffset?: number;
}
export interface DemoRequest { ref: string; customerRef: string; summary: string }

export interface DemoWorkspace {
  asOf: string;
  sprints: DemoSprint[];
  versions: DemoVersion[];
  epics: DemoEpic[];
  stories: DemoStory[];
  customers: DemoCustomer[];
  promises: DemoPromise[];
  requests: DemoRequest[];
}

export function buildDemoWorkspace(asOf: string): DemoWorkspace {
  return {
    asOf,
    sprints: [
      { ref: 'S10', name: 'PROM Sprint 10', state: 'closed', startOffset: -50, endOffset: -37 },
      { ref: 'S11', name: 'PROM Sprint 11', state: 'closed', startOffset: -36, endOffset: -23 },
      { ref: 'S12', name: 'PROM Sprint 12', state: 'closed', startOffset: -22, endOffset: -9 },
      { ref: 'S13', name: 'PROM Sprint 13', state: 'active', startOffset: -8, endOffset: 6 },
      { ref: 'S14', name: 'PROM Sprint 14', state: 'future', startOffset: 7, endOffset: 20 },
      { ref: 'S15', name: 'PROM Sprint 15', state: 'future', startOffset: 21, endOffset: 34 },
    ],
    versions: [
      { ref: 'V18', name: '1.8', releaseOffset: 20 },
      { ref: 'V20', name: '2.0', releaseOffset: 70 },
    ],
    epics: [
      { ref: 'SSO', summary: 'Single sign-on (SSO)', dueOffset: 20 },
      { ref: 'AUDIT', summary: 'Audit log export', versionRef: 'V18' },
      { ref: 'EU', summary: 'EU data residency', versionRef: 'V20' },
      { ref: 'OFFLINE', summary: 'Offline mode' },
      { ref: 'CSV', summary: 'CSV import', resolvedOffset: -40 },
      { ref: 'RATE', summary: 'Higher API rate limits', resolvedOffset: -70 },
      { ref: 'REPORTS', summary: 'Custom fields on reports' },
    ],
    stories: [
      // History: done work in the closed sprints, so recent velocity (21, 24, 27) comes from real items
      { ref: 'CSV-1', epicRef: 'CSV', summary: 'CSV parser', points: 8, sprintRefs: ['S10'], status: 'DONE' },
      { ref: 'CSV-2', epicRef: 'CSV', summary: 'Field mapping screen', points: 8, sprintRefs: ['S10'], status: 'DONE' },
      { ref: 'CSV-3', epicRef: 'CSV', summary: 'Import validation report', points: 5, sprintRefs: ['S10'], status: 'DONE' },
      { ref: 'REP-1', epicRef: 'REPORTS', summary: 'Reports field picker', points: 5, sprintRefs: ['S11'], status: 'DONE' },
      { ref: 'REP-2', epicRef: 'REPORTS', summary: 'Custom field data source', points: 8, sprintRefs: ['S11'], status: 'DONE' },
      { ref: 'REP-3', epicRef: 'REPORTS', summary: 'Custom fields in exported reports', sprintRefs: [], status: 'TODO' },
      { ref: 'SSO-0', epicRef: 'SSO', summary: 'SSO requirements and identity provider list', points: 3, sprintRefs: ['S11'], status: 'DONE' },
      { ref: 'SSO-6', epicRef: 'SSO', summary: 'Spike: choose a SAML library', points: 3, sprintRefs: ['S12'], status: 'DONE' },
      { ref: 'SSO-7', epicRef: 'SSO', summary: 'SSO settings page skeleton', points: 5, sprintRefs: ['S12'], status: 'DONE' },
      // Open SSO work: Sprint 13 and Sprint 14
      { ref: 'SSO-1', epicRef: 'SSO', summary: 'SAML login flow', points: 5, sprintRefs: ['S13'], status: 'IN_PROGRESS' },
      { ref: 'SSO-2', epicRef: 'SSO', summary: 'Upload identity provider metadata', points: 3, sprintRefs: ['S13'], status: 'TODO' },
      { ref: 'SSO-3', epicRef: 'SSO', summary: 'Just-in-time user provisioning', points: 5, sprintRefs: ['S14'], status: 'TODO' },
      { ref: 'SSO-4', epicRef: 'SSO', summary: 'Enforce SSO for every member', points: 3, sprintRefs: ['S14'], status: 'TODO' },
      { ref: 'SSO-5', epicRef: 'SSO', summary: 'SSO setup guide for admins', points: 2, sprintRefs: ['S14'], status: 'TODO' },
      { ref: 'AUD-5', epicRef: 'AUDIT', summary: 'Audit log retention policy', points: 5, sprintRefs: ['S11'], status: 'DONE' },
      { ref: 'AUD-0', epicRef: 'AUDIT', summary: 'Audit event schema', points: 3, sprintRefs: ['S12'], status: 'DONE' },
      { ref: 'AUD-4', epicRef: 'AUDIT', summary: 'Capture audit events', points: 8, sprintRefs: ['S12'], status: 'DONE' },
      { ref: 'AUD-6', epicRef: 'AUDIT', summary: 'Audit retention setting', points: 3, sprintRefs: ['S12'], status: 'DONE' },
      { ref: 'AUD-1', epicRef: 'AUDIT', summary: 'Export audit events as CSV', points: 5, sprintRefs: ['S13'], status: 'IN_PROGRESS' },
      { ref: 'AUD-2', epicRef: 'AUDIT', summary: 'Filter the export by date range', points: 3, sprintRefs: ['S14'], status: 'TODO' },
      { ref: 'AUD-3', epicRef: 'AUDIT', summary: 'Scheduled export to storage', points: 8, sprintRefs: ['S14'], status: 'TODO' },
      { ref: 'EU-0', epicRef: 'EU', summary: 'Residency requirements spike', points: 3, sprintRefs: ['S11'], status: 'DONE' },
      { ref: 'EU-6', epicRef: 'EU', summary: 'Region routing design', points: 5, sprintRefs: ['S12'], status: 'DONE' },
      { ref: 'EU-1', epicRef: 'EU', summary: 'Region-pinned storage for attachments', points: 8, sprintRefs: ['S15'], status: 'TODO' },
      { ref: 'EU-2', epicRef: 'EU', summary: 'Data residency settings page', points: 5, sprintRefs: ['S15'], status: 'TODO' },
      { ref: 'EU-3', epicRef: 'EU', summary: 'Migrate existing workspaces to the EU region', points: 13, sprintRefs: [], status: 'TODO' },
      { ref: 'EU-4', epicRef: 'EU', summary: 'Residency audit report', points: 8, sprintRefs: [], status: 'TODO' },
      { ref: 'EU-5', epicRef: 'EU', summary: 'In-region backup replication', points: 13, sprintRefs: [], status: 'TODO' },
      { ref: 'OFF-1', epicRef: 'OFFLINE', summary: 'Read-only offline cache', sprintRefs: [], status: 'TODO' },
      { ref: 'OFF-2', epicRef: 'OFFLINE', summary: 'Queue edits while offline', sprintRefs: [], status: 'TODO' },
      { ref: 'OFF-3', epicRef: 'OFFLINE', summary: 'Resolve conflicts on reconnect', sprintRefs: [], status: 'TODO' },
      { ref: 'OFF-4', epicRef: 'OFFLINE', summary: 'Offline indicator', sprintRefs: [], status: 'TODO' },
    ],
    customers: [
      { ref: 'BRIGHTLINE', name: 'Brightline Freight', renewalOffset: 37 },
      { ref: 'ORBIS', name: 'Orbis Health', renewalOffset: 95 },
      { ref: 'KESTREL', name: 'Kestrel Labs' },
      { ref: 'MAPLE', name: 'Maple Grid Energy', renewalOffset: 150 },
    ],
    promises: [
      { ref: 'P1', customerRef: 'BRIGHTLINE', epicRef: 'SSO', wording: 'SAML single sign-on, enforced for every user, live before their renewal.', promisedOffset: 20, valueAmount: 240_000, valueType: 'RENEWAL', strength: 'COMMITMENT' },
      { ref: 'P2', customerRef: 'ORBIS', epicRef: 'AUDIT', wording: 'Audit log export to CSV, filterable by date, for their compliance review.', promisedOffset: 10, valueAmount: 180_000, valueType: 'NEW_DEAL', strength: 'COMMITMENT' },
      { ref: 'P3', customerRef: 'KESTREL', epicRef: 'AUDIT', wording: 'Scheduled audit log exports.', promisedOffset: 40, valueAmount: 90_000, valueType: 'EXPANSION', strength: 'ROADMAP' },
      { ref: 'P4', customerRef: 'MAPLE', epicRef: 'EU', wording: 'All their data stored and backed up in the EU.', promisedOffset: 75, valueAmount: 365_000, valueType: 'NEW_DEAL', strength: 'COMMITMENT' },
      { ref: 'P5', customerRef: 'BRIGHTLINE', epicRef: 'AUDIT', wording: 'Audit log export for their admins.', promisedOffset: 45, valueAmount: 60_000, valueType: 'EXPANSION', strength: 'INTENT' },
      { ref: 'P6', customerRef: 'ORBIS', epicRef: 'OFFLINE', wording: 'Field teams can view records offline.', promisedOffset: 60, valueAmount: 120_000, valueType: 'RENEWAL', strength: 'ROADMAP' },
      { ref: 'P7', customerRef: 'KESTREL', epicRef: 'OFFLINE', wording: 'Offline mode is on the roadmap for next year.', promisedOffset: 90, valueAmount: 45_000, valueType: 'EXPANSION', strength: 'INTENT' },
      { ref: 'H1', customerRef: 'KESTREL', epicRef: 'CSV', wording: 'CSV import with field mapping.', promisedOffset: -35, valueAmount: 30_000, valueType: 'EXPANSION', strength: 'COMMITMENT', deliveredOffset: -40 },
      { ref: 'H2', customerRef: 'MAPLE', epicRef: 'RATE', wording: 'Double the API rate limit for their integration.', promisedOffset: -80, valueAmount: 25_000, valueType: 'RENEWAL', strength: 'COMMITMENT', deliveredOffset: -70 },
      { ref: 'H3', customerRef: 'BRIGHTLINE', epicRef: 'REPORTS', wording: 'Custom fields on standard reports.', promisedOffset: -30, valueAmount: 20_000, valueType: 'EXPANSION', strength: 'ROADMAP', withdrawn: { offset: -20, reason: 'CANT_DELIVER' } },
    ],
    requests: [
      { ref: 'R1', customerRef: 'BRIGHTLINE', summary: 'When can our IT team switch on SSO?' },
      { ref: 'R2', customerRef: 'ORBIS', summary: 'Audit log export for our compliance review' },
      { ref: 'R3', customerRef: 'KESTREL', summary: 'Question about scheduled exports' },
      { ref: 'R4', customerRef: 'MAPLE', summary: 'Where is our data stored?' },
    ],
  };
}

/** The Simulate slip button: two SSO stories move from Sprint 14 to Sprint 15 (real Jira changes). */
export function demoSlip(): Array<{ storyRef: string; fromSprintRef: string; toSprintRef: string }> {
  return [
    { storyRef: 'SSO-3', fromSprintRef: 'S14', toSprintRef: 'S15' },
    { storyRef: 'SSO-4', fromSprintRef: 'S14', toSprintRef: 'S15' },
  ];
}

/** Work item keys in creation order (epics, then stories): PROM-1, PROM-2, ... */
export function demoKeys(ws: DemoWorkspace, start = 1): Map<string, string> {
  const refs = [...ws.epics.map((e) => e.ref), ...ws.stories.map((s) => s.ref)];
  return new Map(refs.map((ref, i) => [ref, `${SOFTWARE_SPACE_KEY}-${start + i}`]));
}

/**
 * A closed sprint's velocity: story points of done work items whose last sprint is that sprint.
 * Resolution dates can't be backdated when seeding, so the Forge layer should use this rule too.
 */
export function demoVelocity(ws: DemoWorkspace, sprintRef: string): number {
  return ws.stories
    .filter((s) => s.status === 'DONE' && s.sprintRefs.at(-1) === sprintRef)
    .reduce((sum, s) => sum + (s.points ?? 0), 0);
}

const SPRINT_ID_BASE = 100;
function sprintId(ws: DemoWorkspace, ref: string): number {
  return SPRINT_ID_BASE + ws.sprints.findIndex((s) => s.ref === ref);
}

/** The workspace after the slip, plus the changelog entries Jira would record. */
export function applyDemoSlip(ws: DemoWorkspace, keys = demoKeys(ws)): { workspace: DemoWorkspace; changes: ChangeEvent[] } {
  const moves = demoSlip();
  const stories = ws.stories.map((s) => {
    const m = moves.find((x) => x.storyRef === s.ref);
    return m ? { ...s, sprintRefs: s.sprintRefs.map((r) => (r === m.fromSprintRef ? m.toSprintRef : r)) } : s;
  });
  const changes: ChangeEvent[] = moves.map((m) => ({
    key: keys.get(m.storyRef) as string,
    at: ws.asOf,
    field: 'sprint',
    from: String(sprintId(ws, m.fromSprintRef)),
    to: String(sprintId(ws, m.toSprintRef)),
  }));
  return { workspace: { ...ws, stories }, changes };
}

/** The same data as the Forge layer would read back from Jira, for previews and tests. */
export function demoForecastInputs(ws: DemoWorkspace, changes: ChangeEvent[] = [], keys = demoKeys(ws)): Map<string, ForecastInput> {
  const d = (n: number) => addDays(ws.asOf, n);
  const sprints: Sprint[] = ws.sprints.map((s) => ({
    id: sprintId(ws, s.ref),
    name: s.name,
    state: s.state,
    startDate: d(s.startOffset),
    endDate: d(s.endOffset),
    ...(s.state === 'closed' ? { velocityPoints: demoVelocity(ws, s.ref) } : {}),
  }));
  const versions: Version[] = ws.versions.map((v) => ({ id: v.ref, name: v.name, releaseDate: d(v.releaseOffset), released: false }));
  const out = new Map<string, ForecastInput>();
  for (const e of ws.epics) {
    const item: WorkItem = {
      key: keys.get(e.ref) as string,
      summary: e.summary,
      statusCategory: e.resolvedOffset !== undefined ? 'DONE' : 'TODO',
      fixVersionIds: e.versionRef ? [e.versionRef] : [],
      sprintIds: [],
    };
    if (e.dueOffset !== undefined) item.dueDate = d(e.dueOffset);
    if (e.resolvedOffset !== undefined) item.resolutionDate = d(e.resolvedOffset);
    const children: WorkItem[] = ws.stories
      .filter((s) => s.epicRef === e.ref)
      .map((s) => {
        const w: WorkItem = {
          key: keys.get(s.ref) as string,
          summary: s.summary,
          statusCategory: s.status,
          fixVersionIds: [],
          sprintIds: s.sprintRefs.map((r) => sprintId(ws, r)),
        };
        if (s.points !== undefined) w.storyPoints = s.points;
        return w;
      });
    out.set(e.ref, { asOf: ws.asOf, item, children, sprints, versions, changes });
  }
  return out;
}

export function demoCustomers(ws: DemoWorkspace): Customer[] {
  return ws.customers.map((c) => ({
    id: c.ref,
    name: c.name,
    ...(c.renewalOffset !== undefined ? { renewalDate: addDays(ws.asOf, c.renewalOffset) } : {}),
  }));
}

export function demoPromises(ws: DemoWorkspace, ownerAccountId: string, keys = demoKeys(ws)): CustomerPromise[] {
  return ws.promises.map((p) => ({
    id: p.ref,
    customerId: p.customerRef,
    workItemKey: keys.get(p.epicRef) as string,
    wording: p.wording,
    promisedDate: addDays(ws.asOf, p.promisedOffset),
    valueAmount: p.valueAmount,
    currency: 'USD',
    valueType: p.valueType,
    strength: p.strength,
    ownerAccountId,
    ...(p.withdrawn ? { withdrawn: { at: addDays(ws.asOf, p.withdrawn.offset), reason: p.withdrawn.reason } } : {}),
    ...(p.deliveredOffset !== undefined ? { deliveredAt: addDays(ws.asOf, p.deliveredOffset) } : {}),
  }));
}
