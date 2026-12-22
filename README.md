# Promise Keeper

Every promise sales makes, tied to the work that keeps it.

A salesperson tells a customer "single sign-on will be live before your renewal". Six weeks later two work items move out by two weeks. Nobody tells the account owner, because nothing in Jira knows that a $240k renewal is riding on that work. The customer finds out when the date passes.

Promise Keeper is a Forge app for Jira. You record the promise on the work item that delivers it. The app forecasts when that work will land from the dates Jira already holds, and tells the promise's owner once, in Jira, when the promise stops being safe. It drafts the customer update. A person sends it. Its Rovo agent records a promise from an email or a call note, once you have confirmed what it read.

- **Try it:** [TESTING.md](TESTING.md) has the installation link and a 15-minute walkthrough.
- **Privacy:** [PRIVACY.md](PRIVACY.md). No outbound calls, Atlassian-hosted storage, nothing sent to a customer.
- **Status:** built for Codegeist 2026. No sales team has used it yet.

## What it does

| Where | What you get |
|---|---|
| **Panel on the work item** (`jira:issueContext`) | What was promised, to whom, for how much, by when, and whether the work will land in time. Collapsed, the row reads `1 promise · $240k · On track`. |
| **Capture from an email or call note** | A button on the panel opens the Promise Clerk agent with the work item named. Paste the text. It quotes the sentence that makes the promise, reads the date and the money, says how firm the wording is and which word decided it, and records it once you confirm Rovo's review card. |
| **Forecast with its evidence** | The date comes from the due dates on the work item and its open children, and from any dated release they are in. Each reason links to the work items behind it. |
| **One comment, once** | When a promise newly turns at risk or late, the app posts one comment on the work item. It @mentions the promise's owner, says what changed and names the work items that changed. It does not comment again until the status changes again. Jira's own change events trigger the recheck, so the comment arrives within about a minute of the edit, and a claim in Forge SQL keeps it to one. |
| **Promises page** (`jira:globalPage`) | What needs attention first, the money riding on each work item, what is at risk within 30 days, and kept against broken. |
| **Promise Clerk** (`rovo:agent`) | Six actions. Five read: promises for a customer, promises at risk, the facts behind a customer update, the promises on one work item, and a search for the work item an email is about. One records a promise, after Rovo has shown you every field and you have confirmed. Every date and amount the agent gives comes from an action. It can also be picked from the **Agents** button on a work item, where it says what is promised on that work item and whether anything needs attention. |
| **A draft, never a send** | The customer update is a draft in a dialog, with the facts behind it and what you could offer. The app never writes to a customer and never changes anyone's work. |

## How the forecast works

`app/src/core/forecast.ts` is plain TypeScript with no Forge imports. For one work item it uses the dates Jira already holds:

1. A done work item was delivered on its resolution date.
2. Otherwise the candidates are the unreleased dated releases on the item or its open children, and the latest due date on the item or an open child.
3. The forecast is the latest candidate. Confidence is high when every open piece of work has a date, and low when nothing does. When confidence is low the app says "Can't tell yet". It does not say "late".
4. Signs of slipping in the last 30 days (a due date pushed later twice, a priority lowered, a release removed) raise the risk. They never move the date.

`app/src/core/status.ts` scores one promise against that forecast: on track, at risk, late, kept, kept late, broken, renegotiated or withdrawn. It scores work and dates. It does not score people.

## Layout

| Path | What is in it |
|---|---|
| `app/src/core/` | The forecast, promise status, roll-ups, messages and the demo workspace. No Forge imports, more than 100 Jest tests |
| `app/src/db/` | The Forge SQL schema and every query |
| `app/src/jira/` | Every Jira REST call, the normaliser that turns Jira data into the core's input, the comment, the seeder |
| `app/src/engine/` | One recheck: forecast, score, record a delivery, and comment once, behind a claim |
| `app/src/resolvers/` | The panel, the page, the six agent actions, the collapsed lozenge, the hourly recheck and the Jira event consumer |
| `app/src/frontend/` | UI Kit: the panel and the page |

```bash
cd app
npm install
npm test
npm run typecheck
```

## Scopes

`read:jira-work` and `write:jira-work`, and nothing else. The app reads work items, their children and their recent history through `GET /rest/api/3/search/jql` with `expand=changelog`. It writes the demo workspace it creates and the one comment it posts. The Jira event trigger for work item updates is covered by `read:jira-work`.

Designed for Runs on Atlassian: no egress, and storage is Forge SQL.

## What I cut, and why

The forecast engine was written and tested first. The Forge app around it was built in one day, so some things went:

- **Sprints and velocity.** The core can forecast from sprint ends and a velocity estimate, and its fixtures still cover that. The shipped app doesn't use them, because the Agile REST API needs two more scopes, and a scope added after judges have installed the app makes each of them approve it again. The forecast reads due dates and dated releases.
- **Jira Service Management organizations.** Customers are the app's own rows, so the app needs no JSM scopes.
- **`rovo:mcp`.** The three read tools are declared in the manifest. I had not checked them end to end from an MCP client when this was written, so I don't count them.
- **Early warnings.** I wrote a rule for work that has not started close to its due date. A freshly loaded demo has everything in To Do, so it fired on every demo, and it came out again.
- **A Copy button on the draft.** UI Kit has no clipboard API, so the draft is a text area you select and copy.

## Testing it

[TESTING.md](TESTING.md) is the full walkthrough, from installing the app to the moment two work items slip and the owner gets one comment.

© 2026 Siddhartha Sengupta. All rights reserved.
