# Weekly siren test periods

All scheduling uses America/Chicago, including daylight saving changes.

* Each Wednesday at noon, reporting opens for that Wednesday's assigned test. Before noon, the report button is disabled. The server also rejects early reports.
* Each Wednesday at 12:05 PM Central, reservations open for the next Wednesday's noon test. A volunteer may reserve only one siren per test period. A completed report does not grant a second reservation for the same test.
* Signups pause during the five minutes between the noon test and the 12:05 PM opening.
* A volunteer with a report due stays focused on their assigned siren. A gentle reminder provides a report button and shows the deadline. They can sign up for the next available test after submitting the report, or after that report window expires the following Wednesday at 12:05 PM Central.
* Expired, missing reports stop locking the volunteer's account. Historical signup and report rows remain available in the spreadsheet.
* Reporting uses the exact Wednesday belonging to the assignment. For example, a report for December 2 still selects December 2 if opened on December 9 before 12:05 PM.
* The popup shows the actual signup submission date separately from the scheduled test date. Future dates use a scheduled label instead of a negative number of days ago.

The site computes reservations from the Sign Ups records. This fixes the old all-Wednesday closure in the Siren Locations formulas without needing to edit spreadsheet formulas. The siren data endpoint supplies reservations and the signed-in volunteer's assignment status from the same snapshot. Both browser controls and server submission checks use the shared schedule module at `assets/js/siren-schedule.js`.

The open page updates at noon and 12:05 PM, and checks for a changed period when a sleeping tab becomes visible. Existing Google Sheets and session environment variables are sufficient. There are no new configuration variables or background jobs.

## Verification

`npm test` runs 140 automated tests, including 20 weekly scheduling tests, 10 orientation and location tests, 21 administrator and cancellation tests, and 33 profile activity and achievement tests. These cover exact boundaries, winter and summer Central time, daylight saving transitions, other device timezones, current period reservations, stale spreadsheet flags, direct early report requests, observation date matching, late reports, expired assignments, duplicate signup requests, stale forms, popup button states, reminders, open-page rollover, API integration, orientation navigation and practice, keyboard access, location tracking, administrator login and cancellation permissions.

The scheduled test cancellation flag takes priority over volunteer access to these weekly features. It stays in effect until an administrator restores testing. See [ADMIN_SETUP.md](ADMIN_SETUP.md) for configuration and operation.

The weekly changes have not been deployed or tested against production form submissions. The source files in the Documents project folder and the updated project ZIP contain the changes.

## Volunteer orientation and location control

The orientation now follows the current website through seven short steps: welcome, choosing a siren, reserving a test, Wednesday timing, a practice report, map tools, and a final checklist. Practice controls only update temporary tour state; they never reserve a real siren or send a report. The guide explains automatic identity and observation date selection, the noon reporting gate, the 12:05 PM signup opening and report deadline, and the current Yes, No and Unsure options. It supports direct step navigation, Back and Next, Escape, keyboard focus management, small screens and reduced motion.

Locate Me is now an icon button at the bottom of the map control stack, replacing the manual filter control. It has waiting and active states, preserves its navigation arrow, and toggles location display off on a second tap. Location permission remains controlled by the browser. The menu no longer contains Locate Me. The manual filter panel has been removed; automatic assignment focus and the menu's Report View remain available.

Signup and report successes now include sequential achievement celebrations using before and after Profiles snapshots. See [GAMIFICATION.md](GAMIFICATION.md) for login activity, new profile creation and celebration behavior.

The project also includes 37 app shortcut and branding checks. The Create App Shortcut menu guide and real phone verification checklist are documented in [APP_SHORTCUT.md](APP_SHORTCUT.md). Rank animations appear only after siren signups.
