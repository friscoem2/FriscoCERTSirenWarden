# Weekly siren test periods

All scheduling uses America/Chicago, including daylight saving changes.

* Each Wednesday at noon, reporting opens for that Wednesday's assigned test. Before noon, the disabled report button shows a live hours, minutes and seconds countdown to the assigned test. The server also rejects early reports.
* Each Wednesday at 12:05 PM Central, reservations open for the next Wednesday's noon test. A volunteer may reserve only one siren per test period. A completed report does not grant a second reservation for the same test.
* Signups pause during the five minutes between the noon test and the 12:05 PM opening.
* Volunteers are asked to submit reports by the end of the assigned test day in Central time. The orientation, signup confirmation, report form and reminders all use this same day expectation. A missing report becomes overdue at midnight Central, with a friendly message that late reports are still welcome beside the next test countdown.
* A volunteer with a pending report stays focused on their assigned siren. A gentle reminder provides a report button. The same day deadline is messaging only: reports on following days are still accepted within the existing technical window, which ends the following Wednesday at 12:05 PM Central. Submission or expiration releases the signup restriction. The later technical cutoff is not advertised as the volunteer's due date.
* Expired, missing reports stop locking the volunteer's account. Historical signup and report rows remain available in the spreadsheet.
* Reporting uses the exact Wednesday belonging to the assignment. For example, a report for December 2 still selects December 2 if opened on December 9 before 12:05 PM.
* The popup places the current status in its green header and formats Last Tested, Next Test and Your Test consistently as a short date and Noon Central. Your own assignment hides Last Sign Up. Available sirens show the actual signup submission date, avoiding negative ages.

The site computes reservations from the Sign Ups records. This fixes the old all-Wednesday closure in the Siren Locations formulas without needing to edit spreadsheet formulas. The siren data endpoint supplies reservations and the signed-in volunteer's assignment status from the same snapshot. Both browser controls and server submission checks use the shared schedule module at `assets/js/siren-schedule.js`.

The open page updates at noon and 12:05 PM, and checks for a changed period when a sleeping tab becomes visible. Existing Google Sheets and session environment variables are sufficient. There are no new configuration variables or background jobs.

## Permanent restriction for Siren 27

Siren 27 is permanently reserved for administrator signup. The shared policy in `assets/js/siren-access.js` takes priority over the weekly reservation reset, empty signup history and the Siren Locations availability formula. Volunteers receive a No availability value from the siren API, see it as occupied in Report View, and cannot open its signup form. A direct signup request is also rejected with HTTP 403 before any signup or profile activity is written. The browser applies the same fixed rule even when older map data has no restriction metadata.

Personal CERT accounts whose Admin role is verified by the server may reserve Siren 27. They still obey the current test period, existing reservations, one siren per test period and pending report rules. The shared Admin account can view it but continues to require a personal CERT login for credited signups and reports. Existing signup and report records are retained, and reporting still requires ownership of an assigned test.

Availability uses these sources:

| Source | Purpose |
| --- | --- |
| Siren Locations | Siren identity, location and activity data. Columns I and R in the API response are recalculated for the selected test period. |
| Sign Ups | Reservations matched to a siren and test period using Central time. |
| Siren Reports | Report completion and pending report checks. |
| `assets/js/siren-access.js` | Permanent restriction for Siren 27, independent of weekly reservations. |
| Profiles Admin column | Personal administrator permissions, resolved on the server. Browser flags do not grant permission. |

The Siren 27 update changes source code only. Deploy the updated project to Vercel to apply it to the live website. No spreadsheet formula or live reservation was changed.

## Verification

`npm test` runs the automated suite. Scheduling checks cover exact boundaries, Central daylight saving changes, device timezones, stale sheet flags, direct early reports, exact observation dates, expired assignments and rollover ownership. Orientation checks cover required completion, signed lesson progression, refresh, retry, practice controls and keyboard access. Administrator checks cover both account types and server controlled access to assignee details.

The scheduled test cancellation flag takes priority over volunteer access to these weekly features. It stays in effect until an administrator restores testing. See [ADMIN_SETUP.md](ADMIN_SETUP.md) for configuration and operation.

The weekly changes have not been deployed or tested against production form submissions. The source files in the Documents project folder and the updated project ZIP contain the changes.

## Volunteer orientation and location control

The orientation now follows the current website through seven short steps: welcome, choosing a siren, reserving a test, Wednesday timing, a practice report, map tools, and a final checklist. Practice controls only update temporary tour state; they never reserve a real siren or send a report. The guide explains automatic identity and observation date selection, the noon reporting gate, the 12:05 PM signup opening, same day reports with friendly late acceptance, and the current Yes, No and Unsure options. First time volunteers must complete every lesson, the practice signup and the two step practice report before earning the welcome badge. Back and previously completed steps remain available; Close, Escape, backdrop dismissal and skipping ahead are disabled. Refreshed sessions resume the current lesson. Members with First Login already recorded can browse and dismiss the guide freely.

Locate Me is now an icon button at the bottom of the map control stack, replacing the manual filter control. It has waiting and active states, preserves its navigation arrow, and toggles location display off on a second tap. Location permission remains controlled by the browser. The menu no longer contains Locate Me. The manual filter panel has been removed; automatic assignment focus and the menu's Report View remain available.

Signup and report successes now include sequential achievement celebrations using before and after Profiles snapshots. See [GAMIFICATION.md](GAMIFICATION.md) for login activity, new profile creation and celebration behavior.

The project also includes 37 app shortcut and branding checks. The Create App Shortcut menu guide and real phone verification checklist are documented in [APP_SHORTCUT.md](APP_SHORTCUT.md). Rank animations appear only after siren signups.

## Administrator map and report ownership

The shared Admin account and personal accounts marked Admin TRUE in Profiles see every siren, including reservations. Their popups include the volunteer name, username, email and assigned test date. A pending report from the prior test appears separately from a new reservation for the following test. These assignee details are added by the server only for verified administrators. Administrator map access does not grant permission to submit another volunteer's report.

At Wednesday 12:05 PM, a new signup for a siren belongs to the next Wednesday. The original volunteer can still report on the original test until its deadline, even if that same siren has been reserved again. The new volunteer cannot report before their own test begins. Where a record includes a username, ownership uses that username instead of a possibly shared email. Older rows without usernames retain email matching. Regression tests exercise separate users and two usernames sharing one email.

## Report gap captured at signup

Each new signup row appends a numeric value in column H, **Days Since Last Report at Signup**, after the existing A through G fields. The server copies column L from the selected Siren Locations row in the same fresh sheet snapshot used to validate the reservation. The browser cannot supply or change this value. Commas in formatted numbers are removed before storing the numeric literal, and zero stays zero. Missing or invalid source values stay blank instead of claiming a zero day gap. Later reports and formula recalculations do not alter a saved signup snapshot. Existing signup rows are not backfilled.
