# Changelog

All notable changes to this project are documented in this file.

## 0.1.8 (2026-07-26)

- `onReady` creates all objects before the first state write. js-controller warned that `lamarzocco.0.info.connection` had no existing object and announced this as an error in future versions; `info` and `info.connection` are now part of `ensureObjects()` instead of relying on the io-package instanceObjects having been applied first.
- A test now replays the full startup and fails if any state is written before its object exists.

## 0.1.7 (2026-07-26)

- Added the `i18n` declaration that Admin requires at the root of `jsonConfig`. Without it Admin rejected the whole configuration schema; the error had been hidden behind the `validatorErrorText` cascade in 0.1.6.
- The test suite now also checks this declaration.

## 0.1.6 (2026-07-26)

- Fixed the Admin configuration dialog crashing with React error #31 as soon as the disclaimer tab was opened. `validatorErrorText` has to be a plain string; a `{de, en}` object made Admin reject the whole jsonConfig and then rendered the raw object.
- Added a test that rejects translation objects in jsonConfig attributes which Admin requires to be strings.
- Moved the explanation of the confirmation into the checkbox help text, where translations are supported.

## 0.1.5 (2026-07-26)

- Recategorised the adapter from `hardware` to `household` and moved it from tier 3 to tier 2, which is where a cloud data source belongs.
- Lowered the Admin requirement from 7.6.17 to 7.0.0; the previous floor locked out capable installations for no reason.
- `info.httpApiUrl` now publishes the reachable LAN address instead of the wildcard bind `0.0.0.0`, so the macOS shortcut can use it directly.
- A failing local HTTP request no longer marks the cloud connection as broken.
- The access token lifetime is taken from `expiresIn` or the JWT expiry instead of a hardcoded hour, with the refresh margin scaled down for short-lived tokens.
- A control write that arrives before the cloud connection is up is now logged and reported in `info.lastError` instead of being dropped silently.
- Five consecutive polling failures now trigger a full re-initialization including machine discovery, so a stale machine selection recovers on its own.
- Removed the unused `getSettings()` client method.
- Pinned patched versions of transitive development dependencies; `npm audit` reports no vulnerabilities.

## 0.1.4 (2026-07-26)

- Added a liability disclaimer that has to be accepted in the adapter configuration. Until it is accepted the instance stays idle: no sign-in, no polling, no commands, no local HTTP API. This also applies to existing instances after an update.
- The Admin configuration cannot be saved while the confirmation is missing.
- Removed OpenAI from the copyright and author metadata, leaving a single party that can license the code.
- Added the pylamarzocco attribution to the header of `lib/lamarzocco-client.js` so it travels with the file.

## 0.1.3 (2026-07-26)

- Replaced the official La Marzocco app icon with an original espresso cup design that carries no third-party artwork, and added its generator script under `tools/`.
- Pointed `repository.url` at the project repository instead of the `example.invalid` placeholder.
- Added the required `common.readme` link to the ioBroker metadata.
- Changed `common.extIcon` from the Google Play CDN to the icon hosted in the project repository.
- Added the author contact, homepage, and issue tracker to the npm metadata.
- Added ESLint, the official ioBroker package validation suite, and a GitHub Actions workflow that lints and tests on Node.js 20, 22, and 24.
- No runtime behaviour changed.

## 0.1.2 (2026-07-26)

- Replaced the generic coffee cup with the current official La Marzocco app icon.
- Refined the adapter title and description while retaining the required lowercase technical ID.
- Added complete German and English names for all adapter objects.
- Improved state roles for device reachability, temperature, maintenance, activity, and URL values.
- Recorded the successful Linea Micra live test.

## 0.1.1 (2026-07-26)

- Aligned the npm and ioBroker package metadata with version 0.1.1.
- Added ioBroker release news and disabled new instances until they are configured.
- Added an original generic coffee icon without third-party branding.
- Localized the Admin configuration interface in English and German.
- Improved automatic reconnection and made dashboard and state handling more robust.
- Hardened token refresh, HTTP 401 recovery, and installation-key persistence.
- Embedded the external icon as a self-contained data URI and documented the remaining repository URL publication blocker.

## 0.1.0 (2026-07-26)

- Published the initial testable MVP for La Marzocco Home espresso machines.
