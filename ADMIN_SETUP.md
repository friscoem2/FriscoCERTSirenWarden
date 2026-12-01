# Administrator access and scheduled test cancellation

## Vercel setup

1. In the existing Vercel project's Settings > Environment Variables, add `ADMIN_PASSWORD`. Set its value to the administrator password supplied by your coordinator. Enable it for Production and any Preview environments where this login is needed.
2. Deploy this updated source, or redeploy after changing the environment variable. Vercel does not apply a new variable to an existing deployment automatically.
3. Use the regular login form. Enter **Admin** as the username and the password configured in Vercel. The login screen does not advertise this account or show a separate administrator sign in option.

The password has no default and is never included in the browser scripts, source archive, cookies or local storage. If the variable is absent, this login is unavailable. The username Admin is reserved, ignoring letter case, and bypasses Better Impact only after this server password check. Sessions use the existing signed, Secure, HttpOnly session cookie and expire after 30 minutes. The local admin endpoint allows ten sign in attempts per IP per 15 minutes within each running server instance. This memory limit is not shared between Vercel instances.

Keep the existing `SESSION_SECRET` and Google Sheets configuration. Cancellation updates use the same Google service account that already writes volunteer forms: `GOOGLE_SERVICE_ACCOUNT_EMAIL` and the configured private key variable. That service account needs edit permission on the spreadsheet and the checkbox cell. Reads continue to use `GOOGLE_SHEETS_API_KEY`.

Personal CERT accounts still sign in through Better Impact. A TRUE value in their **Admin** column on the **Profiles** tab grants the same test management control. The existing `MEMBER_PROFILE_SHEET_GID` should point to that tab (GID `2127532332`). Permissions are resolved on the server, with the existing short profile cache; changing a browser flag does not grant access.

The shared Admin account provides map, profile, leaderboard and test management access without requiring a CERT Members row. Use a personal CERT account for volunteer signups and reports so assignments and credit belong to the volunteer. Personal admins retain the usual volunteer features.

## Cancel or restore testing

1. Sign in as an administrator and open the account menu.
2. Select **Cancel Scheduled Test**.
3. Check the box and press **Cancel Scheduled Test** to save the cancellation.
4. To restore testing, open the same control, clear the box and press **Restore Scheduled Test**.

The server writes a real TRUE or FALSE boolean only to **B2 on GID 224036219** in the configured spreadsheet. The checkbox is preserved. The API cannot be used to select a different cell or tab. A successful save requires Google to confirm the updated cell value. Spreadsheet or authorization failures display an error.

This is one persistent cancellation flag. It remains in effect until an administrator restores testing, including across Wednesday signup rollovers. Existing signup and report records are retained.

Visitors see a cancellation notice on the login screen. Volunteers can sign in and see the cancellation page, check the status again, contact the coordinator or log out. Protected map, profile and form endpoints also enforce cancellation. Administrators retain access while canceled or while the cancellation status is unavailable.

Open pages refresh the cancellation status every 30 seconds while visible and when a tab becomes visible again. If the status cannot be confirmed, volunteer access pauses with a retry message; this is distinct from a confirmed cancellation. Direct server requests enforce the current status independently of polling.

## Validation and deployment status

Run `npm test` or `node --test`. Automated tests cover both login paths, signed admin sessions, server role checks, direct request protection, exact-cell boolean writes, invalid input, cross-site write rejection, save failures, login notices, cancellation and restoration, and stale polling responses. Existing login help, weekly schedule, orientation and location tests also remain in place.

Tests use fictional credentials and mocked spreadsheet writes. No live cancellation was performed. This change has not set the Vercel environment variable or deployed the website. A live browser and production login were not available for this verification.
