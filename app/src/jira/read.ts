/**
 * Turns what Jira returns into the `ForecastInput` the core understands. This is the only
 * Forge-specific part of the forecast: everything below `src/core` is plain TypeScript.
 *
 * One JQL search covers a batch of parents and all of their children, with `expand=changelog`, so
 * reading twenty work items and their recent history costs one request, not twenty-one.
 */
import { searchJql, listVersions, ISSUE_FIELDS } from './api';
import type { Actor, JiraIssue } from './api';
import type { ChangeEvent, ForecastInput, StatusCategory, Version, WorkItem } from '../core/types';

const STATUS_CATEGORY: Record<string, StatusCategory> = {
  new: 'TODO',
  indeterminate: 'IN_PROGRESS',
  done: 'DONE',
};

export function spaceKeyOf(workItemKey: string): string {
  return workItemKey.split('-')[0] ?? workItemKey;
}

export function toWorkItem(issue: JiraIssue): WorkItem {
  const fields = issue.fields ?? {};
  const categoryKey: string = fields.status?.statusCategory?.key ?? 'new';
  const item: WorkItem = {
    key: issue.key,
    summary: fields.summary ?? issue.key,
    statusCategory: STATUS_CATEGORY[categoryKey] ?? 'TODO',
    fixVersionIds: Array.isArray(fields.fixVersions) ? fields.fixVersions.map((v: { id: string }) => v.id) : [],
    sprintIds: [],
  };
  if (fields.duedate) item.dueDate = String(fields.duedate).slice(0, 10);
  if (fields.resolutiondate) item.resolutionDate = String(fields.resolutiondate).slice(0, 10);
  if (fields.priority?.name) item.priority = fields.priority.name;
  return item;
}

/** Changelog entries the forecast reacts to: a due date pushed later, a priority lowered, a release removed. */
export function toChangeEvents(issue: JiraIssue): ChangeEvent[] {
  const out: ChangeEvent[] = [];
  for (const history of issue.changelog?.histories ?? []) {
    const at = String(history.created ?? '').slice(0, 10);
    if (!at) continue;
    for (const change of history.items ?? []) {
      const fieldId = String(change.fieldId ?? '');
      const field = String(change.field ?? '');
      if (fieldId === 'duedate' || field === 'duedate' || field === 'Due Date') {
        const from = change.from ? String(change.from).slice(0, 10) : undefined;
        const to = change.to ? String(change.to).slice(0, 10) : undefined;
        out.push({ key: issue.key, at, field: 'duedate', ...(from ? { from } : {}), ...(to ? { to } : {}) });
      } else if (fieldId === 'priority' || field === 'priority') {
        out.push({
          key: issue.key,
          at,
          field: 'priority',
          ...(change.fromString ? { from: String(change.fromString) } : {}),
          ...(change.toString ? { to: String(change.toString) } : {}),
        });
      } else if (field === 'Fix Version' || field === 'fixVersions') {
        out.push({
          key: issue.key,
          at,
          field: 'fixVersion',
          ...(change.fromString ? { from: String(change.fromString) } : {}),
          ...(change.toString ? { to: String(change.toString) } : {}),
        });
      }
    }
  }
  return out;
}

function quoteKeys(keys: readonly string[]): string {
  return keys.map((k) => `"${k.replace(/"/g, '')}"`).join(', ');
}

export interface LoadedInputs {
  inputs: Map<string, ForecastInput>;
  /** Work item keys asked for that Jira did not return (deleted, or the caller cannot see them). */
  missing: string[];
}

/**
 * Reads a batch of work items, their children and their recent history, and builds one
 * `ForecastInput` per key asked for.
 */
export async function loadForecastInputs(as: Actor, workItemKeys: readonly string[], asOf: string): Promise<LoadedInputs> {
  const wanted = [...new Set(workItemKeys)].filter(Boolean);
  if (wanted.length === 0) return { inputs: new Map(), missing: [] };

  const jql = `key in (${quoteKeys(wanted)}) OR parent in (${quoteKeys(wanted)}) ORDER BY key ASC`;
  const issues = await searchJql(as, jql, { fields: ISSUE_FIELDS, expandChangelog: true, maxResults: 100 });

  const byKey = new Map(issues.map((issue) => [issue.key, issue]));
  const childrenByParent = new Map<string, JiraIssue[]>();
  for (const issue of issues) {
    const parentKey: string | undefined = issue.fields?.parent?.key;
    if (parentKey && wanted.includes(parentKey)) {
      childrenByParent.set(parentKey, [...(childrenByParent.get(parentKey) ?? []), issue]);
    }
  }

  // Releases are read once per space, and only when a work item in that space carries one.
  const spacesWithVersions = new Set<string>();
  for (const issue of issues) {
    if (Array.isArray(issue.fields?.fixVersions) && issue.fields.fixVersions.length > 0) {
      spacesWithVersions.add(spaceKeyOf(issue.key));
    }
  }
  const versions: Version[] = [];
  for (const spaceKey of spacesWithVersions) {
    try {
      const found = await listVersions(as, spaceKey);
      versions.push(
        ...found.map((v) => ({
          id: v.id,
          name: v.name,
          released: Boolean(v.released),
          ...(v.releaseDate ? { releaseDate: String(v.releaseDate).slice(0, 10) } : {}),
        })),
      );
    } catch (error) {
      // A space whose releases we cannot read simply contributes no release dates.
      console.warn(`Could not read releases for ${spaceKey}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const inputs = new Map<string, ForecastInput>();
  const missing: string[] = [];
  for (const key of wanted) {
    const issue = byKey.get(key);
    if (!issue) {
      missing.push(key);
      continue;
    }
    const children = childrenByParent.get(key) ?? [];
    const changes = [issue, ...children].flatMap(toChangeEvents);
    inputs.set(key, {
      asOf,
      item: toWorkItem(issue),
      children: children.map(toWorkItem),
      sprints: [],
      versions,
      changes,
    });
  }
  return { inputs, missing };
}
