import { addDays, daysBetween, formatDay, maxDate } from './dates';
import type { ChangeEvent, Confidence, Forecast, ForecastInput, Reason, SlipSignal, Sprint, WorkItem } from './types';

export const DEFAULT_SPRINT_LENGTH_DAYS = 14;
export const SLIP_WINDOW_DAYS = 30;
export const VELOCITY_SPRINTS = 3;

const PRIORITY_RANK: Record<string, number> = { highest: 1, high: 2, medium: 3, low: 4, lowest: 5 };

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/** Work item keys in natural order (PROM-9 before PROM-10), without duplicates. */
export function sortKeys(keys: Iterable<string>): string[] {
  return [...new Set(keys)].sort((a, b) => {
    const [pa, na] = a.split('-');
    const [pb, nb] = b.split('-');
    return pa === pb ? Number(na) - Number(nb) : (pa ?? '').localeCompare(pb ?? '');
  });
}

/**
 * Open sprints (active and future) with an end date for each: real where Jira has one, otherwise
 * inferred one sprint length after the previous open sprint (or today).
 */
export function plannedSprintEnds(sprints: readonly Sprint[], asOf: string, sprintLengthDays: number): Map<number, string> {
  const open = sprints
    .filter((s) => s.state !== 'closed')
    .sort((a, b) => (a.state === b.state ? 0 : a.state === 'active' ? -1 : 1) || (a.startDate ?? '9999').localeCompare(b.startDate ?? '9999') || a.id - b.id);
  const ends = new Map<number, string>();
  let previous: string | undefined;
  for (const s of open) {
    const end = s.endDate ?? addDays(previous ?? asOf, sprintLengthDays);
    ends.set(s.id, end);
    previous = previous === undefined || end > previous ? end : previous;
  }
  return ends;
}

/** Average points completed in the last three closed sprints that report a velocity. */
export function recentVelocity(sprints: readonly Sprint[]): number | undefined {
  const closed = sprints
    .filter((s) => s.state === 'closed' && typeof s.velocityPoints === 'number')
    .sort((a, b) => (b.endDate ?? '').localeCompare(a.endDate ?? '') || b.id - a.id)
    .slice(0, VELOCITY_SPRINTS);
  if (closed.length === 0) return undefined;
  const avg = closed.reduce((s, x) => s + (x.velocityPoints as number), 0) / closed.length;
  return avg > 0 ? avg : undefined;
}

function changeIsRecent(c: ChangeEvent, asOf: string): boolean {
  const days = daysBetween(c.at.slice(0, 10), asOf);
  return days >= 0 && days <= SLIP_WINDOW_DAYS;
}

/** Signs of slipping in the last 30 days. They raise risk but never move the forecast date. */
export function slipSignals(input: ForecastInput, openKeys: ReadonlySet<string>): SlipSignal[] {
  const watched = new Set([input.item.key, ...input.children.map((c) => c.key)]);
  const recent = input.changes.filter((c) => watched.has(c.key) && changeIsRecent(c, input.asOf));
  const out: SlipSignal[] = [];

  const pushes = recent.filter((c) => c.field === 'duedate' && c.from && c.to && c.to > c.from);
  if (pushes.length >= 2) {
    out.push({
      code: 'DUE_DATE_PUSHED',
      text: `Due date pushed later ${plural(pushes.length, 'time')} in the last ${SLIP_WINDOW_DAYS} days.`,
      phrase: `the due date was pushed later ${plural(pushes.length, 'time')}`,
      keys: sortKeys(pushes.map((c) => c.key)),
      at: maxDate(pushes.map((c) => c.at.slice(0, 10))) as string,
    });
  }

  const ids = (v?: string) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);
  const removed = recent.filter((c) => c.field === 'sprint' && ids(c.from).some((id) => !ids(c.to).includes(id)) && openKeys.has(c.key));
  if (removed.length > 0) {
    const keys = sortKeys(removed.map((c) => c.key));
    const targets = new Set(removed.flatMap((c) => ids(c.to).filter((id) => !ids(c.from).includes(id))));
    const names = [...targets].map((id) => input.sprints.find((s) => String(s.id) === id)?.name).filter(Boolean) as string[];
    const where = names.length === 1 ? `moved to ${names[0]}` : names.length === 0 ? 'moved out of their sprint' : 'moved to later sprints';
    out.push({
      code: 'REMOVED_FROM_SPRINT',
      text: `${plural(keys.length, 'work item')} ${where} in the last ${SLIP_WINDOW_DAYS} days.`,
      phrase: `${plural(keys.length, 'work item')} ${where}`,
      keys,
      at: maxDate(removed.map((c) => c.at.slice(0, 10))) as string,
    });
  }

  const lowered = recent.filter(
    (c) =>
      c.field === 'priority' &&
      (PRIORITY_RANK[(c.to ?? '').toLowerCase()] ?? 0) > (PRIORITY_RANK[(c.from ?? '').toLowerCase()] ?? 99),
  );
  if (lowered.length > 0) {
    out.push({
      code: 'PRIORITY_LOWERED',
      text: `Priority lowered on ${plural(new Set(lowered.map((c) => c.key)).size, 'work item')}.`,
      phrase: `priority was lowered on ${plural(new Set(lowered.map((c) => c.key)).size, 'work item')}`,
      keys: sortKeys(lowered.map((c) => c.key)),
      at: maxDate(lowered.map((c) => c.at.slice(0, 10))) as string,
    });
  }

  const versionRemoved = recent.filter((c) => c.field === 'fixVersion' && c.from && !c.to);
  if (versionRemoved.length > 0) {
    out.push({
      code: 'VERSION_REMOVED',
      text: `Removed from a release (${[...new Set(versionRemoved.map((c) => c.from))].join(', ')}).`,
      phrase: `it was removed from release ${[...new Set(versionRemoved.map((c) => c.from))].join(', ')}`,
      keys: sortKeys(versionRemoved.map((c) => c.key)),
      at: maxDate(versionRemoved.map((c) => c.at.slice(0, 10))) as string,
    });
  }

  const stuck = [input.item, ...input.children].filter((w) => openKeys.has(w.key) && (w.flagged || w.blocked));
  if (stuck.length > 0) {
    out.push({
      code: 'FLAGGED',
      text: `${plural(stuck.length, 'open work item')} flagged or blocked.`,
      phrase: `${plural(stuck.length, 'open work item')} ${stuck.length === 1 ? 'is' : 'are'} flagged or blocked`,
      keys: sortKeys(stuck.map((w) => w.key)),
    });
  }
  return out;
}

/**
 * When will this work item really land? Deterministic: the latest of the dates Jira already holds
 * (release, due date, sprint ends), plus a velocity estimate for open work that isn't planned yet.
 */
export function forecast(input: ForecastInput): Forecast {
  const { asOf, item } = input;
  const sprintLength = input.sprintLengthDays ?? DEFAULT_SPRINT_LENGTH_DAYS;
  const base = { key: item.key, computedAt: asOf };

  if (item.statusCategory === 'DONE') {
    const at = item.resolutionDate?.slice(0, 10) ?? asOf;
    const reason: Reason = { code: 'DELIVERED', text: `Done on ${formatDay(at, asOf)}.`, keys: [item.key], date: at };
    return { ...base, delivered: true, deliveredAt: at, date: at, confidence: 'HIGH', reasons: [reason], driver: reason, slipSignals: [], openWorkItems: 0 };
  }

  const work = input.children.length > 0 ? input.children : [item];
  const open = work.filter((w) => w.statusCategory !== 'DONE');
  const openKeys = new Set(open.map((w) => w.key));
  const signals = slipSignals(input, openKeys);

  if (open.length === 0) {
    const reason: Reason = {
      code: 'ALL_CHILDREN_DONE',
      text: `All ${plural(work.length, 'child work item')} are done. Close ${item.key} to mark it delivered.`,
      keys: sortKeys(work.map((w) => w.key)),
      date: asOf,
    };
    return { ...base, delivered: false, date: asOf, confidence: 'HIGH', reasons: [reason], driver: reason, slipSignals: signals, openWorkItems: 0 };
  }

  const reasons: Reason[] = [];
  const ends = plannedSprintEnds(input.sprints, asOf, sprintLength);

  // Versions: the item's own, plus those of open children
  const versionKeys = new Map<string, Set<string>>();
  for (const w of [item, ...open]) {
    for (const id of w.fixVersionIds) versionKeys.set(id, (versionKeys.get(id) ?? new Set()).add(w.key));
  }
  for (const [id, keys] of versionKeys) {
    const v = input.versions.find((x) => x.id === id);
    if (!v || v.released || !v.releaseDate) continue;
    reasons.push({ code: 'VERSION', text: `Version ${v.name} releases on ${formatDay(v.releaseDate, asOf)}.`, keys: sortKeys(keys), date: v.releaseDate });
  }

  // Due dates: the item's own, and any later one on an open child
  const dueItems = [item, ...open.filter((w) => w !== item)].filter((w) => w.dueDate);
  const latestDue = maxDate(dueItems.map((w) => w.dueDate));
  if (latestDue) {
    const keys = dueItems.filter((w) => w.dueDate === latestDue).map((w) => w.key);
    reasons.push({ code: 'DUE_DATE', text: `Due on ${formatDay(latestDue, asOf)}.`, keys: sortKeys(keys), date: latestDue });
  }

  // Sprints holding open work
  const bySprint = new Map<number, string[]>();
  const unplanned: WorkItem[] = [];
  for (const w of open) {
    const current = w.sprintIds.find((id) => ends.has(id));
    if (current === undefined) unplanned.push(w);
    else bySprint.set(current, [...(bySprint.get(current) ?? []), w.key]);
  }
  for (const [id, keys] of bySprint) {
    const s = input.sprints.find((x) => x.id === id) as Sprint;
    const end = ends.get(id) as string;
    reasons.push({
      code: 'SPRINT',
      text: `${s.name} ends on ${formatDay(end, asOf)}, with ${plural(keys.length, 'open work item')}.`,
      keys: sortKeys(keys),
      date: end,
    });
  }

  // Open work in no sprint: estimate from recent velocity, after the last planned sprint
  let confidence: Confidence = 'HIGH';
  const datedByVersion = (w: WorkItem) =>
    w.fixVersionIds.some((id) => {
      const v = input.versions.find((x) => x.id === id);
      return v && !v.released && v.releaseDate;
    });
  // An open work item carrying its own due date is already planned by that date, so it needs no estimate.
  const needsEstimate = unplanned.filter((w) => !datedByVersion(w) && !w.dueDate);
  if (needsEstimate.length > 0) {
    const keys = sortKeys(needsEstimate.map((w) => w.key));
    const estimated = work.filter((w) => typeof w.storyPoints === 'number' && (w.storyPoints as number) > 0);
    const avgPoints = estimated.length ? estimated.reduce((s, w) => s + (w.storyPoints as number), 0) / estimated.length : undefined;
    const velocity = recentVelocity(input.sprints);
    const missingPoints = needsEstimate.some((w) => !(typeof w.storyPoints === 'number' && w.storyPoints > 0));
    if (missingPoints && avgPoints === undefined) {
      confidence = 'LOW';
      // Without sprints there is no estimate to fall back on, so say what is actually missing: a date.
      const text =
        input.sprints.length === 0
          ? `${plural(keys.length, 'open work item')} ${keys.length === 1 ? 'has' : 'have'} no due date and no release date.`
          : `${plural(keys.length, 'open work item')} not in a sprint, and none has an estimate.`;
      reasons.push({ code: 'NO_ESTIMATES', text, keys });
    } else if (velocity === undefined) {
      confidence = 'LOW';
      reasons.push({ code: 'NO_VELOCITY', text: `${plural(keys.length, 'open work item')} not in a sprint, and there is no recent velocity to estimate from.`, keys });
    } else {
      const points = needsEstimate.reduce((s, w) => s + (typeof w.storyPoints === 'number' && w.storyPoints > 0 ? w.storyPoints : (avgPoints as number)), 0);
      const sprintsNeeded = Math.max(1, Math.ceil(points / velocity - 1e-9));
      const lastPlanned = maxDate([...ends.values()]);
      const from = lastPlanned && lastPlanned > asOf ? lastPlanned : asOf;
      const date = addDays(from, sprintsNeeded * sprintLength);
      const lastName = lastPlanned ? input.sprints.find((s) => ends.get(s.id) === lastPlanned)?.name : undefined;
      confidence = 'MEDIUM';
      reasons.push({
        code: 'ESTIMATE',
        text: `${Math.round(points)} points not in a sprint yet: about ${plural(sprintsNeeded, 'sprint')} at the recent pace of ${Math.round(velocity)} points${lastName ? `, after ${lastName}` : ''}.`,
        keys,
        date,
      });
    }
  }

  const dated = reasons.filter((r) => r.date);
  if (dated.length === 0) {
    reasons.push({ code: 'NO_DATES', text: 'No sprint, release or due date says when this will land.', keys: [item.key] });
    return { ...base, delivered: false, confidence: 'LOW', reasons, slipSignals: signals, openWorkItems: open.length };
  }
  const latest = maxDate(dated.map((r) => r.date)) as string;
  const driver = dated.find((r) => r.date === latest) as Reason;
  let date = latest;
  if (latest < asOf) {
    confidence = 'LOW';
    date = asOf;
    reasons.push({
      code: 'PLAN_PASSED',
      text: `The planned dates have passed and ${plural(open.length, 'work item')} ${open.length === 1 ? 'is' : 'are'} still open.`,
      keys: sortKeys(openKeys),
    });
  }
  // Latest first, so the reason that sets the date leads
  reasons.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
  return { ...base, delivered: false, date, confidence, reasons, driver, slipSignals: signals, openWorkItems: open.length };
}
