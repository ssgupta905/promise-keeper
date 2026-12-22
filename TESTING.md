# Testing Promise Keeper

Fifteen minutes, start to finish. Every number below is one the app computes, so you can check it
rather than take my word for it. Privacy and data: [PRIVACY.md](PRIVACY.md).

You need a Jira site where you are an admin, and one Jira space you are happy for the app to create
about twenty work items in. Reset removes every one of them again. Rovo has to be on for steps 6
and 7; everything else, including the customer update draft, works without it.

**About the dates.** The demo counts every date from the day you load it. The dates in this file are
from a demo loaded on 22 December 2026: the SSO promise is 20 days out (11 Jan 2027), and the slip
moves two due dates 14 days later (25 Jan 2027). Loaded on another day, your dates shift by the same
number of days. The amounts and the day counts (10 days later, 14 days later) stay the same.

## 1. Install

1. Open the installation link and install Promise Keeper into Jira on your site:
   <https://developer.atlassian.com/console/install/9be47a23-5851-40c3-a6c6-7b6e4b1d7134?signature=AYABeAMMWKPRPaPXO6eo9eV0dCwAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBA6hTAYU5coIP0SeZtBdmtgAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDE9by7QFoYYCUwFL2AIBEIA78AmzTKrT6SIrPOFASwI3YGIl2HRF7tHUb%2BpoVWLOJXDAhw%2FjSpaiBn%2F5TttzNbo%2BknyKm1EH6D%2BJYnAAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgF%2FzNh4l902j9EvVU%2FHSt%2BtAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMjgB3HJ5iwC4g9IO6AgEQgDv9YC7VnQpjzj9z9EojMxVWbIRGG0rcw1w4rLbikICsmYIxz56CkLuQkNQeETFC1eHMEcVPK3me8wP9ZwAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAZwyCrO%2FnTRVesS9GOKne20AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAzY7qn%2FlzDIwuC%2FGH8CARCAO66LhDYNcbbBLkTr6XrRjI47t4zfrhYC9J6pNswoG4a7iOi7rGTawU9T%2BkoXZacst2j2xBguymil%2FLjVAgAAAAAMAAAQAAAAAAAAAAAAAAAAAKAIAUQmILPfsvOaT2sfLcL%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADIDBpdAs7tDOfYFLufJd3h%2BRiTdpq2pKI6jZB9U5TYEY41ECNynV2wXhdkbQG5z8ffbIeIaLf5QYZ%2BPrwQuE6w56Ds%3D&product=jira>
2. Approve the two scopes it asks for: `read:jira-work` and `write:jira-work`. It asks for nothing
   else.
3. Open **Apps → Promise Keeper** in the left sidebar.

## 2. Get started

Open the **Get started** tab.

1. **Storage.** It should say `Schema applied`. Forge SQL sets a database up per installation; if it
   is not ready yet the tab shows **Apply the schema now**. Press it and the tab refreshes.
2. **Load the demo workspace.** Pick the space to load it into. Any Jira space with an epic-level
   work item type works; if the space has none, the app says so and loads the demo flat instead.
3. Press **Load demo workspace** and watch the progress bar. It creates about twenty work items in
   chunks, so it survives the 25-second limit a Forge function gets, and it is resumable: close the
   tab part way and press the button again.

When it finishes it says what it created, for example
`20 work items in PROM, created as Epic and Story at Medium priority`, and links to the first eight.
Open one. You will see four pieces of work with children and due dates, plus three finished pieces
of work that the history promises hang on.

## 3. The Promises page

Open the **Promises** tab. It rechecks every work item that carries a promise before it draws.

| What it should say | Why |
|---|---|
| **Open promises: $1.1M**, 7 promises on 4 work items | The four open pieces of work |
| **At risk within 30 days: $180k**, 1 promise needs attention | Orbis Health's audit log export promise |
| **Kept against broken: 2 / 1** | One kept, one kept late, one broken |

In *Promises that need attention first*, Orbis Health is **At risk** and the Why column says
`Forecast 11 Jan 2027 is 10 days after the promised 1 Jan 2027`. Two promises on Offline mode read
**Can't tell yet**, not "late", because nothing in Jira says when that work lands.

*Money riding on each work item* shows four rows, biggest first, each linking to the live work item.

## 4. The panel on a work item

Open the Single sign-on (SSO) work item. It is the first one Get started links to.

1. Look at the right-hand column before you expand anything. The **Promises** row reads
   **1 promise · $240k · On track**. That lozenge is computed by the app's `dynamicProperties`
   handler every time the panel collapses.
2. Expand it. You get:
   - `Forecast 11 Jan 2027` with a **High confidence** lozenge, and `All of the work is dated · 4
     open work items`.
   - `Due on 11 Jan 2027.` with links to the three work items that set that date. Open one and check
     its due date yourself.
   - Brightline Freight's promise: $240k renewal, promised 11 Jan 2027, **On track**.
3. Press **Draft customer update**. A modal opens with a draft, the facts behind it, and what you
   could offer. Promise Keeper writes nothing to the customer: you copy it, edit it and send it.

## 5. The golden journey: make it slip

Go back to **Get started** and press **Simulate slip**.

This makes two real Jira edits: the due dates of two open SSO child work items move out by two
weeks. Nothing is faked.

The modal that opens says exactly what happened:

- **Due dates changed in Jira**: two work items, `11 Jan 2027 moved to 25 Jan 2027`.
- **The one comment the owner was sent**: *"The forecast for Single sign-on (SSO) moved past your
  promise to Brightline Freight (11 Jan 2027 → 25 Jan 2027): the due date was pushed later 2 times
  (PROM-10, PROM-11). Their renewal is on 28 Jan 2027."* The two keys will be your own.

Now check all three places:

1. **The work item.** Open Single sign-on (SSO). Under Activity there is exactly one comment, from
   Promise Keeper, @mentioning you, naming the two work items whose due date moved. Press
   **Recheck now** on the Promises page: no second comment appears, because the status has not
   changed again.
2. **The panel.** Brightline Freight is now **At risk**, the forecast reads 25 Jan 2027, and the
   reasons name the due date push and the two work items behind it.
3. **The Promises page.** At risk within 30 days has gone from **$180k to $420k**: Brightline's
   $240k joined Orbis's $180k.

## 6. Ask the Promise Clerk

1. Open **Chat** in the top bar and switch the agent to **Promise Clerk** (click the agent name,
   search for it).
2. Ask: **What did we promise Brightline Freight?**

   It answers from the app's own actions: three promises, $300k of open value, renewal 28 Jan 2027,
   SSO at risk with the forecast and the due-date push, each with a link to the work item.
3. Ask: **Which promises are at risk?** It lists them worst first, with why.
4. Ask: **Draft a customer update for Brightline Freight.** It writes the update from the facts the
   action returns, with no work item keys in it, and says the account owner should edit and send it.

5. **Or assign it.** On the Single sign-on (SSO) work item, press **Agents** at the top right,
   search for **Promise Clerk** and pick it. A session starts under *Agent sessions*. After the slip
   it says Brightline Freight's $240k promise is **At risk**, with the forecast 14 days after the
   promised date and the two work items that moved, and it asks whether to draft the customer
   update. Before the slip it says On track and offers nothing. This uses Jira's agents on work
   items: skip it if your site has no **Agents** button.

If Rovo's own filter refuses a question before it reaches the agent, rephrase it; "What did we
promise Brightline Freight?" works.

## 7. Let the Promise Clerk record one

Capture is the step people skip, so the agent does the typing. This needs Rovo.

1. Open the EU data residency work item, expand **Promises** and press **Capture from an email or
   call note**. Rovo opens on Promise Clerk with the work item already named, and it asks for the
   text.
2. Paste:

   > Hi Dana, confirming what we agreed on today's call: Kestrel Labs will have EU data residency by
   > 30 April 2027. Their $75k expansion depends on it. Thanks, Sam

3. It shows what it would record: Kestrel Labs, the promise quoted as it was written, 30 Apr 2027,
   $75k expansion, and **Commitment**, with the word that decided it ("will"). Say yes.
4. **Rovo asks you to confirm.** Its own review card lists every field. Nothing is stored until you
   press **Confirm selected**.
5. The agent reports **On track** with the forecast date. Both come from the engine, not from the
   model. The collapsed panel on that work item now reads **2 promises · $440k · On track**.

Three more to try: paste the same message again (it says the promise is already recorded and stores
nothing); paste *"We hope to have SCIM sometime next quarter"* (it reads that as **Intent**, asks
for a date and records nothing); paste *"Thanks for the great call today!"* (there is no promise to
record). **Remove this promise** on the panel takes the test promise away again.

## 8. Move a date yourself

Step 5 used the app's own button. This is the same thing done by hand, and it shows that the app
hears about it from Jira.

1. Open the EU data residency work item. Its panel shows Maple Grid Energy's $365k promise,
   **On track**.
2. Change the work item's **Due date** in Jira to a date after the promised date on the panel
   (three weeks later is plenty). Do not open Promise Keeper.
3. Reload the work item after about half a minute. There is one new comment from Promise Keeper,
   @mentioning you and giving the old and the new forecast, and the collapsed panel reads
   **At risk**.
4. Change another field on the same work item, a label for instance. No second comment appears.
5. Put the due date back. The panel returns to On track.

## 9. Try it on your own work

The demo is not a special path. Open any work item of your own (one with child work items and due
dates reads best), expand the **Promises** panel and press **Add promise**. Fill in the customer,
what was promised, the date and the amount. The panel forecasts from that work item's own dates
straight away.

## 10. Put it back

**Get started → Reset.** It deletes every work item the app created (children first), removes the
comments it posted on work items it did not create, and clears its own rows. Your own promises and
your own work items are left alone. The space is as you found it. A promise you recorded yourself
on a demo work item outlives that work item: the Promises page lists it, with a **Remove this
promise** button.

## What you will not see

- Nothing is sent to a customer, ever. The app drafts; a person sends.
- Nothing changes anyone's work, except the two due dates Simulate slip moves on work items the app
  itself created.
- No person is scored or ranked anywhere in the app. Dates and work items are.
