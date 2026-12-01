# App shortcut and local branding

## User experience

On phones and tablets, signed in volunteers can open **Create App Shortcut** in the account menu. It opens instructions for the detected device and browser. The entry and instructions are hidden when the site is running in standalone mode, including iOS Home Screen apps. Desktop visitors do not see this mobile shortcut entry.

This follows the supplied ADD-TO-HOME-SCREEN-SPEC.md, with the user's requested menu placement. There is no automatic banner or first-load prompt. Instructions open only after the volunteer taps the menu entry, so there are no dismissal preferences or browser storage requirements.

The detector keeps the supplied reference's browser precedence and edge cases: frozen iOS OS tokens, Version-based Safari versions, touch-enabled iPads using a Mac user agent, Opera and Opera GX on iOS, Opera Mini on Android, and embedded browsers. All instruction text lives in the CONFIG object in assets/js/13-app-shortcut.js.

Android native installation depends on the browser supplying a beforeinstallprompt event, rather than a browser-name assumption. The listener is registered in the page head so an event can be retained before sign in. When available, the dialog offers **Install app** with manual steps under **Or do it manually**. Installation starts only from a user tap. If the browser declines or cannot install, manual steps remain available. appinstalled immediately hides the shortcut UI.

iOS Opera variants direct volunteers to Safari rather than Opera's internal start-page shortcut. Embedded browsers recommend opening Safari or Chrome. Copy link uses the site origin, with a selected text-field fallback if clipboard access fails. iOS instructions note that the installed app may require signing in again.

## Files and icons

The supplied PNG is bundled as assets/images/cert-logo-source.png. A display copy trims only empty transparent margins and resizes the same artwork. The header, login page, cancellation screen, account menu and shortcut guide all use the local display logo. The previous Drive logo URL has been removed.

The site includes a static manifest.webmanifest, 192 and 512 pixel app icons, a separate maskable 512 pixel icon, a 180 pixel Apple touch icon, a 32 pixel PNG favicon and favicon.ico. App icons retain the complete supplied artwork on a square background. No placeholder or invented logos are used.

The manifest starts at /, uses standalone display, and uses the site's CERT green colors. No service worker or offline caching was added. Login, spreadsheet reads and form submissions still require an internet connection.

Changed source files include index.html, assets/js/08-user-menu.js, assets/js/11-test-administration.js, assets/js/12-achievement-celebrations.js, the new install-context.js and 13-app-shortcut.js, the new shortcut stylesheet, manifest and image assets. The achievement comparison now produces rank cards only for signup actions. The existing administrator login protection remains unchanged.

## Verification

Run npm test or node --test. Automated checks cover all 25 supplied explicit user-agent examples, both standalone signals, menu eligibility, Safari versions, mobile Opera, embedded browsers, early native-prompt capture, prompt dismissal and errors, installation completion, clipboard fallback, focus handling, logout, duplicate dialog opening, manifest references, logo replacement and signup-only rank cards.

These checks do not confirm current browser menu labels, native installability or device presentation. Chrome DevTools Application > Manifest and actual phone installation have not been tested in this environment.

## Real phone checklist

Items marked verify in the supplied spec:

* [ ] Edge on iOS: menu, Share and Add to Home Screen labels.
* [ ] Firefox on iOS: menu and Add to Home Screen labels.
* [ ] DuckDuckGo on iOS: Share and Add to Home Screen labels.
* [ ] Edge on Android: Add to phone or Add to Home screen labels.
* [ ] Samsung Internet: Add page to > Home screen and native-prompt availability.
* [ ] Opera GX on Android: Home screen shortcut menu and confirmation.

Additional device checks from the supplied spec:

* [ ] Safari on iOS 26: menu, Share, Add to Home Screen and Open as Web App.
* [ ] Safari on iOS 18, if available: Share and Add to Home Screen.
* [ ] Chrome on iOS: Share and Home Screen installation.
* [ ] Opera and Opera GX on iOS: Safari fallback rather than Opera's start page.
* [ ] Chrome on Android: native Install button and current manual menu labels.
* [ ] Firefox on Android: Add app to Home screen or Install.
* [ ] Opera and Opera Mini on Android: Home screen shortcut.
* [ ] An iPad using a desktop-style user agent gets the iOS instructions.
* [ ] A Home Screen launch hides Create App Shortcut and uses the supplied icon.
* [ ] Chrome DevTools Application > Manifest reports no installability errors.
* [ ] The deployed site loads without console errors and opens the native installation prompt where supported.

No live logins, spreadsheet writes, firewall changes or deployment were performed while implementing this update.
