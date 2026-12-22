# Privacy and data for Promise Keeper

## What the app stores

Everything is in Forge SQL, in a database Atlassian provisions per installation of the app. Nothing
leaves Atlassian: the app declares no egress, and it is designed for Runs on Atlassian.

| Table | What is in it |
|---|---|
| `pk_promises` | The promise: what was said, to which customer, the promised date, the amount and currency, how firmly it was said, the Jira work item key, and the Atlassian account id of the person who recorded it |
| `pk_customers` | A customer name you type in, and an optional renewal date. These are your records, not Atlassian ones |
| `pk_forecasts` | The last forecast for a work item: its date, confidence and the reasons, so the page can draw without rereading all of Jira |
| `pk_events` | What the app did: a promise added, a delivery recorded, a comment posted (with the comment's id, so Reset can remove it) |
| `pk_state` | Where the seeder got to, and when the app last rechecked |

The app keeps one user reference: the Atlassian account id of the person who recorded a promise, so
it knows who to @mention when that promise turns at risk. It stores no names, no email addresses, no
profile data and no customer contact details, and it copies nothing about a person out of Atlassian.
The demo workspace's customers are invented.

## What the app reads

Through `read:jira-work`: work items and their children, their summary, status, due date, resolution
date, priority, releases and parent, and their changelog for the last 30 days. It reads nothing
else.

## What the app writes

Through `write:jira-work`:

- The work items the demo workspace creates, in the one space you choose. Reset deletes them.
- The two due-date edits Simulate slip makes, on work items the app itself created.
- One comment on a work item when a promise on it newly turns at risk or late. The comment goes to
  the account owner, inside Jira.

The app never contacts a customer, never sends email or a message outside Jira, and never changes
anyone else's work.

## Removing it

**Get started → Reset** removes every work item the app created, the comments it posted on work
items it did not create, and its demo rows. Uninstalling the app removes its Forge SQL database with
it.

## AI

The Promise Clerk is a `rovo:agent`. It runs on Atlassian's Rovo, and it can only see what its three
actions return: promises, their status, and the facts behind an update. It has no other access to
your site's data, and the app makes no calls to any model itself.

## Support

Questions and bug reports: https://github.com/ssgupta905/promise-keeper/issues
