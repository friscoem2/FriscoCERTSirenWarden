# Volunteer achievements and login activity

## What volunteers see

After a first login, successful signup or report, the site compares fresh snapshots of the volunteer's Profiles statistics from before and after the action. Each changed badge gets its own card in the Badges tab order, including newly earned individual awards, tier achievements and partial progress. Only siren signups include a final rank card with a promotion when earned and progress toward the next rank. Logins and reports show badge cards only.

**Next** advances through the moments, and the final card returns to the map. Volunteers can skip the sequence. The cards show the existing badge or rank emoji, the achievement name, criteria, counts and an animated progress ring. A tier jump fills each crossed threshold before showing progress toward the next tier. New awards and rank promotions add a brief confetti celebration. Reduced motion settings remove confetti and motion.

Rank goals and badge tiers come from the spreadsheet. Rank progress uses the same total-signups goal as the profile. Badge progress measures progress between the current and next tier. Rank changes and progress are displayed only after siren signups, including when a login or report snapshot happens to contain a changed rank.

The first successful volunteer login fills the blank First Login cell and celebrates **CERT-ified Awesome**, including for existing members whose badge column was already TRUE before login tracking was added. Repeated logins preserve the first date and do not repeat the welcome award. A previously locked welcome badge is activated on that first recorded login.

## Profiles writes

The target is the existing Profiles tab, GID `2127532332`:

| Column | Purpose | Behavior |
| --- | --- | --- |
| A | Username | Exact authenticated username; matching ignores case |
| G | First Login | Date and time in America/Chicago; written only when blank |
| H | Most Recent Login | Date and time in America/Chicago; replaced after each successful credential login |

Timestamps include seconds and AM or PM and use the correct Central daylight saving offset. Restoring the existing session after a page refresh does not count as a new credential login. The shared username **Admin** is excluded from volunteer login tracking and achievements. Personal accounts with an Admin flag are tracked normally.

When a successfully authenticated Better Impact username has no Profiles row, the site appends one. Known CERT membership information supplies the email and a first name or username for display. New rows start without administrator access or another person's manual awards. They inherit standard profile formulas, formatting and validation from a normal formula row. Derived activity formulas handle missing email addresses without counting empty source rows as activity. A profile created without a known email can sign in, but needs the coordinator to add the email before reserving or reporting on a siren.

The welcome badge formula for a new row follows First Login. Other existing formulas and manual badge awards are preserved when updating an existing login. A login cannot issue a new session if its login activity write fails.

## Before and after snapshots

The server captures a fresh before snapshot after validating the requested signup or report and before writing the action. It then writes the action and reads a fresh after snapshot. Only the current volunteer's statistics are returned to the browser. Login timestamps are included in owner snapshots, not in other members' public profile responses.

The browser checks fresh owner statistics until the expected signup count, report count or first-login date appears and two consecutive relevant snapshots agree. This allows spreadsheet formulas to finish recalculating. A successful signup or report remains successful if statistics are delayed or unavailable. The site shows a saved action message instead of inventing awards or asking the user to submit again.

The sequence ignores unchanged awards and decreases. It prevents duplicate transition IDs from replaying, queues separate actions, and clears pending celebrations on logout or cancellation. Responses from an older session cannot display another volunteer's achievements. Progress comparisons affect the presentation; awards and counters remain governed by the spreadsheet.

New-profile creation and first-login updates are serialized per username within a running server instance. Google Sheets does not provide a unique-username constraint or a conditional first-login write across separate instances, so truly simultaneous first sign ins on different instances can still require duplicate-row cleanup.

## Setup and validation

No new environment variables or services are needed. The existing Google service account must have edit permission on Profiles, in addition to the form tabs. Keep `MEMBER_PROFILE_SHEET_GID` pointed to Profiles and `BADGE_RULES_SHEET_GID` pointed to Badges. The function timeout is 30 seconds to accommodate the additional reads and login activity writes.

The regular login form also handles the shared administrator username. It does not show a separate administrator sign in button or advertise that username. The shared username is not remembered and is cleared from the form on logout or session expiration.

Run `npm test` or `node --test`. Tests cover Central timestamps, first and repeated sign ins, new profiles, formula and permission preservation, authentication ordering, signup and report snapshots, badge and tier comparisons, rank ordering, formula delays, skipped and queued animations, stale responses, session changes, safe text rendering, keyboard access and reduced motion.

The source in the Documents project folder and the complete project ZIP include this update. No live login records or volunteer submissions were created during testing. Deployment, live Better Impact authentication and visual browser verification have not been performed.
