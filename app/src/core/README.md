# Promise Keeper core

The deterministic heart of Promise Keeper: pure TypeScript, no Forge imports. Handlers stay thin and
call into this. Run its tests from `app/`:

```bash
npm test          # 79 tests, including 27 numbered forecast fixtures
npm run typecheck
```

Two demo builders live here. `demo/demoWorkspace.ts` is the sprint-and-velocity version the forecast
fixtures use. `demo/dueDateWorkspace.ts` is the one the shipped app seeds, built from due dates
only, because the app reads no Agile scopes. `src/test/dueDateDemo.test.ts` proves its numbers.

## Modules

| File | What it decides |
|---|---|
| `forecast.ts` | When a work item will really land: release dates, due dates, sprint ends, a velocity estimate for unplanned work; confidence; reasons with the keys behind them; slip signals |
| `status.ts` | Promise status, the "Can't tell yet" label, severity for sorting, when to comment, renegotiation, recording delivery |
| `rollups.ts` | Revenue riding on each work item, money at risk soon, kept versus broken by month, promises for a customer, the collapsed-panel Lozenge, money formatting |
| `messages.ts` | The one owner comment when a promise turns at risk, and the facts and options for the customer-update draft |
| `validate.ts` | Checks for the Add promise form and the agent's record action |
| `demo/demoWorkspace.ts` | The sprint-and-velocity demo workspace, kept for the forecast fixtures |
| `demo/dueDateWorkspace.ts` | The demo workspace the app seeds: parents, children, due dates, four customers, ten promises, and the slip |

## Rules (as implemented)

**Forecast** (`forecast(input)`):
1. A done work item is delivered on its resolution date.
2. Candidates: unreleased dated versions (the item's and its open children's), the latest due date (item or open child), and the end of every sprint holding open work. Future sprints without dates are assumed to follow the previous one by a sprint length (14 days).
3. Open work in no open sprint and no dated release: points ÷ average velocity of the last three closed sprints, in whole sprints, after the last planned sprint. Unestimated items count as the average of their estimated siblings.
4. The forecast is the latest candidate. HIGH when all open work is planned, MEDIUM when an estimate was needed, LOW when there are no estimates, no velocity, no dates, or every planned date has passed (then the date is today).
5. A work item with no children is forecast from itself. An open epic whose children are all done forecasts today, with "close the epic".
6. Slip signals from the last 30 days raise risk but never move the date: due date pushed later twice, moved out of a sprint (not carry-over), priority lowered, removed from a release, open work flagged or blocked.

**Status** (`promiseStatus(promise, forecast, today)`):
- Withdrawn because we can't deliver → BROKEN; no longer needed → WITHDRAWN.
- Delivered on or before the date → KEPT; after → KEPT_LATE (the delivery date is recorded on the promise, so reopening the epic never rewrites history).
- Date passed, not delivered → LATE; more than 30 days → BROKEN.
- AT_RISK when the forecast is after the date (any confidence: work can't land before a planned date), when confidence is LOW within 21 days, or a slip signal fires within 14 days.
- Otherwise ON_TRACK, or RENEGOTIATED for a renegotiated promise. LOW confidence shows "Can't tell yet", never "late".
- Severity = value × min(1, days late ÷ 30) × strength (1.0, 0.6, 0.3); risk without a date counts 0.25. Sorting only.
- Comment once, when a promise newly turns AT_RISK or LATE (`shouldNotify`).

## Demo workspace (`buildDemoWorkspace(today)`)

Sprint 13 is active (ends +6 days), 14 ends +20, 15 ends +34. Done stories in Sprints 10–12 give velocity 21, 24 and 27.

| Epic | Forecast | Promises |
|---|---|---|
| Single sign-on (SSO) | +20, high | Brightline Freight, $240k renewal, +20: On track → after the slip, At risk by 14 days |
| Audit log export | +20 (release 1.8), high | Orbis Health $180k new deal, +10: At risk. Kestrel Labs $90k, +40 and Brightline $60k, +45: On track |
| EU data residency | +70 (release 2.0; estimate +62), medium | Maple Grid Energy $365k new deal, +75: On track |
| Offline mode | none, low | Orbis $120k, +60 and Kestrel $45k, +90: Can't tell yet |

Open promises: $1.1M on four epics. At risk within 30 days: $180k, then $420k after `applyDemoSlip` moves two SSO stories to Sprint 15. The owner comment reads: "The forecast for Single sign-on (SSO) moved past your promise to Brightline Freight (30 Dec → 13 Jan 2027): 2 work items moved to PROM Sprint 15 (PROM-19, PROM-20). Their renewal is on 16 Jan 2027." History: one kept, one kept late, one broken. Customer names are invented.

## Differences from PLAN.md v1.0 (decide if you want them changed)

- **Withdrawn:** split into BROKEN (can't deliver) and WITHDRAWN (no longer needed); PLAN.md lists both statuses but says "BROKEN when withdrawn".
- **Late delivery:** delivered more than 30 days late is KEPT_LATE, not BROKEN; BROKEN is for undelivered or withdrawn.
- **Low confidence:** a planned date already past the promise is AT_RISK even at LOW confidence. It still never says "late".
- **History:** three closed promises (and two done epics plus one abandoned one) were added for the kept-versus-broken beat. Drop them if you want exactly four epics.
- **Velocity:** points of done work items whose last sprint is that sprint. Resolution dates can't be backdated when seeding, so date-based velocity would break the demo.
