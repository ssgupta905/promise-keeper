import { forecast, plannedSprintEnds, recentVelocity, slipSignals } from '../core/forecast';
import type { ChangeEvent, ForecastInput, Sprint, Version, WorkItem } from '../core/types';

const AS_OF = '2026-12-10';

const SPRINTS: Sprint[] = [
  { id: 9, name: 'Sprint 0', state: 'closed', startDate: '2026-10-01', endDate: '2026-10-14', velocityPoints: 100 },
  { id: 10, name: 'Sprint 1', state: 'closed', startDate: '2026-10-15', endDate: '2026-10-28', velocityPoints: 10 },
  { id: 11, name: 'Sprint 2', state: 'closed', startDate: '2026-10-29', endDate: '2026-11-11', velocityPoints: 20 },
  { id: 12, name: 'Sprint 3', state: 'closed', startDate: '2026-11-12', endDate: '2026-11-25', velocityPoints: 30 },
  { id: 13, name: 'Sprint 4', state: 'active', startDate: '2026-11-26', endDate: '2026-12-16' },
  { id: 14, name: 'Sprint 5', state: 'future', startDate: '2026-12-17', endDate: '2026-12-30' },
  { id: 15, name: 'Sprint 6', state: 'future' },
];
const VERSIONS: Version[] = [
  { id: 'v1', name: '1.0', releaseDate: '2027-01-20', released: false },
  { id: 'v0', name: '0.9', releaseDate: '2026-11-01', released: true },
  { id: 'vx', name: 'Someday', released: false },
];

const wi = (key: string, extra: Partial<WorkItem> = {}): WorkItem => ({
  key,
  summary: key,
  statusCategory: 'TODO',
  fixVersionIds: [],
  sprintIds: [],
  ...extra,
});

const input = (children: WorkItem[], extra: Partial<ForecastInput> = {}): ForecastInput => ({
  asOf: AS_OF,
  item: wi('E-1'),
  children,
  sprints: SPRINTS,
  versions: VERSIONS,
  changes: [],
  ...extra,
});

describe('forecast: dates Jira already holds', () => {
  it('1. a done work item is delivered on its resolution date', () => {
    const f = forecast(input([], { item: wi('E-1', { statusCategory: 'DONE', resolutionDate: '2026-12-01T10:00:00.000+0000' }) }));
    expect(f).toMatchObject({ delivered: true, deliveredAt: '2026-12-01', date: '2026-12-01', confidence: 'HIGH' });
  });

  it('2. a done work item without a resolution date is delivered today', () => {
    expect(forecast(input([], { item: wi('E-1', { statusCategory: 'DONE' }) })).deliveredAt).toBe(AS_OF);
  });

  it('3. a single work item in the active sprint lands when the sprint ends', () => {
    const f = forecast(input([], { item: wi('E-1', { sprintIds: [13] }) }));
    expect(f).toMatchObject({ date: '2026-12-16', confidence: 'HIGH', openWorkItems: 1 });
    expect(f.driver).toMatchObject({ code: 'SPRINT', keys: ['E-1'] });
  });

  it('4. children across sprints land with the latest sprint', () => {
    const f = forecast(input([wi('S-1', { sprintIds: [13] }), wi('S-2', { sprintIds: [14] }), wi('S-3', { sprintIds: [13] })]));
    expect(f.date).toBe('2026-12-30');
    expect(f.driver).toMatchObject({ code: 'SPRINT', keys: ['S-2'], text: 'Sprint 5 ends on 30 Dec, with 1 open work item.' });
    expect(f.reasons.map((r) => r.code)).toEqual(['SPRINT', 'SPRINT']);
  });

  it('5. a future sprint without dates is assumed to follow the last one', () => {
    expect(forecast(input([wi('S-1', { sprintIds: [15] })])).date).toBe('2027-01-13');
  });

  it("6. an unreleased version's release date wins when it is later", () => {
    const f = forecast(input([wi('S-1', { sprintIds: [14] })], { item: wi('E-1', { fixVersionIds: ['v1'] }) }));
    expect(f.date).toBe('2027-01-20');
    expect(f.driver?.text).toBe('Version 1.0 releases on 20 Jan 2027.');
  });

  it('7. released versions and versions without a date are ignored', () => {
    const f = forecast(input([wi('S-1', { sprintIds: [13], fixVersionIds: ['v0', 'vx'] })]));
    expect(f.date).toBe('2026-12-16');
    expect(f.reasons.some((r) => r.code === 'VERSION')).toBe(false);
  });

  it('8. a later due date wins; an earlier one only adds a reason', () => {
    expect(forecast(input([wi('S-1', { sprintIds: [13] })], { item: wi('E-1', { dueDate: '2027-01-05' }) })).date).toBe('2027-01-05');
    const early = forecast(input([wi('S-1', { sprintIds: [14] })], { item: wi('E-1', { dueDate: '2026-12-20' }) }));
    expect(early.date).toBe('2026-12-30');
    expect(early.reasons.map((r) => r.code)).toEqual(['SPRINT', 'DUE_DATE']);
  });

  it("9. an open child's later due date counts, with its key", () => {
    const f = forecast(input([wi('S-1', { sprintIds: [13], dueDate: '2027-01-02' })], { item: wi('E-1', { dueDate: '2026-12-20' }) }));
    expect(f.driver).toMatchObject({ code: 'DUE_DATE', keys: ['S-1'], date: '2027-01-02' });
  });

  it('10. done children are left out of every reason', () => {
    const f = forecast(input([wi('S-1', { sprintIds: [14], statusCategory: 'DONE' }), wi('S-2', { sprintIds: [13] })]));
    expect(f.date).toBe('2026-12-16');
    expect(f.openWorkItems).toBe(1);
  });

  it('11. all children done but the epic open: ready now, close the epic', () => {
    const f = forecast(input([wi('S-1', { statusCategory: 'DONE' }), wi('S-2', { statusCategory: 'DONE' })]));
    expect(f).toMatchObject({ delivered: false, date: AS_OF, confidence: 'HIGH' });
    expect(f.driver?.text).toBe('All 2 child work items are done. Close E-1 to mark it delivered.');
  });
});

describe('forecast: estimating unplanned work', () => {
  it('12. unplanned points take whole sprints at recent velocity, after the last planned sprint', () => {
    // velocity = mean of the last three closed sprints (10, 20, 30) = 20; 30 points → 2 sprints after Sprint 6 (13 Jan)
    const f = forecast(input([wi('S-1', { sprintIds: [13], storyPoints: 5 }), wi('S-2', { storyPoints: 30 })]));
    expect(f).toMatchObject({ date: '2027-02-10', confidence: 'MEDIUM' });
    expect(f.driver?.text).toBe('30 points not in a sprint yet: about 2 sprints at the recent pace of 20 points, after Sprint 6.');
  });

  it('13. an unestimated child counts as the average of its estimated siblings', () => {
    const f = forecast(input([wi('S-1', { sprintIds: [13], storyPoints: 8 }), wi('S-2', { storyPoints: 4 }), wi('S-3')]));
    expect(f.driver?.text).toContain('10 points not in a sprint yet: about 1 sprint');
  });

  it('14. no estimates anywhere: low confidence, other dates still count', () => {
    const f = forecast(input([wi('S-1', { sprintIds: [14] }), wi('S-2')]));
    expect(f).toMatchObject({ date: '2026-12-30', confidence: 'LOW' });
    expect(f.reasons.find((r) => r.code === 'NO_ESTIMATES')).toMatchObject({ keys: ['S-2'] });
  });

  it('15. no closed sprints with velocity: low confidence', () => {
    const f = forecast(input([wi('S-1', { storyPoints: 5 })], { sprints: SPRINTS.filter((s) => s.state !== 'closed') }));
    expect(f.confidence).toBe('LOW');
    expect(f.reasons.map((r) => r.code)).toContain('NO_VELOCITY');
  });

  it('16. a child left behind in a closed sprint counts as unplanned', () => {
    const f = forecast(input([wi('S-1', { sprintIds: [11, 12], storyPoints: 20 })]));
    expect(f.reasons.map((r) => r.code)).toEqual(['ESTIMATE']);
    expect(f.date).toBe('2027-01-27');
  });

  it('17. an unplanned child with a dated release needs no estimate', () => {
    const f = forecast(input([wi('S-1', { fixVersionIds: ['v1'] })]));
    expect(f).toMatchObject({ date: '2027-01-20', confidence: 'HIGH' });
    expect(f.driver).toMatchObject({ code: 'VERSION', keys: ['S-1'] });
  });

  it('18. nothing dated at all: low confidence and no date', () => {
    const f = forecast(input([wi('S-1')], { sprints: [] }));
    expect(f.date).toBeUndefined();
    expect(f.confidence).toBe('LOW');
    expect(f.reasons.map((r) => r.code)).toEqual(['NO_ESTIMATES', 'NO_DATES']);
  });

  it('19. planned dates in the past: today, with low confidence', () => {
    const f = forecast(input([], { item: wi('E-1', { dueDate: '2026-12-01' }) , sprints: [] }));
    expect(f).toMatchObject({ date: AS_OF, confidence: 'LOW' });
    expect(f.reasons.map((r) => r.code)).toContain('PLAN_PASSED');
  });

  it('20. the order of children never changes the answer', () => {
    const kids = [wi('S-1', { sprintIds: [13], storyPoints: 3 }), wi('S-2', { storyPoints: 8 }), wi('S-3', { sprintIds: [14] }), wi('S-10', { sprintIds: [14] })];
    expect(forecast(input([...kids].reverse()))).toEqual(forecast(input(kids)));
    expect(forecast(input(kids)).reasons.find((r) => r.code === 'SPRINT' && r.date === '2026-12-30')?.keys).toEqual(['S-3', 'S-10']);
  });
});

describe('forecast: slip signals', () => {
  const kids = [wi('S-1', { sprintIds: [14] }), wi('S-2', { sprintIds: [13] }), wi('S-3', { statusCategory: 'DONE' })];
  const change = (c: Partial<ChangeEvent>): ChangeEvent => ({ key: 'S-1', at: '2026-12-05T09:00:00.000+0000', field: 'duedate', ...c });
  const codes = (changes: ChangeEvent[], children = kids) => forecast(input(children, { changes })).slipSignals.map((s) => s.code);

  it('21. a due date pushed later twice in 30 days, but not once', () => {
    const push1 = change({ from: '2026-12-20', to: '2026-12-27' });
    const push2 = change({ key: 'E-1', from: '2026-12-27', to: '2027-01-03', at: '2026-12-08' });
    expect(codes([push1])).toEqual([]);
    expect(codes([push1, push2])).toEqual(['DUE_DATE_PUSHED']);
    expect(codes([push1, change({ from: '2026-12-27', to: '2026-12-21' })])).toEqual([]);
  });

  it('22. moved out of a sprint, but not carried over or already done', () => {
    const moved = forecast(input(kids, { changes: [change({ field: 'sprint', from: '13', to: '14' })] })).slipSignals[0];
    expect(moved).toMatchObject({ code: 'REMOVED_FROM_SPRINT', keys: ['S-1'], phrase: '1 work item moved to Sprint 5' });
    expect(codes([change({ field: 'sprint', from: '12', to: '12, 13' })])).toEqual([]);
    expect(codes([change({ key: 'S-3', field: 'sprint', from: '13', to: '14' })])).toEqual([]);
  });

  it('23. priority lowered, not raised', () => {
    expect(codes([change({ field: 'priority', from: 'High', to: 'Low' })])).toEqual(['PRIORITY_LOWERED']);
    expect(codes([change({ field: 'priority', from: 'Low', to: 'Highest' })])).toEqual([]);
  });

  it('24. removed from a release', () => {
    const s = forecast(input(kids, { changes: [change({ field: 'fixVersion', from: '1.0' })] })).slipSignals[0];
    expect(s).toMatchObject({ code: 'VERSION_REMOVED', text: 'Removed from a release (1.0).' });
  });

  it('25. flagged or blocked open work, but not done work', () => {
    expect(codes([], [wi('S-1', { sprintIds: [14], flagged: true }), wi('S-2', { blocked: true, sprintIds: [13] })])).toEqual(['FLAGGED']);
    expect(codes([], [wi('S-1', { sprintIds: [14] }), wi('S-3', { statusCategory: 'DONE', flagged: true })])).toEqual([]);
  });

  it('26. only the last 30 days count', () => {
    const old = change({ field: 'priority', from: 'High', to: 'Low', at: '2026-11-01' });
    const future = change({ field: 'priority', from: 'High', to: 'Low', at: '2026-12-20' });
    expect(codes([old, future])).toEqual([]);
  });

  it('27. signals never move the date', () => {
    const calm = forecast(input(kids));
    const noisy = forecast(input(kids, { changes: [change({ field: 'priority', from: 'High', to: 'Low' }), change({ field: 'sprint', from: '13', to: '14' })] }));
    expect(noisy.date).toBe(calm.date);
    expect(noisy.confidence).toBe(calm.confidence);
  });

  it('only watches the work item and its children', () => {
    expect(slipSignals(input(kids, { changes: [change({ key: 'OTHER-1', field: 'priority', from: 'High', to: 'Low' })] }), new Set(['S-1']))).toEqual([]);
  });
});

describe('sprint helpers', () => {
  it('averages the last three closed sprints that report velocity', () => {
    expect(recentVelocity(SPRINTS)).toBe(20);
    expect(recentVelocity([{ id: 1, name: 'x', state: 'closed', endDate: '2026-01-01', velocityPoints: 0 }])).toBeUndefined();
    expect(recentVelocity([])).toBeUndefined();
  });

  it('infers end dates for undated future sprints', () => {
    const ends = plannedSprintEnds(SPRINTS, AS_OF, 14);
    expect([...ends.entries()]).toEqual([[13, '2026-12-16'], [14, '2026-12-30'], [15, '2027-01-13']]);
    expect([...plannedSprintEnds([{ id: 1, name: 'a', state: 'future' }], AS_OF, 7).values()]).toEqual(['2026-12-17']);
  });
});
