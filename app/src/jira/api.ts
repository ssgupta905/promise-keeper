/**
 * Every Jira REST call the app makes, in one file, so the scopes it needs are easy to audit.
 * The app declares `read:jira-work` and `write:jira-work` and nothing else.
 *
 * Reads a person triggered run `asUser`, so Jira's own permission check decides what they can see.
 * Seeding, Reset and the hourly recheck run `asApp`, because there is no person in the loop.
 */
import api, { route } from '@forge/api';
import type { Route } from '@forge/api';

export type Actor = 'user' | 'app';

const client = (as: Actor) => (as === 'user' ? api.asUser() : api.asApp());

async function send<T>(as: Actor, method: string, path: Route, what: string, body?: unknown): Promise<T> {
  const response = await client(as).requestJira(path, {
    method,
    headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Jira ${method} ${what} failed (${response.status}). ${detail.slice(0, 300)}`);
  }
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** The fields the forecast needs. Everything here is covered by `read:jira-work`. */
export const ISSUE_FIELDS = 'summary,status,duedate,resolutiondate,parent,priority,fixVersions,issuetype,project';

export interface JiraIssue {
  id: string;
  key: string;
  fields: Record<string, any>;
  changelog?: { histories: Array<{ created: string; items: Array<Record<string, any>> }> };
}

interface SearchPage {
  issues?: JiraIssue[];
  nextPageToken?: string;
}

/**
 * JQL search. `expand=changelog` brings each work item's recent history back in the same call, which
 * is how the app sees a due date pushed later without one request per work item.
 */
export async function searchJql(
  as: Actor,
  jql: string,
  options: { fields?: string; expandChangelog?: boolean; maxResults?: number; maxPages?: number } = {},
): Promise<JiraIssue[]> {
  const issues: JiraIssue[] = [];
  let nextPageToken: string | undefined;
  const maxPages = options.maxPages ?? 5;
  for (let page = 0; page < maxPages; page += 1) {
    const params = new URLSearchParams({
      jql,
      fields: options.fields ?? ISSUE_FIELDS,
      maxResults: String(options.maxResults ?? 100),
    });
    if (options.expandChangelog) params.set('expand', 'changelog');
    if (nextPageToken) params.set('nextPageToken', nextPageToken);
    const result = await send<SearchPage>(as, 'GET', route`/rest/api/3/search/jql?${params}`, 'search/jql');
    issues.push(...(result.issues ?? []));
    nextPageToken = result.nextPageToken;
    if (!nextPageToken) break;
  }
  return issues;
}

/** Spaces the caller can see, for the "which space?" question on Load demo workspace. */
export interface JiraProject {
  id: string;
  key: string;
  name: string;
  style?: string;
}

export async function listProjects(as: Actor): Promise<JiraProject[]> {
  const params = new URLSearchParams({ maxResults: '100', orderBy: 'key' });
  const result = await send<{ values?: JiraProject[] }>(as, 'GET', route`/rest/api/3/project/search?${params}`, 'project/search');
  return result.values ?? [];
}

export interface CreateMetaIssueType {
  id: string;
  name: string;
  subtask: boolean;
  hierarchyLevel?: number;
}

export async function listIssueTypes(as: Actor, projectKey: string): Promise<CreateMetaIssueType[]> {
  const result = await send<{ issueTypes?: CreateMetaIssueType[] }>(
    as,
    'GET',
    route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes?maxResults=100`,
    'createmeta/issuetypes',
  );
  return result.issueTypes ?? [];
}

export interface CreateMetaField {
  fieldId: string;
  name: string;
  required: boolean;
  allowedValues?: Array<{ id?: string; name?: string; value?: string }>;
}

export async function listCreateFields(as: Actor, projectKey: string, issueTypeId: string): Promise<CreateMetaField[]> {
  const result = await send<{ fields?: CreateMetaField[] }>(
    as,
    'GET',
    route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes/${issueTypeId}?maxResults=200`,
    'createmeta/fields',
  );
  return result.fields ?? [];
}

export async function createIssue(as: Actor, fields: Record<string, unknown>): Promise<{ id: string; key: string }> {
  return send(as, 'POST', route`/rest/api/3/issue`, 'issue (create)', { fields });
}

export async function editIssue(as: Actor, key: string, fields: Record<string, unknown>): Promise<void> {
  await send(as, 'PUT', route`/rest/api/3/issue/${key}?notifyUsers=false`, `issue/${key} (edit)`, { fields });
}

export async function deleteIssue(as: Actor, key: string): Promise<void> {
  await send(as, 'DELETE', route`/rest/api/3/issue/${key}?deleteSubtasks=true`, `issue/${key} (delete)`);
}

export async function getIssue(as: Actor, key: string, fields = ISSUE_FIELDS): Promise<JiraIssue> {
  const params = new URLSearchParams({ fields });
  return send(as, 'GET', route`/rest/api/3/issue/${key}?${params}`, `issue/${key}`);
}

export async function addComment(as: Actor, key: string, body: unknown): Promise<{ id: string }> {
  return send(as, 'POST', route`/rest/api/3/issue/${key}/comment`, `issue/${key}/comment`, { body });
}

export async function deleteComment(as: Actor, key: string, commentId: string): Promise<void> {
  await send(as, 'DELETE', route`/rest/api/3/issue/${key}/comment/${commentId}`, `issue/${key}/comment`);
}

export interface JiraTransition {
  id: string;
  name: string;
  to?: { statusCategory?: { key?: string } };
}

export async function listTransitions(as: Actor, key: string): Promise<JiraTransition[]> {
  const result = await send<{ transitions?: JiraTransition[] }>(
    as,
    'GET',
    route`/rest/api/3/issue/${key}/transitions`,
    `issue/${key}/transitions`,
  );
  return result.transitions ?? [];
}

export async function transitionIssue(as: Actor, key: string, transitionId: string): Promise<void> {
  await send(as, 'POST', route`/rest/api/3/issue/${key}/transitions`, `issue/${key}/transitions`, {
    transition: { id: transitionId },
  });
}

export interface JiraVersion {
  id: string;
  name: string;
  releaseDate?: string;
  released?: boolean;
}

export async function listVersions(as: Actor, projectKey: string): Promise<JiraVersion[]> {
  return send(as, 'GET', route`/rest/api/3/project/${projectKey}/versions`, `project/${projectKey}/versions`);
}
