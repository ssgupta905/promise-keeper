/**
 * Load demo workspace, Simulate slip and Reset.
 *
 * A Forge function gets about 25 seconds, so seeding and resetting run in chunks of a few work
 * items per call and keep a checkpoint in Forge SQL. The UI calls the step function until it says
 * it is done, which also means a judge can close the tab and carry on later.
 *
 * Everything the app creates is recorded, so Reset can put the space back the way it was.
 */
import {
  createIssue,
  deleteComment,
  deleteIssue,
  editIssue,
  listCreateFields,
  listIssueTypes,
  listTransitions,
  transitionIssue,
} from './api';
import type { Actor, CreateMetaIssueType } from './api';
import { addDays, formatDay } from '../core/dates';
import {
  buildDueDateWorkspace,
  dueDateCustomers,
  dueDatePromises,
  dueDateSlip,
} from '../core/demo/dueDateWorkspace';
import type { DueDateWorkspace } from '../core/demo/dueDateWorkspace';
import {
  clearState,
  deleteForecasts,
  deleteSimulatedRows,
  getState,
  listEvents,
  logEvent,
  saveCustomer,
  savePromise,
  setState,
} from '../db/store';

export const SEED_STATE_KEY = 'seed';
export const RESET_STATE_KEY = 'reset';

/** Work items created per call. Ten creates fit inside a Forge function's budget with room to spare. */
const CHUNK = 8;

export type SeedStep = 'parents' | 'children' | 'close-history' | 'promises' | 'recheck' | 'done';

export interface SeedState {
  spaceKey: string;
  asOf: string;
  ownerAccountId: string;
  parentTypeId: string;
  parentTypeName: string;
  childTypeId: string;
  childTypeName: string;
  priorityId?: string;
  priorityName?: string;
  /** True when the space has no epic-level type: every work item is created flat, with its own due date. */
  flat: boolean;
  keys: Record<string, string>;
  created: string[];
  step: SeedStep;
  startedAt: string;
  notes: string[];
}

export interface SeedProgress {
  state?: SeedState;
  done: number;
  total: number;
  step: SeedStep;
  message: string;
  finished: boolean;
}

function adf(text: string): unknown {
  return { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] };
}

/** The epic-level type for parents and a standard type for children, read from createmeta. */
export function pickIssueTypes(types: readonly CreateMetaIssueType[]): {
  parent?: CreateMetaIssueType;
  child?: CreateMetaIssueType;
} {
  const usable = types.filter((t) => !t.subtask);
  const epicLevel = usable.filter((t) => (t.hierarchyLevel ?? 0) >= 1);
  const standard = usable.filter((t) => (t.hierarchyLevel ?? 0) === 0);
  const preferred = (list: CreateMetaIssueType[], names: string[]) =>
    names.map((n) => list.find((t) => t.name.toLowerCase() === n)).find(Boolean) ?? list[0];
  return {
    parent: preferred(epicLevel, ['epic']),
    child: preferred(standard, ['story', 'task']),
  };
}

/** A neutral priority from createmeta. New work items otherwise take the site default, which is often Critical. */
export function pickPriority(allowed: ReadonlyArray<{ id?: string; name?: string }>): { id: string; name: string } | undefined {
  if (allowed.length === 0) return undefined;
  const byName = (name: string) => allowed.find((p) => (p.name ?? '').toLowerCase() === name);
  const chosen = byName('medium') ?? byName('normal') ?? allowed[Math.floor(allowed.length / 2)];
  return chosen?.id && chosen.name ? { id: chosen.id, name: chosen.name } : undefined;
}

export async function readSeedState(): Promise<SeedState | undefined> {
  return getState<SeedState>(SEED_STATE_KEY);
}

function workspace(state: SeedState): DueDateWorkspace {
  return buildDueDateWorkspace(state.asOf);
}

function totalSteps(state: SeedState): number {
  const ws = workspace(state);
  return ws.parents.length + (state.flat ? 0 : ws.children.length) + 3;
}

function doneSteps(state: SeedState): number {
  const created = Object.keys(state.keys).length;
  const extra = state.step === 'done' ? 3 : state.step === 'recheck' ? 2 : state.step === 'promises' ? 1 : 0;
  return created + extra;
}

/**
 * Starts a fresh seed into one space. Reads the work item types and a neutral priority first, so a
 * judge sees a clear error before anything is created if the space cannot take them.
 */
export async function startSeed(as: Actor, spaceKey: string, ownerAccountId: string): Promise<SeedProgress> {
  const existing = await readSeedState();
  if (existing && existing.step !== 'done') {
    return progressFor(existing, 'Picking up where the last run stopped.');
  }
  if (existing) {
    throw new Error(
      `The demo workspace is already loaded in ${existing.spaceKey}. Run Reset first if you want to load it again.`,
    );
  }

  const types = await listIssueTypes(as, spaceKey);
  if (types.length === 0) {
    throw new Error(`No work item types are available in ${spaceKey}. Pick a space you can create work items in.`);
  }
  const { parent, child } = pickIssueTypes(types);
  if (!child) {
    throw new Error(`${spaceKey} has no standard work item type the app can create.`);
  }
  const flat = !parent;
  const parentType = parent ?? child;

  let priority: { id: string; name: string } | undefined;
  try {
    const fields = await listCreateFields(as, spaceKey, parentType.id);
    const priorityField = fields.find((f) => f.fieldId === 'priority');
    priority = pickPriority(priorityField?.allowedValues ?? []);
  } catch (error) {
    console.warn(`Could not read priorities for ${spaceKey}: ${error instanceof Error ? error.message : String(error)}`);
  }

  const state: SeedState = {
    spaceKey,
    asOf: new Date().toISOString().slice(0, 10),
    ownerAccountId,
    parentTypeId: parentType.id,
    parentTypeName: parentType.name,
    childTypeId: child.id,
    childTypeName: child.name,
    ...(priority ? { priorityId: priority.id, priorityName: priority.name } : {}),
    flat,
    keys: {},
    created: [],
    step: 'parents',
    startedAt: new Date().toISOString(),
    notes: flat
      ? [`${spaceKey} has no epic-level work item type, so each promise is tracked on its own work item.`]
      : [],
  };
  await setState(SEED_STATE_KEY, state);
  return progressFor(state, `Loading the demo workspace into ${spaceKey}.`);
}

function progressFor(state: SeedState, message: string): SeedProgress {
  return {
    state,
    done: doneSteps(state),
    total: totalSteps(state),
    step: state.step,
    message,
    finished: state.step === 'done',
  };
}

/** Creates one work item, falling back to a bare create plus an edit if a field is not on the create screen. */
async function createWorkItem(
  as: Actor,
  state: SeedState,
  fields: Record<string, unknown>,
  extras: Record<string, unknown>,
): Promise<string> {
  try {
    const created = await createIssue(as, { ...fields, ...extras });
    return created.key;
  } catch (error) {
    console.warn(
      `Create with every field failed, retrying without the optional ones: ${error instanceof Error ? error.message : String(error)}`,
    );
    const created = await createIssue(as, fields);
    if (Object.keys(extras).length > 0) {
      try {
        await editIssue(as, created.key, extras);
      } catch (editError) {
        state.notes.push(
          `${created.key} was created, but its due date or description could not be set: ${editError instanceof Error ? editError.message : String(editError)}`,
        );
      }
    }
    return created.key;
  }
}

/**
 * Does the next chunk of work and saves a checkpoint. Call it until `finished` is true.
 */
export async function seedStep(as: Actor): Promise<SeedProgress> {
  const state = await readSeedState();
  if (!state) throw new Error('No demo workspace is being loaded. Choose a space and start again.');
  if (state.step === 'done') return progressFor(state, 'The demo workspace is loaded.');

  const ws = workspace(state);
  const due = (offset?: number) => (offset === undefined ? undefined : addDays(state.asOf, offset));

  if (state.step === 'parents') {
    const todo = ws.parents.filter((p) => !state.keys[p.ref]).slice(0, CHUNK);
    for (const parent of todo) {
      const base: Record<string, unknown> = {
        project: { key: state.spaceKey },
        issuetype: { id: state.parentTypeId },
        summary: parent.summary,
        ...(state.priorityId ? { priority: { id: state.priorityId } } : {}),
      };
      const extras: Record<string, unknown> = { description: adf(parent.description) };
      const dueDate = due(parent.dueOffset);
      if (dueDate) extras.duedate = dueDate;
      const key = await createWorkItem(as, state, base, extras);
      state.keys[parent.ref] = key;
      state.created.push(key);
    }
    if (ws.parents.every((p) => state.keys[p.ref])) state.step = state.flat ? 'close-history' : 'children';
    await setState(SEED_STATE_KEY, state);
    return progressFor(state, `Created ${Object.keys(state.keys).length} work items.`);
  }

  if (state.step === 'children') {
    const todo = ws.children.filter((c) => !state.keys[c.ref]).slice(0, CHUNK);
    for (const child of todo) {
      const parentKey = state.keys[child.parentRef];
      const base: Record<string, unknown> = {
        project: { key: state.spaceKey },
        issuetype: { id: state.childTypeId },
        summary: child.summary,
        ...(state.priorityId ? { priority: { id: state.priorityId } } : {}),
        ...(parentKey ? { parent: { key: parentKey } } : {}),
      };
      const extras: Record<string, unknown> = {};
      const dueDate = due(child.dueOffset);
      if (dueDate) extras.duedate = dueDate;
      const key = await createWorkItem(as, state, base, extras);
      state.keys[child.ref] = key;
      state.created.push(key);
    }
    if (ws.children.every((c) => state.keys[c.ref])) state.step = 'close-history';
    await setState(SEED_STATE_KEY, state);
    return progressFor(state, `Created ${Object.keys(state.keys).length} work items.`);
  }

  if (state.step === 'close-history') {
    // The two delivered parents are moved to a done status so the kept promises sit on finished work.
    for (const parent of ws.parents.filter((p) => p.resolvedOffset !== undefined)) {
      const key = state.keys[parent.ref];
      if (!key) continue;
      try {
        const transitions = await listTransitions(as, key);
        const toDone = transitions.find((t) => t.to?.statusCategory?.key === 'done');
        if (toDone) await transitionIssue(as, key, toDone.id);
        else state.notes.push(`${key} could not be closed: this space has no done status the app can move it to.`);
      } catch (error) {
        state.notes.push(`${key} could not be closed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    state.step = 'promises';
    await setState(SEED_STATE_KEY, state);
    return progressFor(state, 'Closed the delivered work.');
  }

  if (state.step === 'promises') {
    for (const customer of dueDateCustomers(ws)) await saveCustomer(customer, true);
    const keyMap = new Map(Object.entries(state.keys));
    for (const promise of dueDatePromises(ws, state.ownerAccountId, keyMap)) {
      if (!promise.workItemKey) continue;
      await savePromise(promise);
    }
    await logEvent({ kind: 'demo_loaded', detail: `Demo workspace loaded into ${state.spaceKey}.` });
    state.step = 'recheck';
    await setState(SEED_STATE_KEY, state);
    return progressFor(state, 'Saved four customers and ten promises.');
  }

  // 'recheck' is finished by the caller, which owns the recompute, then marks the seed done.
  state.step = 'done';
  await setState(SEED_STATE_KEY, state);
  return progressFor(state, 'The demo workspace is loaded.');
}

/** The parent work items the demo promises hang on, for the first recheck. */
export function seededPromiseTargets(state: SeedState): string[] {
  const ws = workspace(state);
  const refs = new Set(ws.promises.map((p) => p.parentRef));
  return [...refs].map((ref) => state.keys[ref]).filter((key): key is string => Boolean(key));
}

export interface ResetProgress {
  done: number;
  total: number;
  message: string;
  finished: boolean;
  notes: string[];
}

interface ResetState {
  remaining: string[];
  total: number;
  notes: string[];
  commentsRemoved: boolean;
}

/**
 * Removes everything the app added: the comments it posted on work items it did not create, then
 * the work items it created (children first, so a parent is never deleted out from under one), then
 * its own rows in Forge SQL. A judge's own promises and work items are left alone.
 */
export async function resetStep(as: Actor): Promise<ResetProgress> {
  let reset = await getState<ResetState>(RESET_STATE_KEY);
  if (!reset) {
    const seed = await readSeedState();
    const created = seed?.created ?? [];
    // Children were created after their parents, so deleting in reverse removes children first.
    const remaining = [...created].reverse();
    reset = { remaining, total: remaining.length, notes: seed?.notes ?? [], commentsRemoved: false };
    await setState(RESET_STATE_KEY, reset);
  }

  if (!reset.commentsRemoved) {
    const createdSet = new Set((await readSeedState())?.created ?? []);
    const events = await listEvents('risk_raised', 50);
    for (const event of events) {
      if (!event.comment_id || !event.work_item_key || createdSet.has(event.work_item_key)) continue;
      try {
        await deleteComment(as, event.work_item_key, event.comment_id);
      } catch (error) {
        reset.notes.push(
          `A comment on ${event.work_item_key} could not be removed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    reset.commentsRemoved = true;
    await setState(RESET_STATE_KEY, reset);
    return {
      done: reset.total - reset.remaining.length,
      total: reset.total + 1,
      message: 'Removed the comments the app posted.',
      finished: false,
      notes: reset.notes,
    };
  }

  const batch = reset.remaining.slice(0, CHUNK);
  for (const key of batch) {
    try {
      await deleteIssue(as, key);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // A work item already gone is a success for Reset; anything else is worth showing.
      if (!message.includes('(404)')) reset.notes.push(`${key} could not be deleted: ${message}`);
    }
  }
  reset.remaining = reset.remaining.slice(batch.length);
  await setState(RESET_STATE_KEY, reset);

  if (reset.remaining.length > 0) {
    return {
      done: reset.total - reset.remaining.length,
      total: reset.total + 1,
      message: `Deleted ${reset.total - reset.remaining.length} of ${reset.total} work items.`,
      finished: false,
      notes: reset.notes,
    };
  }

  const seed = await readSeedState();
  await deleteForecasts(seed?.created ?? []);
  const removed = await deleteSimulatedRows();
  await clearState(SEED_STATE_KEY);
  await clearState(RESET_STATE_KEY);
  return {
    done: reset.total + 1,
    total: reset.total + 1,
    message: `Removed ${reset.total} work items, ${removed.promises} promises and ${removed.customers} customers.`,
    finished: true,
    notes: reset.notes,
  };
}

export interface SlipResult {
  workItemKey: string;
  moved: Array<{ key: string; summary: string; from: string; to: string }>;
}

const readable = (date: string, asOf: string): string => formatDay(date, asOf);

/**
 * Simulate slip: pushes the due date of two open child work items out by two weeks. These are real
 * Jira edits on work items the app created, and Reset removes them with everything else.
 */
export async function simulateSlip(as: Actor): Promise<SlipResult> {
  const state = await readSeedState();
  if (!state || state.step !== 'done') {
    throw new Error('Load the demo workspace first. Simulate slip changes the work items it creates.');
  }
  if (state.flat) {
    throw new Error(
      'Simulate slip needs child work items, and this space has no epic-level type, so the demo was loaded flat.',
    );
  }
  const ws = workspace(state);
  const moved: SlipResult['moved'] = [];
  for (const move of dueDateSlip()) {
    const key = state.keys[move.childRef];
    if (!key) continue;
    const to = addDays(state.asOf, move.toOffset);
    await editIssue(as, key, { duedate: to });
    const summary = ws.children.find((c) => c.ref === move.childRef)?.summary ?? key;
    const todayIso = new Date().toISOString().slice(0, 10);
    moved.push({
      key,
      summary,
      from: readable(addDays(state.asOf, move.fromOffset), todayIso),
      to: readable(to, todayIso),
    });
  }
  const parentRef = ws.children.find((c) => c.ref === dueDateSlip()[0]?.childRef)?.parentRef ?? 'SSO';
  const workItemKey = state.keys[parentRef] as string;
  await logEvent({
    kind: 'slip_simulated',
    workItemKey,
    detail: moved.map((m) => `${m.key} ${m.from} -> ${m.to}`).join('; '),
  });
  return { workItemKey, moved };
}
